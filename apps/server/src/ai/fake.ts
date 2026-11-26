import * as chrono from 'chrono-node'
import type { AskAnswer, CommitmentItem, DraftEmail, JudgeFulfillment, ReportCommitments, ReportScheduling, ReportSchedulingLive, ReportSession } from '@handshake/shared'
import { atDayOffset, toIsoWithOffset, tzOffsetMinutes, zonedParts } from '../lib/time.ts'
import type { LlmCall, LlmClient } from './llm.ts'
import type { AskContext, ConversationContext, DraftContext, JudgeContext, Line } from './prompts.ts'

/**
 * FakeClaude: deterministic rule-based stand-in used in demo mode without ANTHROPIC_API_KEY and in tests (D29).
 * It is NOT an evaluation of Claude: eval numbers from it are labeled "FakeClaude" and never reported as Claude.
 */
export class FakeClaude implements LlmClient {
  readonly kind = 'fake' as const
  readonly calls: string[] = []

  async generate<T, C>(call: LlmCall<T, C>): Promise<T | null> {
    this.calls.push(call.task)
    const out = this.run(call.task, call.context)
    const parsed = call.schema.safeParse(out)
    return parsed.success ? parsed.data : null
  }

  private run(task: string, ctx: unknown): unknown {
    switch (task) {
      case 'scheduling':
        return fakeSchedulingLive(ctx as ConversationContext)
      case 'commitments':
        return { items: fakeCommitments(ctx as ConversationContext) } satisfies ReportCommitments
      case 'session':
        return fakeSession(ctx as ConversationContext)
      case 'judge':
        return fakeJudge(ctx as JudgeContext)
      case 'draft':
        return fakeDraft(ctx as DraftContext)
      case 'ask':
        return fakeAsk(ctx as AskContext)
      default:
        return null
    }
  }
}

const WORD_HOURS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, noon: 12,
}
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

