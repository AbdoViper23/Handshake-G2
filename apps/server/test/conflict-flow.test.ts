import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import WebSocket from 'ws'
import type { ConflictCard, LiveServerMsg } from '@handshake/shared'
import { userFromToken } from '../src/auth/devices.ts'
import type { Pipeline } from '../src/live/pipeline.ts'
import { fakeSttFactory } from '../src/stt/fake.ts'
import { auth, demoToken, makeTestApp, type TestEnv } from './helpers.ts'

let t: TestEnv
let port = 0
beforeEach(async () => {
  t = await makeTestApp({}, {}, { demoStt: fakeSttFactory(undefined, 6400), commitDebounceMs: 20 })
  await t.app.listen({ port: 0, host: '127.0.0.1' })
  port = (t.app.server.address() as AddressInfo).port
})
afterEach(async () => t.close())

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

describe('conflict check end to end on the server (P4 headline, flows A and B)', () => {
  it('scripted demo: one conflict card, 4:00 books itself on mutual agreement, undo, tap books it, review of 3 items', async () => {
    const token = await demoToken(t)
    const user = await userFromToken(t.ctx.db, token, t.time.now)
    const world = t.ctx.demo.world(user.id)
    const { sessionId } = (
      await t.app.inject({ method: 'POST', url: '/v1/sessions', headers: auth(token), payload: {} })
    ).json() as { sessionId: string }
    const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/live`)
    const msgs: LiveServerMsg[] = []
    ws.on('message', d => msgs.push(JSON.parse(String(d)) as LiveServerMsg))
    await new Promise(r => ws.on('open', r))
    ws.send(JSON.stringify({ type: 'hello', token, sessionId }))
    const line = async () => {
      ws.send(Buffer.alloc(3200))
      ws.send(Buffer.alloc(3200))
      await t.ctx.live.get(sessionId)?.idle()
      await wait(80)
    }
    const until = async (fn: () => boolean) => {
      for (let i = 0; i < 200 && !fn(); i++) await wait(20)
      expect(fn()).toBe(true)
    }

    await line() // Omar: "Can we follow up next week, Tuesday at three?"
    await until(() => msgs.some(m => m.type === 'card'))
    const card = (msgs.find(m => m.type === 'card') as Extract<LiveServerMsg, { type: 'card' }>)
      .card as ConflictCard
    expect(card.type).toBe('conflict')
    expect(card.slotLabel).toBe('Tue 3:00 PM')
    expect(card.busyLine).toBe('Busy: Sara - Acme sync 2:30-3:30')
    expect(card.options.map(o => o.label)).toEqual([
      'Free: 4:00 PM',
      'Free: 5:00 PM',
      'Book 3:00 anyway + note to Sara',
      'Keep Sara, skip',
    ])
    expect(card.defaultIndex).toBe(0)
    // Perceived latency (UX audit): "checking" goes out before the card.
    const checkingAt = msgs.findIndex(
      m => m.type === 'checking' && m.text === 'Checking your calendar for Tue...',
    )
    expect(checkingAt).toBeGreaterThanOrEqual(0)
    expect(checkingAt).toBeLessThan(msgs.findIndex(m => m.type === 'card'))

    await line() // Karim: "Tuesday at three works for me." -> mutual, but 3:00 is "book anyway": never automatic
    expect(msgs.filter(m => m.type === 'card')).toHaveLength(1)
    await line() // Karim: "Actually four is better, let's do four." -> one-sided: the card waits
    expect(msgs.filter(m => m.type === 'card')).toHaveLength(1)
    expect(msgs.some(m => m.type === 'auto_resolved')).toBe(false)
    expect(world.events.some(e => e.summary === 'Omar / Karim - follow-up')).toBe(false)

    await line() // Omar: "Four works for me." -> mutual agreement: 4:00 books itself (D48)
    await until(() => msgs.some(m => m.type === 'auto_resolved'))
    expect(msgs.find(m => m.type === 'auto_resolved')).toMatchObject({
      cardId: card.cardId,
      heard: '4:00 PM',
      text: 'Booked Tue 4:00 PM with Omar\nInvite goes out on review',
      undoMs: 6000,
    })
    const auto = world.events.find(e => e.summary === 'Omar / Karim - follow-up')
    expect(auto?.start.toISOString()).toBe(new Date('2026-12-01T16:00:00+04:00').toISOString())
    expect(world.invitesSent).toEqual([]) // sendUpdates none, exactly like the tap path

    // Tap on the toast: undo with zero side effects, and the same card comes back.
    ws.send(JSON.stringify({ type: 'undo_auto', cardId: card.cardId }))
    await until(() => msgs.some(m => m.type === 'auto_undone'))
    expect(msgs.find(m => m.type === 'auto_undone')).toMatchObject({ ok: true, text: 'Undone. Nothing booked.' })
    expect(world.events.some(e => e.summary === 'Omar / Karim - follow-up')).toBe(false)
    expect(world.invitesSent).toEqual([])
    expect(msgs.filter(m => m.type === 'card')).toHaveLength(2)

    // Now a tap books it the usual way.
    ws.send(JSON.stringify({ type: 'action', cardId: card.cardId, optionId: card.options[0]?.id }))
    await until(() => msgs.some(m => m.type === 'card_result'))
    expect(msgs.find(m => m.type === 'card_result')).toMatchObject({
      ok: true,
      text: 'Booked Tue 4:00 PM with Omar\nInvite goes out on review',
    })
    const booked = world.events.filter(e => e.summary === 'Omar / Karim - follow-up')
    expect(booked).toHaveLength(1)
    expect(booked[0]?.start.toISOString()).toBe(new Date('2026-12-01T16:00:00+04:00').toISOString())
    expect(booked[0]?.attendees.map(a => a.email)).toContain('omar@acme.example')
    expect(world.invitesSent).toEqual([]) // no invite before Review save
    await until(() => msgs.some(m => m.type === 'counts' && m.last === 'meeting Tue 4:00 PM'))

    await line() // "I'll send you the deck by Thursday."
    await line() // "Great, and I'll introduce you to Sara from our ops team."
    expect(msgs.filter(m => m.type === 'card')).toHaveLength(2) // the first card, and the same card again after undo
    // Each new promise is acknowledged once on the lens ("Caught: ...").
    await until(() => msgs.some(m => m.type === 'counts' && m.last === 'deck by Thu'))
    await until(() => msgs.some(m => m.type === 'counts' && m.last === 'Omar owes intro to Sara'))
    // A checked date with no card clears the checking line.
    expect(msgs.some(m => m.type === 'checking' && m.text === null)).toBe(true)
    const pipeline = t.ctx.live.get(sessionId)?.pipeline as Pipeline
    expect(pipeline.latencies).toHaveLength(1)
    expect(pipeline.latencies[0]?.totalMs).toBeLessThan(3000)

    ws.send(JSON.stringify({ type: 'end' }))
    await until(() => msgs.some(m => m.type === 'review'))
    const review = msgs.find(m => m.type === 'review') as Extract<LiveServerMsg, { type: 'review' }>
    expect(
      review.items.map(i =>
        i.kind === 'meeting'
          ? `meeting ${i.startLabel} keep=${i.keep} invite=${i.sendInvite}`
          : i.kind === 'promise'
            ? `${i.direction} ${i.object} by ${i.dueLabel} keep=${i.keep}`
            : i.kind === 'receipt'
              ? `receipt to ${i.toEmail} keep=${i.keep}`
              : i.kind,
      ),
    ).toEqual([
      'meeting Tue 4:00 PM keep=true invite=true',
      'user_owes deck by Thu keep=true',
      'counterpart_owes intro to Sara by null keep=true',
      'receipt to omar@acme.example keep=true', // D49: on by default when the email is known
    ])
    ws.close()
  })

  it('Claude unavailable: no card, the session still works', async () => {
    const t2 = await makeTestApp(
      {},
      {},
      {
        demoStt: fakeSttFactory(undefined, 6400),
        llm: {
          kind: 'fake',
          generate: async () => {
            throw new (await import('../src/ai/llm.ts')).LlmUnavailable('down')
          },
        },
      },
    )
    const token = await demoToken(t2)
    const { sessionId } = (
      await t2.app.inject({ method: 'POST', url: '/v1/sessions', headers: auth(token), payload: {} })
    ).json() as { sessionId: string }
    const live = t2.ctx.live.get(sessionId)!
    const sent: LiveServerMsg[] = []
    live.attach({
      readyState: 1,
      send: (s: string) => sent.push(JSON.parse(s) as LiveServerMsg),
      close: () => {},
    } as unknown as WebSocket)
    live.pcm(Buffer.alloc(6400))
    await live.idle()
    expect(sent.some(m => m.type === 'card')).toBe(false)
    const items = await live.end()
    expect(items).toEqual([])
    await t2.close()
  })
})
