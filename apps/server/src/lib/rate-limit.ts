/** Fixed-window in-memory rate limiter (single instance server, docs/04). */
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; windowStart: number }>()

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Returns true when the call is allowed (and counts it). */
  take(key: string): boolean {
    const t = this.now()
    const h = this.hits.get(key)
    if (!h || t - h.windowStart >= this.windowMs) {
      this.hits.set(key, { count: 1, windowStart: t })
      this.prune(t)
      return true
    }
    if (h.count >= this.limit) return false
    h.count++
    return true
  }

  private prune(t: number): void {
    if (this.hits.size < 10_000) return
    for (const [k, v] of this.hits) if (t - v.windowStart >= this.windowMs) this.hits.delete(k)
  }
}
