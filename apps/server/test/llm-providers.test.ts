import Anthropic from '@anthropic-ai/sdk'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { ClaudeClient } from '../src/ai/claude.ts'
import { LlmRateLimited, LlmUnavailable } from '../src/ai/llm.ts'
import { cooldownMs, extractJson, OpenRouterClient, pickFreeModel } from '../src/ai/openrouter.ts'
import { loadConfig } from '../src/config.ts'
import { makeLlm } from '../src/services.ts'

// D42: both providers behind one LlmClient, exercised over mocked HTTP (no network).

const log = { info: () => {}, warn: () => {} }
const schema = z.object({ ok: z.boolean(), n: z.number().int() })
const call = { task: 'scheduling' as const, tier: 'fast' as const, system: 'sys', user: 'u', schema, context: null, maxTokens: 100, timeoutMs: 6000 }

type Reply = { status?: number; body: unknown; headers?: Record<string, string> }
function httpStub(replies: Reply[]) {
  const requests: { url: string; init: RequestInit; body: Record<string, unknown> | null }[] = []
  const fn = (async (url: string | URL | Request, init: RequestInit = {}) => {
    requests.push({ url: String(url), init, body: typeof init.body === 'string' ? JSON.parse(init.body) : null })
    const r = replies.shift()
    if (!r) throw new Error('unexpected request')
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json', ...r.headers } })
  }) as typeof fetch
  return { fn, requests }
}

const chat = (content: string) => ({ body: { choices: [{ message: { role: 'assistant', content } }] } })
const models = {
  body: {
    data: [
      { id: 'paid/model', created: 9, pricing: { prompt: '0.1', completion: '0.1' }, supported_parameters: ['response_format', 'structured_outputs'] },
      { id: 'google/gemma-x:free', created: 8, pricing: { prompt: '0', completion: '0' }, supported_parameters: ['response_format', 'structured_outputs'] },
      { id: 'a/json-only:free', created: 7, pricing: { prompt: '0', completion: '0' }, supported_parameters: ['response_format'] },
      { id: 'b/structured:free', created: 5, pricing: { prompt: '0', completion: '0' }, supported_parameters: ['response_format', 'structured_outputs'] },
      { id: 'c/plain:free', created: 10, pricing: { prompt: '0', completion: '0' }, supported_parameters: ['max_tokens'] },
    ],
  },
}

