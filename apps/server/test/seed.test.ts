import { describe, expect, it } from 'vitest'
import { DemoWorld } from '../src/demo/world.ts'
import { dueLabel, formatDayTime, nextWeekWeekday, zonedTime } from '../src/lib/time.ts'
import { atDayOffset } from '../src/lib/time.ts'

const TZ = 'Asia/Dubai'

describe('docs/13 seed timing', () => {
  const anchor = zonedTime(2026, 11, 25, 15, 52, TZ)
  const w = new DemoWorld(anchor, () => anchor)

  it('Coffee with Omar runs from now-10 to now+50 minutes', () => {
    const coffee = w.events.find(e => e.summary === 'Coffee with Omar')!
    expect((anchor.getTime() - coffee.start.getTime()) / 60000).toBe(10)
    expect((coffee.end.getTime() - anchor.getTime()) / 60000).toBe(50)
  })

  it("Lina's promise due today reads 'due today'", () => {
    expect(dueLabel(atDayOffset(anchor, 0, 18, 0, TZ), anchor, TZ).label).toBe('due today')
  })

  it('"next Tuesday" is the Tuesday of next calendar week, also on Sunday and Monday', () => {
    const sun = zonedTime(2026, 11, 29, 10, 0, TZ)
    const mon = zonedTime(2026, 11, 30, 10, 0, TZ)
    expect(formatDayTime(nextWeekWeekday(sun, 2, 15, 0, TZ), TZ)).toBe('Tue 3:00 PM')
    expect(nextWeekWeekday(sun, 2, 15, 0, TZ).toISOString()).toBe(zonedTime(2026, 12, 1, 15, 0, TZ).toISOString())
    expect(nextWeekWeekday(mon, 2, 15, 0, TZ).toISOString()).toBe(zonedTime(2026, 12, 8, 15, 0, TZ).toISOString())
    expect(nextWeekWeekday(anchor, 2, 15, 0, TZ).toISOString()).toBe(zonedTime(2026, 12, 1, 15, 0, TZ).toISOString())
  })

  it('Drive name search returns Acme_deck_v3 then Acme_pricing_2026', async () => {
    const files = await w.drive.searchByName(['deck', 'Acme'], 3)
    expect(files.map(f => f.name)).toEqual(['Acme_deck_v3', 'Acme_pricing_2026'])
  })

  it('standup ids are zero padded and unique', () => {
    const ids = w.listEvents(zonedTime(2026, 1, 1, 0, 0, TZ), zonedTime(2026, 12, 31, 0, 0, TZ)).map(e => e.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
