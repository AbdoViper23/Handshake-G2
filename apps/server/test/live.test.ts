import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import WebSocket from 'ws'
import type { LiveServerMsg } from '@handshake/shared'
import { fakeSttFactory } from '../src/stt/fake.ts'
import { GRACE_MS, LiveSession } from '../src/live/session.ts'
import { Pipeline } from '../src/live/pipeline.ts'
import { auth, demoToken, makeTestApp, type TestEnv } from './helpers.ts'

let t: TestEnv
let port = 0
beforeEach(async () => {
  t = await makeTestApp({}, {}, { demoStt: fakeSttFactory(undefined, 6400) })
  await t.app.listen({ port: 0, host: '127.0.0.1' })
  port = (t.app.server.address() as AddressInfo).port
})
afterEach(async () => t.close())

function connect(): Promise<{ ws: WebSocket; msgs: LiveServerMsg[]; next: (type: string) => Promise<LiveServerMsg> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/live`)
    const msgs: LiveServerMsg[] = []
    const waiters: { type: string; fn: (m: LiveServerMsg) => void }[] = []
    ws.on('message', d => {
      const m = JSON.parse(String(d)) as LiveServerMsg
      msgs.push(m)
      const i = waiters.findIndex(w => w.type === m.type)
      if (i >= 0) waiters.splice(i, 1)[0]?.fn(m)
    })
    const next = (type: string) =>
      new Promise<LiveServerMsg>(res => {
        const found = msgs.find(m => m.type === type)
        if (found) {
          msgs.splice(msgs.indexOf(found), 1)
          res(found)
        } else waiters.push({ type, fn: res })
      })
    ws.on('open', () => resolve({ ws, msgs, next }))
    ws.on('error', reject)
  })
}

describe('/v1/live (P3)', () => {
  it('hello authenticates, counterpart comes from the calendar, PCM drives transcripts', async () => {
    const token = await demoToken(t)
    const start = (await t.app.inject({ method: 'POST', url: '/v1/sessions', headers: auth(token), payload: {} })).json() as {
      sessionId: string
      counterpart: { displayName: string } | null
    }
    expect(start.counterpart?.displayName).toBe('Omar Said') // "Coffee with Omar" is happening now
    const c = await connect()
    c.ws.send(JSON.stringify({ type: 'hello', token, sessionId: start.sessionId }))
    const ready = await c.next('ready')
    expect(ready).toMatchObject({ type: 'ready', sessionId: start.sessionId })
    c.ws.send(Buffer.alloc(3200))
    c.ws.send(Buffer.alloc(3200))
    const tr = (await c.next('transcript')) as Extract<LiveServerMsg, { type: 'transcript' }>
    expect('Can we follow up next week, Tuesday at three?').toContain(tr.text)
    c.ws.send(JSON.stringify({ type: 'end' }))
    const review = await c.next('review')
    expect(review).toMatchObject({ type: 'review', sessionId: start.sessionId })
    c.ws.close()
    const r = await t.app.inject({ method: 'GET', url: `/v1/sessions/${start.sessionId}/review`, headers: auth(token) })
    expect(r.statusCode).toBe(200)
  })

  it('rejects a bad token and a missing hello', async () => {
    const c = await connect()
    c.ws.send(JSON.stringify({ type: 'hello', token: 'nope', sessionId: '00000000-0000-0000-0000-000000000000' }))
    expect(await c.next('error')).toMatchObject({ code: 'unauthorized' })
  })

  it('reconnecting with the same sessionId resumes; an ended session answers with its review', async () => {
    const token = await demoToken(t)
    const { sessionId } = (await t.app.inject({ method: 'POST', url: '/v1/sessions', headers: auth(token), payload: {} })).json() as { sessionId: string }
    const a = await connect()
    a.ws.send(JSON.stringify({ type: 'hello', token, sessionId }))
    await a.next('ready')
    a.ws.close()
    const b = await connect()
    b.ws.send(JSON.stringify({ type: 'hello', token, sessionId }))
    await b.next('ready')
    b.ws.send(JSON.stringify({ type: 'end' }))
    await b.next('review')
    b.ws.close()
    const c = await connect()
    c.ws.send(JSON.stringify({ type: 'hello', token, sessionId }))
    expect(await c.next('review')).toMatchObject({ sessionId })
    c.ws.close()
  })
})

describe('session grace (docs/04)', () => {
  it('auto-ends 120 s after the socket drops and saves the review', async () => {
    vi.useFakeTimers()
    try {
      const ended: string[] = []
      const user = { id: 'u', demo: true } as unknown as ConstructorParameters<typeof LiveSession>[1]
      const s = new LiveSession('s1', user, null, fakeSttFactory(), new Pipeline(), { info: () => {}, warn: () => {} }, async x => {
        ended.push(x.id)
      }, new Date())
      const sock = { readyState: 1, send: () => {}, close: () => {} } as unknown as WebSocket
      s.attach(sock)
      s.detach(sock)
      await vi.advanceTimersByTimeAsync(GRACE_MS - 1)
      expect(ended).toEqual([])
      await vi.advanceTimersByTimeAsync(2)
      expect(ended).toEqual(['s1'])
    } finally {
      vi.useRealTimers()
    }
  })
})
