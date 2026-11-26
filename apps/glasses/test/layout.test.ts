import { describe, expect, it } from 'vitest'
import { fits, fitKeepTail, fitWords, tailWords, textWidth, wrap } from '../src/ui/fit.ts'
import {
  buildPage,
  CONTENT_H,
  CURSOR,
  FTR,
  HDR,
  headerLine,
  hints,
  INDENT,
  layoutKey,
  TEXT_W,
  withCursor,
} from '../src/ui/layout.ts'
import { menuFor } from '../src/ui/menu.ts'

describe('layout (docs/03, UX audit)', () => {
  it('header, stacked blocks, footer; exactly one block captures input; hierarchy 3 / 4 / 3 / 2', () => {
    const page = buildPage(
      {
        header: ['A'],
        blocks: [{ lines: ['title'] }, { lines: ['a', 'b'], frame: true }, { lines: ['ctx'], color: 3 }],
        footer: 'f',
      },
      false,
      [],
    )
    expect(page.boxes.map(b => [b.name, b.capture, b.color, Boolean(b.border)])).toEqual([
      ['hdr', false, 3, false],
      ['b0', false, 4, false],
      ['body', true, 4, true],
      ['b2', false, 3, false],
      ['ftr', false, 2, false],
    ])
    expect(page.boxes[0]).toMatchObject({ y: HDR.y, h: HDR.h })
    expect(page.boxes.at(-1)).toMatchObject({ y: FTR.y, h: FTR.h })
    // Blocks stack without overlap, inside the content area.
    const mid = page.boxes.slice(1, -1)
    for (let i = 1; i < mid.length; i++)
      expect(mid[i]!.y).toBeGreaterThanOrEqual(mid[i - 1]!.y + mid[i - 1]!.h)
    expect(mid.at(-1)!.y + mid.at(-1)!.h).toBeLessThanOrEqual(FTR.y)
  })

  it('geometry depends on structure, not text: cursor moves and counters are in-place upgrades', () => {
    const a = buildPage(
      { header: ['X'], blocks: [{ lines: ['1 meeting'] }, { lines: ['x'], rows: 2 }], footer: '' },
      true,
      [],
    )
    const b = buildPage(
      { header: ['Y'], blocks: [{ lines: ['2 meetings'] }, { lines: ['x', 'y'], rows: 2 }], footer: 'z' },
      true,
      [],
    )
    expect(layoutKey(a)).toBe(layoutKey(b))
  })

  it('rejects a layout taller than the content area', () => {
    expect(() =>
      buildPage({ header: [], blocks: [{ lines: Array(9).fill('x') }], footer: '' }, false, []),
    ).toThrow(/overflow/)
    expect(CONTENT_H).toBeGreaterThan(200)
  })

  it('header joins parts with " | ", shortens alternatives from the right, keeps DEMO first', () => {
    expect(headerLine(['REC 02:14', ['Omar (Acme)', 'Omar']], false)).toBe('REC 02:14 | Omar (Acme)')
    const long = headerLine(
      ['REVIEW', ['Maximilian (Some Very Long Company Name Holdings)', 'Maximilian']],
      true,
    )
    expect(long).toBe('DEMO | REVIEW | Maximilian')
    const cut = headerLine(['X'.repeat(90)], true)
    expect(cut.startsWith('DEMO | ')).toBe(true)
    expect(textWidth(cut)).toBeLessThanOrEqual(TEXT_W)
  })

  it('footer grammar', () => {
    expect(hints(['Tap', 'choose'], ['Swipe', 'move'], false, ['2x', 'back'])).toBe(
      'Tap choose | Swipe move | 2x back',
    )
  })

  it('cursor: filled triangle on the active row, same-width indent on the others', () => {
    expect(withCursor(['a', 'b'], 1)).toEqual([`${INDENT}a`, `${CURSOR}b`])
    expect(Math.abs(textWidth(INDENT) - textWidth(CURSOR))).toBeLessThanOrEqual(textWidth(' '))
  })

  it('fitting never cuts a word in half and protects suffixes', () => {
    expect(fitWords('short')).toBe('short')
    const w = fitWords('You owe: the complete updated financial model with all appendices and the notes', 300)
    expect(w.endsWith('...')).toBe(true)
    expect(textWidth(w)).toBeLessThanOrEqual(300)
    expect(
      'You owe: the complete updated financial model with all appendices'.startsWith(w.slice(0, -3)),
    ).toBe(true)
    const k = fitKeepTail(
      'You owe: the complete updated financial model with all appendices',
      ' - 12d late',
      300,
    )
    expect(k.endsWith('... - 12d late')).toBe(true)
  })

  it('wrap keeps emails whole across lines; tailWords starts at a word', () => {
    const lines = wrap('To: maximilian.alexander-fitzgerald@some-very-long-company-name.example', 2, 400)
    expect(lines).toHaveLength(2)
    expect(lines.join('')).toBe('To: maximilian.alexander-fitzgerald@some-very-long-company-name.example')
    expect(lines[0]!.startsWith('To: maxim')).toBe(true)
    const t = tailWords(
      'Let us circle back after the board meeting next quarter, okay? Sounds great to me.',
      1,
      300,
    )
    expect(t[0]!.startsWith('...')).toBe(true)
    expect(t[0]!.slice(3).split(' ')[0]).toMatch(/^[A-Za-z,?.]+$/)
    for (const l of t) expect(fits(l, 300 + 8, 27 + 8)).toBe(true)
  })

  it('menu: re-sent per screen, Flip owner only on Review, End session only while live, no exit item', () => {
    // 7 = Zero-touch on/off (D48), on every screen except Undo.
    expect(menuFor('home').map(m => m.id)).toEqual([1, 3, 7, 4, 5])
    expect(menuFor('live').map(m => m.id)).toEqual([2, 7, 4, 5])
    expect(menuFor('conflict').map(m => m.id)).toEqual([2, 7, 4, 5])
    expect(menuFor('review').map(m => m.id)).toEqual([1, 3, 7, 4, 5, 6])
    expect(menuFor('undo').map(m => m.id)).toEqual([4, 5])
    for (const s of ['home', 'live', 'review', 'conflict'] as const)
      for (const m of menuFor(s)) expect(new TextEncoder().encode(m.name).length).toBeLessThanOrEqual(32)
  })
})
