import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import WebSocket, { WebSocketServer } from 'ws'
import type { HomeRes, LiveServerMsg } from '@handshake/shared'
import { fakeSttFactory } from '../src/stt/fake.ts'
import { deepgramFactory } from '../src/stt/deepgram.ts'
import { LiveSession } from '../src/live/session.ts'
import { Pipeline } from '../src/live/pipeline.ts'
import { userFromToken } from '../src/auth/devices.ts'
import { auth, demoToken, makeTestApp, type TestEnv } from './helpers.ts'

let t: TestEnv
let port = 0
beforeEach(async () => {
  t = await makeTestApp({}, {}, { demoStt: fakeSttFactory(undefined, 6400) })
  await t.app.listen({ port: 0, host: '127.0.0.1' })
  port = (t.app.server.address() as AddressInfo).port
})
afterEach(async () => t.close())

function open(): Promise<{ ws: WebSocket; msgs: LiveServerMsg[] }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/live`)
    const msgs: LiveServerMsg[] = []
    ws.on('message', d => msgs.push(JSON.parse(String(d)) as LiveServerMsg))
    ws.on('open', () => resolve({ ws, msgs }))
    ws.on('error', reject)
  })
}
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
async function until(fn: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms
  while (!fn()) {
    if (Date.now() > end) throw new Error('timeout')
    await wait(10)
  }
}
async function startSession(token: string): Promise<string> {
  const r = await t.app.inject({ method: 'POST', url: '/v1/sessions', headers: auth(token), payload: {} })
  return (r.json() as { sessionId: string }).sessionId
}

describe('P3 review: live socket hardening', () => {
  it('a malformed sessionId (36 dashes) does not crash the server', async () => {
    const token = await demoToken(t)
    const c = await open()
    c.ws.send(JSON.stringify({ type: 'hello', token, sessionId: '-'.repeat(36) }))
    await until(() => c.msgs.some(m => m.type === 'error'))
    expect((await t.app.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200)
  })

  it("another user's sessionId is refused", async () => {
    const owner = await demoToken(t)
    const intruder = await demoToken(t)
    const sessionId = await startSession(owner)
    const c = await open()
    c.ws.send(JSON.stringify({ type: 'hello', token: intruder, sessionId }))
    await until(() => c.msgs.some(m => m.type === 'error'))
    expect(c.msgs.find(m => m.type === 'error')).toMatchObject({ code: 'session_gone' })
    expect(c.msgs.some(m => m.type === 'ready')).toBe(false)
  })

  it('a second hello on the same socket is ignored', async () => {
    const token = await demoToken(t)
    const s1 = await startSession(token)
    const s2 = await startSession(token)
    const c = await open()
    c.ws.send(JSON.stringify({ type: 'hello', token, sessionId: s1 }))
    await until(() => c.msgs.some(m => m.type === 'ready'))
    c.ws.send(JSON.stringify({ type: 'hello', token, sessionId: s2 }))
    await wait(200)
    expect(c.msgs.filter(m => m.type === 'ready')).toHaveLength(1)
    expect(t.ctx.live.get(s2)?.socket).toBeNull()
  })

  it('attach refuses a socket that already closed (close during hello)', () => {
    const user = { id: 'u', demo: true } as unknown as ConstructorParameters<typeof LiveSession>[1]
    const s = new LiveSession('s', user, null, null, new Pipeline(), { info: () => {}, warn: () => {} }, async () => {}, new Date())
    expect(s.attach({ readyState: 3 } as unknown as WebSocket)).toBe(false)
    s.dispose()
  })

  it('streams the whole scripted demo, including frames sent before hello finished', async () => {
    const token = await demoToken(t)
    const sessionId = await startSession(token)
    const c = await open()
    c.ws.send(JSON.stringify({ type: 'hello', token, sessionId }))
    for (let i = 0; i < 10; i++) c.ws.send(Buffer.alloc(3200)) // 5 lines, sent immediately after hello
    await until(() => c.msgs.filter(m => m.type === 'transcript' && m.final).length >= 1, 5000)
    await wait(1500) // transcript throttle: 2 per second
    const finals = c.msgs.filter((m): m is Extract<LiveServerMsg, { type: 'transcript' }> => m.type === 'transcript')
    expect(finals.at(-1)?.text).toContain('introduce you to Sara')
    expect(t.ctx.live.get(sessionId)?.utterances.map(u => u.speaker)).toEqual(['S0', 'S1', 'S1', 'S1', 'S0'])
  })

  it('discard stops a live session: a later end does not resurrect a review', async () => {
    const token = await demoToken(t)
    const sessionId = await startSession(token)
    const c = await open()
    c.ws.send(JSON.stringify({ type: 'hello', token, sessionId }))
    await until(() => c.msgs.some(m => m.type === 'ready'))
    await t.app.inject({ method: 'POST', url: `/v1/sessions/${sessionId}/discard`, headers: auth(token) })
    c.ws.send(JSON.stringify({ type: 'end' }))
    await wait(300)
    expect((await t.app.inject({ method: 'GET', url: `/v1/sessions/${sessionId}/review`, headers: auth(token) })).statusCode).toBe(404)
  })
})

describe('P3 review: Deepgram drop', () => {
  let wss: WebSocketServer | null = null
  afterEach(() => wss?.close())

  it('an unexpected close reports an error and reconnects', async () => {
    wss = new WebSocketServer({ port: 0 })
    await once(wss, 'listening')
    let connections = 0
    wss.on('connection', ws => {
      connections++
      if (connections === 1) setTimeout(() => ws.close(1011), 50)
    })
    const errors: string[] = []
    const stream = deepgramFactory('k', 'nova-3', `ws://127.0.0.1:${(wss.address() as AddressInfo).port}/v1/listen`)({
      keyterms: [],
      events: { onTranscript: () => {}, onUtterance: () => {}, onUtteranceEnd: () => {}, onError: e => errors.push(e) },
    })
    await until(() => connections >= 2, 4000)
    expect(errors.some(e => e.includes('reconnecting'))).toBe(true)
    stream.close()
  })
})

