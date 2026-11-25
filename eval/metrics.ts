// Matching rules from eval/README.md. Pure functions, unit tested in eval/metrics.test.ts.

const STOP = new Set(['the', 'a', 'an', 'to', 'of', 'for', 'me', 'you', 'it', 'with', 'on', 'by', 'our', 'your', 'my', 'over', 'up', 'back', 'intro'])

export function tokens(key: string): Set<string> {
  return new Set(
    key
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(w => w.length > 1 && !STOP.has(w))
      .map(w => (w.startsWith('introduc') ? 'introduce' : w)),
  )
}

/** Token overlap |A ∩ B| / min(|A|, |B|); dedupe keys match at >= 0.5. */
export function overlap(a: string, b: string): number {
  const A = tokens(a)
  const B = tokens(b)
  if (A.size === 0 || B.size === 0) return 0
  let n = 0
  for (const x of A) if (B.has(x)) n++
  return n / Math.min(A.size, B.size)
}

export interface ExpItem {
  direction: string
  dedupe_key: string
  due_iso: string | null
}
export interface PredItem {
  direction: string
  dedupe_key: string
  due_day: string | null // YYYY-MM-DD in the case time zone
}

/** Greedy one-to-one matching by key overlap (best first). */
export function matchItems(exp: ExpItem[], pred: PredItem[]): { e: ExpItem; p: PredItem }[] {
  const pairs: { e: ExpItem; p: PredItem; s: number }[] = []
  for (const e of exp) for (const p of pred) {
    const s = overlap(e.dedupe_key, p.dedupe_key)
    if (s >= 0.5) pairs.push({ e, p, s })
  }
  pairs.sort((x, y) => y.s - x.s)
  const usedE = new Set<ExpItem>()
  const usedP = new Set<PredItem>()
  const out: { e: ExpItem; p: PredItem }[] = []
  for (const x of pairs) {
    if (usedE.has(x.e) || usedP.has(x.p)) continue
    usedE.add(x.e)
    usedP.add(x.p)
    out.push({ e: x.e, p: x.p })
  }
  return out
}

export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))] ?? null
}

export const ratio = (a: number, b: number): number | null => (b === 0 ? null : Math.round((a / b) * 1000) / 1000)

/** Etc/GMT zones have inverted signs: +04:00 -> Etc/GMT-4. */
export function tzForOffset(iso: string): string {
  const m = iso.match(/([+-])(\d\d):(\d\d)$/)
  if (!m) return 'UTC'
  const h = Number(m[2])
  if (h === 0) return 'UTC'
  return `Etc/GMT${m[1] === '+' ? '-' : '+'}${h}`
}
