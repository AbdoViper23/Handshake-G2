import { describe, expect, it } from 'vitest'
import { fits, fitLine, textWidth, INNER_W } from '../src/ui/fit.ts'
import { BODY, BODY_MAX_LINES, FTR, HDR, buildPage, headerLine, renderTexts, withCursor } from '../src/ui/layout.ts'
import { menuFor } from '../src/ui/menu.ts'

describe('layout (docs/03)', () => {
  it('three stacked containers, only the body captures input', () => {
    const page = buildPage(renderTexts({ header: ['A'], body: ['b'], footer: 'f' }, false), [])
    expect(page.boxes.map(b => [b.name, b.y, b.h, b.capture])).toEqual([
      ['hdr', 0, 40, false],
      ['body', 40, 204, true],
      ['ftr', 244, 44, false],
    ])
    expect(page.boxes.find(b => b.name === 'ftr')?.color).toBe(2)
  })
  it('header joins parts with " | " and keeps DEMO first even when truncated', () => {
    expect(headerLine(['REC 02:14', 'Omar (Acme)'], false)).toBe('REC 02:14 | Omar (Acme)')
    const long = headerLine(['REVIEW', 'A very long counterpart name (Some Company Holdings)', '5 items'], true)
    expect(long.startsWith('DEMO | REVIEW')).toBe(true)
    expect(textWidth(long)).toBeLessThanOrEqual(INNER_W)
  })
  it('cursor prefix', () => {
    expect(withCursor(['a', 'b'], 1)).toEqual(['  a', '> b'])
  })
  it('every rendered line fits its container without wrapping', () => {
    const t = renderTexts({ header: ['X'.repeat(80)], body: Array(10).fill('W'.repeat(80)), footer: 'Y'.repeat(80) }, true)
    expect(t.body.split('\n')).toHaveLength(BODY_MAX_LINES)
    expect(fits(t.hdr, HDR.w, HDR.h)).toBe(true)
    expect(fits(t.body, BODY.w, BODY.h)).toBe(true)
    expect(fits(t.ftr, FTR.w, FTR.h)).toBe(true)
    expect(fitLine('short')).toBe('short')
  })
  it('menu: re-sent per screen, Flip owner only on Review, End session only while live, no exit item', () => {
    expect(menuFor('home').map(m => m.id)).toEqual([1, 3, 4, 5])
    expect(menuFor('live').map(m => m.id)).toEqual([2, 4, 5])
    expect(menuFor('review').map(m => m.id)).toEqual([1, 3, 4, 5, 6])
    for (const s of ['home', 'live', 'review'] as const) for (const m of menuFor(s)) expect(new TextEncoder().encode(m.name).length).toBeLessThanOrEqual(32)
  })
})
