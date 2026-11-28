import type { CommitmentItem } from '@handshake/shared'
import { counterpartLabels, fakeCommitments } from '../ai/fake.ts'
import type { ConversationContext, Line } from '../ai/prompts.ts'

// D55: the free model's commitment extraction, checked against the transcript (two keys, like D50/D54). Measured on
// the live run: it swapped who owes what ("Omar owes: deck" for the user's own "I'll send you the deck"), turned
// "follow up next week" into a promise, and wrote objects like "Sara from ops team". A model item is kept only when
// the line it quotes sounds like a promise; who owes it comes from that line's speaker and pronoun when the speakers
// can be told apart; and when the rules read the same line, their action/object/due are used.

const CUE =
  /\b(i'?ll|i will|i'?m going to|we'?ll|we will|(he|she|they)('ll| will)|you'?ll|you will|will you|let me|promis\w*|get back|send|share|intro\w*|forward|owe)\b/i
const FIRST = /\b(i'?ll|i will|i'?m going to|let me|i promise|i can|yes,? i will|we'?ll|we will)\b/i
const SECOND = /\b(you'?ll|you will|will you|can you)\b/i
const THIRD = /\b(he|she|they)('ll| will)\b/i

const norm = (s: string) => s.toLowerCase().replace(/\[s\d+\]/g, ' ').replace(/[^a-z0-9']+/g, ' ').trim()

/** The user's speaker label, when it can be told: the other one of two speakers, one of whom is the counterpart. */
function userLabel(lines: Line[]): string | null {
  const self = lines.find(l => l.roleHint === 'self')?.speaker
  if (self) return self
  const labels = [...new Set(lines.map(l => l.speaker))]
  const cp = counterpartLabels(lines)
  if (labels.length === 2 && cp.size === 1) return labels.find(l => !cp.has(l)) ?? null
  return null
}

export function reconcileCommitment(item: CommitmentItem, ctx: ConversationContext): CommitmentItem | null {
  const q = norm(item.quote)
  if (!q) return null
  const line = [...ctx.lines].reverse().find(l => norm(l.text).includes(q) || q.includes(norm(l.text)))
  if (!line || !CUE.test(line.text)) return null // not said as a promise (e.g. "Can we follow up next week?")
  let direction = item.direction
  const user = userLabel(ctx.lines)
  // Pronouns from the quoted words first (a line can hold two promises), then the whole line.
  const said = FIRST.test(item.quote) || SECOND.test(item.quote) || THIRD.test(item.quote) ? item.quote : line.text
  if (user) {
    const speakerIsUser = line.speaker === user
    if (FIRST.test(said)) direction = speakerIsUser ? 'user_owes' : 'counterpart_owes'
    else if (SECOND.test(said) || THIRD.test(said)) direction = speakerIsUser ? 'counterpart_owes' : 'user_owes'
  }
  // The rules' reading of the same words gives canonical ones ("intro to Sara", "deck", due Thursday).
  const rq = (r: CommitmentItem) => norm(r.quote)
  const ruled = fakeCommitments(ctx).find(r => rq(r) && norm(line.text).includes(rq(r)) && (q.includes(rq(r)) || rq(r).includes(q)))
  if (!ruled) return { ...item, direction }
  return {
    ...item,
    direction,
    action: ruled.action,
    object: ruled.object,
    dedupe_key: ruled.dedupe_key,
    due_text: ruled.due_text ?? item.due_text,
    due_iso: ruled.due_iso ?? item.due_iso,
  }
}