describe('P3 review: home window', () => {
  it('next meeting needs another attendee; due-today loops show when no meeting is near', async () => {
    const token = await demoToken(t)
    const user = await userFromToken(t.ctx.db, token, t.time.now)
    const world = t.ctx.demo.world(user.id)
    world.events.splice(world.events.findIndex(e => e.summary === 'Coffee with Omar'), 1)
    world.events.push({ id: 'focus', summary: 'Focus', start: t.time.now, end: new Date(t.time.now.getTime() + 30 * 60_000), allDay: false, transparent: false, attendees: [] })
    const h = (await t.app.inject({ method: 'GET', url: '/v1/home', headers: auth(token) })).json() as HomeRes
    expect(h.nextMeeting).toBeNull()
    expect(h.loops.map(l => `${l.object}:${l.dueLabel}`)).toEqual(['updated model:due today'])
    expect(h.counts).toMatchObject({ dueToday: 1, owedToYou: 1 })
  })

  it('a meeting just after midnight is "within 60 min" at 23:30', async () => {
    const token = await demoToken(t)
    const user = await userFromToken(t.ctx.db, token, t.time.now)
    const world = t.ctx.demo.world(user.id)
    t.time.now = new Date(Date.parse('2026-11-25T23:30:00+04:00'))
    world.events.push({
      id: 'late', summary: 'Late call', start: new Date(Date.parse('2026-11-26T00:15:00+04:00')), end: new Date(Date.parse('2026-11-26T00:45:00+04:00')),
      allDay: false, transparent: false, attendees: [{ email: 'lina@northwind.example', name: 'Lina Farouk', self: false, resource: false, responseStatus: 'accepted' }],
    })
    const h = (await t.app.inject({ method: 'GET', url: '/v1/home', headers: auth(token) })).json() as HomeRes
    expect(h.nextMeeting?.title).toBe('Late call')
  })
})
