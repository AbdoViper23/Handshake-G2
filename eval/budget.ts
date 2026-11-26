// Eval-only wrapper around an LlmClient for free-tier providers (OpenRouter :free = 50 requests a day):
// - caches every answer by (model, task, system prompt, user prompt), so a run can be continued another day and an
//   unchanged prompt is never paid for twice (eval/.cache/, gitignored);
// - paces real calls (one every EVAL_MIN_INTERVAL_MS, default 3.2 s = under 20 a minute);
// - stops cleanly after EVAL_MAX_CALLS real calls or on a long rate-limit window (the daily cap), never retrying in a
//   tight loop; a short 429 window is waited out once.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { LlmRateLimited, type LlmCall, type LlmClient } from '../apps/server/src/ai/llm.ts'

export class BudgetStop extends Error {}

const SHORT_WAIT_MAX_MS = 120_000

export class EvalLlm implements LlmClient {
  readonly kind: LlmClient['kind']
  calls = 0
  cached = 0
  private last = 0
  private readonly cache: Record<string, unknown>
  private readonly file: string

  constructor(
    private readonly inner: LlmClient,
    private readonly model: string,
    private readonly opts: { maxCalls: number; minIntervalMs: number; cacheDir: string; useCache: boolean },
  ) {
    this.kind = inner.kind
    mkdirSync(opts.cacheDir, { recursive: true })
    this.file = join(opts.cacheDir, `${model.replace(/[^a-z0-9._-]+/gi, '_')}.json`)
    this.cache = opts.useCache && existsSync(this.file) ? (JSON.parse(readFileSync(this.file, 'utf8')) as Record<string, unknown>) : {}
  }

  async generate<T, C>(call: LlmCall<T, C>): Promise<T | null> {
    const key = createHash('sha256').update(JSON.stringify([this.model, call.task, call.system, call.user])).digest('hex')
    if (this.opts.useCache && key in this.cache) {
      this.cached++
      const hit = this.cache[key]
      if (hit === null) return null
      const parsed = call.schema.safeParse(hit)
      if (parsed.success) return parsed.data
    }
    for (let attempt = 0; ; attempt++) {
      if (this.calls >= this.opts.maxCalls) throw new BudgetStop(`call budget of ${this.opts.maxCalls} used`)
      const wait = this.last + this.opts.minIntervalMs - Date.now()
      if (wait > 0) await new Promise(r => setTimeout(r, wait))
      this.last = Date.now()
      this.calls++
      try {
        const v = await this.inner.generate(call)
        this.cache[key] = v
        writeFileSync(this.file, JSON.stringify(this.cache))
        return v
      } catch (err) {
        if (err instanceof LlmRateLimited) {
          if (attempt > 0 || err.retryAfterMs > SHORT_WAIT_MAX_MS) throw new BudgetStop(`rate limited for ${Math.round(err.retryAfterMs / 60_000)} min (daily cap?)`)
          await new Promise(r => setTimeout(r, err.retryAfterMs + 1000))
          continue
        }
        throw err
      }
    }
  }
}
