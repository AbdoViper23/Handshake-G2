import { randomUUID } from 'node:crypto'
import * as chrono from 'chrono-node'
import type { CardOption, ConflictCard, SlotOkCard } from '@handshake/shared'
import { primaryOtherAttendee } from '../calendar/rules.ts'
import type { CalEvent } from '../google/types.ts'
import {
  formatDayTime,
  formatShortTime,
  formatTime,
  startOfDay,
  toIsoWithOffset,
  tzOffsetMinutes,
} from '../lib/time.ts'

export const SCHEDULING_KEYWORDS =
  /\b(meet|meeting|call|catch up|follow[- ]up|sync|coffee|lunch|dinner|works for me|let'?s do|let us do|how about|what about)\b/i
const SPOKEN_TIME =
  /\b(at|do|around|make it|say)\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon|\d{1,2})\b|\b\d{1,2}(:\d{2})?\s*(am|pm|a\.m\.|p\.m\.)/i

export const CONFLICT_TIMEOUT_MS = 20_000
export const SLOT_OK_TIMEOUT_MS = 10_000

/**
 * Cheap deterministic pre-filter (docs/06 chrono-node): only call Claude when a weekday/date or hour is present,
 * or the text matches the scheduling keywords. Also returns the day to prefetch from the calendar.
 */
export function prefilter(text: string, now: Date, tz: string): { trigger: boolean; day: Date | null } {
  const results = chrono.parse(
    text,
    { instant: now, timezone: tzOffsetMinutes(now, tz) },
    { forwardDate: true },
  )
  // Prefer an explicit weekday ("next week, Tuesday" -> Tuesday, not next week's same weekday).
  const dated = results.find(r => r.start.isCertain('weekday')) ?? results.find(r => r.start.isCertain('day'))
  const timed = results.some(r => r.start.isCertain('hour'))
  const trigger = Boolean(dated) || timed || SCHEDULING_KEYWORDS.test(text) || SPOKEN_TIME.test(text)
  return { trigger, day: dated ? startOfDay(dated.start.date(), tz) : null }
}

function firstName(name: string): string {
  return name.split(/\s+/)[0] ?? name
}

/** "Acme sync with Sara" -> "Acme sync" when Sara is the attendee named on the card. */
function shortSummary(summary: string, attendeeFirst: string | null): string {
  const s = attendeeFirst ? summary.replace(new RegExp(`\\s+with\\s+${attendeeFirst}.*$`, 'i'), '') : summary
  return s.length > 24 ? `${s.slice(0, 23)}...` : s
}

/** "Busy: Sara - Acme sync 2:30-3:30" (docs/03 S3). */
export function busyLine(ev: CalEvent, tz: string): string {
  const other = primaryOtherAttendee(ev)
  const first = other ? firstName(other.name) : null
  const range = `${formatShortTime(ev.start, tz)}-${formatShortTime(ev.end, tz)}`
  return first
    ? `Busy: ${first} - ${shortSummary(ev.summary, first)} ${range}`
    : `Busy: ${shortSummary(ev.summary, null)} ${range}`
}

/**
 * Conflict card (docs/03 S3, D14): free alternatives first, then "Book <time> anyway + note to <X>", then "Keep <X>, skip".
 * The cursor starts on the first free alternative, or on "Keep" when there is none. Never on a double-booking.
 */
export function buildConflictCard(args: {
  slot: Date
  conflict: CalEvent
  alternatives: Date[]
  tz: string
}): ConflictCard {
  const { slot, conflict, alternatives, tz } = args
  const other = primaryOtherAttendee(conflict)
  const first = other ? firstName(other.name) : null
  const options: CardOption[] = alternatives.map(a => ({
    id: randomUUID(),
    kind: 'book_free',
    label: `Free: ${formatTime(a, tz)}`,
    startAt: toIsoWithOffset(a, tz),
  }))
  options.push({
    id: randomUUID(),
    kind: 'book_anyway',
    label: first
      ? `Book ${formatShortTime(slot, tz)} anyway + note to ${first}`
      : `Book ${formatShortTime(slot, tz)} anyway`,
    startAt: toIsoWithOffset(slot, tz),
  })
  options.push({
    id: randomUUID(),
    kind: 'keep',
    label: first ? `Keep ${first}, skip` : 'Keep existing, skip',
    startAt: null,
  })
  return {
    type: 'conflict',
    cardId: randomUUID(),
    slotStart: toIsoWithOffset(slot, tz),
    slotLabel: formatDayTime(slot, tz),
    busyLine: busyLine(conflict, tz),
    options,
    defaultIndex: alternatives.length > 0 ? 0 : options.length - 1,
    timeoutMs: CONFLICT_TIMEOUT_MS,
  }
}

/** Free slot after an agreed time (docs/03 S4). Auto-dismiss default: not booked. */
export function buildSlotOkCard(args: {
  slot: Date
  counterpartFirst: string | null
  tz: string
}): SlotOkCard {
  const { slot, counterpartFirst, tz } = args
  return {
    type: 'slot_ok',
    cardId: randomUUID(),
    slotStart: toIsoWithOffset(slot, tz),
    slotLabel: formatDayTime(slot, tz),
    options: [
      {
        id: randomUUID(),
        kind: 'book',
        label: `Book ${counterpartFirst ? `${counterpartFirst} ` : ''}${formatDayTime(slot, tz)}`,
        startAt: toIsoWithOffset(slot, tz),
      },
      { id: randomUUID(), kind: 'skip', label: 'Skip', startAt: null },
    ],
    defaultIndex: 0,
    timeoutMs: SLOT_OK_TIMEOUT_MS,
  }
}

/** Same slot = starts within 15 minutes (docs/07 dedupe). */
export function sameSlot(a: Date, b: Date): boolean {
  return Math.abs(a.getTime() - b.getTime()) <= 15 * 60_000
}
