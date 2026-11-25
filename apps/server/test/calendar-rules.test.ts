import { describe, expect, it } from 'vitest'
import type { CalEvent } from '../src/google/types.ts'
import { conflictsFor, freeSlots } from '../src/calendar/rules.ts'
import { DemoWorld } from '../src/demo/world.ts'
import { nextWeekWeekday, zonedTime, formatTime } from '../src/lib/time.ts'

const TZ = 'Asia/Dubai'
const at = (h: number, m = 0) => zonedTime(2026, 12, 1, h, m, TZ)
const ev = (over: Partial<CalEvent>): CalEvent => ({
  id: 'e',
  summary: 'X',
  start: at(14, 30),
  end: at(15, 30),
  allDay: false,
  transparent: false,
  attendees: [],
  ...over,
})

describe('conflict rules (critical test 3)', () => {
  const slot = { start: at(15), end: at(15, 30) }
  it('overlapping event conflicts', () => {
    expect(conflictsFor([ev({})], slot.start, slot.end)).toHaveLength(1)
  })
  it('adjacent event (end == start) is not a conflict', () => {
    expect(conflictsFor([ev({ start: at(14), end: at(15) })], slot.start, slot.end)).toHaveLength(0)
    expect(conflictsFor([ev({ start: at(15, 30), end: at(16) })], slot.start, slot.end)).toHaveLength(0)
  })
  it('all-day events never conflict (precision first, D30)', () => {
    expect(conflictsFor([ev({ allDay: true, start: at(0), end: zonedTime(2026, 12, 2, 0, 0, TZ) })], slot.start, slot.end)).toHaveLength(0)
  })
  it('declined events do not conflict', () => {
    const declined = ev({
      attendees: [{ email: 'me@x', name: null, self: true, resource: false, responseStatus: 'declined' }],
    })
    expect(conflictsFor([declined], slot.start, slot.end)).toHaveLength(0)
  })
  it('transparent events do not conflict', () => {
    expect(conflictsFor([ev({ transparent: true })], slot.start, slot.end)).toHaveLength(0)
  })
})

describe('free slots (canonical rule, D20)', () => {
  it('seed: 15:00 proposal next Tuesday gives exactly 4:00 PM and 5:00 PM (critical test 8)', () => {
    const anchor = zonedTime(2026, 11, 25, 15, 52, TZ) // Wednesday
    const world = new DemoWorld(anchor, () => anchor)
    const proposed = nextWeekWeekday(anchor, 2, 15, 0, TZ)
    const dayStart = zonedTime(2026, 12, 1, 0, 0, TZ)
    const dayEnd = zonedTime(2026, 12, 2, 0, 0, TZ)
    const slots = freeSlots(world.listEvents(dayStart, dayEnd), proposed, 30, TZ, anchor)
    expect(slots.map(s => formatTime(s, TZ))).toEqual(['4:00 PM', '5:00 PM'])
  })
  it('ties go to the later slot and slots stay inside 09:00-19:00', () => {
    const slots = freeSlots([], at(12), 60, TZ, at(0))
    expect(slots.map(s => formatTime(s, TZ))).toEqual(['1:00 PM', '11:00 AM'])
    const late = freeSlots([], at(18), 60, TZ, at(0))
    expect(late.map(s => formatTime(s, TZ))).toEqual(['5:00 PM', '4:00 PM'])
  })
  it('never offers slots in the past', () => {
    expect(freeSlots([], at(10), 30, TZ, at(11, 5)).map(s => formatTime(s, TZ))).toEqual(['12:00 PM', '1:00 PM'])
  })
})
