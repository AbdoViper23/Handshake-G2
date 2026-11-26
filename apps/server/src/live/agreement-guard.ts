import { zonedParts } from '../lib/time.ts'

// D50: zero-touch books with no gesture, so it needs two keys: the model's "mutual" verdict and this deterministic
// check of the transcript. Measured on a free model (OpenRouter), the model alone called one-sided and busy-slot lines
// "mutual" at 0.95; the check is what keeps a wrong booking from happening without a tap.

export const HEDGE = /\b(maybe|perhaps|let me check|not sure|i think|might|possibly|probably|we'?ll see|i'?ll see|could work|i guess)\b/i
export const SARCASM = /\b(oh sure|yeah right|because i love|as if|love working late|can'?t wait to)\b/i
export const RETRACT = /\b(actually,? (no|wait)|wait,? actually|on second thought|can'?t|cannot|won'?t work|doesn'?t work|scratch that|never ?mind)\b/i
export const ACCEPT = /\b(works|work for me|fine|sounds good|deal|perfect|confirmed|yes|yeah|yep|agreed|see you then|it is)\b/i

const WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, noon: 12,
}

/** Times of day named in a line, as minutes after midnight, read in a business context (three = 15:00). */
export function timesSaid(text: string): number[] {
  const out: number[] = []
  const re = /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon|\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?(?!\s*(?:st|nd|rd|th|%|minutes?|min|hours?|days?|weeks?)\b)/gi
  for (const m of text.matchAll(re)) {
    const raw = m[1]!.toLowerCase()
    let h = WORDS[raw] ?? Number(raw)
    if (!Number.isFinite(h) || h < 1 || h > 12) continue
    const min = m[2] ? Number(m[2]) : 0
    const suffix = (m[3] ?? '').toLowerCase()
    if (suffix.startsWith('p') && h < 12) h += 12
    else if (suffix.startsWith('a') && h === 12) h = 0
    else if (!suffix && h >= 1 && h <= 7) h += 12
    out.push(h * 60 + min)
  }
  return out
}

/**
 * The time both speakers agreed on, in minutes after midnight, or null. The latest line must be a plain acceptance
 * (no hedge, sarcasm or retraction) and an earlier line from the OTHER speaker (within the last four) must have put
 * that time on the table. When the latest line names times, the agreed time must be one of them.
 */
export function agreedTimeOnLines(lines: { speaker: string; text: string }[]): number | null {
  const last = lines[lines.length - 1]
  if (!last) return null
  if (HEDGE.test(last.text) || SARCASM.test(last.text) || RETRACT.test(last.text) || !ACCEPT.test(last.text)) return null
  const named = timesSaid(last.text)
  for (let i = lines.length - 2; i >= Math.max(0, lines.length - 5); i--) {
    const l = lines[i]!
    if (l.speaker === last.speaker || HEDGE.test(l.text) || SARCASM.test(l.text)) continue
    const proposed = timesSaid(l.text).filter(t => named.length === 0 || named.includes(t))
    // The latest time the other speaker put forward ("three is taken, how about four?" -> four).
    if (proposed.length > 0) return proposed[proposed.length - 1]!
  }
  return null
}

/** True when both speakers agreed on exactly the time of `start` (see agreedTimeOnLines). */
export function mutualOnLines(lines: { speaker: string; text: string }[], start: Date, tz: string): boolean {
  const p = zonedParts(start, tz)
  return agreedTimeOnLines(lines) === p.hour * 60 + p.minute
}
