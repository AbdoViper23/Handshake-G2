import { describe, expect, it } from 'vitest'
import { App, WAKE } from '../src/app.ts'
import { MockBridge } from '../src/bridge/mock.ts'
import { fakeFetch, FakeEnv, flush, sampleHome } from './harness.ts'

// D44: Render free spins down when idle; the lens says so and retries with backoff for up to 90 s.

type Health = 'up' | 'hang' | 'fail'

function setup(health: () => Health) {
  const bridge = new MockBridge()
  const env = new FakeEnv()
  bridge.storage.set('hs.deviceToken', 'tok')
  bridge.storage.set('hs.demo', '1')
  bridge.storage.set('hs.onboarded', '1')
  const inner = fakeFetch({ 'GET /v1/home': () => ({ json: sampleHome() }) })
  const probes: number[] = []
  const pending: (() => void)[] = []
  const fn = (async (url: string | URL, init: RequestInit = {}) => {
    if (new URL(String(url)).pathname !== '/healthz') {
      if (health() === 'fail') throw new TypeError('network') // the whole server is unreachable
      return inner.fn(url, init)
    }
    probes.push(env.t)
    const h = health()
    if (h === 'fail') throw new TypeError('network')
    const ok = () => new Response(JSON.stringify({ ok: true, demo: true, version: 't' }), { status: 200 })
    if (h === 'up') return ok()
    return new Promise<Response>((resolve, reject) => {
      pending.push(() => resolve(ok()))
      init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    })
  }) as typeof fetch
  const app = new App({ bridge, env, apiBase: 'http://api.test', wsUrl: 'ws://api.test/v1/live', fetchImpl: fn })
  const started = app.start()
  return { app, bridge, env, probes, pending, started, home: () => inner.calls.filter(c => c.path === '/v1/home').length }
}

describe('cold start (D44)', () => {
  it('a fast /healthz shows nothing extra and loads Home', async () => {
    const t = setup(() => 'up')
    await t.started
    await flush()
    expect(t.bridge.text('hdr')).not.toContain('WAKING')
    expect(t.home()).toBe(1)
    expect(t.probes).toHaveLength(1)
  })

  it('no answer within 3 s shows "Waking up the server...", then Home once it answers', async () => {
    const t = setup(() => 'hang')
    await flush()
    await t.env.advance(WAKE.slowMs - 100)
    expect(t.bridge.text('hdr')).not.toContain('WAKING')
    await t.env.advance(200)
    expect(t.bridge.text('hdr')).toContain('WAKING UP')
    expect(t.bridge.text('body')).toContain('Waking up the server...')
    expect(t.home()).toBe(0)
    t.pending.shift()!() // the server woke up and answered the first, still open request
    await t.started
    await flush()
    expect(t.bridge.text('hdr')).not.toContain('WAKING')
    expect(t.home()).toBe(1)
  })

  it('never up: retries with backoff, no tight loop, offline view after 90 s', async () => {
    const t = setup(() => 'fail')
    await flush()
    expect(t.bridge.text('body')).toContain('Waking up the server...')
    await t.env.advance(WAKE.maxMs + 1000)
    await t.started
    await flush()
    const gaps = t.probes.slice(1).map((p, i) => p - t.probes[i]!)
    expect(gaps.every(g => g >= 2000)).toBe(true)
    expect(t.probes.length).toBeLessThanOrEqual(10)
    expect(t.probes.length).toBeGreaterThanOrEqual(5)
    expect(t.bridge.text('hdr')).not.toContain('WAKING')
    expect(t.bridge.text('body')).toContain('Offline. Showing saved data.')
  })

  it('double tap skips the wait', async () => {
    const t = setup(() => 'fail')
    await flush()
    expect(t.bridge.text('hdr')).toContain('WAKING UP')
    t.bridge.double()
    await t.env.advance(700)
    expect(t.bridge.text('hdr')).not.toContain('WAKING')
    expect(t.bridge.text('body')).toContain('Offline. Showing saved data.')
    const probes = t.probes.length
    await t.env.advance(WAKE.maxMs)
    await t.started
    expect(t.probes.length).toBe(probes) // skipping stops the retries
  })
})
