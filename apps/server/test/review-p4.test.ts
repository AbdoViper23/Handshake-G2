import Anthropic from '@anthropic-ai/sdk'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { ReportScheduling, type ConflictCard, type LiveServerMsg, type ReportScheduling as RS, type ReportSession } from '@handshake/shared'
import type { WebSocket } from 'ws'
import { ClaudeClient } from '../src/ai/claude.ts'
import type { LlmCall, LlmClient } from '../src/ai/llm.ts'
import type { User } from '../src/db/schema.ts'
import { DemoWorld } from '../src/demo/world.ts'
import { Pipeline } from '../src/live/pipeline.ts'
import { LiveSession } from '../src/live/session.ts'
import { parseIsoInTz, zonedTime } from '../src/lib/time.ts'
import { T0 } from './helpers.ts'

const TZ = 'Asia/Dubai'
const user = { id: 'u1', name: 'Karim Hassan', tz: TZ, demo: true } as User
const omar = { id: 'p1', userId: 'u1', displayName: 'Omar Said', email: 'omar@acme.example', company: 'Acme', source: 'calendar' as const, lastSeenAt: null }

function scripted(sched: Partial<RS> | null, session?: ReportSession): LlmClient {
  return {
    kind: 'fake',
    generate: async <T, C>(call: LlmCall<T, C>) => {
      if (call.task === 'scheduling' && sched) {
        const out = { has_meeting_intent: true, status: 'agreed', start_iso: null, duration_min: 30, title: 'x', with_counterpart: true, confidence: 0.9, quote: 'Tuesday at three', resolves_card_option_id: null, agreement_type: 'none', ...sched }
        const p = call.schema.safeParse(out)
        return p.success ? p.data : null
      }
      if (call.task === 'session' && session) return session as T
      if (call.task === 'commitments') return { items: [] } as T
      return null
    },
  }
}

function setup(llm: LlmClient) {
  const world = new DemoWorld(T0, () => T0)
  const pipeline = new Pipeline({ user, llm, google: world, now: () => T0, log: { info: () => {}, warn: () => {} }, commitDebounceMs: 1 })
  const s = new LiveSession('s1', user, omar, null, pipeline, { info: () => {}, warn: () => {} }, async () => {}, T0)
  const sent: LiveServerMsg[] = []
  s.attach({ readyState: 1, send: (m: string) => sent.push(JSON.parse(m) as LiveServerMsg), close: () => {} } as unknown as WebSocket)
  const say = async (text: string, speaker = 'S1') => {
    const u = { text, speaker }
    s.utterances.push(u)
    await pipeline.onUtterance(s, u)
  }
  return { world, pipeline, s, sent, say, cards: () => sent.filter((m): m is Extract<LiveServerMsg, { type: 'card' }> => m.type === 'card') }
}

describe('P4 review: odd model values', () => {
  it('an ISO time without offset is read in the user tz, not the server tz', () => {
    expect(parseIsoInTz('2026-12-01T15:00:00', TZ)?.toISOString()).toBe(zonedTime(2026, 12, 1, 15, 0, TZ).toISOString())
    expect(parseIsoInTz('2026-12-01T15:00:00Z', TZ)?.toISOString()).toBe('2026-12-01T15:00:00.000Z')
    expect(parseIsoInTz('next tuesday', TZ)).toBeNull()
  })
  it('out-of-range confidence or duration fails validation (no card)', () => {
    const base = { has_meeting_intent: true, status: 'agreed', start_iso: null, duration_min: 30, title: 't', with_counterpart: true, confidence: 0.9, quote: 'q' }
    expect(ReportScheduling.safeParse({ ...base, confidence: 60 }).success).toBe(false)
    expect(ReportScheduling.safeParse({ ...base, duration_min: -5 }).success).toBe(false)
    expect(ReportScheduling.safeParse({ ...base, duration_min: 1440 }).success).toBe(false)
  })
  it('past or non-ISO start times never make a card', async () => {
    // No day spoken: the model's past start stays a "no" (D54).
    const a = setup(scripted({ start_iso: '2026-11-20T15:00:00+04:00', quote: 'three works for me' }))
    await a.say('Three works for me.')
    const b = setup(scripted({ start_iso: 'Tuesday 3pm' }))
    await b.say('Tuesday at three works for me.')
    expect(a.cards().length + b.cards().length).toBe(0)
  })
  it('D54: a past or wrong date from the model with a spoken day uses the spoken day and time', async () => {
    const c = setup(scripted({ start_iso: '2026-11-20T03:00:00+04:00' }))
    await c.say('Tuesday at three works for me.')
    expect((c.cards()[0]?.card as ConflictCard | undefined)?.slotLabel).toBe('Tue 3:00 PM')
  })
})