describe('OpenRouterClient', () => {
  it('sends a json_schema response_format with the pinned model and validates the reply with zod', async () => {
    const h = httpStub([chat('```json\n{"ok":true,"n":3}\n```')])
    const c = new OpenRouterClient({ apiKey: 'k', model: 'x/y:free', referer: 'https://hs.example', log, fetchImpl: h.fn })
    expect(await c.generate(call)).toEqual({ ok: true, n: 3 })
    const r = h.requests[0]!
    expect(r.url).toBe('https://openrouter.ai/api/v1/chat/completions')
    expect((r.init.headers as Record<string, string>).authorization).toBe('Bearer k')
    expect(r.body?.model).toBe('x/y:free')
    const rf = r.body?.response_format as { type: string; json_schema: { name: string; schema: { properties: object } } }
    expect(rf.type).toBe('json_schema')
    expect(rf.json_schema.name).toBe('scheduling')
    expect(Object.keys(rf.json_schema.schema.properties)).toEqual(['ok', 'n'])
  })

  it('picks a current :free model from the live list when OPENROUTER_MODEL is unset, once', async () => {
    const h = httpStub([models, chat('{"ok":true,"n":1}'), chat('{"ok":false,"n":2}')])
    const c = new OpenRouterClient({ apiKey: 'k', referer: 'r', log, fetchImpl: h.fn })
    await c.generate(call)
    await c.generate(call)
    expect(h.requests.map(r => r.url)).toEqual([
      'https://openrouter.ai/api/v1/models',
      'https://openrouter.ai/api/v1/chat/completions',
      'https://openrouter.ai/api/v1/chat/completions',
    ])
    expect(h.requests[1]!.body?.model).toBe('b/structured:free')
  })

  it('pickFreeModel skips paid, Google and no-JSON models; prefers structured outputs, then newest', () => {
    expect(pickFreeModel(models.body.data)).toBe('b/structured:free')
    expect(pickFreeModel(models.body.data.filter(m => m.id !== 'b/structured:free'))).toBe('a/json-only:free')
    expect(pickFreeModel([])).toBeNull()
  })

  it('retries once on output that fails validation, then returns null', async () => {
    const h = httpStub([chat('not json'), chat('{"ok":"yes"}')])
    const c = new OpenRouterClient({ apiKey: 'k', model: 'm', referer: 'r', log, fetchImpl: h.fn })
    expect(await c.generate(call)).toBeNull()
    expect(h.requests).toHaveLength(2)
    expect(JSON.stringify(h.requests[1]!.body)).toContain('did not match the required JSON schema')
  })

  it('a 429 is not retried: it cools down and later calls fail without any request', async () => {
    let t = 1_000_000
    const h = httpStub([{ status: 429, body: { error: { code: 429, message: 'free-models-per-min' } }, headers: { 'retry-after': '30' } }, chat('{"ok":true,"n":1}')])
    const c = new OpenRouterClient({ apiKey: 'k', model: 'm', referer: 'r', log, fetchImpl: h.fn, now: () => t })
    const err = await c.generate(call).catch(e => e)
    expect(err).toBeInstanceOf(LlmRateLimited)
    expect((err as LlmRateLimited).retryAfterMs).toBe(30_000)
    expect(h.requests).toHaveLength(1)
    t += 10_000
    for (let i = 0; i < 5; i++) await expect(c.generate(call)).rejects.toBeInstanceOf(LlmRateLimited)
    expect(h.requests).toHaveLength(1) // no tight loop: nothing sent while cooling down
    t += 21_000
    expect(await c.generate(call)).toEqual({ ok: true, n: 1 })
    expect(h.requests).toHaveLength(2)
  })

  it('a 429 reported inside a 200 body also cools down; other errors are LlmUnavailable', async () => {
    const h = httpStub([{ body: { error: { code: 429, message: 'upstream limited' } } }, { status: 502, body: {} }])
    const c = new OpenRouterClient({ apiKey: 'k', model: 'm', referer: 'r', log, fetchImpl: h.fn })
    await expect(c.generate(call)).rejects.toBeInstanceOf(LlmRateLimited)
    const d = new OpenRouterClient({ apiKey: 'k', model: 'm', referer: 'r', log, fetchImpl: httpStub([{ status: 502, body: {} }]).fn })
    const e = await d.generate(call).catch(x => x)
    expect(e).toBeInstanceOf(LlmUnavailable)
    expect(e).not.toBeInstanceOf(LlmRateLimited)
  })

  it('a network error (a stale kept-alive connection) is retried once; a second one is LlmUnavailable', async () => {
    let n = 0
    const flaky = (async () => {
      if (n++ === 0) throw new TypeError('fetch failed')
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true,"n":2}' } }] }), { status: 200 })
    }) as typeof fetch
    expect(await new OpenRouterClient({ apiKey: 'k', model: 'm', referer: 'r', log, fetchImpl: flaky }).generate(call)).toEqual({ ok: true, n: 2 })
    expect(n).toBe(2)
    const down = (async () => {
      throw new TypeError('fetch failed')
    }) as typeof fetch
    await expect(new OpenRouterClient({ apiKey: 'k', model: 'm', referer: 'r', log, fetchImpl: down }).generate(call)).rejects.toThrow(/network error/)
  })

  it('cooldownMs reads Retry-After or X-RateLimit-Reset and clamps', () => {
    const now = 1_800_000_000_000
    expect(cooldownMs(new Headers({ 'retry-after': '12' }), now)).toBe(12_000)
    expect(cooldownMs(new Headers({ 'x-ratelimit-reset': String(now + 90_000) }), now)).toBe(90_000)
    expect(cooldownMs(new Headers(), now)).toBe(60_000)
    expect(cooldownMs(new Headers({ 'retry-after': '0' }), now)).toBe(5_000)
    expect(cooldownMs(new Headers({ 'x-ratelimit-reset': String(now + 9e9) }), now)).toBe(24 * 3_600_000)
  })

  it('extractJson tolerates fences and surrounding prose', () => {
    expect(extractJson('Sure: {"a":1} done')).toEqual({ a: 1 })
    expect(() => extractJson('nothing')).toThrow()
  })
})

