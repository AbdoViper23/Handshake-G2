import { getTextWidth, measureTextWrap, pxTruncate } from '@evenrealities/pretext'

// Pixel-accurate fitting with the LVGL glyph widths (font-measurement skill). Line height is fixed at 27 px.

export const SCREEN_W = 576
export const LINE_H = 27
export const PADDING = 4
/** Safety margin kept free on the right of every line (LVGL kerning and simulator differences). */
export const SAFETY = 8
/** Inner text width with padding 4 on each side, minus the safety margin. */
export const INNER_W = SCREEN_W - 2 * PADDING - SAFETY
const ELLIPSIS = '...'

export function textWidth(s: string): number {
  return getTextWidth(s)
}

/** Single line that never wraps: truncated with "..." when too wide. */
export function fitLine(s: string, maxPx = INNER_W): string {
  return pxTruncate(s.replace(/\n/g, ' '), maxPx)
}

/** Like fitLine, but cuts at a word boundary when one is close, so words are never cut in half. */
export function fitWords(s: string, maxPx = INNER_W): string {
  const t = s.replace(/\n/g, ' ')
  if (textWidth(t) <= maxPx) return t
  const words = t.split(' ')
  for (let n = words.length - 1; n > 0; n--) {
    const cand = `${words
      .slice(0, n)
      .join(' ')
      .replace(/[\s,;:.-]+$/, '')}${ELLIPSIS}`
    if (textWidth(cand) <= maxPx) {
      // A single huge first word would leave almost nothing: fall back to a hard cut then.
      return n === 1 && textWidth(cand) < maxPx / 3 ? pxTruncate(t, maxPx) : cand
    }
  }
  return pxTruncate(t, maxPx)
}

/** `head` shortened at a word boundary so that `head + tail` fits: protects suffixes like " - 1d late". */
export function fitKeepTail(head: string, tail: string, maxPx = INNER_W): string {
  if (textWidth(head + tail) <= maxPx) return head + tail
  const room = maxPx - textWidth(tail)
  if (room < textWidth(`ab${ELLIPSIS}`)) return fitLine(head + tail, maxPx)
  return fitWords(head, room) + tail
}

/** First of `alternatives` (longest to shortest) that fits; the last one is truncated if nothing fits. */
export function firstFit(alternatives: string[], maxPx = INNER_W): string {
  for (const a of alternatives) if (textWidth(a) <= maxPx) return a
  return fitWords(alternatives[alternatives.length - 1] ?? '', maxPx)
}

/**
 * Word-wraps `text` into at most `rows` lines of `maxPx`. Words longer than a line (emails, file names) are
 * broken by width. The last line ends with "..." only when the text needs more rows.
 */
export function wrap(text: string, rows: number, maxPx = INNER_W): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ')
  const lines: string[] = []
  let cur = ''
  const push = (l: string) => lines.push(l)
  for (const w of words) {
    const cand = cur ? `${cur} ${w}` : w
    if (textWidth(cand) <= maxPx) {
      cur = cand
      continue
    }
    if (textWidth(w) <= maxPx) {
      if (cur) push(cur)
      cur = w
      continue
    }
    // A word wider than a line (email, file name): fill the current line, then break by width.
    let buf = cur ? `${cur} ` : ''
    for (const ch of w) {
      if (textWidth(buf + ch) > maxPx) {
        push(buf)
        buf = ''
      }
      buf += ch
    }
    cur = buf
  }
  if (cur) push(cur)
  if (lines.length <= rows) return lines
  const kept = lines.slice(0, rows)
  kept[rows - 1] = fitLine(`${kept[rows - 1]} ${lines[rows]}`, maxPx)
  if (!kept[rows - 1]!.endsWith(ELLIPSIS)) kept[rows - 1] = fitLine(`${kept[rows - 1]}${ELLIPSIS}`, maxPx)
  return kept
}

/** The end of `text` (whole words, starting with "...") that fits in `rows` lines: a live transcript tail. */
export function tailWords(text: string, rows: number, maxPx = INNER_W): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  for (let start = 0; start < words.length; start++) {
    const body = words.slice(start).join(' ')
    const t = start === 0 ? body : `${ELLIPSIS}${body}`
    const lines = wrap(t, rows + 1, maxPx)
    if (lines.length <= rows) return lines
  }
  return wrap(words[words.length - 1] ?? '', rows, maxPx)
}

export function maxLines(containerH: number, inset = PADDING): number {
  return Math.floor((containerH - 2 * inset) / LINE_H)
}

/** true when `text` renders within the box without wrapping past its lines (used by the text-fit tests). */
export function fits(text: string, containerW: number, containerH: number, inset = PADDING): boolean {
  const innerW = containerW - 2 * inset
  const lines = text.split('\n')
  const total = lines.reduce((n, l) => n + measureTextWrap(l.length === 0 ? ' ' : l, innerW).lineCount, 0)
  return total <= maxLines(containerH, inset)
}
