import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { users } from '../src/db/schema.ts'
import { driveChecklist, seedCalendar, seedPlan, SEED_TAG } from '../src/demo/google-seed.ts'
import { oauthClient } from '../src/google/real.ts'
import { loadConfig } from '../src/config.ts'
import { seedTarget } from '../src/routes/dev-seed.ts'
import { makeTestApp, T0, type TestEnv } from './helpers.ts'

// D51 pnpm seed:google: idempotent docs/13 calendar in a real account (fixture Google API), allowlist, local only.

const reqs: { method: string; url: string; body: string }[] = []
const store = new Map<string, Record<string, unknown>>() // event id -> body
let server: Server
let root = ''
let seq = 0
beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.on('data', c => (body += c))
    req.on('end', () => {
      reqs.push({ method: req.method ?? '', url: req.url ?? '', body })
      const url = new URL(req.url ?? '', 'http://x')
      const json = (code: number, data: unknown) => {
        res.writeHead(code, { 'content-type': 'application/json' })
        res.end(JSON.stringify(data))
      }
      if (url.pathname === '/calendar/v3/calendars/primary/events' && req.method === 'GET') {
        const want = url.searchParams.get('privateExtendedProperty') ?? ''
        const items = [...store.entries()]
          .filter(([, e]) => `${SEED_TAG}=${(e.extendedProperties as { private: Record<string, string> }).private[SEED_TAG]}` === want)
          .map(([id, e]) => ({ id, ...e }))
        return json(200, { items })
      }
      if (url.pathname === '/calendar/v3/calendars/primary/events' && req.method === 'POST') {
        const id = `e${++seq}`
        store.set(id, JSON.parse(body))
        return json(200, { id })
      }
      const m = /^\/calendar\/v3\/calendars\/primary\/events\/(\w+)$/.exec(url.pathname)
      if (m && req.method === 'PUT') {
        store.set(m[1]!, JSON.parse(body))
        return json(200, { id: m[1] })
      }
      if (m && req.method === 'DELETE') {
        store.delete(m[1]!)
        res.writeHead(204).end()
        return
      }
      if (url.pathname === '/drive/v3/files') {
        const q = url.searchParams.get('q') ?? ''
        return json(200, { files: q.includes('Acme_deck_v3') ? [{ id: 'f1', shared: false }] : [] })
      }
      json(404, { error: { message: 'nope' } })
    })
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()))
  root = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
})
afterAll(() => server.close())

function auth() {
  const a = oauthClient({ clientId: 'id', clientSecret: 's', redirectUri: 'http://localhost/cb' })
  a.setCredentials({ access_token: 'x', expiry_date: Date.now() + 3_600_000 })
  return a
}
const omar = { email: 'omar@team.example', name: 'Omar Said' }
const sara = { email: 'sara@team.example', name: 'Sara Ali' }

describe('seed:google (D51)', () => {
  it('the docs/13 calendar relative to now in Asia/Dubai, with Omar and Sara as attendees', () => {
    const plan = seedPlan(T0, omar, sara)
    const by = Object.fromEntries(plan.map(e => [e.key, e]))
    expect(by['coffee-omar']!.start.getTime()).toBe(T0.getTime() - 10 * 60_000)
    expect(by['coffee-omar']!.attendees).toEqual([omar])
    expect(by['acme-sync-sara']!.start.toISOString()).toBe(new Date('2026-12-01T14:30:00+04:00').toISOString())
    expect(by['prep-acme']!.end.toISOString()).toBe(new Date('2026-12-01T14:30:00+04:00').toISOString())
    expect(by['acme-followup-omar']!.start.getTime()).toBe(T0.getTime() + 2 * 86_400_000 + 10 * 60_000)
    expect(by['team-standup']!.recurrence).toEqual(['RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'])
  })

  it('creates once, then updates in place: no duplicates, no invitations, tagged with extendedProperties', async () => {
    store.clear()
    reqs.length = 0
    const first = await seedCalendar(auth(), seedPlan(T0, omar, sara), { rootUrl: root })
    expect(first.map(r => r.action)).toEqual(Array(6).fill('created'))
    expect(store.size).toBe(6)
    const later = new Date(T0.getTime() + 3_600_000)
    const second = await seedCalendar(auth(), seedPlan(later, omar, sara), { rootUrl: root })
    expect(second.map(r => r.action)).toEqual(Array(6).fill('updated'))
    expect(store.size).toBe(6)
    const coffee = [...store.values()].find(e => e.summary === 'Coffee with Omar') as { start: { dateTime: string }; attendees: { email: string }[] }
    expect(new Date(coffee.start.dateTime).getTime()).toBe(later.getTime() - 10 * 60_000)
    expect(coffee.attendees.map(a => a.email)).toEqual(['omar@team.example'])
    for (const r of reqs.filter(x => x.method !== 'GET')) expect(r.url).toContain('sendUpdates=none')
    // A duplicate (e.g. made by hand) is removed on the next run.
    store.set('dup', { ...[...store.values()][0]! })
    const third = await seedCalendar(auth(), seedPlan(later, omar, sara), { rootUrl: root })
    expect(third.find(r => r.key === 'coffee-omar')?.removedDuplicates).toBe(1)
    expect(store.size).toBe(6)
  })

  it('Drive is only checked: what is missing or not shared by link', async () => {
    const need = await driveChecklist(auth(), { rootUrl: root })
    expect(need.map(n => [n.name, n.found, n.shared])).toEqual([
      ['Acme_deck_v3', true, false],
      ['Acme_pricing_2026', false, null],
      ['Northwind_model_v2', false, null],
    ])
  })
})

describe('who may be seeded (D51)', () => {
  let t: TestEnv
  beforeEach(async () => {
    t = await makeTestApp({ SEED_GOOGLE_ALLOWLIST: 'Demo@Team.example', DEMO_OMAR_EMAIL: 'omar@team.example', DEMO_SARA_EMAIL: 'sara@team.example' })
  })
  afterEach(async () => t.close())

  it('only a linked, non-demo account on SEED_GOOGLE_ALLOWLIST', async () => {
    await t.ctx.db.insert(users).values([
      { email: 'demo@team.example', name: 'Karim', tz: 'Asia/Dubai', demo: false, googleRefreshTokenEnc: 'enc' },
      { email: 'other@team.example', name: 'Other', tz: 'Asia/Dubai', demo: false, googleRefreshTokenEnc: 'enc' },
    ])
    expect((await seedTarget(t.ctx.db, t.ctx.config)).email).toBe('demo@team.example')
    await expect(seedTarget(t.ctx.db, t.ctx.config, 'other@team.example')).rejects.toThrow(/SEED_GOOGLE_ALLOWLIST/)
    await expect(seedTarget(t.ctx.db, loadConfig({ NODE_ENV: 'test' }))).rejects.toThrow(/empty/)
  })

  it('the endpoint answers only direct local calls (not through a tunnel or another host)', async () => {
    const tunnel = await t.app.inject({ method: 'POST', url: '/v1/dev/seed-google', headers: { host: 'abc.trycloudflare.com', 'cf-connecting-ip': '1.2.3.4' }, payload: {} })
    expect(tunnel.statusCode).toBe(404)
    const forwarded = await t.app.inject({ method: 'POST', url: '/v1/dev/seed-google', headers: { host: 'localhost:8787', 'x-forwarded-for': '1.2.3.4' }, payload: {} })
    expect(forwarded.statusCode).toBe(404)
  })
})
