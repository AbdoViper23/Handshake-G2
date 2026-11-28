import { describe, expect, it } from 'vitest'
import type { CommitmentItem } from '@handshake/shared'
import type { ConversationContext } from '../src/ai/prompts.ts'
import { reconcileCommitment } from '../src/live/commitment-guard.ts'

// D55: what the free model got wrong in the live run, corrected by the transcript.
const ctx: ConversationContext = {
  now: new Date('2026-11-25T15:52:00+04:00'),
  tz: 'Asia/Dubai',
  userName: 'Karim Hassan',
  counterpart: { name: 'Omar Said', email: 'omar@acme.example', company: 'Acme' },
  mode: 'live',
  lines: [
    { speaker: 'S0', text: 'Can we follow up next week, Tuesday at three?' },
    { speaker: 'S1', text: "I'll send you the deck by Thursday." },
    { speaker: 'S0', text: "Great, and I'll introduce you to Sara from our ops team." },
  ],
}
const item = (o: Partial<CommitmentItem>): CommitmentItem => ({ direction: 'user_owes', action: 'x', object: 'x', due_text: null, due_iso: null, confidence: 0.9, quote: '', dedupe_key: 'x', ...o })

describe('commitment check (D55)', () => {
  it('who owes what comes from the speaker and the pronoun, not the model', () => {
    const deck = reconcileCommitment(item({ direction: 'counterpart_owes', object: 'deck', quote: "I'll send you the deck by Thursday" }), ctx)
    expect(deck).toMatchObject({ direction: 'user_owes', action: 'send', object: 'deck' })
    expect(deck?.due_iso?.slice(0, 10)).toBe('2026-11-26')
    const intro = reconcileCommitment(item({ direction: 'user_owes', object: 'Sara from ops team', quote: "I'll introduce you to Sara" }), ctx)
    expect(intro).toMatchObject({ direction: 'counterpart_owes', action: 'introduce', object: 'intro to Sara' })
  })
  it('a line that is not a promise is dropped ("follow up next week" is a meeting)', () => {
    expect(reconcileCommitment(item({ object: 'meeting', quote: 'Can we follow up next week' }), ctx)).toBeNull()
    expect(reconcileCommitment(item({ quote: 'not in the transcript' }), ctx)).toBeNull()
  })
  it('without a way to tell the speakers apart, the model direction stays', () => {
    const solo = { ...ctx, lines: [{ speaker: 'S0', text: "I'll send you the deck by Thursday." }] }
    expect(reconcileCommitment(item({ direction: 'counterpart_owes', quote: "I'll send you the deck" }), solo)?.direction).toBe('counterpart_owes')
  })
})
