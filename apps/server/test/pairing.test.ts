import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDemoUser } from '../src/demo/seed.ts'
import { devices } from '../src/db/schema.ts'
import { hashToken } from '../src/lib/crypto.ts'
import { setWebSession, WEB_COOKIE } from '../src/routes/web-session.ts'
import { makeTestApp, type TestEnv } from './helpers.ts'

let t: TestEnv
beforeEach(async () => {
  t = await makeTestApp()
})
afterEach(async () => t.close())

async function webCookie(userId: string): Promise<string> {
  let value = ''
  const reply = { setCookie: (_n: string, v: string) => (value = v) } as unknown as Parameters<typeof setWebSession>[1]
  setWebSession(t.ctx, reply, userId)
  return `${WEB_COOKIE}=${value}`
}

describe('pairing (M1)', () => {
  it('start -> claim -> status hands the token out exactly once, stored only as a hash', async () => {
    const start = (await t.app.inject({ method: 'POST', url: '/v1/pair/start' })).json() as { pairId: string; code: string; linkLabel: string }
    expect(start.code).toMatch(/^\d{6}$/)
    expect(start.linkLabel).toBe('localhost:8787/link')
    const pending = await t.app.inject({ method: 'GET', url: `/v1/pair/status?pairId=${start.pairId}` })
    expect(pending.json()).toEqual({ status: 'pending' })

    const userId = await createDemoUser(t.ctx.db)
    const claim = await t.app.inject({ method: 'POST', url: '/v1/pair/claim', payload: { code: start.code }, headers: { cookie: await webCookie(userId) } })
    expect(claim.statusCode).toBe(200)

    const first = (await t.app.inject({ method: 'GET', url: `/v1/pair/status?pairId=${start.pairId}` })).json() as { status: string; deviceToken: string }
    expect(first.status).toBe('claimed')
    const rows = await t.ctx.db.select().from(devices).where(eq(devices.userId, userId))
    expect(rows).toHaveLength(1)
    expect(rows[0]?.tokenHash).toBe(hashToken(first.deviceToken))
    expect(rows[0]?.tokenHash).not.toBe(first.deviceToken)

    const second = await t.app.inject({ method: 'GET', url: `/v1/pair/status?pairId=${start.pairId}` })
    expect(second.json()).toEqual({ status: 'expired' })
  })

  it('codes expire after 10 minutes', async () => {
    const start = (await t.app.inject({ method: 'POST', url: '/v1/pair/start' })).json() as { pairId: string; code: string }
    t.time.now = new Date(t.time.now.getTime() + 10 * 60_000 + 1)
    expect((await t.app.inject({ method: 'GET', url: `/v1/pair/status?pairId=${start.pairId}` })).json()).toEqual({ status: 'expired' })
    const userId = await createDemoUser(t.ctx.db)
    const claim = await t.app.inject({ method: 'POST', url: '/v1/pair/claim', payload: { code: start.code }, headers: { cookie: await webCookie(userId) } })
    expect(claim.statusCode).toBe(400)
  })

  it('codes are single use', async () => {
    const start = (await t.app.inject({ method: 'POST', url: '/v1/pair/start' })).json() as { code: string }
    const userId = await createDemoUser(t.ctx.db)
    const cookie = await webCookie(userId)
    expect((await t.app.inject({ method: 'POST', url: '/v1/pair/claim', payload: { code: start.code }, headers: { cookie } })).statusCode).toBe(200)
    expect((await t.app.inject({ method: 'POST', url: '/v1/pair/claim', payload: { code: start.code }, headers: { cookie } })).statusCode).toBe(400)
  })

  it('rate limits claims to 5 per minute per IP', async () => {
    const userId = await createDemoUser(t.ctx.db)
    const cookie = await webCookie(userId)
    const codes = []
    for (let i = 0; i < 6; i++) codes.push(await t.app.inject({ method: 'POST', url: '/v1/pair/claim', payload: { code: '000000' }, headers: { cookie } }))
    expect(codes.slice(0, 5).every(r => r.statusCode === 400)).toBe(true)
    expect(codes[5]?.statusCode).toBe(429)
  })

  it('claim needs the web session cookie', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/v1/pair/claim', payload: { code: '123456' } })
    expect(res.statusCode).toBe(401)
    expect(res.json().error.lens).toBeTruthy()
  })
})
