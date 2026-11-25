import { describe, expect, it } from 'vitest'
import { matchItems, overlap, percentile, tzForOffset } from './metrics.ts'

describe('eval matching rules', () => {
  it('dedupe keys match by token overlap >= 0.5', () => {
    expect(overlap('introduce sara', 'introduce intro to Sara')).toBe(1)
    expect(overlap('send pitch deck', 'send deck')).toBe(1)
    expect(overlap('share pricing numbers', 'send contract')).toBe(0)
  })
  it('greedy one-to-one matching', () => {
    const m = matchItems(
      [{ direction: 'user_owes', dedupe_key: 'send deck', due_iso: null }, { direction: 'counterpart_owes', dedupe_key: 'introduce sara', due_iso: null }],
      [{ direction: 'user_owes', dedupe_key: 'send deck', due_day: null }],
    )
    expect(m).toHaveLength(1)
  })
  it('percentiles and fixed-offset zones', () => {
    expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3)
    expect(percentile([], 90)).toBeNull()
    expect(tzForOffset('2026-11-25T15:52:00+04:00')).toBe('Etc/GMT-4')
    expect(tzForOffset('2026-11-25T15:52:00+02:00')).toBe('Etc/GMT-2')
  })
})
