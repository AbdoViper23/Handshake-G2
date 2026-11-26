import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import type { z } from 'zod'
import { LlmRateLimited, LlmUnavailable, type LlmCall, type LlmClient } from './llm.ts'

export interface ClaudeLog {
  info(obj: object, msg: string): void
  warn(obj: object, msg: string): void
}

/**
 * Anthropic Claude via structured outputs (output_config.format), validated with zod (D33).
 * - fast tier (claude-haiku-5-5): effort low, thinking disabled, for live detection latency.
 * - smart tier (claude-sonnet-5-5): effort low, adaptive thinking (cannot be disabled on Sonnet 5.5).
 * No temperature: non-default sampling values are rejected on these models.
 * On a validation failure we retry once with the error appended, then return null (docs/06).
 */
export class ClaudeClient implements LlmClient {
  readonly kind = 'claude' as const
  private readonly client: Anthropic

  constructor(
    apiKey: string,
    private readonly models: { fast: string; smart: string },
    private readonly log: ClaudeLog,
    client?: Anthropic,
  ) {
    this.client = client ?? new Anthropic({ apiKey, maxRetries: 1 })
  }

  async generate<T, C>(call: LlmCall<T, C>): Promise<T | null> {
    const started = Date.now()
    let user = call.user
    for (let attempt = 0; attempt < 2; attempt++) {
      const remaining = call.timeoutMs - (Date.now() - started)
      if (remaining < 500) break // one deadline for the whole call, retries included (P4 review)
      let parsed: T | null
      try {
        parsed = await this.once(call, user, remaining)
      } catch (err) {
        if (err instanceof Anthropic.APIError || err instanceof LlmUnavailable) {
          this.log.warn({ task: call.task, status: (err as { status?: number }).status ?? null, ms: Date.now() - started }, 'claude call failed')
          if (err instanceof Anthropic.RateLimitError) {
            const secs = Number(err.headers?.get?.('retry-after'))
            throw new LlmRateLimited(`claude ${call.task}: rate limited`, Number.isFinite(secs) && secs > 0 ? secs * 1000 : 60_000)
          }
          throw new LlmUnavailable(`claude ${call.task}: ${err.message}`)
        }
        if (!isValidationError(err)) throw err // a bug in our code must not look like "no result"
        // Output did not match the schema.
        this.log.warn({ task: call.task, attempt }, 'claude output failed validation')
        user = `${call.user}\n\nYour previous answer did not match the required JSON schema (${(err as Error).message.slice(0, 200)}). Answer again with valid JSON only.`
        continue
      }
      this.log.info({ task: call.task, ms: Date.now() - started, attempt }, 'claude call ok')
      return parsed
    }
    return null
  }

  private async once<T, C>(call: LlmCall<T, C>, user: string, timeoutMs: number): Promise<T> {
    const fast = call.tier === 'fast'
    const res = await this.client.messages.parse(
      {
        model: fast ? this.models.fast : this.models.smart,
        max_tokens: call.maxTokens,
        system: call.system,
        messages: [{ role: 'user', content: user }],
        output_config: { format: zodOutputFormat(call.schema as z.ZodType<T>), effort: 'low' },
        ...(fast ? { thinking: { type: 'disabled' as const } } : {}),
      },
      // Fast tier: no SDK-level retries, the live latency budget has no room for them.
      { timeout: timeoutMs, maxRetries: fast ? 0 : 1 },
    )
    if (res.stop_reason === 'refusal') throw new LlmUnavailable('refusal')
    if (res.parsed_output === null || res.parsed_output === undefined) throw new OutputInvalid('no parsed output')
    return res.parsed_output as T
  }
}

class OutputInvalid extends Error {}

/** Schema/parse failures of the model output (retryable once). Everything else is rethrown. */
function isValidationError(err: unknown): boolean {
  if (err instanceof OutputInvalid) return true
  const e = err as { name?: string; message?: string }
  if (e.name === 'ZodError' || err instanceof SyntaxError) return true
  return err instanceof Anthropic.AnthropicError && /pars|schema|json|valid/i.test(e.message ?? '')
}
