import type { FastifyInstance } from 'fastify'
import type { WebSocket } from 'ws'
import { LiveClientMsg, type LiveServerMsg } from '@handshake/shared'
import { userFromToken } from '../auth/devices.ts'
import type { AppContext } from '../context.ts'
import { people, sessions } from '../db/schema.ts'
import { loadReview } from '../live/persist.ts'
import { getPerson, toPerson } from '../people/service.ts'
import { and, eq } from 'drizzle-orm'

const HELLO_TIMEOUT_MS = 5000
const PING_MS = 15_000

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
    const helloTimer = setTimeout(() => {
      send(socket, { type: 'error', code: 'no_hello', text: 'Not linked. Relink your account.' })
      socket.close(4401)
    }, HELLO_TIMEOUT_MS)
    const ping = setInterval(() => socket.ping(), PING_MS)

    socket.on('message', (data: Buffer, isBinary: boolean) => {
      void (async () => {
        if (isBinary) {
          if (sessionId) ctx.live.get(sessionId)?.pcm(data)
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
          clearTimeout(helloTimer)
          await hello(socket, msg.token, msg.sessionId).then(id => (sessionId = id))
          return
        }
        const live = sessionId ? ctx.live.get(sessionId) : undefined
        if (!live) return
        if (msg.type === 'end') void live.end()
        else if (msg.type === 'action') {
          live.enqueue(async () => {
            const r = await live.pipeline.onAction(live, msg.cardId, msg.optionId)
            live.send({ type: 'card_result', cardId: msg.cardId, ok: r.ok, text: r.text })
          })
        } else if (msg.type === 'dismiss') live.pipeline.onDismiss(live, msg.cardId)
        else if (msg.type === 'counterpart') {
          const person = await getPerson(ctx.db, live.user.id, msg.personId)
          if (person) {
            live.counterpart = person
            await ctx.db.update(sessions).set({ personId: person.id }).where(eq(sessions.id, live.id))
            await live.pipeline.onCounterpart(live, person)
            live.send({ type: 'ready', sessionId: live.id, counterpart: toPerson(person) })
          }
        }
      })()
    })

    socket.on('close', () => {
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
    const live = ctx.live.get(sessionId)
    if (live && live.user.id === user.id) {
      if (live.ended && live.reviewItems) {
        send(socket, { type: 'review', sessionId, counterpart: live.counterpart ? toPerson(live.counterpart) : null, items: live.reviewItems })
        return sessionId
      }
      live.attach(socket)
      send(socket, { type: 'ready', sessionId, counterpart: live.counterpart ? toPerson(live.counterpart) : null })
      live.sendCounts()
      return sessionId
    }
    // Not in memory (server restart, or ended long ago): answer from the database.
    const rows = /^[0-9a-f-]{36}$/i.test(sessionId)
      ? await ctx.db.select().from(sessions).where(and(eq(sessions.id, sessionId), eq(sessions.userId, user.id))).limit(1)
      : []
    const row = rows[0]
    if (row?.status === 'review') {
      const person = row.personId ? (await ctx.db.select().from(people).where(eq(people.id, row.personId)).limit(1))[0] : undefined
      send(socket, { type: 'review', sessionId, counterpart: person ? toPerson(person) : null, items: await loadReview(ctx.db, sessionId) })
      return sessionId
    }
    send(socket, { type: 'error', code: 'session_gone', text: 'Session ended. Nothing more recorded.' })
    socket.close(4404)
    return null
  }
}
