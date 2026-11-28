import { z } from 'zod'
import { LlmRateLimited, LlmUnavailable, type LlmCall, type LlmClient } from './llm.ts'

export const OPENROUTER_BASE = 'https://openrouter.ai/api/v1'

/** Cool-down after a 429 when the response names no reset time. */
const DEFAULT_COOLDOWN_MS = 60_000
const MIN_COOLDOWN_MS = 5_000
/** A daily free-tier limit resets at midnight UTC: honour it, but never pause longer than a day. */
const MAX_COOLDOWN_MS = 24 * 3_600_000
/** Extra output tokens for a model that must reason before it answers. */
const REASONING_TOKENS = 2000
/** After a failed model-list fetch, wait this long before fetching it again. */
const MODEL_LIST_RETRY_MS = 60_000

export interface OpenRouterLog {
  info(obj: object, msg: string): void
  warn(obj: object, msg: string): void
}

export interface OpenRouterOptions {
  apiKey: string
  /** OPENROUTER_MODEL. Unset: picked at first use from the live model list (pickFreeModel). */
  model?: string
  /** Sent as HTTP-Referer (OpenRouter app attribution); the public URL, never user data. */
  referer: string
  log: OpenRouterLog
  fetchImpl?: typeof fetch
  now?: () => number
  baseUrl?: string
  /** OPENROUTER_TIMEOUT_MS (D54): free models answer in 3 s typically but often take 6-10 s; a late card beats none. */
  minTimeoutMs?: number
}

interface ModelInfo {
  id: string
  created?: number
  pricing?: { prompt?: string; completion?: string }
  supported_parameters?: string[]
}

/**
 * Chooses a current free model from GET /models (D42): id ends in ":free", zero price, supports response_format.
 * Prefers models that also support structured_outputs, then the newest. Google models are skipped (Track 04 rule:
 * no Gemini). Returns null when nothing qualifies.
 */
export function pickFreeModel(models: ModelInfo[]): string | null {
  const free = models.filter(
    m =>
      m.id.endsWith(':free') &&
      !m.id.startsWith('google/') &&
      m.pricing?.prompt === '0' &&
      m.pricing?.completion === '0' &&
      (m.supported_parameters ?? []).includes('response_format'),
  )
  const score = (m: ModelInfo) => ((m.supported_parameters ?? []).includes('structured_outputs') ? 1 : 0)
  free.sort((a, b) => score(b) - score(a) || (b.created ?? 0) - (a.created ?? 0))
  return free[0]?.id ?? null
}

/** Milliseconds until the provider lets us call again, from Retry-After or X-RateLimit-Reset (epoch ms). */
export function cooldownMs(headers: Headers, now: number): number {
  let ms = DEFAULT_COOLDOWN_MS
  const retryAfter = headers.get('retry-after')
  const reset = headers.get('x-ratelimit-reset')
  if (retryAfter && Number.isFinite(Number(retryAfter))) ms = Number(retryAfter) * 1000
  else if (retryAfter && !Number.isNaN(Date.parse(retryAfter))) ms = Date.parse(retryAfter) - now
  else if (reset && Number.isFinite(Number(reset))) {
    const n = Number(reset)
    ms = (n < 1e11 ? n * 1000 : n) - now // seconds or milliseconds since epoch
  }
  return Math.min(MAX_COOLDOWN_MS, Math.max(MIN_COOLDOWN_MS, ms))
}

/** Pulls the JSON object out of a chat reply (some models wrap it in a code fence or add a sentence). */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  const body = (fenced?.[1] ?? text).trim()
  try {
    return JSON.parse(body)
  } catch {
    const a = body.indexOf('{')
    const b = body.lastIndexOf('}')
    if (a >= 0 && b > a) return JSON.parse(body.slice(a, b + 1))
    throw new SyntaxError('no JSON object in reply')
  }
}

/**
 * OpenRouter chat completions with structured JSON output (response_format json_schema), validated with zod (D42).
 * Same contract as ClaudeClient: one deadline per call, one retry when the output fails validation, null after that.
 * A 429 starts a cool-down: until it ends every call fails at once with LlmRateLimited and no request is sent.
 */
export class OpenRouterClient implements LlmClient {
  readonly kind = 'openrouter' as const
  private model: string | undefined
  private modelRetryAt = 0
  private coolUntil = 0
  /** Models that reject `reasoning: {enabled: false}` (learned from their error, once per process). */
  private readonly reasoningRequired = new Set<string>()
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number
  private readonly base: string

  constructor(private readonly o: OpenRouterOptions) {
    this.model = o.model
    this.fetchImpl = o.fetchImpl ?? ((...a) => fetch(...a))
    this.now = o.now ?? Date.now
    this.base = (o.baseUrl ?? OPENROUTER_BASE).replace(/\/+$/, '')
  }

