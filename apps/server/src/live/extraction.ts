import { reconcileCommitment } from './commitment-guard.ts'
import { randomUUID } from 'node:crypto'
import {
  ReportSession,
  type CommitmentItem,
  type ReviewItem,
  type ReviewMeeting,
  type ReviewPromise,
} from '@handshake/shared'
import type { User } from '../db/schema.ts'
import { LlmUnavailable, TIMEOUTS, type LlmClient } from '../ai/llm.ts'
import { SESSION_SYSTEM, sessionUser, type ConversationContext } from '../ai/prompts.ts'
import {
  dayDiff,
  formatDayTime,
  formatMonthDay,
  formatWeekday,
  parseIsoInTz,
  startOfDay,
  toIsoWithOffset,
} from '../lib/time.ts'
import type { SessionLog } from './session.ts'
import type { MeetingState, RescheduleNote } from './pipeline.ts'
import { mergeCommitment, quoteInTranscript } from './pipeline.ts'
import { order } from './persist.ts'
import { sameSlot } from './scheduling.ts'

export const KEEP_THRESHOLD = 0.7 // docs/03 S5: [x] when confidence >= 0.7
export const DROP_THRESHOLD = 0.5 // docs/07 §3: below 0.5 dropped
export const MAX_REVIEW_ITEMS = 5

export interface LiveHints {
  meetings: MeetingState[]
  notes: RescheduleNote[]
  commitments: CommitmentItem[]
}

interface Deps {
  user: User
  llm: LlmClient
  now: () => Date
  log: SessionLog
}

function hintLines(h: LiveHints, tz: string): string[] {
  return [
    ...h.meetings.map(
      m => `meeting ${formatDayTime(m.start, tz)}${m.calendarEventId ? ' (already booked)' : ''}`,
    ),
    ...h.commitments.map(c => `${c.direction}: ${c.dedupe_key}${c.due_text ? ` by ${c.due_text}` : ''}`),
  ]
}

/** "Thu" when within 6 days, else "Dec 5" (S5 "You owe: deck by Thu"). */
function shortDue(due: Date, now: Date, tz: string): string {
  return dayDiff(now, due, tz) <= 6 ? formatWeekday(due, tz) : formatMonthDay(due, tz)
}

/**
 * Final extraction (docs/07 §3) with the smart model over the whole text, merged with what live detection found.
 * Falls back to the live items when Claude is unavailable. Returns at most 5 items, meetings first.
 */
export async function extractReview(
  d: Deps,
  ctx: ConversationContext | null,
  hints: LiveHints,
): Promise<ReviewItem[]> {
  const tz = d.user.tz
  const now = d.now()
  let final = null
  if (ctx && ctx.lines.length > 0) {
    try {
      final = await d.llm.generate({
        task: 'session',
        tier: 'smart',
        system: SESSION_SYSTEM,
        user: sessionUser(ctx, hintLines(hints, tz)),
        schema: ReportSession,
        context: ctx,
        maxTokens: 3000,
        timeoutMs: TIMEOUTS.smart,
      })
    } catch (err) {
      if (!(err instanceof LlmUnavailable)) throw err
      d.log.warn({ task: 'session' }, 'final extraction unavailable, using live items')
    }
  }
  const lines = ctx?.lines ?? []
  const hasInvitee = Boolean(ctx?.counterpart?.email)

  const meetings: ReviewMeeting[] = hints.meetings.map(m => meetingItem(m, tz, hasInvitee))
  const dayOf = (d: Date) => startOfDay(d, tz).getTime()
  const bookedDays = new Set(hints.meetings.filter(m => m.calendarEventId).map(m => dayOf(m.start)))
  // The last agreed time per day wins (docs/09 coverage): earlier proposals on that day are superseded.
  const perDay = new Map<number, { start: Date; fm: NonNullable<typeof final>['meetings'][number] }>()
  for (const fm of final?.meetings ?? []) {
    if ((fm.status !== 'agreed' && fm.status !== 'proposed') || fm.confidence < DROP_THRESHOLD) continue
    const start = parseIsoInTz(fm.start_iso, tz)
    if (!start || start <= now || !quoteInTranscript(fm.quote, lines)) continue
    const prev = perDay.get(dayOf(start))
    if (!prev || fm.status === 'agreed' || prev.fm.status !== 'agreed')
      perDay.set(dayOf(start), { start, fm })
  }
  for (const { start, fm } of perDay.values()) {
    // A meeting already booked that day (e.g. 4:00 after "actually four is better") supersedes the final pass.
    if (bookedDays.has(dayOf(start))) continue
    if (
      hints.meetings.some(m => sameSlot(m.start, start)) ||
      meetings.some(m => sameSlot(new Date(m.startAt), start))
    )
      continue
    meetings.push(
      meetingItem(
        {
          id: randomUUID(),
          calendarEventId: null,
          start,
          durationMin: fm.duration_min > 0 ? fm.duration_min : 30,
          title: fm.title,
          quote: fm.quote,
          confidence: fm.confidence,
        },
        tz,
        hasInvitee,
      ),
    )
  }

  const merged = new Map<string, CommitmentItem>()
  for (const c of hints.commitments) mergeCommitment(merged, c)
  for (const c of final?.items ?? []) {
    if (!ctx || !quoteInTranscript(c.quote, lines)) continue
    const checked = reconcileCommitment(c, ctx) // D55
    if (checked) mergeCommitment(merged, checked)
  }
  const promises: ReviewPromise[] = [...merged.values()]
    .filter(c => c.confidence >= DROP_THRESHOLD)
    .map(c => {
      const validDue = parseIsoInTz(c.due_iso, tz)
      return {
        kind: 'promise',
        id: randomUUID(),
        direction: c.direction,
        action: c.action.slice(0, 40),
        object: c.object.slice(0, 60),
        dueAt: validDue ? toIsoWithOffset(validDue, tz) : null,
        dueLabel: validDue ? shortDue(validDue, now, tz) : null,
        confidence: clamp(c.confidence),
        quote: c.quote.slice(0, 200),
        keep: c.confidence >= KEEP_THRESHOLD,
        uncertain: c.confidence < KEEP_THRESHOLD,
      }
    })

  const notes: ReviewItem[] = hints.notes.map(n => ({
    kind: 'reschedule_draft',
    id: n.id,
    toName: n.toName,
    toEmail: n.toEmail,
    eventTitle: n.eventTitle,
    confidence: 0.9,
    quote: n.quote.slice(0, 200),
    keep: true,
    uncertain: false,
  }))

  return [...meetings, ...notes, ...promises]
    .sort((a, b) => order(a) - order(b) || b.confidence - a.confidence)
    .slice(0, MAX_REVIEW_ITEMS)
}

function clamp(n: number): number {
  return Math.max(0, Math.min(1, n))
}

function meetingItem(m: MeetingState, tz: string, hasInvitee: boolean): ReviewMeeting {
  const conf = clamp(m.confidence)
  const booked = Boolean(m.calendarEventId)
  return {
    kind: 'meeting',
    id: m.id,
    title: m.title,
    startAt: toIsoWithOffset(m.start, tz),
    durationMin: m.durationMin,
    startLabel: formatDayTime(m.start, tz),
    calendarEventId: m.calendarEventId,
    sendInvite: hasInvitee,
    confidence: conf,
    quote: m.quote.slice(0, 200),
    keep: booked || conf >= KEEP_THRESHOLD,
    uncertain: !booked && conf < KEEP_THRESHOLD,
  }
}
