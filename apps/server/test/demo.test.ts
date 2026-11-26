import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { people, promises, users } from '../src/db/schema.ts'
import { createDevice, userFromToken } from '../src/auth/devices.ts'
import { auth, demoToken, makeTestApp, type TestEnv } from './helpers.ts'

let t: TestEnv
beforeEach(async () => {
  t = await makeTestApp()
})
afterEach(async () => t.close())

describe('demo endpoints (docs/13)', () => {
  it('demo session seeds an isolated user with the docs/13 ledger', async () => {
    const token = await demoToken(t)
    const user = await userFromToken(t.ctx.db, token, t.time.now)
    expect(user.demo).toBe(true)
    expect(user.tz).toBe('Asia/Dubai')
    expect(await t.ctx.db.select().from(people).where(eq(people.userId, user.id))).toHaveLength(4)
    const ps = await t.ctx.db.select().from(promises).where(eq(promises.userId, user.id))
    expect(ps.map(p => `${p.direction}:${p.object}:${p.status}`).sort()).toEqual([
      'counterpart_owes:intro to Noor:open',
      'user_owes:Acme pricing:kept',
      'user_owes:updated model:open',
    ])
    const other = await userFromToken(t.ctx.db, await demoToken(t), t.time.now)
    expect(other.id).not.toBe(user.id)
  })

  it('advance shifts only the demo clock', async () => {
    const token = await demoToken(t)
    const res = await t.app.inject({ method: 'POST', url: '/v1/demo/advance', headers: auth(token), payload: { days: 2 } })
    expect(res.json()).toMatchObject({ offsetDays: 2, now: '2026-11-27T15:52:00+04:00' })
  })

  it('inject-email adds an inbox message and reset restores the seed', async () => {
    const token = await demoToken(t)
    const user = await userFromToken(t.ctx.db, token, t.time.now)
    const inj = await t.app.inject({
      method: 'POST',
      url: '/v1/demo/inject-email',
      headers: auth(token),
      payload: { from: 'omar@acme.example', subject: 'Intro: Karim <> Sara', snippet: 'meet Sara' },
    })
    expect(inj.statusCode).toBe(200)
    expect((await t.ctx.demo.world(user.id).gmail.search('from:omar@acme.example', 5)).map(m => m.subject)).toEqual(['Intro: Karim <> Sara', 'Coffee this week'])
    await t.app.inject({ method: 'POST', url: '/v1/demo/advance', headers: auth(token), payload: { days: 3 } })
    await t.ctx.db.delete(promises).where(eq(promises.userId, user.id))
    const reset = await t.app.inject({ method: 'POST', url: '/v1/demo/reset', headers: auth(token) })
    expect(reset.statusCode).toBe(200)
    expect(t.ctx.clock.offsetDays(user.id)).toBe(0)
    expect(await t.ctx.db.select().from(promises).where(eq(promises.userId, user.id))).toHaveLength(3)
    expect((await t.ctx.demo.world(user.id).gmail.search('from:omar@acme.example in:inbox', 5)).map(m => m.subject)).toEqual(['Coffee this week'])
  })

  it('demo endpoints reject missing tokens and non-demo users', async () => {
    expect((await t.app.inject({ method: 'POST', url: '/v1/demo/reset' })).statusCode).toBe(401)
    const [u] = await t.ctx.db.insert(users).values({ email: 'real@x.test', name: 'Real', tz: 'Asia/Dubai', demo: false }).returning()
    const { token } = await createDevice(t.ctx.db, u!.id)
    const res = await t.app.inject({ method: 'POST', url: '/v1/demo/advance', headers: auth(token), payload: { days: 1 } })
    expect(res.statusCode).toBe(403)
  })

  it('demo session is refused when DEMO_ENABLED=false', async () => {
    const off = await (await import('./helpers.ts')).makeTestApp({ DEMO_ENABLED: 'false' })
    expect((await off.app.inject({ method: 'POST', url: '/v1/demo/session' })).statusCode).toBe(403)
    await off.close()
  })
})
