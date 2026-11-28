import { randomUUID } from 'node:crypto'
import {
  ReportCommitments,
  ReportSchedulingLive,
  type Card,
  type CardOption,
  type CommitmentItem,
  type ReviewItem,
  type ReportSchedulingLive as ReportSchedulingLiveT,
} from '@handshake/shared'
import { conflictsFor, freeSlots, primaryOtherAttendee } from '../calendar/rules.ts'
import type { PersonRow, User } from '../db/schema.ts'
import type { CalEvent, GoogleWorkspace } from '../google/types.ts'
import { addDays, formatDayTime, formatTime, formatWeekday, parseIsoInTz, startOfDay, toIsoWithOffset, zonedParts, zonedTime } from '../lib/time.ts'
import { AI_LIMIT, LlmRateLimited, LlmUnavailable, TIMEOUTS, type LlmClient } from '../ai/llm.ts'
import {
  COMMITMENTS_SYSTEM,
  SCHEDULING_LIVE_SYSTEM,
  commitmentsUser,
  schedulingUser,
  type ConversationContext,
  type OpenCard,
} from '../ai/prompts.ts'
import type { Utterance } from '../stt/types.ts'
import { extractReview, type LiveHints } from './extraction.ts'
import { buildConflictCard, buildSlotOkCard, prefilter, sameSlot } from './scheduling.ts'
import { agreedTimeOnLines, anchorStart, timeOnTable, timesSaid } from './agreement-guard.ts'
import { reconcileCommitment } from './commitment-guard.ts'
import type { LiveSession, SessionLog, SessionPipeline } from './session.ts'

export const SCHEDULING_THRESHOLD = 0.75 // docs/07 decision rule
/** D54: when the transcript names both a day and a time, the model's proposed/agreed needs only this much. */
export const SPOKEN_THRESHOLD = 0.6
const DEDUPE_WINDOW_MS = 5 * 60_000
const DAY_CACHE_MS = 60_000
const CONTEXT_SCHEDULING = 8
const CONTEXT_COMMITMENTS = 12
const CARD_GRACE_MS = 30_000 // network slack after the card's own auto-dismiss
/** D50: a line that may carry a promise. Lines without one never reach the commitment model (free-tier budget). */
export const PROMISE_CUE =
  /\b(i'?ll|i will|i'?m going to|we'?ll|we will|(he|she|they)('ll| will)|you'?ll|you will|will you|can you|could you|let me|promis\w*|get back|send|share|intro\w*|follow up|forward|owe)\b/i
