import type { MenuItem, PageSpec } from '../bridge/types.ts'
import { fitLine, maxLines, PADDING } from './fit.ts'

// Global layout (docs/03): header / body (event capture) / footer, all left-aligned (D23).

export const HDR = { id: 1, name: 'hdr', x: 0, y: 0, w: 576, h: 40 } as const
export const BODY = { id: 2, name: 'body', x: 0, y: 40, w: 576, h: 204 } as const
export const FTR = { id: 3, name: 'ftr', x: 0, y: 244, w: 576, h: 44 } as const

export const BODY_MAX_LINES = maxLines(BODY.h) // 7 with padding 4 and 27 px lines

export const COLOR = { primary: 4, secondary: 3, hint: 2 } as const

/** What a screen wants shown. Lines are plain text; the layout fits them. */
export interface View {
  header: string[]
  body: string[]
  footer: string
  bodyColor?: number
}

export interface Texts {
  hdr: string
  body: string
  ftr: string
  bodyColor: number
}

/** "DEMO | REC 02:14 | Omar (Acme)". Truncation only ever cuts the end, so DEMO always survives (Hard rule 8). */
export function headerLine(parts: string[], demo: boolean): string {
  const all = demo ? ['DEMO', ...parts] : parts
  return fitLine(all.filter(p => p.length > 0).join(' | '))
}

/** Selection cursor (docs/03): active line "> ", inactive two spaces. */
export function withCursor(items: string[], selected: number): string[] {
  return items.map((s, i) => `${i === selected ? '> ' : '  '}${s}`)
}

export function renderTexts(view: View, demo: boolean): Texts {
  const lines = view.body.slice(0, BODY_MAX_LINES).map(l => fitLine(l))
  return {
    hdr: headerLine(view.header, demo),
    body: lines.join('\n'),
    ftr: fitLine(view.footer),
    bodyColor: view.bodyColor ?? COLOR.primary,
  }
}

export function buildPage(t: Texts, menu: MenuItem[]): PageSpec {
  return {
    boxes: [
      { ...HDR, capture: false, content: t.hdr, color: COLOR.primary, padding: PADDING },
      { ...BODY, capture: true, content: t.body, color: t.bodyColor, padding: PADDING },
      { ...FTR, capture: false, content: t.ftr, color: COLOR.hint, padding: PADDING },
    ],
    menu,
  }
}
