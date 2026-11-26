import { and, eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import type { WebSocket } from 'ws'
import { LiveClientMsg, type LiveServerMsg } from '@handshake/shared'
import { userFromToken } from '../auth/devices.ts'
import type { AppContext } from '../context.ts'
import { people, sessions } from '../db/schema.ts'
import { isUuid } from '../lib/crypto.ts'
import { loadReview } from '../live/persist.ts'
import { getPerson, toPerson } from '../people/service.ts'

const HELLO_TIMEOUT_MS = 5000
const PING_MS = 15_000
const MAX_PREHELLO_FRAMES = 100 // ~10 s of audio sent before hello finished (docs/04: audio follows hello)

function send(ws: WebSocket, msg: LiveServerMsg): void {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg))
}

/**
 * /v1/live: the first frame must be {type:"hello", token, sessionId} (token never in the URL).
 * Then binary frames are PCM s16le 16 kHz mono, text frames are LiveClientMsg JSON.
 */
export function liveRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/v1/live', { websocket: true }, (socket: WebSocket) => {
    let sessionId: string | null = null
    let helloStarted = false
    let closed = false
    let alive = true
    const preHello: Buffer[] = []

    const helloTimer = setTimeout(() => {
      send(socket, { type: 'error', code: 'no_hello', text: 'Not linked. Relink your account.' })
      socket.close(4401)
    }, HELLO_TIMEOUT_MS)
    // Half-open connections (phone lost network) never emit close: terminate after a missed pong.
    const ping = setInterval(() => {
      if (!alive) {
        socket.terminate()
        return
      }
      alive = false
      socket.ping()
    }, PING_MS)
    socket.on('pong', () => {
      alive = true
    })

    const handle = async (data: Buffer, isBinary: boolean): Promise<void> => {
      if (isBinary) {
        if (sessionId) ctx.live.get(sessionId)?.pcm(data)
        else if (helloStarted && preHello.length < MAX_PREHELLO_FRAMES) preHello.push(Buffer.from(data))
        return
      }
      let parsed
      try {
        parsed = LiveClientMsg.safeParse(JSON.parse(data.toString('utf8')))
      } catch {
        return
      }
      if (!parsed.success) return
      const msg = parsed.data
      if (msg.type === 'hello') {
        if (helloStarted) return // one session per socket
        helloStarted = true
        clearTimeout(helloTimer)
        const id = await hello(socket, msg.token, msg.sessionId)
        const live = id ? ctx.live.get(id) : undefined
        if (closed) {
          live?.detach(socket) // closed while hello was in flight: start the grace timer
          return
        }
        sessionId = id
        for (const f of preHello.splice(0)) live?.pcm(f)
        return
      }
      const live = sessionId ? ctx.live.get(sessionId) : undefined
      if (!live) return
      if (msg.type === 'end') void live.end()
      else if (msg.type === 'action') {
        // Not queued behind detector work: the toast must come right away (P4 review).
        const r = await live.pipeline.onAction(live, msg.cardId, msg.optionId)
        live.send({ type: 'card_result', cardId: msg.cardId, ok: r.ok, text: r.text })
      } else if (msg.type === 'dismiss') live.pipeline.onDismiss(live, msg.cardId)
      else if (msg.type === 'undo_auto') {
        // Not queued either: the undo must land inside its 6 s window.
        const r = await live.pipeline.onUndoAuto(live, msg.cardId)
        live.send({ type: 'auto_undone', cardId: msg.cardId, ok: r.ok, text: r.text })
      } else if (msg.type === 'settings') live.zeroTouch = msg.zeroTouch
      else if (msg.type === 'counterpart') {
        const person = await getPerson(ctx.db, live.user.id, msg.personId)
        if (person) {
          live.counterpart = person
          await ctx.db.update(sessions).set({ personId: person.id }).where(eq(sessions.id, live.id))
          await live.pipeline.onCounterpart(live, person)
          live.send({ type: 'ready', sessionId: live.id, counterpart: toPerson(person) })
        }
      }
    }

    socket.on('message', (data: Buffer, isBinary: boolean) => {
      handle(data, isBinary).catch(err => {
        // Never let one bad frame take the process down (P3 review).
        ctx.log.warn({ err: String(err) }, 'live message failed')
        send(socket, { type: 'error', code: 'server_error', text: 'Server error. Nothing changed.' })
      })
    })

    socket.on('close', () => {
      closed = true
      clearTimeout(helloTimer)
      clearInterval(ping)
      if (sessionId) ctx.live.get(sessionId)?.detach(socket)
    })
  })

  async function hello(socket: WebSocket, token: string, sessionId: string): Promise<string | null> {
    let user
    try {
      user = await userFromToken(ctx.db, token, ctx.clock.realNow())
    } catch {
      send(socket, { type: 'error', code: 'unauthorized', text: 'Not linked. Relink your account.' })
      socket.close(4401)
      return null
    }
    const live = isUuid(sessionId) ? ctx.live.get(sessionId) : undefined
    if (live && live.user.id === user.id && !live.ended) {
      if (!live.attach(socket)) return null
      send(socket, { type: 'ready', sessionId, counterpart: live.counterpart ? toPerson(live.counterpart) : null })
      live.sendCounts()
      return sessionId
    }
    if (live && live.user.id === user.id && live.ended) await live.end() // wait for the review to be saved
    // Ended or not in memory: the database is the source of truth (a discarded review never comes back).
    const rows = isUuid(sessionId)
      ? await ctx.db.select().from(sessions).where(and(eq(sessions.id, sessionId), eq(sessions.userId, user.id))).limit(1)
      : []
    const row = rows[0]
    if (row?.status === 'review') {
      const person = row.personId ? (await ctx.db.select().from(people).where(eq(people.id, row.personId)).limit(1))[0] : undefined
      send(socket, { type: 'review', sessionId, counterpart: person ? toPerson(person) : null, items: await loadReview(ctx.db, sessionId) })
      return null
    }
    send(socket, { type: 'error', code: 'session_gone', text: 'Session ended. Nothing more recorded.' })
    socket.close(4404)
    return null
  }
}