/** D48: only a mutual agreement this sure books itself. */
export const AGREEMENT_THRESHOLD = 0.8
/** D48: the zero-touch toast stays 6 s; a tap in that window undoes the booking. */
export const AUTO_UNDO_MS = 6000
const AUTO_UNDO_GRACE_MS = 10_000 // network slack for the undo tap
/** While a card is open, a line with one of these cues may settle it even without a date (cheap gate before the LLM). */
const AGREEMENT_CUE =
  /\b(works?|fine|ok(ay)?|sure|yes|yeah|yep|deal|good|great|perfect|agreed|confirmed|let'?s|do it|see you|\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon)\b/i

export interface PipelineDeps {
  user: User
  llm: LlmClient
  google: GoogleWorkspace
  now: () => Date
  log: SessionLog
  /** docs/07: commitment detection debounced 2 s after UtteranceEnd or every 3 finals. */
  commitDebounceMs?: number
  /** ZERO_TOUCH (D48). Default on. The device can still turn it off per session. */
  zeroTouch?: boolean
}

interface CardState {
  card: Extract<Card, { type: 'conflict' | 'slot_ok' }>
  slot: Date
  durationMin: number
  title: string
  quote: string
  confidence: number
  conflict: CalEvent | null
  shownAt: number
  /** Set after an undo: this card never books itself again (D48). */
  noAuto?: boolean
}

/** A booking the conversation made (D48), kept for its undo window. */
interface AutoBooking {
  st: CardState
  eventId: string
  meetingId: string
  at: number
}

export interface MeetingState {
  id: string
  calendarEventId: string | null
  start: Date
  durationMin: number
  title: string
  quote: string
  confidence: number
}

export interface RescheduleNote {
  id: string
  toName: string
  toEmail: string | null
  eventTitle: string
  quote: string
}

/** Per-session detectors and card actions (docs/07). One instance per live session. */
export class Pipeline implements SessionPipeline {
  readonly cards = new Map<string, CardState>()
  readonly meetings: MeetingState[] = []
  readonly notes: RescheduleNote[] = []
  readonly commitments = new Map<string, CommitmentItem>()
  /** End of utterance -> card sent, in ms (eval/README latency). */
  readonly latencies: { totalMs: number; llmMs: number; calendarMs: number }[] = []
  private readonly shown: { slot: Date; at: number }[] = []
  private readonly dayCache = new Map<string, { at: number; events: Promise<CalEvent[]> }>()
  /** Bookings made by zero-touch agreement, by card id, until their undo window ends (D48). */
  private readonly autoBooked = new Map<string, AutoBooking>()
  private finalsSinceCommit = 0
  /** Utterances already seen by the commitment detector (the cue gate looks only at newer ones). */
  private commitCheckedUpTo = 0
  /** Until when the lens already knows the AI is rate limited (one S12 line per cool-down, D42). */
  private limitShownUntil = 0
  private commitTimer: NodeJS.Timeout | null = null

  constructor(private readonly d: PipelineDeps) {}

  /** A 429 from the LLM provider: say so once on the lens (S12) instead of failing silently on every utterance. */
  private noteLimit(s: LiveSession, err: unknown): void {
    if (!(err instanceof LlmRateLimited)) return
    const now = Date.now()
    if (now < this.limitShownUntil) return
    this.limitShownUntil = now + err.retryAfterMs
    s.send({ type: 'status', level: 'warn', text: AI_LIMIT.live })
  }

  private get tz(): string {
    return this.d.user.tz
  }

  conversation(s: LiveSession, last: number): ConversationContext {
    const cp = s.counterpart
    return {
      now: this.d.now(),
      tz: this.tz,
      userName: this.d.user.name,
      counterpart: cp ? { name: cp.displayName, email: cp.email, company: cp.company } : null,
      lines: s.utterances
        .slice(-last)
        .map(u => ({ speaker: u.speaker, text: u.text, ...(u.roleHint ? { roleHint: u.roleHint } : {}) })),
      mode: 'live',
    }
  }

  /** Day events, cached 60 s (docs/07 latency optimizations). */
  private dayEvents(day: Date): Promise<CalEvent[]> {
    const start = startOfDay(day, this.tz)
    const key = start.toISOString()
    const hit = this.dayCache.get(key)
    if (hit && Date.now() - hit.at < DAY_CACHE_MS) return hit.events
    const events = this.d.google.calendar.listEvents(start, addDays(start, 1, this.tz))
    events.catch(() => {
      if (this.dayCache.get(key)?.events === events) this.dayCache.delete(key)
    })
    this.dayCache.set(key, { at: Date.now(), events })
    return events
  }

  async onUtterance(s: LiveSession, u: Utterance): Promise<void> {
    this.finalsSinceCommit++
    if (this.finalsSinceCommit >= 3) this.scheduleCommitments(s)
    let checking = false
    try {
      await this.detectScheduling(s, u, () => (checking = true))
    } finally {
      // Clear the lens "Checking calendar" line when the check ended without a card (a card replaces it).
      if (checking) s.send({ type: 'checking', text: null })
    }
  }

  async onUtteranceEnd(s: LiveSession): Promise<void> {
    this.scheduleCommitments(s)
  }

  // ---------------- scheduling (docs/07 §1) ----------------

  private async detectScheduling(s: LiveSession, u: Utterance, onChecking: () => void): Promise<void> {
    const t0 = Date.now()
    const now = this.d.now()
    const pre = prefilter(u.text, now, this.tz)
    const open = this.openCard()
    // D48: while a card is open, "Four works for me" can settle it even though it names no day.
    if (!pre.trigger && !(open && AGREEMENT_CUE.test(u.text))) return
    if (pre.day) {
      // Perceived latency: the lens shows this at once, before Claude and the calendar answer (UX-AUDIT).
      s.send({ type: 'checking', text: `Checking your calendar for ${formatWeekday(pre.day, this.tz)}...` })
      onChecking()
    }
    // Start the calendar fetch in parallel with Claude as soon as a day is known.
    const early = pre.day ? this.dayEvents(pre.day) : null
    early?.catch(() => {})
    let r: ReportSchedulingLiveT | null
    const ctx: ConversationContext = { ...this.conversation(s, CONTEXT_SCHEDULING), card: open ? this.cardContext(open) : null }
    try {
      r = await this.d.llm.generate({
        task: 'scheduling',
        tier: 'fast',
        system: SCHEDULING_LIVE_SYSTEM,
        user: schedulingUser(ctx),
        schema: ReportSchedulingLive,
        context: ctx,
        maxTokens: 600,
        timeoutMs: TIMEOUTS.fast,
      })
    } catch (err) {
      this.noteLimit(s, err)
      if (err instanceof LlmUnavailable) return // no card is better than a wrong one (precision first)
      throw err
    }
    const tLlm = Date.now()
    if (r && open && (await this.tryAutoResolve(s, open, r, t0))) return
    // Why no card, without transcript text (CLAUDE.md logging rule): status, confidence and checks only.
    const skip = (reason: string) =>
      this.d.log.info({ sessionId: s.id, reason, status: r?.status ?? null, confidence: r?.confidence ?? null, hasStart: Boolean(r?.start_iso), reportedPast: r?.start_iso ? (parseIsoInTz(r.start_iso, this.tz)?.getTime() ?? 0) <= now.getTime() : null }, 'scheduling: no card')
    if (!r) return skip('no result')
    if (r.status !== 'proposed' && r.status !== 'agreed') return skip('status')
    // Two keys (D54): when the conversation itself names a day and a time (deterministic), the model's yes needs less
    // confidence; a free model often says "proposed" at 0.6-0.7 for "Can we do Tuesday at three?".
    const spoken = s.utterances.slice(-4)
    const spokenEvidence = spoken.some(u => prefilter(u.text, now, this.tz).day) && spoken.some(u => timesSaid(u.text).length > 0)
    if (r.confidence < (spokenEvidence ? SPOKEN_THRESHOLD : SCHEDULING_THRESHOLD)) return skip('confidence')
    if (!r.start_iso) return skip('no start')
    if (!quoteInTranscript(r.quote, s.utterances)) return skip('quote not in transcript')
    // A meeting card needs a time of day on the table now (D54): the latest line names one (or a part of the day),
    // or accepts one named just before. "I'll send you the deck by Thursday" is a deadline, not a meeting.
    if (!timeOnTable(s.utterances)) return skip('no time of day said')
    const reported = parseIsoInTz(r.start_iso, this.tz)
    // D54: day and time as spoken (a free model's date and am/pm are not trusted).
    // A free model may put "next Tuesday" in the past. When a day was spoken, the spoken day decides (a meeting that
    // already happened, "last Tuesday", still resolves to the past and gets no card); with no spoken day, a past
    // start from the model stays a "no".
    const spokenDay = s.utterances.slice(-4).some(u => prefilter(u.text, now, this.tz).day)
    const slot = reported && (reported > now || spokenDay) ? anchorStart(reported, s.utterances, t => prefilter(t, now, this.tz).day, this.tz, (y, mo, d, h, mi) => zonedTime(y, mo, d, h, mi, this.tz)) : null
    if (!slot || slot <= now) return skip('start not in the future')
    // The open card already offers this time: no second card on top of it (it waits for agreement or a tap).
    if (open && (sameSlot(open.slot, slot) || open.card.options.some(o => o.startAt && sameSlot(new Date(o.startAt), slot)))) return
    if (this.isDuplicate(slot)) return
    const durationMin = r.duration_min > 0 && r.duration_min <= 480 ? r.duration_min : 30
    const title = this.eventTitle(s, r.title)
    let events: CalEvent[]
    try {
      events = await (early && startOfDay(slot, this.tz).getTime() === pre.day?.getTime()
        ? early
        : this.dayEvents(slot))
    } catch {
      s.send({ type: 'status', level: 'warn', text: 'Could not reach calendar. Not checked.' })
      return
    }
    const tCal = Date.now()
    const end = new Date(slot.getTime() + durationMin * 60_000)
    const conflict = conflictsFor(events, slot, end)[0] ?? null
    let card: CardState['card']
    if (conflict) {
      card = buildConflictCard({
        slot,
        conflict,
        alternatives: freeSlots(events, slot, durationMin, this.tz, now),
        tz: this.tz,
      })
    } else if (r.status === 'agreed') {
      card = buildSlotOkCard({ slot, counterpartFirst: firstName(s.counterpart?.displayName), tz: this.tz })
    } else {
      // Proposed and free: no card, it goes to Review (docs/07 decision rule). The lens only acknowledges it.
      this.addPendingMeeting(slot, durationMin, title, r.quote, r.confidence)
      s.counts.meetings = this.meetings.length
      s.sendCounts(`meeting ${formatDayTime(slot, this.tz)} (free)`)
      return
    }
    this.cards.set(card.cardId, {
      card,
      slot,
      durationMin,
      title,
      quote: r.quote,
      confidence: r.confidence,
      conflict,
      shownAt: Date.now(),
    })
    this.shown.push({ slot, at: Date.now() })
    s.send({ type: 'card', card })
    const lat = { totalMs: Date.now() - t0, llmMs: tLlm - t0, calendarMs: tCal - tLlm }
    this.latencies.push(lat)
    this.d.log.info({ sessionId: s.id, ...lat, card: card.type }, 'scheduling card')
  }

  // ---------------- zero-touch agreement (D48) ----------------

  private zeroTouchOn(s: LiveSession): boolean {
    return (this.d.zeroTouch ?? true) && s.zeroTouch
  }

  /** The newest card still on the lens (not acted on, dismissed or timed out). */
  private openCard(): CardState | null {
    const now = Date.now()
    let best: CardState | null = null
    for (const st of this.cards.values()) {
      if (now > st.shownAt + st.card.timeoutMs) continue
      if (!best || st.shownAt > best.shownAt) best = st
    }
    return best
  }

  private cardContext(st: CardState): OpenCard {
    return {
      slotLabel: formatDayTime(st.slot, this.tz),
      options: st.card.options.map(o => ({ id: o.id, kind: o.kind, label: o.label, startIso: o.startAt })),
    }
  }

  /**
   * Mutual agreement (confidence >= 0.8) on a free time settles the open card with no gesture: an offered free slot,
   * or a new time the calendar shows free. Never "Book anyway" (a double booking), never keep/skip, never email.
   * Returns true when it booked (or tried and must not fall through to a new card).
   */
  private async tryAutoResolve(s: LiveSession, st: CardState, r: ReportSchedulingLiveT, t0: number): Promise<boolean> {
    if (!this.zeroTouchOn(s) || st.noAuto) return false
    if (!quoteInTranscript(r.quote, s.utterances)) return false
    const d = agreedOption(r, st.card.options, st.slot, this.tz, this.d.now(), s.utterances)
    if (!d) return false
    let opt: CardOption
    if (d.kind === 'option') opt = d.opt
    else {
      // A time the card does not offer: book it only if the calendar shows it free.
      const end = new Date(d.slot.getTime() + st.durationMin * 60_000)
      let events: CalEvent[]
      try {
        events = await this.dayEvents(d.slot)
      } catch {
        return false
      }
      if (conflictsFor(events, d.slot, end).length > 0) return false
      const startAt = toIsoWithOffset(d.slot, this.tz)
      opt = { id: `agreed-${randomUUID()}`, kind: 'book_free', label: `Free: ${formatTime(d.slot, this.tz)}`, startAt }
    }
    if (!opt.startAt) return false
    if (!this.cards.has(st.card.cardId) || s.ended) return false // tapped or dismissed meanwhile
    this.cards.delete(st.card.cardId) // a tap arriving now finds no card: it can never book twice
    const start = new Date(opt.startAt)
    const booked = await this.book(s, st, start)
    if (!booked.ok) {
      // Calendar down: nothing booked; put the card back so the tap path still works.
      this.cards.set(st.card.cardId, st)
      s.send({ type: 'status', level: 'warn', text: booked.text })
      return true
    }
    this.autoBooked.set(st.card.cardId, { st, eventId: booked.eventId, meetingId: booked.meetingId, at: Date.now() })
    s.send({ type: 'auto_resolved', cardId: st.card.cardId, heard: formatTime(start, this.tz), text: booked.text, undoMs: AUTO_UNDO_MS })
    this.d.log.info({ sessionId: s.id, totalMs: Date.now() - t0, confidence: r.confidence }, 'zero-touch booked')
    return true
  }

  /** Tap on the zero-touch toast: delete the event, drop the meeting, show the same card again (no auto this time). */
  async onUndoAuto(s: LiveSession, cardId: string): Promise<{ ok: boolean; text: string }> {
    const a = this.autoBooked.get(cardId)
    if (!a) return { ok: false, text: 'Nothing to undo.' }
    this.autoBooked.delete(cardId) // before any await: a double tap undoes once
    if (Date.now() > a.at + AUTO_UNDO_MS + AUTO_UNDO_GRACE_MS) return { ok: false, text: 'Too late to undo. Drop it on Review.' }
    try {
      await this.d.google.calendar.deleteEvent(a.eventId)
    } catch {
      this.autoBooked.set(cardId, a)
      return { ok: false, text: 'Could not reach calendar. Still booked.' }
    }
    this.dayCache.clear()
    const i = this.meetings.findIndex(m => m.id === a.meetingId)
    if (i >= 0) this.meetings.splice(i, 1)
    s.counts.meetings = this.meetings.length
    s.sendCounts()
    const st: CardState = { ...a.st, shownAt: Date.now(), noAuto: true }
    if (!s.ended) {
      this.cards.set(cardId, st)
      s.send({ type: 'card', card: st.card })
    }
    return { ok: true, text: 'Undone. Nothing booked.' }
  }

  private isDuplicate(slot: Date): boolean {
    const now = Date.now()
    if (this.shown.some(x => sameSlot(x.slot, slot) && now - x.at < DEDUPE_WINDOW_MS)) return true
    return this.meetings.some(m => m.calendarEventId && sameSlot(m.start, slot))
  }

  private eventTitle(s: LiveSession, fallback: string): string {
    const cp = firstName(s.counterpart?.displayName)
    const me = firstName(this.d.user.name)
    return cp && me ? `${cp} / ${me} - follow-up` : fallback || 'Follow-up'
  }

  private addPendingMeeting(
    start: Date,
    durationMin: number,
    title: string,
    quote: string,
    confidence: number,
  ): void {
    if (this.meetings.some(m => sameSlot(m.start, start))) return
    this.meetings.push({
      id: randomUUID(),
      calendarEventId: null,
      start,
      durationMin,
      title,
      quote,
      confidence,
    })
  }

  // ---------------- card actions (docs/03 S3/S4) ----------------

  async onAction(s: LiveSession, cardId: string, optionId: string): Promise<{ ok: boolean; text: string }> {
    const st = this.cards.get(cardId)
    const opt = st?.card.options.find(o => o.id === optionId)
    if (!st || !opt) return { ok: false, text: 'Card expired. Nothing booked.' }
    this.cards.delete(cardId) // before any await: a double tap can never book twice
    if (s.ended || Date.now() > st.shownAt + st.card.timeoutMs + CARD_GRACE_MS) {
      return { ok: false, text: 'Card expired. Nothing booked.' }
    }
    const other = st.conflict ? primaryOtherAttendee(st.conflict) : null
    const otherFirst = other ? firstName(other.name) : 'them'
    if (opt.kind === 'keep')
      return { ok: true, text: `Kept ${other ? otherFirst : 'existing'}. Nothing booked.` }
    if (opt.kind === 'skip') return { ok: true, text: 'Skipped. Nothing booked.' }
    const start = opt.startAt ? new Date(opt.startAt) : st.slot
    const booked = await this.book(s, st, start)
    if (!booked.ok) return booked
    let text = booked.text
    if (opt.kind === 'book_anyway' && st.conflict) {
      this.notes.push({
        id: randomUUID(),
        toName: other?.name ?? st.conflict.summary,
        toEmail: other?.email ?? null,
        eventTitle: st.conflict.summary,
        quote: st.quote,
      })
      text = `Booked ${formatDayTime(start, this.tz)} with ${firstName(s.counterpart?.displayName) ?? 'them'}\nNote to ${otherFirst} saved for review`
    }
    return { ok: true, text }
  }

  /**
   * Creates the event exactly like the tap path for both tap and zero-touch: sendUpdates 'none' (hard rule 3, D9),
   * invites only on Review save. Updates the session's meetings and counts.
   */
  private async book(
    s: LiveSession,
    st: CardState,
    start: Date,
  ): Promise<{ ok: true; text: string; eventId: string; meetingId: string } | { ok: false; text: string }> {
    const end = new Date(start.getTime() + st.durationMin * 60_000)
    const cp = s.counterpart
    let ev: CalEvent
    try {
      // Hard rule 3 / D9: events created during the session never send invites (sendUpdates: 'none').
      ev = await this.d.google.calendar.insertEvent({
        summary: st.title,
        start,
        end,
        timeZone: this.tz,
        attendees: cp?.email ? [{ email: cp.email, name: cp.displayName }] : [],
        description: 'Booked with Handshake during your conversation.',
        handshakeSessionId: s.id,
      })
    } catch {
      this.addPendingMeeting(start, st.durationMin, st.title, st.quote, Math.min(st.confidence, 0.6))
      return { ok: false, text: 'Could not reach calendar. Not booked.' }
    }
    this.dayCache.clear()
    const pending = this.meetings.findIndex(m => !m.calendarEventId && sameSlot(m.start, start))
    if (pending >= 0) this.meetings.splice(pending, 1)
    const meetingId = randomUUID()
    this.meetings.push({
      id: meetingId,
      calendarEventId: ev.id,
      start,
      durationMin: st.durationMin,
      title: st.title,
      quote: st.quote,
      confidence: Math.max(st.confidence, 0.9),
    })
    const who = firstName(cp?.displayName) ?? 'them'
    s.counts.meetings = this.meetings.length
    s.sendCounts(`meeting ${formatDayTime(start, this.tz)}`)
    return { ok: true, text: `Booked ${formatDayTime(start, this.tz)} with ${who}\nInvite goes out on review`, eventId: ev.id, meetingId }
  }

  /** Double tap or timeout: keep existing; the meeting stays in Review as unresolved (docs/03). */
  onDismiss(s: LiveSession, cardId: string): void {
    const st = this.cards.get(cardId)
    if (!st) return
    this.cards.delete(cardId)
    this.addPendingMeeting(st.slot, st.durationMin, st.title, st.quote, Math.min(st.confidence, 0.6))
    s.counts.meetings = this.meetings.length
    s.sendCounts()
  }

  async onCounterpart(_s: LiveSession, _p: PersonRow): Promise<void> {
    this.dayCache.clear()
  }

  // ---------------- commitments (docs/07 §2) ----------------

  private scheduleCommitments(s: LiveSession): void {
    this.finalsSinceCommit = 0
    if (this.commitTimer) clearTimeout(this.commitTimer)
    this.commitTimer = setTimeout(() => {
      this.commitTimer = null
      s.enqueue(() => this.detectCommitments(s))
    }, this.d.commitDebounceMs ?? 2000)
    this.commitTimer.unref()
  }

  private async detectCommitments(s: LiveSession): Promise<void> {
    if (s.ended) return
    // D50: only when a line since the last check sounds like a promise; End-of-session extraction reads everything.
    const unseen = s.utterances.slice(this.commitCheckedUpTo)
    this.commitCheckedUpTo = s.utterances.length
    if (!unseen.some(u => PROMISE_CUE.test(u.text))) return
    const ctx = this.conversation(s, CONTEXT_COMMITMENTS)
    const already = [...this.commitments.values()].map(c => `${c.direction}: ${c.dedupe_key}`)
    let r
    try {
      r = await this.d.llm.generate({
        task: 'commitments',
        tier: 'fast',
        system: COMMITMENTS_SYSTEM,
        user: commitmentsUser(ctx, already),
        schema: ReportCommitments,
        context: ctx,
        maxTokens: 1200,
        timeoutMs: TIMEOUTS.fast,
      })
    } catch (err) {
      this.noteLimit(s, err)
      if (err instanceof LlmUnavailable) return
      throw err
    }
    const before = new Set(this.commitments.keys())
    const full = this.conversation(s, 400)
    for (const item of r?.items ?? []) {
      if (!quoteInTranscript(item.quote, s.utterances)) continue
      const checked = reconcileCommitment(item, full) // D55: two keys, like scheduling
      if (checked) mergeCommitment(this.commitments, checked)
    }
    const fresh = [...this.commitments.entries()].filter(([k]) => !before.has(k)).map(([, v]) => v)
    s.counts.promises = this.commitments.size
    s.sendCounts(fresh.length > 0 ? this.caughtLabel(fresh[fresh.length - 1]!, s) : undefined)
  }

  /** "deck by Thu" (you owe) or "Omar: intro to Sara" (they owe): the lens shows "Caught: <label>". */
  private caughtLabel(c: CommitmentItem, s: LiveSession): string {
    const dueDate = c.due_iso ? new Date(c.due_iso) : null
    const due = dueDate && !Number.isNaN(dueDate.getTime()) ? ` by ${formatWeekday(dueDate, this.tz)}` : ''
    if (c.direction === 'user_owes') return `${c.object}${due}`
    return `${firstName(s.counterpart?.displayName) ?? 'they'} owes ${c.object}${due}`
  }

  // ---------------- end of session (docs/07 §3) ----------------

  async onEnd(s: LiveSession): Promise<ReviewItem[]> {
    if (this.commitTimer) clearTimeout(this.commitTimer)
    const hints: LiveHints = {
      meetings: this.meetings,
      notes: this.notes,
      commitments: [...this.commitments.values()],
    }
    const items = await extractReview(this.d, s.utterances.length === 0 ? null : this.conversation(s, 400), hints)
    return withReceipt(items, s.counterpart)
  }
}

export function firstName(name: string | null | undefined): string | null {
  if (!name) return null
  return name.trim().split(/\s+/)[0] ?? null
}

function norm(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

/** Quote integrity (docs/07 safety, critical test 5): the quote must be an exact substring of the transcript. */
export function quoteInTranscript(quote: string, utterances: { text: string }[]): boolean {
  // Models sometimes quote across lines with our "[S0]" speaker tags: those are ours, not invented words.
  const q = norm(quote.replace(/\[S\d+\]/g, ' '))
  if (q.length === 0) return false
  return norm(utterances.map(u => u.text).join(' ')).includes(q)
}

/** Merge by dedupe_key + direction: keep the highest confidence and the latest due date (docs/07). */
export function mergeCommitment(map: Map<string, CommitmentItem>, item: CommitmentItem): void {
  const key = `${item.direction}|${item.dedupe_key.toLowerCase().trim()}`
  const prev = map.get(key)
  if (!prev) {
    map.set(key, item)
    return
  }
  const valid = (c: CommitmentItem) =>
    c.due_iso && !Number.isNaN(Date.parse(c.due_iso)) ? Date.parse(c.due_iso) : null
  const a = valid(prev)
  const b = valid(item)
  const due = a !== null && b !== null ? (b > a ? item : prev) : b !== null ? item : a !== null ? prev : item
  map.set(key, {
    ...(item.confidence >= prev.confidence ? item : prev),
    confidence: Math.max(item.confidence, prev.confidence),
    due_iso: due.due_iso,
    due_text: due.due_text,
  })
}

/**
 * D48 decision rule (shared with eval/run.ts): what a scheduling report settles on the open card, or null.
 * Needs agreement_type "mutual" and confidence >= 0.8. Settles only to a free slot: an offered book_free/book option
 * (by id, or by the agreed time), or a new time (`slot`, which the caller books only if the calendar shows it free).
 * Never book_anyway, keep or skip, never the card's own conflicting time.
 */
export function agreedOption(
  r: ReportSchedulingLiveT,
  options: CardOption[],
  cardSlot: Date,
  tz: string,
  now: Date,
  /** The conversation so far: when given, the deterministic two-speaker check must agree too (D50). */
  lines?: { speaker: string; text: string }[],
): { kind: 'option'; opt: CardOption } | { kind: 'new'; slot: Date } | null {
  if (!lines) return agreedOptionByModel(r, options, cardSlot, tz, now)
  // With the transcript (pipeline and eval): the model decides only WHETHER both agreed. The time is the one both
  // speakers named (agreedTimeOnLines), on the card's day; a free model's date and am/pm are not trusted (D50).
  if (r.agreement_type !== 'mutual' || r.confidence < AGREEMENT_THRESHOLD) return null
  const minutes = agreedTimeOnLines(lines)
  if (minutes === null) return null
  const c = zonedParts(cardSlot, tz)
  const cardDay = WEEKDAY_NAMES[c.weekday]!
  const named = lines.slice(-3).flatMap(l => [...l.text.toLowerCase().matchAll(DAY_WORDS)].map(m => m[0]))
  if (named.some(w => !cardDay.startsWith(w.slice(0, 3)))) return null // another day was named: wait for a tap
  const slot = zonedTime(c.year, c.month, c.day, Math.floor(minutes / 60), minutes % 60, tz)
  if (slot <= now || sameSlot(slot, cardSlot)) return null // the busy time itself is "book anyway"
  const offered = options.find(o => o.startAt && sameSlot(new Date(o.startAt), slot))
  if (offered) return offered.kind === 'book_free' || offered.kind === 'book' ? { kind: 'option', opt: offered } : null
  return { kind: 'new', slot }
}

const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const DAY_WORDS = /\b(?:mon|tue|wed|thu|fri|sat|sun)(?:day|sday|nesday|rsday|urday)?\b|\b(?:today|tomorrow|tonight)\b/gi

function agreedOptionByModel(
  r: ReportSchedulingLiveT,
  options: CardOption[],
  cardSlot: Date,
  tz: string,
  now: Date,
): { kind: 'option'; opt: CardOption } | { kind: 'new'; slot: Date } | null {
  if (r.agreement_type !== 'mutual' || r.confidence < AGREEMENT_THRESHOLD) return null
  const bookable = (o: CardOption | undefined): o is CardOption => Boolean(o && o.startAt && (o.kind === 'book_free' || o.kind === 'book'))
  if (r.resolves_card_option_id) {
    const picked = options.find(o => o.id === r.resolves_card_option_id)
    return bookable(picked) ? { kind: 'option', opt: picked } : null
  }
  const slot = parseIsoInTz(r.start_iso, tz)
  if (!slot || slot <= now) return null
  const offered = options.find(o => o.startAt && sameSlot(new Date(o.startAt), slot))
  if (offered) return bookable(offered) ? { kind: 'option', opt: offered } : null
  if (sameSlot(slot, cardSlot)) return null // the busy time itself: that is "book anyway"
  return { kind: 'new', slot }
}

/**
 * D49: Review gets "Send receipt to <name>" when there is something both sides agreed and the counterpart's email
 * is known (checked by default). It is sent only by the hold-to-save.
 */
export function withReceipt(items: ReviewItem[], counterpart: PersonRow | null): ReviewItem[] {
  if (!counterpart?.email || !items.some(i => i.kind === 'meeting' || i.kind === 'promise')) return items
  return [
    ...items,
    { kind: 'receipt', id: randomUUID(), toName: counterpart.displayName, toEmail: counterpart.email, confidence: 1, quote: null, keep: true, uncertain: false },
  ]
}
