import { describe, expect, it } from 'vitest'
import { MockBridge } from '../src/bridge/mock.ts'
import { buildState, GALLERY } from '../src/dev/gallery.ts'
import * as COPY from '../src/ui/copy.ts'
import { fits, textWidth } from '../src/ui/fit.ts'
import { buildPage, CONTENT_H, contentHeight, FRAME_W, TEXT_W } from '../src/ui/layout.ts'
import { menuFor } from '../src/ui/menu.ts'

// QG5 + UX audit: every lens state (the dev gallery: real screen code on docs/13 values and worst-case long
// values) fits its containers with the LVGL glyph metrics (@evenrealities/pretext). No string may overflow.

const pages = GALLERY.map(st => {
  const { app, screen } = buildState(new MockBridge(), st)
  const view = screen.view()
  return { st, view, page: buildPage(view, app.demo, menuFor(screen.name, app.live !== null)) }
})

/** States that deliberately use worst-case values: only these may show "...". */
const LONG = /long|worst/

describe('every lens state fits (font-measurement)', () => {
  it('covers every screen', () => {
    const screens = new Set(pages.map(p => p.st.name.split('-')[0]))
    for (const s of [
      'pair',
      'onboarding',
      'home',
      'live',
      'conflict',
      'slot',
      'review',
      'person',
      'close',
      'undo',
      'receipt',
      'note',
      'ask',
      'status',
      'verified',
      'auto',
      'zero',
      'fix',
      'nudge',
    ])
      expect(screens, s).toContain(s)
    expect(pages.length).toBeGreaterThanOrEqual(70)
  })

  for (const { st, view, page } of pages) {
    it(st.name, () => {
      expect(contentHeight(view.blocks)).toBeLessThanOrEqual(CONTENT_H)
      for (const b of page.boxes) {
        const inset = b.padding + (b.border?.width ?? 0)
        expect(fits(b.content, b.w, b.h, inset), `${st.name}/${b.name}: ${b.content}`).toBe(true)
        expect(b.content.length, 'firmware text limit').toBeLessThan(1000)
      }
      expect(page.boxes.filter(b => b.capture)).toHaveLength(1)
      const hdr = page.boxes.find(b => b.name === 'hdr')!.content
      if (st.demo !== false) expect(hdr.startsWith('DEMO | '), `${st.name} header: ${hdr}`).toBe(true)
      // Key words are never cut in normal states; only the deliberate worst cases may show "...".
      if (!LONG.test(st.name)) {
        const cut = page.boxes.flatMap(b => b.content.split('\n')).filter(l => l.endsWith('...'))
        const allowed = cut.filter(l =>
          /Checking|Starting|Writing|Loading|Getting|Wrapping|Booking|Saving|Thinking|Reconnecting|Waiting|Retrying|Waking|Undoing|Updating|not booking/.test(
            l,
          ),
        )
        expect(
          cut.filter(l => !allowed.includes(l)),
          st.name,
        ).toEqual([])
      }
    })
  }

  it('one footer grammar: "<Gesture> <verb>" joined by " | ", gestures in the order Tap, Swipe, Hold, Release, 2x', () => {
    const order = ['Tap', 'Swipe', 'Hold', 'Release', '2x']
    for (const { st, page } of pages) {
      const ftr = page.boxes.find(b => b.name === 'ftr')!.content
      const parts = ftr.split(' | ')
      if (!order.includes(parts[0]!.split(' ')[0]!)) {
        // Non-interactive states (working, wrapping up) say what happens next instead.
        expect(ftr, st.name).toMatch(/^[A-Z][a-z]/)
        continue
      }
      const gestures = parts.map(p => p.split(' ')[0]!)
      for (const g of gestures) expect(order, `${st.name}: ${ftr}`).toContain(g)
      expect(
        [...gestures].sort((a, b) => order.indexOf(a) - order.indexOf(b)),
        `${st.name}: ${ftr}`,
      ).toEqual(gestures)
      expect(ftr, st.name).not.toMatch(/:/)
    }
  })

  it('every fixed string in copy.ts fits one lens line', () => {
    const walk = (v: unknown, path: string, out: [string, string][]) => {
      if (typeof v === 'string') out.push([path, v])
      else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`, out))
      else if (v && typeof v === 'object')
        for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`, out)
      return out
    }
    const strings = walk(COPY, 'copy', [])
    expect(strings.length).toBeGreaterThan(60)
    // Long paragraphs (onboarding bodies) are wrapped by the screen; everything else is one line.
    for (const [path, s] of strings)
      if (!/\.body$|\.demo$|\.live$/.test(path))
        expect(textWidth(s), `${path}: ${s}`).toBeLessThanOrEqual(TEXT_W)
  })

  it('copy functions stay inside a frame line with realistic long values', () => {
    const long = 'Maximilian'
    const samples = [
      COPY.CARD.clash('Wed 12:30 PM', long),
      COPY.CARD.option({ id: '1', kind: 'book_free', label: 'Free: 11:00 AM', startAt: null }, long),
      COPY.CARD.option({ id: '2', kind: 'keep', label: `Keep ${long}, skip`, startAt: null }, long),
      COPY.LIVE.reconnecting,
      COPY.REVIEW.invites(1, long),
      COPY.CLOSE.countdown(2),
      COPY.CLOSE.kept(120, 125, long),
      COPY.HOME.counts(99, 99, 99, 120),
      COPY.PERSON.keptRate(120, 125, long),
    ]
    for (const s of samples) expect(textWidth(s), s).toBeLessThanOrEqual(FRAME_W)
  })
})
