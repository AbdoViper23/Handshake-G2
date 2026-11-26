import type { z } from 'zod'

export type Tier = 'fast' | 'smart'

export type TaskName = 'scheduling' | 'commitments' | 'session' | 'judge' | 'draft' | 'ask'

/**
 * One structured call. `context` is the structured input the prompt was rendered from: the real client ignores it,
 * FakeClaude uses it to produce deterministic outputs without parsing prompt text.
 */
export interface LlmCall<T, C = unknown> {
  task: TaskName
  tier: Tier
  system: string
  user: string
  schema: z.ZodType<T>
  context: C
  maxTokens: number
  /** docs/06: fast 6 s, smart 15 s. */
  timeoutMs: number
}

/** The model provider was unreachable or failed (timeout, 5xx, rate limit, refusal). */
export class LlmUnavailable extends Error {}

/**
 * HTTP 429 from the provider (D42). The client stops calling until `retryAfterMs` has passed: on OpenRouter's free
 * tier failed requests count toward the daily limit, so we never retry in a tight loop. Callers show the S12 line.
 */
export class LlmRateLimited extends LlmUnavailable {
  constructor(
    message: string,
    readonly retryAfterMs: number,
  ) {
    super(message)
  }
}

/** S12 lines for a provider 429 (each says what did not happen). */
export const AI_LIMIT = { ask: 'AI limit reached. No answer. Try later.', live: 'AI limit reached. Not checked. Try later.' } as const

export interface LlmClient {
  readonly kind: 'claude' | 'openrouter' | 'fake'
  /** Returns the validated output, or null when the model's output failed validation twice ("no result"). */
  generate<T, C>(call: LlmCall<T, C>): Promise<T | null>
}

export const TIMEOUTS = { fast: 6000, smart: 15000 } as const
