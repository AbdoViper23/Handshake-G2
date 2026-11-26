import type { HomeRes } from '@handshake/shared'
import { App } from '../src/app.ts'
import { MockBridge } from '../src/bridge/mock.ts'
import type { Env } from '../src/env.ts'

/** Manual clock: timers fire only when advance() is called. */
export class FakeEnv implements Env {
  t = 1_000_000
  private seq = 0
  private timers = new Map<number, { at: number; fn: () => void; every: number | null }>()
  private visible: (() => void)[] = []

  now = () => this.t
  setTimeout = (fn: () => void, ms: number) => this.add(fn, ms, null)
  setInterval = (fn: () => void, ms: number) => this.add(fn, ms, ms)
  clearTimeout = (h: unknown) => void this.timers.delete(h as number)
  clearInterval = (h: unknown) => void this.timers.delete(h as number)
  onVisible = (cb: () => void) => {
    this.visible.push(cb)
    return () => {
      this.visible = this.visible.filter(v => v !== cb)
    }
  }

  private add(fn: () => void, ms: number, every: number | null): number {
    const id = ++this.seq
    this.timers.set(id, { at: this.t + ms, fn, every })
    return id
  }

  /** Advance time, firing due timers in order. */
  async advance(ms: number): Promise<void> {
    const end = this.t + ms
    for (;;) {
      let next: [number, { at: number; fn: () => void; every: number | null }] | null = null
      for (const e of this.timers) if (e[1].at <= end && (!next || e[1].at < next[1].at)) next = e
      if (!next) break
      const [id, tm] = next
      this.t = tm.at
      if (tm.every) tm.at += tm.every
      else this.timers.delete(id)
      tm.fn()
      await flush()
    }
    this.t = end
    await flush()
  }

  becomeVisible(): void {
    for (const v of this.visible) v()
  }
}

export async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r))
}

type Handler = (body: unknown, init: RequestInit) => { status?: number; json: unknown }

/** fetch stub routing "METHOD /path" (query ignored) to handlers; records calls. */
export function fakeFetch(routes: Record<string, Handler>) {
  const calls: { method: string; path: string; body: unknown }[] = []
  const fn = (async (url: string | URL, init: RequestInit = {}) => {
    const u = new URL(String(url))
    const method = init.method ?? 'GET'
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body
    calls.push({ method, path: u.pathname, body })
    const key = `${method} ${u.pathname}`
    const h =
      routes[key] ??
      Object.entries(routes).find(([k]) => new RegExp(`^${k.replace(/:[^/]+/g, '[^/]+')}$`).test(key))?.[1]
    if (!h)
      return new Response(
        JSON.stringify({ error: { code: 'not_found', message: key, lens: 'Not found.' } }),
        { status: 404 },
      )
    const r = h(body, init)
    return new Response(JSON.stringify(r.json), {
      status: r.status ?? 200,
      headers: { 'content-type': 'application/json' },
    })
  }) as typeof fetch
  return { fn, calls }
}

export const sampleHome = (over: Partial<HomeRes> = {}): HomeRes => ({
  now: '2026-11-25T15:52:00+04:00',
  nowLabel: '3:52 PM',
  demo: true,
  userName: 'Karim Hassan',
  nextMeeting: {
    title: 'Coffee with Omar',
    startAt: '2026-11-25T15:42:00+04:00',
    endAt: '2026-11-25T16:42:00+04:00',
    startLabel: '3:42 PM',
    inProgress: true,
    person: { id: 'p-omar', displayName: 'Omar Said', email: 'omar@acme.example', company: 'Acme' },
  },
  loops: [],
  recentlyKept: [],
  counts: { openLoopsToday: 0, dueToday: 1, owedToYou: 1, keptThisWeek: 0, totalThisWeek: 0 },
  ...over,
})

export async function makeApp(opts: { token?: string | null; routes?: Record<string, Handler> } = {}) {
  const bridge = new MockBridge()
  const env = new FakeEnv()
  if (opts.token) {
    bridge.storage.set('hs.deviceToken', opts.token)
    bridge.storage.set('hs.demo', '1')
  }
  const fetch = fakeFetch({
    'GET /healthz': () => ({ json: { ok: true, demo: true, version: 'test' } }),
    'GET /v1/home': () => ({ json: sampleHome() }),
    ...opts.routes,
  })
  const app = new App({
    bridge,
    env,
    apiBase: 'http://api.test',
    wsUrl: 'ws://api.test/v1/live',
    fetchImpl: fetch.fn,
  })
  await app.start()
  await flush()
  return { app, bridge, env, fetch }
}