describe('P4 review: cards and actions', () => {
  it('duplicate or late actions on one card create exactly one event', async () => {
    const t = setup(scripted({ start_iso: '2026-12-01T15:00:00' })) // no offset: Dubai 15:00
    await t.say('Tuesday at three works for me.')
    const card = t.cards()[0]!.card as ConflictCard
    expect(card.type).toBe('conflict')
    const opt = card.options[0]!.id
    const [r1, r2] = await Promise.all([t.pipeline.onAction(t.s, card.cardId, opt), t.pipeline.onAction(t.s, card.cardId, opt)])
    expect([r1.ok, r2.ok].sort()).toEqual([false, true])
    expect(t.world.events.filter(e => e.summary === 'Omar / Karim - follow-up')).toHaveLength(1)
  })
  it('a free agreed slot shows S4; a free proposed slot stays silent and goes to Review', async () => {
    const agreed = setup(scripted({ start_iso: '2026-12-01T11:00:00+04:00', status: 'agreed', quote: 'Tuesday at eleven' }))
    await agreed.say('Tuesday at eleven works.')
    expect(agreed.cards()[0]?.card.type).toBe('slot_ok')
    const proposed = setup(scripted({ start_iso: '2026-12-01T11:00:00+04:00', status: 'proposed', quote: 'Tuesday at eleven' }))
    await proposed.say('How about Tuesday at eleven?')
    expect(proposed.cards()).toHaveLength(0)
    const items = await proposed.s.end()
    expect(items.map(i => (i.kind === 'meeting' ? `${i.startLabel} keep=${i.keep} booked=${i.calendarEventId !== null}` : i.kind))).toEqual(['Tue 11:00 AM keep=true booked=false', 'receipt']) // D49 receipt row (Omar's email is known)
  })
  it('actions after End are refused', async () => {
    const t = setup(scripted({ start_iso: '2026-12-01T15:00:00+04:00' }))
    await t.say('Tuesday at three works for me.')
    const card = t.cards()[0]!.card as ConflictCard
    await t.s.end()
    expect((await t.pipeline.onAction(t.s, card.cardId, card.options[0]!.id)).ok).toBe(false)
  })
})

describe('P4 review: final extraction', () => {
  it('a superseded 3:00 proposal is dropped when 4:00 was booked that day (no second invite)', async () => {
    const m = (iso: string, status: 'proposed' | 'agreed', quote: string): RS => ({ has_meeting_intent: true, status, start_iso: iso, duration_min: 30, title: 't', with_counterpart: true, confidence: 0.9, quote })
    const session: ReportSession = { meetings: [m('2026-12-01T15:00:00+04:00', 'proposed', 'Tuesday at three'), m('2026-12-01T16:00:00+04:00', 'agreed', "let's do four")], items: [] }
    const t = setup(scripted({ start_iso: '2026-12-01T15:00:00+04:00' }, session))
    await t.say('Can we follow up Tuesday at three?', 'S0')
    const card = t.cards()[0]!.card as ConflictCard
    await t.say("Actually four is better, let's do four.")
    await t.pipeline.onAction(t.s, card.cardId, card.options[0]!.id) // Free: 4:00 PM
    const items = await t.s.end()
    expect(items.filter(i => i.kind === 'meeting').map(i => (i.kind === 'meeting' ? i.startLabel : ''))).toEqual(['Tue 4:00 PM'])
  })
})

describe('P4 review: Claude error classification', () => {
  it('a programming error is rethrown, not turned into "no result"', async () => {
    const client = { messages: { parse: async () => { throw new TypeError('boom') } } } as unknown as Anthropic
    const c = new ClaudeClient('k', { fast: 'f', smart: 's' }, { info: () => {}, warn: () => {} }, client)
    await expect(c.generate({ task: 'ask', tier: 'fast', system: '', user: '', schema: z.object({}), context: null, maxTokens: 10, timeoutMs: 6000 })).rejects.toBeInstanceOf(TypeError)
  })
  it('the fast tier disables SDK retries', async () => {
    const seen: unknown[] = []
    const client = { messages: { parse: async (_r: unknown, o: unknown) => (seen.push(o), { stop_reason: 'end_turn', parsed_output: {} }) } } as unknown as Anthropic
    await new ClaudeClient('k', { fast: 'f', smart: 's' }, { info: () => {}, warn: () => {} }, client).generate({ task: 'ask', tier: 'fast', system: '', user: '', schema: z.object({}), context: null, maxTokens: 10, timeoutMs: 6000 })
    expect(seen[0]).toMatchObject({ maxRetries: 0 })
  })
})
