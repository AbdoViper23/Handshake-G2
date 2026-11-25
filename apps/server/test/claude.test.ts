import Anthropic from '@anthropic-ai/sdk'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { ClaudeClient } from '../src/ai/claude.ts'
import { LlmUnavailable } from '../src/ai/llm.ts'

const log = { info: () => {}, warn: () => {} }
const call = { task: 'scheduling' as const, tier: 'fast' as const, system: 's', user: 'u', schema: z.object({ ok: z.boolean() }), context: null, maxTokens: 100, timeoutMs: 6000 }

function fakeClient(responses: (() => unknown)[]) {
  const requests: unknown[] = []
  const client = {
    messages: {
      parse: async (req: unknown, opts: unknown) => {
        requests.push({ req, opts })
        const r = responses.shift()
        if (!r) throw new Error('no more responses')
        return r()
      },
    },
  } as unknown as Anthropic
  return { client, requests }
}

describe('ClaudeClient (structured outputs, D33)', () => {
  it('sends structured output format, low effort, disabled thinking on the fast tier, no temperature', async () => {
    const f = fakeClient([() => ({ stop_reason: 'end_turn', parsed_output: { ok: true } })])
    const c = new ClaudeClient('k', { fast: 'claude-haiku-5-5', smart: 'claude-sonnet-5-5' }, log, f.client)
    expect(await c.generate(call)).toEqual({ ok: true })
    const { req, opts } = f.requests[0] as { req: Record<string, unknown>; opts: { timeout: number } }
    expect(req.model).toBe('claude-haiku-5-5')
    expect(req.thinking).toEqual({ type: 'disabled' })
    expect(req).not.toHaveProperty('temperature')
    expect(req).not.toHaveProperty('tool_choice')
    expect((req.output_config as { effort: string }).effort).toBe('low')
    expect(opts.timeout).toBe(6000)
  })
  it('retries once with the validation error, then gives "no result"', async () => {
    const bad = () => ({ stop_reason: 'end_turn', parsed_output: null })
    const f = fakeClient([bad, bad])
    const c = new ClaudeClient('k', { fast: 'f', smart: 's' }, log, f.client)
    expect(await c.generate(call)).toBeNull()
    expect(f.requests).toHaveLength(2)
    expect(JSON.stringify(f.requests[1])).toContain('did not match the required JSON schema')
  })
  it('API errors and refusals become LlmUnavailable', async () => {
    const f = fakeClient([() => { throw new Anthropic.RateLimitError(429, undefined, 'rate', new Headers()) }])
    await expect(new ClaudeClient('k', { fast: 'f', smart: 's' }, log, f.client).generate(call)).rejects.toBeInstanceOf(LlmUnavailable)
    const r = fakeClient([() => ({ stop_reason: 'refusal', parsed_output: null })])
    await expect(new ClaudeClient('k', { fast: 'f', smart: 's' }, log, r.client).generate({ ...call, tier: 'smart' })).rejects.toBeInstanceOf(LlmUnavailable)
    expect((r.requests[0] as { req: Record<string, unknown> }).req).not.toHaveProperty('thinking')
  })
})
