import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ClosePrepareRes } from '@handshake/shared'
import { userFromToken } from '../src/auth/devices.ts'
import { people, promises } from '../src/db/schema.ts'
import { driveKeywords, fillLink } from '../src/promises/close.ts'
import { auth, demoToken, makeTestApp, type TestEnv } from './helpers.ts'

let t: TestEnv
beforeEach(async () => {
  t = await makeTestApp()
})
afterEach(async () => t.close())

async function deckPromise(token: string) {
  const user = await userFromToken(t.ctx.db, token, t.time.now)
  const [omar] = await t.ctx.db.select().from(people).where(and(eq(people.userId, user.id), eq(people.displayName, 'Omar Said')))
  const [p] = await t.ctx.db
    .insert(promises)
    .values({ userId: user.id, personId: omar!.id, direction: 'user_owes', action: 'send', object: 'deck', dueAt: new Date('2026-11-26T18:00:00+04:00'), status: 'open', source: 'session' })
    .returning()
  return { user, promiseId: p!.id, world: t.ctx.demo.world(user.id), omarId: omar!.id }
}

describe('close (M8)', () => {
  it('prepare shows the real email with the most relevant Drive file; swipe swaps and deletes the old draft', async () => {
    const token = await demoToken(t)
    const { promiseId, world } = await deckPromise(token)
    const r = (await t.app.inject({ method: 'POST', url: `/v1/promises/${promiseId}/close/prepare`, headers: auth(token), payload: {} })).json() as ClosePrepareRes
    expect(r).toMatchObject({ to: 'omar@acme.example', subject: 'The deck, as promised', firstLine: expect.stringContaining('Hi Omar') as string, file: { name: 'Acme_deck_v3' }, fileShared: true })
    expect(r.files.map(f => f.name)).toEqual(['Acme_deck_v3', 'Acme_pricing_2026'])
    const gmailDraft = [...world.drafts.values()][0]
    expect(gmailDraft?.body).toContain('https://docs.google.com/presentation/d/demo-acme-deck-v3/view')
    expect(gmailDraft?.body).not.toContain('{{FILE_LINK}}')
    const r2 = (await t.app.inject({ method: 'POST', url: `/v1/promises/${promiseId}/close/prepare`, headers: auth(token), payload: { fileId: 'file-acme-pricing-2026' } })).json() as ClosePrepareRes
    expect(r2.file?.name).toBe('Acme_pricing_2026')
    expect(r2.fileShared).toBe(false)
    expect(world.drafts.size).toBe(1)
  })

  it('send happens only through /send, exactly once, and closes the promise with evidence and keep rate', async () => {
    const token = await demoToken(t)
    const { promiseId, world } = await deckPromise(token)
    const r = (await t.app.inject({ method: 'POST', url: `/v1/promises/${promiseId}/close/prepare`, headers: auth(token), payload: {} })).json() as ClosePrepareRes
    expect(world.sentMail().filter(m => m.to.includes('omar@acme.example') && m.subject.includes('deck'))).toEqual([])
    const send = await t.app.inject({ method: 'POST', url: `/v1/promises/${promiseId}/close/send`, headers: auth(token), payload: { draftId: r.draftId } })
    expect(send.json()).toEqual({ to: 'omar@acme.example', object: 'deck', personName: 'Omar Said', kept: 2, total: 2 })
    expect(world.sentMail().filter(m => m.subject === 'The deck, as promised')).toHaveLength(1)
    const [row] = await t.ctx.db.select().from(promises).where(eq(promises.id, promiseId))
    expect(row).toMatchObject({ status: 'kept', closedBy: 'user' })
    expect(row?.evidenceUrl).toMatch(/^https:\/\/mail\.google\.com\/mail\/u\/0\/#all\/msg-/)
    const again = await t.app.inject({ method: 'POST', url: `/v1/promises/${promiseId}/close/send`, headers: auth(token), payload: { draftId: r.draftId } })
    expect(again.statusCode).toBe(409)
    expect(world.sentMail().filter(m => m.subject === 'The deck, as promised')).toHaveLength(1)
  })

  it('cancel deletes the draft and a later send is refused (undo has zero side effects)', async () => {
    const token = await demoToken(t)
    const { promiseId, world } = await deckPromise(token)
    const r = (await t.app.inject({ method: 'POST', url: `/v1/promises/${promiseId}/close/prepare`, headers: auth(token), payload: {} })).json() as ClosePrepareRes
    expect((await t.app.inject({ method: 'POST', url: `/v1/promises/${promiseId}/close/cancel`, headers: auth(token), payload: { draftId: r.draftId } })).statusCode).toBe(200)
    expect(world.drafts.size).toBe(0)
    expect((await t.app.inject({ method: 'POST', url: `/v1/promises/${promiseId}/close/send`, headers: auth(token), payload: { draftId: r.draftId } })).statusCode).toBe(409)
    expect(world.sentMail().filter(m => m.subject.includes('deck'))).toEqual([])
  })

  it('intro-type promises need no file; promises they owe cannot be sent', async () => {
    const token = await demoToken(t)
    const { user, omarId } = await deckPromise(token)
    const [intro] = await t.ctx.db.insert(promises).values({ userId: user.id, personId: omarId, direction: 'user_owes', action: 'introduce', object: 'intro to Lina', status: 'open', source: 'session' }).returning()
    const r = (await t.app.inject({ method: 'POST', url: `/v1/promises/${intro!.id}/close/prepare`, headers: auth(token), payload: {} })).json() as ClosePrepareRes
    expect(r.file).toBeNull()
    expect(r.files).toEqual([])
    const [theirs] = await t.ctx.db.insert(promises).values({ userId: user.id, personId: omarId, direction: 'counterpart_owes', action: 'introduce', object: 'intro to Sara', status: 'open', source: 'session' }).returning()
    expect((await t.app.inject({ method: 'POST', url: `/v1/promises/${theirs!.id}/close/prepare`, headers: auth(token), payload: {} })).statusCode).toBe(400)
  })

  it('helpers: keywords and link filling', () => {
    expect(driveKeywords('the updated pitch deck', 'Acme')).toEqual(['pitch', 'deck', 'Acme'])
    expect(fillLink('Here: {{FILE_LINK}}', null)).toBe('Here:')
    expect(fillLink('No placeholder', { webViewLink: 'https://x' } as never)).toBe('No placeholder\n\nhttps://x')
  })
})