describe('ClaudeClient over mocked HTTP', () => {
  const message = (text: string) => ({
    body: {
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'claude-haiku-5-5',
      content: [{ type: 'text', text }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    },
  })
  const client = (h: ReturnType<typeof httpStub>) =>
    new ClaudeClient('k', { fast: 'claude-haiku-5-5', smart: 'claude-sonnet-5-5' }, log, new Anthropic({ apiKey: 'k', fetch: h.fn, maxRetries: 0 }))

  it('posts to /v1/messages with structured output and returns the validated object', async () => {
    const h = httpStub([message('{"ok":true,"n":4}')])
    expect(await client(h).generate(call)).toEqual({ ok: true, n: 4 })
    expect(h.requests[0]!.url).toContain('/v1/messages')
    expect(h.requests[0]!.body?.model).toBe('claude-haiku-5-5')
    expect(h.requests[0]!.body).toHaveProperty('output_config')
  })

  it('a 429 becomes LlmRateLimited with the Retry-After delay', async () => {
    const h = httpStub([{ status: 429, body: { type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }, headers: { 'retry-after': '7' } }])
    const err = await client(h).generate(call).catch(e => e)
    expect(err).toBeInstanceOf(LlmRateLimited)
    expect((err as LlmRateLimited).retryAfterMs).toBe(7000)
  })
})

describe('LLM_PROVIDER', () => {
  it('defaults to anthropic and picks the client by provider and key', () => {
    expect(loadConfig({}).llmProvider).toBe('anthropic')
    expect(makeLlm(loadConfig({ ANTHROPIC_API_KEY: 'a' }), log as never).kind).toBe('claude')
    expect(makeLlm(loadConfig({ LLM_PROVIDER: 'openrouter', OPENROUTER_API_KEY: 'o' }), log as never).kind).toBe('openrouter')
    expect(makeLlm(loadConfig({ LLM_PROVIDER: 'openrouter', ANTHROPIC_API_KEY: 'a' }), log as never).kind).toBe('fake')
    expect(loadConfig({ LLM_PROVIDER: 'openrouter', OPENROUTER_API_KEY: 'o', OPENROUTER_MODEL: 'x/y:free' }).openrouter).toEqual({ apiKey: 'o', model: 'x/y:free', timeoutMs: 15000 })
  })
  it('rejects an unknown provider and requires the OpenRouter key in production', () => {
    expect(() => loadConfig({ LLM_PROVIDER: 'gemini' })).toThrow(/LLM_PROVIDER/)
    const prod = { NODE_ENV: 'production', DATABASE_URL: 'postgres://x', SESSION_SECRET: 's', TOKEN_ENC_KEY: 'ab'.repeat(32), PUBLIC_BASE_URL: 'https://hs.example' }
    expect(() => loadConfig({ ...prod, LLM_PROVIDER: 'openrouter' })).toThrow(/OPENROUTER_API_KEY/)
    expect(loadConfig(prod).llmProvider).toBe('anthropic')
  })
})

describe('S12 on a provider 429 (D42)', () => {
  it('/v1/ask answers 429 with the lens line, not the generic AI error', async () => {
    const { makeTestApp, demoToken, auth } = await import('./helpers.ts')
    const { AI_LIMIT } = await import('../src/ai/llm.ts')
    const limited = { kind: 'openrouter' as const, generate: async () => { throw new LlmRateLimited('limited', 60_000) } }
    const t = await makeTestApp({}, {}, { llm: limited })
    try {
      const token = await demoToken(t)
      const r = await t.app.inject({ method: 'POST', url: '/v1/ask', headers: auth(token), payload: { question: 'What do I owe Lina?' } })
      expect(r.statusCode).toBe(429)
      expect((r.json() as { error: { lens: string } }).error.lens).toBe(AI_LIMIT.ask)
    } finally {
      await t.close()
    }
  })
})

describe('production storage (D43)', () => {
  it('openDb refuses a local PGlite fallback in production', async () => {
    const { openDb } = await import('../src/db/client.ts')
    await expect(openDb({ production: true })).rejects.toThrow(/DATABASE_URL/)
    await expect(openDb({ production: true, pglitePath: '.pglite' })).rejects.toThrow(/DATABASE_URL/)
  })
})
