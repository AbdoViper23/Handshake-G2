import { describe, expect, it } from 'vitest'
import type { ConflictCard, LiveServerMsg, ReportSchedulingLive } from '@handshake/shared'
import type { WebSocket } from 'ws'
import { FakeClaude, fakeSchedulingLive } from '../src/ai/fake.ts'
import type { LlmCall, LlmClient } from '../src/ai/llm.ts'
import type { ConversationContext } from '../src/ai/prompts.ts'
import { loadConfig } from '../src/config.ts'
import type { User } from '../src/db/schema.ts'
import { DemoWorld } from '../src/demo/world.ts'
import { agreedOption, AUTO_UNDO_MS, Pipeline } from '../src/live/pipeline.ts'
import { LiveSession } from '../src/live/session.ts'
import { T0 } from './helpers.ts'

// D48: zero-touch agreement. A mutual agreement on a free time settles the open card with no gesture.

const TZ = 'Asia/Dubai'
const user = { id: 'u1', name: 'Karim Hassan', tz: TZ, demo: true } as User
const omar = { id: 'p1', userId: 'u1', displayName: 'Omar Said', email: 'omar@acme.example', company: 'Acme', source: 'calendar' as const, lastSeenAt: null }
const PROPOSAL = { speaker: 'S0', text: 'Can we follow up next week, Tuesday at three?' }

/** FakeClaude for the first card, then `next` for every later scheduling call (null: FakeClaude throughout). */
function llmWith(next: ((c: ConversationContext) => Partial<ReportSchedulingLive>) | null): LlmClient {
  const fake = new FakeClaude()
  let n = 0
  return {
    kind: 'fake',
    generate: async <T, C>(call: LlmCall<T, C>) => {
      if (call.task === 'scheduling' && next && n++ > 0) {
        const base = fakeSchedulingLive(call.context as ConversationContext)
        const p = call.schema.safeParse({ ...base, ...next(call.context as ConversationContext) })
        return p.success ? p.data : null
      }
      return fake.generate(call)
    },
  }
}

async function setup(llm: LlmClient, zeroTouch = true) {
  const world = new DemoWorld(T0, () => T0)
  const log = { info: () => {}, warn: () => {} }
  const pipeline = new Pipeline({ user, llm, google: world, now: () => T0, log, commitDebounceMs: 1, zeroTouch })
  const s = new LiveSession('s1', user, omar, null, pipeline, log, async () => {}, T0)
  const sent: LiveServerMsg[] = []
  s.attach({ readyState: 1, send: (m: string) => sent.push(JSON.parse(m) as LiveServerMsg), close: () => {} } as unknown as WebSocket)
  const say = async (text: string, speaker = 'S1') => {
    const u = { text, speaker }
    s.utterances.push(u)
    await pipeline.onUtterance(s, u)
  }
  await say(PROPOSAL.text, PROPOSAL.speaker)
  const card = (sent.find(m => m.type === 'card') as Extract<LiveServerMsg, { type: 'card' }>).card as ConflictCard
  const ours = () => world.events.filter(e => e.summary === 'Omar / Karim - follow-up')
  const auto = () => sent.filter(m => m.type === 'auto_resolved')
  return { world, pipeline, s, sent, say, card, ours, auto }
}

