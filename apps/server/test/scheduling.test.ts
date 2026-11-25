import { describe, expect, it } from 'vitest'
import type { CommitmentItem } from '@handshake/shared'
import { fakeCommitments, fakeScheduling } from '../src/ai/fake.ts'
import type { ConversationContext } from '../src/ai/prompts.ts'
import type { CalEvent } from '../src/google/types.ts'
import { mergeCommitment, quoteInTranscript } from '../src/live/pipeline.ts'
import { buildConflictCard, buildSlotOkCard, busyLine, prefilter } from '../src/live/scheduling.ts'
import { zonedTime } from '../src/lib/time.ts'
import { T0 } from './helpers.ts'

const TZ = 'Asia/Dubai'
const ctx = (texts: [string, string][], mode: 'live' | 'dictated' = 'live'): ConversationContext => ({
  now: T0,
  tz: TZ,
  userName: 'Karim Hassan',
  counterpart: { name: 'Omar Said', email: 'omar@acme.example', company: 'Acme' },
  lines: texts.map(([speaker, text]) => ({ speaker, text })),
  mode,
})

const sara: CalEvent = {
  id: 'ev', summary: 'Acme sync with Sara', start: zonedTime(2026, 12, 1, 14, 30, TZ), end: zonedTime(2026, 12, 1, 15, 30, TZ), allDay: false, transparent: false,
  attendees: [{ email: 'sara@acme.example', name: 'Sara Ali', self: false, resource: false, responseStatus: 'accepted' }],
}

describe('chrono pre-filter', () => {
  it('triggers on weekdays, spoken times and keywords; prefetches the day', () => {
    const r = prefilter('Can we follow up next week, Tuesday at three?', T0, TZ)
    expect(r.trigger).toBe(true)
    expect(r.day?.toISOString()).toBe(zonedTime(2026, 12, 1, 0, 0, TZ).toISOString())
    expect(prefilter("Actually four is better, let's do four.", T0, TZ).trigger).toBe(true)
    expect(prefilter('Great to see you, how is the family?', T0, TZ).trigger).toBe(false)
  })
})

describe('time resolution (critical test 4, FakeClaude rules mirror the prompt)', () => {
  it('"Tuesday at three" on a Wednesday is next Tuesday 15:00 in user tz', () => {
    expect(fakeScheduling(ctx([['S1', 'Tuesday at three works for me.']])).start_iso).toBe('2026-12-01T15:00:00+04:00')
  })
  it('"tomorrow morning" defaults to 10:00', () => {
    expect(fakeScheduling(ctx([['S0', 'Can we meet tomorrow morning?']])).start_iso).toBe('2026-11-26T10:00:00+04:00')
  })
  it('a bare "four" takes the day from context; past events are not meetings', () => {
    const c = ctx([['S0', 'Can we follow up next week, Tuesday at three?'], ['S1', "Actually four is better, let's do four."]])
    expect(fakeScheduling(c)).toMatchObject({ status: 'agreed', start_iso: '2026-12-01T16:00:00+04:00' })
    expect(fakeScheduling(ctx([['S0', 'We met Tuesday at 3 last week.']])).status).toBe('none')
  })
})

describe('conflict card (D14, critical test 7)', () => {
  const slot = zonedTime(2026, 12, 1, 15, 0, TZ)
  it('free alternatives first, cursor on the first one, never on Book anyway', () => {
    const card = buildConflictCard({ slot, conflict: sara, alternatives: [zonedTime(2026, 12, 1, 16, 0, TZ), zonedTime(2026, 12, 1, 17, 0, TZ)], tz: TZ })
    expect(card.slotLabel).toBe('Tue 3:00 PM')
    expect(card.busyLine).toBe('Busy: Sara - Acme sync 2:30-3:30')
    expect(card.options.map(o => o.label)).toEqual(['Free: 4:00 PM', 'Free: 5:00 PM', 'Book 3:00 anyway + note to Sara', 'Keep Sara, skip'])
    expect(card.defaultIndex).toBe(0)
    expect(card.timeoutMs).toBe(20_000)
  })
  it('without free slots the cursor starts on Keep', () => {
    const card = buildConflictCard({ slot, conflict: sara, alternatives: [], tz: TZ })
    expect(card.options[card.defaultIndex]?.kind).toBe('keep')
  })
  it('slot ok card and busy line without attendees', () => {
    expect(buildSlotOkCard({ slot, counterpartFirst: 'Omar', tz: TZ }).options.map(o => o.label)).toEqual(['Book Omar Tue 3:00 PM', 'Skip'])
    expect(busyLine({ ...sara, attendees: [], summary: 'Board prep' }, TZ)).toBe('Busy: Board prep 2:30-3:30')
  })
})

describe('quote integrity (critical test 5) and merge', () => {
  it('drops quotes that are not exact substrings of the transcript', () => {
    const t = [{ text: "I'll send you the deck by Thursday." }, { text: 'Great.' }]
    expect(quoteInTranscript('send you the deck', t)).toBe(true)
    expect(quoteInTranscript('send you the pricing', t)).toBe(false)
    expect(quoteInTranscript('', t)).toBe(false)
  })
  it('merges by dedupe_key + direction keeping max confidence and the latest due', () => {
    const m = new Map<string, CommitmentItem>()
    const base: CommitmentItem = { direction: 'user_owes', action: 'send', object: 'deck', due_text: 'Thursday', due_iso: '2026-11-26T18:00:00+04:00', confidence: 0.6, quote: 'q', dedupe_key: 'send deck' }
    mergeCommitment(m, base)
    mergeCommitment(m, { ...base, confidence: 0.9, due_iso: '2026-11-27T18:00:00+04:00', due_text: 'Friday', dedupe_key: 'Send Deck ' })
    mergeCommitment(m, { ...base, direction: 'counterpart_owes' })
    expect(m.size).toBe(2)
    expect(m.get('user_owes|send deck')).toMatchObject({ confidence: 0.9, due_text: 'Friday' })
  })
  it('FakeClaude commitments on the scripted dialogue: deck is user_owes by Thu, intro is counterpart_owes', () => {
    const items = fakeCommitments(ctx([['S1', "I'll send you the deck by Thursday."], ['S0', "Great, and I'll introduce you to Sara from our ops team."]]))
    expect(items.map(i => [i.direction, i.object, i.due_iso])).toEqual([
      ['user_owes', 'deck', '2026-11-26T18:00:00+04:00'],
      ['counterpart_owes', 'intro to Sara', null],
    ])
  })
})