  async generate<T, C>(input: LlmCall<T, C>): Promise<T | null> {
    const call = { ...input, timeoutMs: Math.max(input.timeoutMs, this.o.minTimeoutMs ?? 0) }
    const started = this.now()
    if (started < this.coolUntil) {
      throw new LlmRateLimited(`openrouter ${call.task}: cooling down`, this.coolUntil - started)
    }
    const model = await this.resolveModel(call.timeoutMs)
    let user = call.user
    for (let attempt = 0; attempt < 2; attempt++) {
      const remaining = call.timeoutMs - (this.now() - started)
      if (remaining < 500) break
      let text: string
      try {
        text = await this.once(call, model, user, remaining)
      } catch (err) {
        if (err instanceof LlmUnavailable) {
          this.o.log.warn({ task: call.task, model, err: err.message, ms: this.now() - started }, 'openrouter call failed')
        }
        throw err
      }
      const parsed = (() => {
        try {
          return call.schema.safeParse(extractJson(text))
        } catch (e) {
          return { success: false as const, error: e as Error }
        }
      })()
      if (parsed.success) {
        this.o.log.info({ task: call.task, model, ms: this.now() - started, attempt }, 'openrouter call ok')
        return parsed.data
      }
      // Which fields failed (paths and zod codes only, never the model's text).
      const issues = 'issues' in parsed.error ? (parsed.error as { issues: { path: PropertyKey[]; code: string }[] }).issues.slice(0, 5).map(i => `${i.path.join('.')}:${i.code}`) : [String(parsed.error.message).slice(0, 60)]
      this.o.log.warn({ task: call.task, model, attempt, issues }, 'openrouter output failed validation')
      user = `${call.user}\n\nYour previous answer did not match the required JSON schema (${String(parsed.error.message).slice(0, 200)}). Answer again with valid JSON only.`
    }
    return null
  }

  private async resolveModel(timeoutMs: number): Promise<string> {
    if (this.model) return this.model
    if (this.now() < this.modelRetryAt) throw new LlmUnavailable('openrouter: no free model (model list unavailable)')
    try {
      const res = await this.http(`${this.base}/models`, { method: 'GET' }, Math.min(timeoutMs, 5000))
      const body = (await res.json().catch(() => null)) as { data?: ModelInfo[] } | null
      const id = res.ok && Array.isArray(body?.data) ? pickFreeModel(body.data) : null
      if (!id) throw new LlmUnavailable('openrouter: no free model with JSON output in the model list')
      this.model = id
      this.o.log.info({ model: id }, 'openrouter model picked from the live list (set OPENROUTER_MODEL to pin one)')
      return id
    } catch (err) {
      this.modelRetryAt = this.now() + MODEL_LIST_RETRY_MS
      throw err instanceof LlmUnavailable ? err : new LlmUnavailable(`openrouter: model list: ${(err as Error).message}`)
    }
  }

  private async once<T, C>(call: LlmCall<T, C>, model: string, user: string, timeoutMs: number): Promise<string> {
    const mustReason = this.reasoningRequired.has(model)
    const schema = z.toJSONSchema(call.schema, { io: 'output', unrepresentable: 'any' }) as Record<string, unknown>
    delete schema.$schema
    const res = await this.http(
      `${this.base}/chat/completions`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.o.apiKey}`,
          'content-type': 'application/json',
          'HTTP-Referer': this.o.referer,
          'X-Title': 'Handshake',
        },
        body: JSON.stringify({
          model,
          // A model that must reason gets room for it, or it returns no content at all.
          max_tokens: mustReason ? call.maxTokens + REASONING_TOKENS : call.maxTokens,
          messages: [
            {
              role: 'system',
              content: `${call.system}\n\nReply with one JSON object that matches this JSON schema, and nothing else:\n${JSON.stringify(schema)}`,
            },
            { role: 'user', content: user },
          ],
          response_format: { type: 'json_schema', json_schema: { name: call.task, strict: false, schema } },
          // Free reasoning models can spend the whole token budget thinking and return no content (seen with
          // ERNIE 5.5 Flash): the fast detectors run without reasoning, drafting with a little.
          reasoning: call.tier === 'fast' && !mustReason ? { enabled: false } : { effort: 'low' },
        }),
      },
      timeoutMs,
    )
    if (res.status === 429) throw this.limited(call.task, res.headers)
    const body = (await res.json().catch(() => null)) as {
      error?: { code?: number | string; message?: string }
      choices?: { message?: { content?: string | null; refusal?: string | null } }[]
    } | null
    // OpenRouter can also report an upstream error (including 429) inside a 200 body.
    if (body?.error) {
      if (Number(body.error.code) === 429) throw this.limited(call.task, res.headers)
      // Some free models cannot turn reasoning off: remember it and ask again once, with low effort.
      if (!mustReason && /reasoning is mandatory/i.test(String(body.error.message ?? ''))) {
        this.reasoningRequired.add(model)
        return this.once(call, model, user, timeoutMs)
      }
      throw new LlmUnavailable(`openrouter ${call.task}: ${String(body.error.message ?? body.error.code).slice(0, 120)}`)
    }
    if (!res.ok) throw new LlmUnavailable(`openrouter ${call.task}: HTTP ${res.status}`)
    const msg = body?.choices?.[0]?.message
    if (msg?.refusal) throw new LlmUnavailable('refusal')
    return typeof msg?.content === 'string' ? msg.content : ''
  }

  private limited(task: string, headers: Headers): LlmRateLimited {
    const ms = cooldownMs(headers, this.now())
    this.coolUntil = this.now() + ms
    return new LlmRateLimited(`openrouter ${task}: rate limited for ${Math.round(ms / 1000)} s`, ms)
  }

  private async http(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          return await this.fetchImpl(url, { ...init, signal: ctrl.signal })
        } catch (e) {
          if ((e as Error).name === 'AbortError') throw new LlmUnavailable('openrouter: timeout')
          // D55: a kept-alive connection the server already closed fails before the request is sent; one retry on a
          // fresh connection (the request never reached the model, so it costs nothing).
          if (attempt === 0) continue
          throw new LlmUnavailable('openrouter: network error')
        }
      }
    } finally {
      clearTimeout(timer)
    }
  }
}