const NEGATIVE = /\b(met|was|were|had|last|yesterday|ago|due|deadline|report|submit|their|his|her)\b/i
const AGREED = /\b(works|work for me|let'?s do|let us do|sounds good|deal|see you|perfect|confirmed|that'?s fine|ok(ay)?,? (then|let'?s))\b/i
const PROPOSED = /\?|\b(can we|could we|how about|what about|shall we|would .{0,20} work|are you free|let'?s meet|let'?s catch up)\b/i

/** Day offset from `now` for a weekday name in `text` ("Tuesday" = next Tuesday after today), or today/tomorrow. */
function dayOffset(text: string, c: ConversationContext): number | null {
  const t = text.toLowerCase()
  if (/\btomorrow\b/.test(t)) return 1
  if (/\btoday\b|\bthis (afternoon|morning|evening)\b/.test(t)) return 0
  const today = zonedParts(c.now, c.tz).weekday
  for (let i = 0; i < 7; i++) {
    const name = WEEKDAYS[i] ?? ''
    if (new RegExp(`\\b(${name}|${name.slice(0, 3)})\\b`).test(t)) {
      const d = (i - today + 7) % 7
      return d === 0 ? 7 : d
    }
  }
  return null
}

/** Hour (24h) from spoken text: "at three", "do four", "3 pm", "10:30", "morning". */
function hourMinute(text: string): { h: number; m: number } | null {
  const t = text.toLowerCase().replace(/(\d)\s*ish\b/g, '$1')
  const num = t.match(/\b(?:at|do|around|say|by|make it|is better|about)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?(?=\b)/)
  const word = t.match(/\b(?:at|do|around|say|make it)\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon)\b|\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?= is better| works| o'?clock| pm| am)/)
  let h: number | null = null
  let m = 0
  let suffix: string | undefined
  if (num && num[1] && Number(num[1]) <= 12 && (num[3] || /\b(at|do|around|by|say)\s*\d/.test(t) || num[2])) {
    h = Number(num[1])
    m = num[2] ? Number(num[2]) : 0
    suffix = num[3]
  } else if (word) {
    h = WORD_HOURS[(word[1] ?? word[2] ?? '') as string] ?? null
  }
  if (h === null) {
    if (/\bmorning\b/.test(t)) return { h: 10, m: 0 }
    if (/\bafternoon\b/.test(t)) return { h: 14, m: 0 }
    return null
  }
  if (suffix?.startsWith('p') && h < 12) h += 12
  else if (suffix?.startsWith('a') && h === 12) h = 0
  else if (!suffix && h >= 1 && h <= 7) h += 12 // business context
  return { h, m }
}

function first(name: string | undefined | null): string {
  return (name ?? '').split(' ')[0] ?? ''
}

// ---- zero-touch agreement (D48): rules standing in for the model, not an evaluation of it ----
const HEDGE = /\b(maybe|perhaps|let me check|not sure|i think|might|possibly|probably|we'?ll see|i'?ll see|could work|i guess)\b/i
const SARCASM = /\b(oh sure|yeah right|because i love|as if|love working late|can'?t wait to)\b/i
const RETRACT = /\b(actually,? (no|wait)|wait,? actually|on second thought|can'?t|cannot|won'?t work|doesn'?t work|scratch that|never ?mind)\b/i
const ACCEPT = /\b(works|work for me|fine|sounds good|deal|perfect|confirmed|yes|yeah|yep|agreed|see you then)\b/i

/** Scheduling plus agreement on the open card: mutual when the last line accepts a time the OTHER speaker put forward. */
export function fakeSchedulingLive(c: ConversationContext): ReportSchedulingLive {
  const base = fakeScheduling(c)
  const one = { ...base, resolves_card_option_id: null, agreement_type: 'none' as const }
  const lines = c.lines
  const last = lines[lines.length - 1]
  if (!last || HEDGE.test(last.text) || SARCASM.test(last.text) || RETRACT.test(last.text)) return one
  const said = hourMinute(last.text)
  const accepts = ACCEPT.test(last.text)
  let agreed: { h: number; m: number } | null = null
  if (accepts) {
    // The proposal it accepts: a recent line by the other speaker naming a time (the same time, if this line names one).
    for (let i = lines.length - 2; i >= Math.max(0, lines.length - 4) && !agreed; i--) {
      const p = lines[i]
      if (!p || p.speaker === last.speaker) continue
      if (HEDGE.test(p.text) || SARCASM.test(p.text)) continue
      const hm = hourMinute(p.text)
      if (hm && (!said || (said.h === hm.h && said.m === hm.m))) agreed = said ?? hm
    }
  }
  // A time on the table from one speaker only: one_sided (it waits for the other person).
  if (!agreed) return { ...one, agreement_type: said && (accepts || base.status !== 'none') ? 'one_sided' : 'none' }
  let day: number | null = null
  for (let i = lines.length - 1; i >= 0 && day === null; i--) day = dayOffset(lines[i]?.text ?? '', c)
  if (day === null) return { ...one, agreement_type: 'one_sided' }
  // No open card: report the agreement type only; the base scheduling answer stays exactly as before.
  if (!c.card) return { ...one, agreement_type: 'mutual' }
  const start = atDayOffset(c.now, day, agreed.h, agreed.m, c.tz)
  const iso = toIsoWithOffset(start, c.tz)
  // Only free-slot options; a time that matches "book anyway" stays null (the prompt forbids picking it).
  const opt = c.card?.options.find(o => (o.kind === 'book_free' || o.kind === 'book') && o.startIso && Date.parse(o.startIso) === start.getTime())
  return {
    ...base,
    has_meeting_intent: true,
    status: 'agreed',
    start_iso: iso,
    confidence: 0.9,
    quote: last.text,
    resolves_card_option_id: opt?.id ?? null,
    agreement_type: 'mutual',
  }
}

export function fakeScheduling(c: ConversationContext, upTo = c.lines.length): ReportScheduling {
  const lines = c.lines.slice(0, upTo)
  const last = lines[lines.length - 1]
  const none: ReportScheduling = {
    has_meeting_intent: false,
    status: 'none',
    start_iso: null,
    duration_min: 30,
    title: `Follow-up with ${first(c.counterpart?.name) || 'contact'}`,
    with_counterpart: true,
    confidence: 0.2,
    quote: last?.text ?? '',
  }
  if (!last) return none
  const text = last.text
  if (NEGATIVE.test(text) && !AGREED.test(text)) return none
  const hm = hourMinute(text)
  let day = dayOffset(text, c)
  if (day === null && hm) {
    for (let i = lines.length - 2; i >= 0 && day === null; i--) day = dayOffset(lines[i]?.text ?? '', c)
  }
  const status = AGREED.test(text) ? 'agreed' : PROPOSED.test(text) ? 'proposed' : 'none'
  if (status === 'none' || day === null || !hm) return { ...none, has_meeting_intent: status !== 'none', status: status === 'none' ? 'none' : status, confidence: 0.4 }
  const start = atDayOffset(c.now, day, hm.h, hm.m, c.tz)
  return { ...none, has_meeting_intent: true, status, start_iso: toIsoWithOffset(start, c.tz), confidence: 0.9, quote: text }
}

/** Labels whose speaker calls the company "our"/"my team" are the counterpart (same cue as the real prompt). */
function counterpartLabels(lines: Line[]): Set<string> {
  const s = new Set<string>()
  for (const l of lines) if (/\b(our|my team|my colleague)\b/i.test(l.text)) s.add(l.speaker)
  for (const l of lines) if (l.roleHint === 'other') s.add(l.speaker)
  return s
}

function dueFrom(text: string, c: ConversationContext): { text: string | null; iso: string | null } {
  const r = chrono.parse(text, { instant: c.now, timezone: tzOffsetMinutes(c.now, c.tz) }, { forwardDate: true })[0]
  if (!r) return { text: null, iso: null }
  const d = r.start.date()
  const days = Math.round((Date.UTC(...ymd(d, c.tz)) - Date.UTC(...ymd(c.now, c.tz))) / 86_400_000)
  return { text: r.text.replace(/^(by|before|on)\s+/i, ''), iso: toIsoWithOffset(atDayOffset(c.now, days, 18, 0, c.tz), c.tz) }
}

function ymd(d: Date, tz: string): [number, number, number] {
  const p = zonedParts(d, tz)
  return [p.year, p.month - 1, p.day]
}

const PROMISE = /\b(?:i'?ll|i will|i'?m going to|let me|i promised(?: to)?|(?:he|she|they)(?:'ll| will)|promised(?: to)?)\s+(send|share|forward|introduce|intro|email|get back to|follow up on|call)\s+(.*?)(?:[.!?]|$)/i
const OBJECT_STOP = /\s+\b(by|before|on|tomorrow|today|next|this|later|tonight|from|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b.*$/i

export function fakeCommitments(c: ConversationContext): CommitmentItem[] {
  const cpLabels = counterpartLabels(c.lines)
  const items: CommitmentItem[] = []
  for (const l of c.lines) {
    for (const sentence of l.text.split(/(?<=[.!?])\s+|,\s+(?=(?:and\s+)?(?:he|she|i)\b)/i)) {
      // Dictated shorthand: "promised the deck Thursday" = I owe sending the deck.
      const short = c.mode === 'dictated' ? sentence.match(/\bpromised\s+(?:him|her|them)?\s*(?:the|a|an|our|my)\s+(.+?)(?:[.!?]|$)/i) : null
      const m = sentence.match(PROMISE) ?? (short ? [short[0], 'send', short[1] ?? ''] : null)
      if (!m) continue
      const verb = (m[1] ?? '').toLowerCase()
      const rest = m[2] ?? ''
      let action = verb
      let object: string
      if (verb === 'introduce' || verb === 'intro') {
        const who = rest.match(/\bto\s+([A-Z][a-z]+)/)?.[1] ?? rest.match(/\b([A-Z][a-z]+)\b/)?.[1]
        if (!who) continue
        action = 'introduce'
        object = `intro to ${who}`
      } else if (verb === 'get back to') {
        object = 'an answer'
      } else {
        object = rest.replace(/^(you|him|her|them|me)\s+/i, '').replace(OBJECT_STOP, '').replace(/^(the|a|an|our|my)\s+/i, '').trim()
        if (!object) continue
      }
      const third = /\b(he|she|they)(?:'ll| will)\b/i.test(sentence)
      const counterpartSays = c.mode === 'live' && cpLabels.has(l.speaker)
      const direction = third || counterpartSays ? 'counterpart_owes' : 'user_owes'
      const due = dueFrom(sentence, c)
      items.push({
        direction,
        action,
        object,
        due_text: due.text,
        due_iso: due.iso,
        confidence: cpLabels.size > 0 || c.mode === 'dictated' ? 0.85 : 0.65,
        quote: sentence.trim(),
        dedupe_key: `${action} ${object}`.toLowerCase(),
      })
    }
  }
  return items.slice(0, 5)
}

function fakeSession(c: ConversationContext): ReportSession {
  let latest: ReportScheduling | null = null
  for (let i = 1; i <= c.lines.length; i++) {
    const r = fakeScheduling(c, i)
    if ((r.status === 'agreed' || r.status === 'proposed') && r.confidence >= 0.75) latest = r
  }
  return { meetings: latest ? [latest] : [], items: fakeCommitments(c) }
}

function fakeJudge(j: JudgeContext): JudgeFulfillment {
  const words = j.promise.object
    .toLowerCase()
    .replace(/^intro to /, '')
    .split(/\s+/)
    .filter(w => w.length > 2 && !['the', 'our', 'your'].includes(w))
  const idx = j.emails.findIndex(e => words.some(w => `${e.subject} ${e.snippet} ${e.attachments.join(' ')}`.toLowerCase().includes(w)))
  return idx >= 0
    ? { fulfilled: true, message_index: idx, confidence: 0.9, reason: `Email "${j.emails[idx]?.subject ?? ''}" matches`.slice(0, 80) }
    : { fulfilled: false, message_index: null, confidence: 0.8, reason: 'No matching email' }
}

function fakeDraft(d: DraftContext): DraftEmail {
  const obj = d.object.replace(/^(the|a|an)\s+/i, '')
  const subject = `The ${obj}, as promised`.slice(0, 50)
  const body = d.fileName
    ? `Hi ${d.counterpartFirstName}, great talking today. Here is the ${obj} I promised: {{FILE_LINK}}\n\nBest,\n${d.userFirstName}`
    : `Hi ${d.counterpartFirstName}, great talking today. Following up on the ${obj} as promised.\n\nBest,\n${d.userFirstName}`
  return { subject, body }
}

function fakeAsk(a: AskContext): AskAnswer {
  const q = a.question.toLowerCase()
  const hits = a.records.filter(r => q.includes(r.who.toLowerCase().split(' ')[0] ?? '') || (/owe me|owes me/.test(q) && r.direction === 'counterpart_owes'))
  if (hits.length === 0) return { lines: ['No record of that.'], source_label: 'none' }
  const lines = hits.slice(0, 3).map(r => `${r.direction === 'user_owes' ? 'You owe' : `${r.who} owes`}: ${r.what}${r.due ? ` (${r.due})` : ''}`)
  return { lines, source_label: hits[0]?.source ?? 'ledger' }
}
