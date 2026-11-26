import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { HomeRes, PersonRes } from '@handshake/shared'
import { userFromToken } from '../src/auth/devices.ts'
import { people, promises } from '../src/db/schema.ts'
import { verifierQuery, verifyUser } from '../src/promises/verifier.ts'
import type { LlmClient } from '../src/ai/llm.ts'
import { LlmUnavailable } from '../src/ai/llm.ts'
import { auth, demoToken, makeTestApp, type TestEnv } from './helpers.ts'

let t: TestEnv
beforeEach(async () => {
  t = await makeTestApp()
})
afterEach(async () => t.close())

async function introPromise(token: string, status: 'open' | 'kept' = 'open') {
  const user = await userFromToken(t.ctx.db, token, t.time.now)
  const [omar] = await t.ctx.db.select().from(people).where(and(eq(people.userId, user.id), eq(people.displayName, 'Omar Said')))
  const [p] = await t.ctx.db
    .insert(promises)
    .values({ userId: user.id, personId: omar!.id, direction: 'counterpart_owes', action: 'introduce', object: 'intro to Sara', status, source: 'session', createdAt: new Date(t.time.now.getTime() - 60_000), ...(status === 'kept' ? { closedBy: 'user' as const, keptAt: t.time.now } : {}) })
    .returning()
  return { user, promiseId: p!.id }
}

const injectIntro = (token: string) =>
  t.app.inject({ method: 'POST', url: '/v1/demo/inject-email', headers: auth(token), payload: { from: 'omar@acme.example', subject: 'Intro: Karim <> Sara', snippet: 'Karim, meet Sara, who runs ops at Acme.' } })

describe('verifier (M9)', () => {
  it('queries per docs/06', () => {
    const at = new Date('2026-11-25T12:00:00Z')
    expect(verifierQuery('user_owes', 'omar@acme.example', at)).toBe(`in:sent to:omar@acme.example after:${at.getTime() / 1000}`)
    expect(verifierQuery('counterpart_owes', 'omar@acme.example', at)).toBe(`from:omar@acme.example after:${at.getTime() / 1000}`)
  })

  it("closes Omar's intro after his email arrives, with an evidence link, and Home shows it (flow E)", async () => {
    const token = await demoToken(t)
    const { promiseId } = await introPromise(token)
    t.time.now = new Date(t.time.now.getTime() + 5 * 60_000)
    await injectIntro(token)
    const res = await t.app.inject({ method: 'POST', url: '/v1/verify/run', headers: auth(token) })
    expect(res.json()).toEqual({ checked: 1, closed: 1 })
    const [row] = await t.ctx.db.select().from(promises).where(eq(promises.id, promiseId))
    expect(row).toMatchObject({ status: 'kept', closedBy: 'verifier' })
    expect(row?.evidenceUrl).toMatch(/^https:\/\/mail\.google\.com\/mail\/u\/0\/#all\/msg-/)
    const home = (await t.app.inject({ method: 'GET', url: '/v1/home', headers: auth(token) })).json() as HomeRes
    expect(home.recentlyKept.map(k => `${k.personName}:${k.object}`)).toEqual(['Omar Said:intro to Sara'])
  })

  it('Home and Person show kept items with their evidence source and date (D47)', async () => {
    const token = await demoToken(t)
    const { promiseId } = await introPromise(token)
    t.time.now = new Date(t.time.now.getTime() + 5 * 60_000)
    await injectIntro(token)
    await t.app.inject({ method: 'POST', url: '/v1/verify/run', headers: auth(token) })
    const home = (await t.app.inject({ method: 'GET', url: '/v1/home', headers: auth(token) })).json() as HomeRes
    expect(home.recentlyKept.map(k => [k.id, k.evidenceLabel])).toEqual([[promiseId, "Omar's email, Nov 25"]])
    const omarId = home.recentlyKept[0]!.personId
    const person = (await t.app.inject({ method: 'GET', url: `/v1/people/${omarId}`, headers: auth(token) })).json() as PersonRes
    // Newest first: the intro Omar just kept (his email), then the seeded pricing you kept 7 days ago (your email).
    expect(person.keptItems?.map(k => `${k.object} | ${k.evidenceLabel}`)).toEqual(["intro to Sara | Omar's email, Nov 25", 'Acme pricing | your email, Nov 18'])
    expect(person.youOwe.every(p => p.evidenceLabel === null)).toBe(true)
  })

  it('never touches a promise the user closed, and does nothing without evidence', async () => {
    const token = await demoToken(t)
    const { promiseId, user } = await introPromise(token, 'kept')
    await injectIntro(token)
    const r = await verifyUser({ db: t.ctx.db, google: t.ctx.demo.world(user.id), llm: t.ctx.llm, now: t.time.now, log: t.ctx.log }, user)
    expect(r.closed).toBe(0)
    const [row] = await t.ctx.db.select().from(promises).where(eq(promises.id, promiseId))
    expect(row).toMatchObject({ closedBy: 'user', evidenceUrl: null })
  })

  it('needs confidence >= 0.8; Claude down leaves promises open', async () => {
    const token = await demoToken(t)
    const { user, promiseId } = await introPromise(token)
    await injectIntro(token)
    const unsure: LlmClient = { kind: 'fake', generate: async () => ({ fulfilled: true, message_index: 0, confidence: 0.7, reason: 'maybe' }) as never }
    const down: LlmClient = { kind: 'fake', generate: async () => { throw new LlmUnavailable('x') } }
    for (const llm of [unsure, down]) await verifyUser({ db: t.ctx.db, google: t.ctx.demo.world(user.id), llm, now: t.time.now, log: t.ctx.log }, user)
    const [row] = await t.ctx.db.select().from(promises).where(eq(promises.id, promiseId))
    expect(row?.status).toBe('open')
  })

  it('app open (GET /v1/home) runs the verifier in the background, throttled', async () => {
    const token = await demoToken(t)
    const { promiseId } = await introPromise(token)
    await injectIntro(token)
    await t.app.inject({ method: 'GET', url: '/v1/home', headers: auth(token) })
    for (let i = 0; i < 50; i++) {
      const [row] = await t.ctx.db.select().from(promises).where(eq(promises.id, promiseId))
      if (row?.status === 'kept') break
      await new Promise(r => setTimeout(r, 20))
    }
    const [row] = await t.ctx.db.select().from(promises).where(eq(promises.id, promiseId))
    expect(row?.status).toBe('kept')
  })
})
