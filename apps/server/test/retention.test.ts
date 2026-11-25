import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { userFromToken, createDevice } from '../src/auth/devices.ts'
import { auditLog, people, promises, sessionItems, sessions, users } from '../src/db/schema.ts'
import { encrypt } from '../src/lib/crypto.ts'
import { runRetention } from '../src/promises/retention.ts'
import { auth, demoToken, makeTestApp, type TestEnv } from './helpers.ts'

let t: TestEnv
beforeEach(async () => {
  t = await makeTestApp()
})
afterEach(async () => t.close())

const DAY = 86_400_000

describe('retention (docs/11, /privacy)', () => {
  it('deletes unsaved sessions after 24 h, clears quotes after 30 days, removes demo users after 24 h', async () => {
    const [real] = await t.ctx.db.insert(users).values({ email: 'r@x.test', name: 'R', tz: 'Asia/Dubai' }).returning()
    const [person] = await t.ctx.db.insert(people).values({ userId: real!.id, displayName: 'P', source: 'manual' }).returning()
    const old = new Date(t.time.now.getTime() - 2 * DAY)
    const [unsaved] = await t.ctx.db.insert(sessions).values({ userId: real!.id, status: 'review', startedAt: old }).returning()
    await t.ctx.db.insert(sessionItems).values({ sessionId: unsaved!.id, kind: 'promise', payload: {}, confidence: 0.9, quote: 'secret words' })
    const [saved] = await t.ctx.db.insert(sessions).values({ userId: real!.id, status: 'committed', startedAt: old }).returning()
    await t.ctx.db.insert(promises).values({ userId: real!.id, personId: person!.id, direction: 'user_owes', action: 'send', object: 'deck', status: 'open', source: 'session', quote: 'old quote', createdAt: new Date(t.time.now.getTime() - 31 * DAY) })
    const demoUser = await userFromToken(t.ctx.db, await demoToken(t), t.time.now)
    await t.ctx.db.update(users).set({ createdAt: old }).where(eq(users.id, demoUser.id))

    const r = await runRetention(t.ctx.db, t.time.now)
    expect(r.sessions).toBe(1)
    expect(r.demoUsers).toEqual([demoUser.id])
    expect(await t.ctx.db.select().from(sessions).where(eq(sessions.id, unsaved!.id))).toHaveLength(0)
    expect(await t.ctx.db.select().from(sessions).where(eq(sessions.id, saved!.id))).toHaveLength(1)
    const [p] = await t.ctx.db.select().from(promises).where(eq(promises.userId, real!.id))
    expect(p?.quote).toBeNull()
  })

  it('unlinking the last device drops the Google token; DELETE /v1/me also removes audit rows', async () => {
    const [u] = await t.ctx.db.insert(users).values({ email: 'g@x.test', name: 'G', tz: 'Asia/Dubai', googleRefreshTokenEnc: encrypt('rt', t.ctx.config.tokenEncKey) }).returning()
    const a = await createDevice(t.ctx.db, u!.id)
    const b = await createDevice(t.ctx.db, u!.id)
    await t.app.inject({ method: 'POST', url: '/v1/unlink', headers: auth(a.token) })
    expect((await t.ctx.db.select().from(users).where(eq(users.id, u!.id)))[0]?.googleRefreshTokenEnc).not.toBeNull()
    await t.app.inject({ method: 'POST', url: '/v1/unlink', headers: auth(b.token) })
    expect((await t.ctx.db.select().from(users).where(eq(users.id, u!.id)))[0]?.googleRefreshTokenEnc).toBeNull()
    const c = await createDevice(t.ctx.db, u!.id)
    await t.ctx.db.insert(auditLog).values({ userId: u!.id, action: 'invite_sent', target: 'ev' })
    await t.app.inject({ method: 'DELETE', url: '/v1/me', headers: auth(c.token) })
    expect(await t.ctx.db.select().from(auditLog).where(eq(auditLog.userId, u!.id))).toHaveLength(0)
  })
})
