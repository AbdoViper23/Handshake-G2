import type { CalEvent } from '../google/types.ts'
import { zonedParts, zonedTime } from '../lib/time.ts'

export const WORK_START_HOUR = 9
export const WORK_END_HOUR = 19
export const MAX_ALTERNATIVES = 2

/** Whether an event blocks time (docs/06): not transparent, not declined by the user, not all-day (D30). */
export function isBlocking(ev: CalEvent): boolean {
  if (ev.allDay || ev.transparent) return false
  const me = ev.attendees.find(a => a.self)
  return me?.responseStatus !== 'declined'
}

/** Blocking events that overlap [start, end). Adjacent events (end == start) do not overlap. */
export function conflictsFor(events: CalEvent[], start: Date, end: Date): CalEvent[] {
  return events.filter(ev => isBlocking(ev) && ev.start < end && ev.end > start)
}

/**
 * Canonical free-slot rule (docs/06, D20): same day as the proposal, whole-hour starts, same duration,
 * fully inside 09:00-19:00 in `tz`, no blocking overlap, not the proposed slot, not in the past.
 * Sorted by distance from the proposal; a tie goes to the later slot. Max 2.
 */
export function freeSlots(dayEvents: CalEvent[], proposed: Date, durationMin: number, tz: string, now: Date): Date[] {
  const p = zonedParts(proposed, tz)
  const durMs = durationMin * 60_000
  const dayEnd = zonedTime(p.year, p.month, p.day, WORK_END_HOUR, 0, tz)
  const candidates: Date[] = []
  for (let h = WORK_START_HOUR; h < WORK_END_HOUR; h++) {
    const start = zonedTime(p.year, p.month, p.day, h, 0, tz)
    const end = new Date(start.getTime() + durMs)
    if (end > dayEnd) continue
    if (start.getTime() === proposed.getTime()) continue
    if (start <= now) continue
    if (conflictsFor(dayEvents, start, end).length > 0) continue
    candidates.push(start)
  }
  return candidates
    .sort((a, b) => {
      const da = Math.abs(a.getTime() - proposed.getTime())
      const db = Math.abs(b.getTime() - proposed.getTime())
      return da !== db ? da - db : b.getTime() - a.getTime()
    })
    .slice(0, MAX_ALTERNATIVES)
}

/** The other attendee of a conflicting event, for "Busy: Sara - Acme sync" and "note to Sara". */
export function primaryOtherAttendee(ev: CalEvent): { email: string; name: string } | null {
  const a = ev.attendees.find(x => !x.self && !x.resource)
  if (!a) return null
  return { email: a.email, name: a.name ?? a.email.split('@')[0] ?? a.email }
}
