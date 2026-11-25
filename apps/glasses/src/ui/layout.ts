import type { MenuItem, PageSpec, TextBox } from '../bridge/types.ts'
import { firstFit, fitLine, LINE_H, SAFETY, SCREEN_W, textWidth } from './fit.ts'

// Lens layout (docs/03, docs/UX-AUDIT.md): a dim header line, stacked content blocks, a dimmer footer line.
// Each block is its own text container, so each can have its own brightness and an optional frame.
// Exactly one block captures input. Geometry depends only on the block structure (rows, frames), never on
// the text, so cursor moves, counters and timers are flicker-free in-place upgrades (textContainerUpgrade).

export const COLOR = { primary: 4, secondary: 3, hint: 2 } as const

const HDR_PAD = 3
const BLOCK_PAD = 3
const FRAME = { width: 2, color: 8, radius: 6 } as const
const FRAME_PAD = 4
const FRAME_X = 2
const GAP = 2

export const HDR = { id: 1, name: 'hdr', x: 0, y: 0, w: SCREEN_W, h: LINE_H + 2 * HDR_PAD + 1 } as const
export const FTR = {
  id: 3,
  name: 'ftr',
  x: 0,
  y: 288 - (LINE_H + 2 * HDR_PAD + 1),
  w: SCREEN_W,
  h: LINE_H + 2 * HDR_PAD + 1,
} as const
export const CONTENT_TOP = HDR.h + 1
export const CONTENT_BOTTOM = FTR.y - 1

/** Usable text width of a plain block and of a framed block (what screens fit their lines to). */
export const TEXT_W = SCREEN_W - 2 * BLOCK_PAD - SAFETY
export const FRAME_W = SCREEN_W - 2 * FRAME_X - 2 * (FRAME.width + FRAME_PAD) - SAFETY

export interface Block {
  /** One entry per row. Lines are fitted (never wrapped by the firmware). Use wrap() for multi-row text. */
  lines: string[]
  /** Brightness 0-4 (default primary). */
  color?: number
  /** Reserved rows; keeps the geometry stable while the text changes (default: lines.length, min 1). */
  rows?: number
  /** Rounded frame around the block: the decision block on Conflict, Review, Close and Undo. */
  frame?: boolean
  /** Receives input. Default: the first framed block, else the first block. */
  capture?: boolean
}

/** A header part, or alternatives from longest to shortest ("Omar (Acme)", "Omar"). */
export type HeaderPart = string | string[]

/** What a screen wants shown. */
export interface View {
  header: HeaderPart[]
  blocks: Block[]
  footer: string
}

const blockHeight = (b: Block) => rowsOf(b) * LINE_H + 2 * (b.frame ? FRAME.width + FRAME_PAD : BLOCK_PAD)
const rowsOf = (b: Block) => Math.max(1, b.rows ?? b.lines.length)

/** Total content height in px (tests assert it stays inside the content area). */
export function contentHeight(blocks: Block[]): number {
  return blocks.reduce((h, b, i) => h + blockHeight(b) + (i > 0 ? GAP : 0), 0)
}
export const CONTENT_H = CONTENT_BOTTOM - CONTENT_TOP

/**
 * "DEMO | REC 02:14 | Omar (Acme)". Parts fall back to shorter alternatives from the right, then the line is
 * cut at the end. DEMO is first and can never be cut (Hard rule 8).
 */
export function headerLine(parts: HeaderPart[], demo: boolean, maxPx = TEXT_W): string {
  const alts = parts.map(p => (Array.isArray(p) ? p : [p])).filter(a => a.length > 0 && a[0] !== '')
  const all = demo ? [['DEMO'], ...alts] : alts
  const pick = all.map(() => 0)
  const join = () => all.map((a, i) => a[pick[i]!]!).join(' | ')
  for (let i = all.length - 1; i >= 0; i--) {
    while (textWidth(join()) > maxPx && pick[i]! < all[i]!.length - 1) pick[i]!++
    if (textWidth(join()) <= maxPx) return join()
  }
  return fitLine(join(), maxPx)
}

/** Footer hints, one grammar everywhere: "Tap choose | Swipe move | 2x back". */
export function hints(...pairs: (readonly [string, string] | null | false)[]): string {
  return pairs
    .filter((p): p is readonly [string, string] => Boolean(p))
    .map(([g, v]) => `${g} ${v}`)
    .join(' | ')
}

/** Cursor (render lab: the filled triangle reads at a glance); inactive rows are indented by the same width. */
export const CURSOR = '▶ '
const SPACE_W = textWidth(' ') || 1
export const INDENT = ' '.repeat(Math.max(2, Math.round(textWidth(CURSOR) / SPACE_W)))

export function withCursor(items: string[], selected: number, maxPx = FRAME_W): string[] {
  return items.map((s, i) => fitLine(`${i === selected ? CURSOR : INDENT}${s}`, maxPx))
}

/** Lays out the view into containers. Throws when the blocks do not fit (caught by the text-fit tests). */
export function buildPage(view: View, demo: boolean, menu: MenuItem[]): PageSpec {
  const blocks = view.blocks.length > 0 ? view.blocks : [{ lines: [' '] }]
  let cap = blocks.findIndex(b => b.capture)
  if (cap < 0)
    cap = Math.max(
      0,
      blocks.findIndex(b => b.frame),
    )
  if (contentHeight(blocks) > CONTENT_H)
    throw new Error(`layout overflow: ${contentHeight(blocks)} > ${CONTENT_H}`)
  const boxes: TextBox[] = [
    {
      ...HDR,
      capture: false,
      content: headerLine(view.header, demo),
      color: COLOR.secondary,
      padding: HDR_PAD,
    },
  ]
  let y = CONTENT_TOP
  let next = 4
  blocks.forEach((b, i) => {
    const h = blockHeight(b)
    const width = b.frame ? FRAME_W : TEXT_W
    const lines = b.lines.slice(0, rowsOf(b)).map(l => fitLine(l, width))
    const box: TextBox = {
      id: i === cap ? 2 : next++,
      name: i === cap ? 'body' : `b${i}`,
      x: b.frame ? FRAME_X : 0,
      y,
      w: b.frame ? SCREEN_W - 2 * FRAME_X : SCREEN_W,
      h,
      capture: i === cap,
      content: lines.join('\n') || ' ',
      color: b.color ?? COLOR.primary,
      padding: b.frame ? FRAME_PAD : BLOCK_PAD,
      ...(b.frame ? { border: { ...FRAME } } : {}),
    }
    boxes.push(box)
    y += h + GAP
  })
  boxes.push({
    ...FTR,
    capture: false,
    content: fitLine(view.footer, TEXT_W) || ' ',
    color: COLOR.hint,
    padding: HDR_PAD,
  })
  return { boxes, menu }
}

/** Structure only (ids, geometry, frames, capture): equal keys mean in-place upgrades are enough. */
export function layoutKey(page: PageSpec): string {
  return page.boxes
    .map(b => `${b.id}:${b.name}:${b.x},${b.y},${b.w},${b.h}:${b.capture ? 1 : 0}:${b.border ? 1 : 0}`)
    .join('|')
}

/** Picks the longest label that fits a block line ("Omar (Acme)" or "Omar"). */
export function fitAlt(alternatives: string[], frame = false): string {
  return firstFit(alternatives, frame ? FRAME_W : TEXT_W)
}
