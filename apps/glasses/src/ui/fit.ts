import { getTextWidth, measureTextWrap, pxTruncate } from '@evenrealities/pretext'

// Pixel-accurate fitting with the LVGL glyph widths (font-measurement skill). Line height is fixed at 27 px.

export const SCREEN_W = 576
export const LINE_H = 27
export const PADDING = 4
/** Inner text width with padding 4 on each side, minus a small safety margin. */
export const INNER_W = SCREEN_W - 2 * PADDING - 8

export function textWidth(s: string): number {
  return getTextWidth(s)
}

/** Single line that never wraps: truncated with "..." when too wide. */
export function fitLine(s: string, maxPx = INNER_W): string {
  return pxTruncate(s.replace(/\n/g, ' '), maxPx)
}

export function maxLines(containerH: number, padding = PADDING): number {
  return Math.floor((containerH - 2 * padding) / LINE_H)
}

/** true when `text` renders within the box without wrapping past `maxLines` (used by the text-fit tests). */
export function fits(text: string, containerW: number, containerH: number, padding = PADDING): boolean {
  const innerW = containerW - 2 * padding
  const lines = text.split('\n')
  const total = lines.reduce((n, l) => n + measureTextWrap(l.length === 0 ? ' ' : l, innerW).lineCount, 0)
  return total <= maxLines(containerH, padding)
}
