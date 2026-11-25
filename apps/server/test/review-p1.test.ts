import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loggerOptions } from '../src/app.ts'
import { createDevice } from '../src/auth/devices.ts'
import { loadConfig } from '../src/config.ts'
import { openDb } from '../src/db/client.ts'
import { createDemoUser } from '../src/demo/seed.ts'
import { setWebSession, WEB_COOKIE } from '../src/routes/web-session.ts'
import { auth, makeTestApp, type TestEnv } from './helpers.ts'

let t: TestEnv
beforeEach(async () => {
  t = await makeTestApp()
})
afterEach(async () => t.close())

function cookieFor(env: TestEnv, userId: string): string {
  let value = ''
  const reply = { setCookie: (_n: string, v: string) => (value = v) } as unknown as Parameters<typeof setWebSession>[1]
  setWebSession(env.ctx, reply, userId)
  return value
}

describe('P1 review fixes', () => {
  it('spoofed X-Forwarded-For does not bypass the claim rate limit', async () => {
    const userId = await createDemoUser(t.ctx.db)
    const cookie = `${WEB_COOKIE}=${cookieFor(t, userId)}`
    const codes: number[] = []
    for (let i = 0; i < 6; i++) {
      const r = await t.app.inject({
        method: 'POST',
        url: '/v1/pair/claim',
        payload: { code: '000000' },
        headers: { cookie, 'x-forwarded-for': `10.0.0.${i}` },
      })
      codes.push(r.statusCode)
    }
    expect(codes[5]).toBe(429)
  })

  it('tampered or expired web cookies are rejected', async () => {
    const userId = await createDemoUser(t.ctx.db)
    const good = cookieFor(t, userId)
    const tampered = good.replace(/.$/, c => (c === 'A' ? 'B' : 'A'))
    const r1 = await t.app.inject({ method: 'POST', url: '/v1/pair/claim', payload: { code: '123456' }, headers: { cookie: `${WEB_COOKIE}=${tampered}` } })
    expect(r1.statusCode).toBe(401)
    t.time.now = new Date(t.time.now.getTime() + 2 * 3600_000)
    const r2 = await t.app.inject({ method: 'POST', url: '/v1/pair/claim', payload: { code: '123456' }, headers: { cookie: `${WEB_COOKIE}=${good}` } })
    expect(r2.statusCode).toBe(401)
  })

  it('demo endpoints return 403 for a demo token when DEMO_ENABLED=false', async () => {
    const off = await makeTestApp({ DEMO_ENABLED: 'false' })
    const userId = await createDemoUser(off.ctx.db)
    const { token } = await createDevice(off.ctx.db, userId)
    for (const url of ['/v1/demo/advance', '/v1/demo/inject-email', '/v1/demo/reset']) {
      const r = await off.app.inject({ method: 'POST', url, headers: auth(token), payload: { days: 1, from: 'a@b.co', subject: 's', snippet: 'x' } })
      expect(r.statusCode, url).toBe(403)
    }
    await off.close()
  })

  it('uncollected device tokens are cleared after the code expires', async () => {
    const start = (await t.app.inject({ method: 'POST', url: '/v1/pair/start' })).json() as { pairId: string; code: string }
    const userId = await createDemoUser(t.ctx.db)
    await t.app.inject({ method: 'POST', url: '/v1/pair/claim', payload: { code: start.code }, headers: { cookie: `${WEB_COOKIE}=${cookieFor(t, userId)}` } })
    t.time.now = new Date(t.time.now.getTime() + 11 * 60_000)
    expect((await t.app.inject({ method: 'GET', url: `/v1/pair/status?pairId=${start.pairId}` })).json()).toEqual({ status: 'expired' })
  })

  it('production config names PUBLIC_BASE_URL and TOKEN_ENC_KEY when missing', () => {
    const base = { NODE_ENV: 'production', DATABASE_URL: 'postgres://x', SESSION_SECRET: 's' }
    expect(() => loadConfig(base)).toThrow(/TOKEN_ENC_KEY/)
    expect(() => loadConfig({ ...base, TOKEN_ENC_KEY: 'ab'.repeat(32) })).toThrow(/PUBLIC_BASE_URL/)
    const ok = loadConfig({ ...base, TOKEN_ENC_KEY: 'ab'.repeat(32), PUBLIC_BASE_URL: 'https://hs.up.railway.app' })
    expect(ok.linkLabel).toBe('hs.up.railway.app/link')
    expect(ok.trustProxyHops).toBe(1)
  })

  it('request logs drop the query string (pairId)', () => {
    const opts = loggerOptions('info') as { serializers: { req: (r: object) => object } }
    expect(opts.serializers.req({ method: 'GET', url: '/v1/pair/status?pairId=abc', id: '1' })).toEqual({ id: '1', method: 'GET', path: '/v1/pair/status' })
  })
})

// Postgres migration smoke test: runs only when TEST_DATABASE_URL points at a disposable database.
describe.skipIf(!process.env.TEST_DATABASE_URL)('postgres migrations', () => {
  it('migrates and queries', async () => {
    const h = await openDb({ databaseUrl: process.env.TEST_DATABASE_URL })
    expect(h.kind).toBe('postgres')
    await h.close()
  })
})