describe('zero-touch agreement (D48)', () => {
  it('mutual agreement on an offered free slot books it with no gesture, sendUpdates none, no invite', async () => {
    const t = await setup(new FakeClaude())
    await t.say("Actually four is better, let's do four.")
    expect(t.auto()).toHaveLength(0) // one-sided: waits
    await t.say('Four works for me.', 'S0')
    expect(t.auto()).toEqual([{ type: 'auto_resolved', cardId: t.card.cardId, heard: '4:00 PM', text: 'Booked Tue 4:00 PM with Omar\nInvite goes out on review', undoMs: AUTO_UNDO_MS }])
    expect(t.ours().map(e => e.start.toISOString())).toEqual([new Date('2026-12-01T16:00:00+04:00').toISOString()])
    expect(t.world.invitesSent).toEqual([])
    expect(t.pipeline.meetings.map(m => Boolean(m.calendarEventId))).toEqual([true])
    // A tap that races the agreement finds no card: never two bookings.
    expect(await t.pipeline.onAction(t.s, t.card.cardId, t.card.options[0]!.id)).toEqual({ ok: false, text: 'Card expired. Nothing booked.' })
    expect(t.ours()).toHaveLength(1)
  })

  it('undo deletes the event and the meeting, re-sends the card, and that card never books itself again', async () => {
    const t = await setup(new FakeClaude())
    await t.say("Actually four is better, let's do four.")
    await t.say('Four works for me.', 'S0')
    expect(await t.pipeline.onUndoAuto(t.s, t.card.cardId)).toEqual({ ok: true, text: 'Undone. Nothing booked.' })
    expect(t.ours()).toEqual([])
    expect(t.pipeline.meetings).toEqual([])
    expect(t.world.invitesSent).toEqual([])
    expect(t.sent.filter(m => m.type === 'card')).toHaveLength(2)
    expect(await t.pipeline.onUndoAuto(t.s, t.card.cardId)).toEqual({ ok: false, text: 'Nothing to undo.' })
    await t.say('Yes, four works.', 'S0')
    expect(t.auto()).toHaveLength(1) // no second automatic booking after an undo
    expect(t.ours()).toEqual([])
  })

  it('undo after the window keeps the booking (it can still be dropped on Review)', async () => {
    const t = await setup(new FakeClaude())
    await t.say("Actually four is better, let's do four.")
    await t.say('Four works for me.', 'S0')
    const real = Date.now
    Date.now = () => real() + AUTO_UNDO_MS + 11_000
    try {
      expect(await t.pipeline.onUndoAuto(t.s, t.card.cardId)).toEqual({ ok: false, text: 'Too late to undo. Drop it on Review.' })
    } finally {
      Date.now = real
    }
    expect(t.ours()).toHaveLength(1)
  })

  it('never auto-resolves "Book anyway", keep or skip, even when the model picks them', async () => {
    for (const kind of ['book_anyway', 'keep'] as const) {
      const t = await setup(llmWith(c => ({ agreement_type: 'mutual', confidence: 0.95, resolves_card_option_id: c.card?.options.find(o => o.kind === kind)?.id ?? null })))
      await t.say('Three works for me.', 'S0')
      expect(t.auto()).toHaveLength(0)
      expect(t.ours()).toEqual([])
    }
    // "Tuesday at three works for me" is mutual on the busy 3:00 itself: also only by tap.
    const t = await setup(new FakeClaude())
    await t.say('Tuesday at three works for me.')
    expect(t.auto()).toHaveLength(0)
    expect(t.ours()).toEqual([])
  })

  it('one-sided, low confidence or hesitation never auto-resolve', async () => {
    const cases: Partial<ReportSchedulingLive>[] = [
      { agreement_type: 'one_sided', confidence: 0.95 },
      { agreement_type: 'mutual', confidence: 0.79 },
      { agreement_type: 'none', confidence: 0.95 },
    ]
    for (const over of cases) {
      const t = await setup(llmWith(c => ({ resolves_card_option_id: c.card?.options[0]?.id ?? null, ...over })))
      await t.say('Four works for me.', 'S0')
      expect(t.auto(), JSON.stringify(over)).toHaveLength(0)
    }
    const t = await setup(new FakeClaude())
    await t.say('How about four?', 'S1')
    await t.say('Maybe four, let me check.', 'S0')
    expect(t.auto()).toHaveLength(0)
  })

  it('a new agreed time books only when the calendar is free there', async () => {
    const free = await setup(llmWith(() => ({ agreement_type: 'mutual', confidence: 0.9, resolves_card_option_id: null, start_iso: '2026-12-01T18:00:00+04:00', quote: 'Six works' })))
    await free.say('How about six instead?', 'S1')
    await free.say('Six works for me.', 'S0')
    expect(free.auto().map(m => (m as { heard: string }).heard)).toEqual(['6:00 PM'])
    expect(free.ours().map(e => e.start.toISOString())).toEqual([new Date('2026-12-01T18:00:00+04:00').toISOString()])
    const busy = await setup(llmWith(() => ({ agreement_type: 'mutual', confidence: 0.9, resolves_card_option_id: null, start_iso: '2026-12-01T14:00:00+04:00', quote: 'Two works' })))
    await busy.say('How about two instead?', 'S1')
    await busy.say('Two works for me.', 'S0')
    expect(busy.auto()).toHaveLength(0) // 14:00 is "Prep: Acme sync"
    expect(busy.ours()).toEqual([])
  })

  it('ZERO_TOUCH=off on the server, or off from the device menu: the card waits for a tap', async () => {
    const off = await setup(new FakeClaude(), false)
    await off.say("Actually four is better, let's do four.")
    await off.say('Four works for me.', 'S0')
    expect(off.auto()).toHaveLength(0)
    expect(off.ours()).toEqual([])
    const device = await setup(new FakeClaude())
    device.s.zeroTouch = false
    await device.say("Actually four is better, let's do four.")
    await device.say('Four works for me.', 'S0')
    expect(device.auto()).toHaveLength(0)
    expect(loadConfig({}).zeroTouch).toBe(true)
    expect(loadConfig({ ZERO_TOUCH: 'off' }).zeroTouch).toBe(false)
    expect(() => loadConfig({ ZERO_TOUCH: 'maybe' })).toThrow(/ZERO_TOUCH/)
  })

  it('two keys (D50): the model says mutual AND both speakers named that time; time and day come from the transcript', async () => {
    const { agreedTimeOnLines, timesSaid } = await import('../src/live/agreement-guard.ts')
    expect(timesSaid('Three is taken, how about four?')).toEqual([15 * 60, 16 * 60])
    expect(timesSaid('Tuesday at 4:30 pm, or 10 am')).toEqual([16 * 60 + 30, 10 * 60])
    expect(timesSaid('in 5 minutes, on the 3rd')).toEqual([])
    const L = (...l: [string, string][]) => l.map(([speaker, text]) => ({ speaker, text }))
    expect(agreedTimeOnLines(L(['S0', 'Three is taken, how about four?'], ['S1', 'Four works for me.']))).toBe(16 * 60)
    expect(agreedTimeOnLines(L(['S1', 'How about four?'], ['S1', 'Yes, four works.']))).toBeNull() // same speaker
    expect(agreedTimeOnLines(L(['S0', "Let's do four."]))).toBeNull() // one-sided
    expect(agreedTimeOnLines(L(['S1', 'Four?'], ['S0', 'Maybe four, let me check.']))).toBeNull() // hedge
    expect(agreedTimeOnLines(L(['S1', 'Four?'], ['S0', 'Oh sure, four, because I love working late.']))).toBeNull() // sarcasm
    expect(agreedTimeOnLines(L(['S1', 'Four?'], ['S0', 'Four works.'], ['S0', "Wait, actually I can't do four."]))).toBeNull() // changed mind
    expect(agreedTimeOnLines(L(['S1', 'How about four?'], ['S0', 'Five works.']))).toBeNull() // different time
    // A free model's wrong day and am/pm do not matter: the transcript's time on the card's day is booked.
    const opts = [{ id: 'o1', kind: 'book_free' as const, label: 'Free: 4:00 PM', startAt: '2026-12-01T16:00:00+04:00' }]
    const wrongDay = { has_meeting_intent: true, status: 'agreed' as const, start_iso: '2026-12-02T04:00:00+04:00', duration_min: 30, title: 't', with_counterpart: true, confidence: 0.95, quote: 'Four works', resolves_card_option_id: null, agreement_type: 'mutual' as const }
    const lines = L(['S1', 'How about four on Tuesday?'], ['S0', 'Four works.'])
    expect(agreedOption(wrongDay, opts, new Date('2026-12-01T15:00:00+04:00'), TZ, T0, lines)).toMatchObject({ kind: 'option', opt: { id: 'o1' } })
    // Another day named: wait for a tap.
    expect(agreedOption(wrongDay, opts, new Date('2026-12-01T15:00:00+04:00'), TZ, T0, L(['S1', 'How about four on Wednesday?'], ['S0', 'Four works.']))).toBeNull()
  })

  it('agreedOption: the shared decision rule', () => {
    const opts = [
      { id: 'o1', kind: 'book_free' as const, label: 'Free: 4:00 PM', startAt: '2026-12-01T16:00:00+04:00' },
      { id: 'o3', kind: 'book_anyway' as const, label: 'Book 3:00 anyway', startAt: '2026-12-01T15:00:00+04:00' },
    ]
    const slot = new Date('2026-12-01T15:00:00+04:00')
    const r = (o: Partial<ReportSchedulingLive>): ReportSchedulingLive => ({
      has_meeting_intent: true, status: 'agreed', start_iso: null, duration_min: 30, title: 't', with_counterpart: true, confidence: 0.9, quote: 'q', resolves_card_option_id: null, agreement_type: 'mutual', ...o,
    })
    expect(agreedOption(r({ resolves_card_option_id: 'o1' }), opts, slot, TZ, T0)).toMatchObject({ kind: 'option', opt: { id: 'o1' } })
    expect(agreedOption(r({ start_iso: '2026-12-01T16:00:00+04:00' }), opts, slot, TZ, T0)).toMatchObject({ kind: 'option', opt: { id: 'o1' } })
    expect(agreedOption(r({ resolves_card_option_id: 'o3' }), opts, slot, TZ, T0)).toBeNull()
    expect(agreedOption(r({ start_iso: '2026-12-01T15:00:00+04:00' }), opts, slot, TZ, T0)).toBeNull()
    expect(agreedOption(r({ start_iso: '2026-12-01T18:00:00+04:00' }), opts, slot, TZ, T0)).toMatchObject({ kind: 'new' })
    expect(agreedOption(r({ resolves_card_option_id: 'o1', confidence: 0.79 }), opts, slot, TZ, T0)).toBeNull()
    expect(agreedOption(r({ resolves_card_option_id: 'o1', agreement_type: 'one_sided' }), opts, slot, TZ, T0)).toBeNull()
  })
})
