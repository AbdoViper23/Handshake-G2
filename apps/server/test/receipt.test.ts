import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { HomeRes, PersonRes, ReviewItem, SessionCommitRes } from '@handshake/shared'
import { userFromToken } from '../src/auth/devices.ts'
import { people, promises, receiptItems, receipts, sessions, users } from '../src/db/schema.ts'
import { hashToken } from '../src/lib/crypto.ts'
import { saveReview } from '../src/live/persist.ts'
import { auth, demoToken, makeTestApp, type TestEnv } from './helpers.ts'

// D49 Handshake Receipt: email on hold-to-save only, /r/:token page (expiry, once per item, noindex, rate limit),
// fix acceptance on the lens, thread headers, and Nudge.

let t: TestEnv
beforeEach(async () => {
  t = await makeTestApp()
})
afterEach(async () => t.close())

const DAY = 86_400_000

async function reviewWithReceipt(opts: { receipt?: boolean } = {}) {
  const token = await demoToken(t)
  const user = await userFromToken(t.ctx.db, token, t.time.now)
  const [omar] = await t.ctx.db.select().from(people).where(and(eq(people.userId, user.id), eq(people.displayName, 'Omar Said')))
  const [s] = await t.ctx.db.insert(sessions).values({ userId: user.id, personId: omar!.id, status: 'live', startedAt: t.time.now }).returning()
  const base = { confidence: 0.9, quote: null, keep: true, uncertain: false }
  const items: ReviewItem[] = [
    { ...base, kind: 'meeting', id: crypto.randomUUID(), title: 'Omar / Karim - follow-up', startAt: '2026-12-01T16:00:00+04:00', durationMin: 30, startLabel: 'Tue 4:00 PM', calendarEventId: null, sendInvite: false },
    { ...base, kind: 'promise', id: crypto.randomUUID(), direction: 'user_owes', action: 'send', object: 'deck', dueAt: '2026-11-26T18:00:00+04:00', dueLabel: 'Thu' },
    { ...base, kind: 'promise', id: crypto.randomUUID(), direction: 'counterpart_owes', action: 'introduce', object: 'intro to Sara', dueAt: null, dueLabel: null },
  ]
  const receipt: ReviewItem = { ...base, kind: 'receipt', id: crypto.randomUUID(), toName: 'Omar Said', toEmail: 'omar@acme.example', confidence: 1, keep: opts.receipt ?? true }
  await saveReview(t.ctx.db, s!.id, [...items, receipt], t.time.now)
  const world = t.ctx.demo.world(user.id)
  const commit = async (decisions: { id: string; keep: boolean }[] = []) =>
    (await t.app.inject({ method: 'POST', url: `/v1/sessions/${s!.id}/commit`, headers: auth(token), payload: { decisions } })).json() as SessionCommitRes
  return { token, user, omar: omar!, sessionId: s!.id, world, commit, receiptId: receipt.id }
}

const receiptMails = (world: ReturnType<TestEnv['ctx']['demo']['world']>) => world.mail.filter(m => m.box === 'sent' && (m.body ?? '').includes('/r/'))
const pathOf = (url: string) => new URL(url).pathname

describe('Handshake Receipt (D49)', () => {
  it('nothing is sent before the hold-to-save; a dropped receipt row sends nothing', async () => {
    const a = await reviewWithReceipt()
    await t.app.inject({ method: 'GET', url: `/v1/sessions/${a.sessionId}/review`, headers: auth(a.token) })
    expect(receiptMails(a.world)).toEqual([])
    expect(await t.ctx.db.select().from(receipts)).toEqual([])
    const res = await a.commit([{ id: a.receiptId, keep: false }])
    expect(res.receiptSent).toBe(false)
    expect(receiptMails(a.world)).toEqual([])
    expect(await t.ctx.db.select().from(receipts)).toEqual([])
  })

  it('on save: one plain-text email as a reply in the latest thread, with the items, the link and /privacy', async () => {
    const a = await reviewWithReceipt()
    const res = await a.commit()
    expect(res).toMatchObject({ saved: 3, failed: 0, receiptSent: true })
    expect(res.toast).toContain('Receipt sent to Omar.')
    const mails = receiptMails(a.world)
    expect(mails).toHaveLength(1)
    const m = mails[0]!
    expect(m.to).toEqual(['omar@acme.example'])
    expect(m.subject).toBe('Re: Coffee this week')
    expect(m.threadId).toBe('thread-omar-coffee')
    expect(m.inReplyTo).toBe('<msg-coffee-omar@demo.handshake.local>')
    expect(m.references).toBe('<msg-coffee-omar@demo.handshake.local>')
    expect(m.body).toContain('- Meeting: Tue, Dec 1 at 4:00 PM (30 min)')
    expect(m.body).toContain('- Karim will send the deck by Thu, Nov 26')
    expect(m.body).toContain('- Omar will make the intro to Sara')
    expect(m.body).toContain('created with Handshake from notes taken during our conversation')
    expect(m.body).toContain('http://localhost:8787/privacy')
    expect(a.world.lastLink('/r/')).toMatch(/^http:\/\/localhost:8787\/r\/[A-Za-z0-9_-]{32}$/)
    // A second commit cannot send it again.
    expect((await a.commit()) as unknown).toMatchObject({ error: { code: 'not_in_review', lens: 'Already saved.' } })
    expect(receiptMails(a.world)).toHaveLength(1)
  })

  it('the token is 192 random bits; only its hash is stored; the link expires after 30 days', async () => {
    const a = await reviewWithReceipt()
    await a.commit()
    const url = a.world.lastLink('/r/')!
    const token = url.split('/r/')[1]!
    expect(Buffer.from(token, 'base64url')).toHaveLength(24)
    const [row] = await t.ctx.db.select().from(receipts)
    expect(row!.tokenHash).toBe(hashToken(token))
    expect(row!.tokenHash).not.toContain(token)
    expect(row!.expiresAt.getTime() - row!.createdAt.getTime()).toBe(30 * DAY)
    expect((await t.app.inject({ method: 'GET', url: pathOf(url) })).statusCode).toBe(200)
    expect((await t.app.inject({ method: 'GET', url: '/r/not-a-token' })).statusCode).toBe(404)
    expect((await t.app.inject({ method: 'GET', url: `/r/${'A'.repeat(32)}` })).statusCode).toBe(404)
    t.time.now = new Date(t.time.now.getTime() + 30 * DAY + 60_000)
    const expired = await t.app.inject({ method: 'GET', url: pathOf(url) })
    expect(expired.statusCode).toBe(404)
    expect(expired.body).toContain('expired')
  })

  it('the page: noindex, no referrer, no cache, first names only, Confirm all and a short fix per item', async () => {
    const a = await reviewWithReceipt()
    await a.commit()
    const r = await t.app.inject({ method: 'GET', url: pathOf(a.world.lastLink('/r/')!) })
    expect(r.headers['x-robots-tag']).toContain('noindex')
    expect(r.headers['referrer-policy']).toBe('no-referrer')
    expect(r.headers['cache-control']).toBe('no-store')
    expect(r.body).toContain('<meta name="robots" content="noindex, nofollow, noarchive">')
    expect(r.body).toContain('What you and Karim agreed')
    expect(r.body).toContain('Karim will send the deck by Thu, Nov 26')
    expect(r.body).toContain('Confirm all')
    expect(r.body.match(/Something's wrong|Something&#39;s wrong/g)).toHaveLength(3)
    expect(r.body).toContain('maxlength="140"')
    for (const hidden of ['Hassan', 'Said', 'omar@acme.example', 'karim@', 'Sara - Acme sync']) expect(r.body).not.toContain(hidden)
  })

  it('confirm all once; each item answers once; Home and Person say "Omar confirmed the agreement"', async () => {
    const a = await reviewWithReceipt()
    await a.commit()
    const path = pathOf(a.world.lastLink('/r/')!)
    const c = await t.app.inject({ method: 'POST', url: `${path}/confirm`, payload: '', headers: { 'content-type': 'application/x-www-form-urlencoded' } })
    expect(c.statusCode).toBe(303)
    expect(c.headers.location).toBe(`${path}?done=confirmed`)
    const items = await t.ctx.db.select().from(receiptItems)
    expect(items.map(i => i.status)).toEqual(['confirmed', 'confirmed', 'confirmed'])
    // A later fix on a confirmed item is refused; nothing changes.
    const fix = await t.app.inject({ method: 'POST', url: `${path}/fix`, payload: `item=${items[0]!.id}&text=no`, headers: { 'content-type': 'application/x-www-form-urlencoded' } })
    expect(fix.headers.location).toBe(`${path}?done=answered`)
    expect((await t.ctx.db.select().from(receiptItems)).every(i => i.status === 'confirmed' && i.fixText === null)).toBe(true)
    const home = (await t.app.inject({ method: 'GET', url: '/v1/home', headers: auth(a.token) })).json() as HomeRes
    expect(home.receiptNews?.map(n => [n.kind, n.personName, n.needsAccept])).toEqual([['confirmed', 'Omar Said', false]])
    const person = (await t.app.inject({ method: 'GET', url: `/v1/people/${a.omar.id}`, headers: auth(a.token) })).json() as PersonRes
    expect(person.receiptNews?.[0]?.kind).toBe('confirmed')
  })

  it('a fix to your promise waits for your tap: accept changes the ledger once; their own fix applies at once', async () => {
    const a = await reviewWithReceipt()
    await a.commit()
    const path = pathOf(a.world.lastLink('/r/')!)
    const items = await t.ctx.db.select().from(receiptItems)
    const mine = items.find(i => i.kind === 'user_owes')!
    const theirs = items.find(i => i.kind === 'counterpart_owes')!
    const form = { 'content-type': 'application/x-www-form-urlencoded' }
    const before = (await t.ctx.db.select().from(promises).where(eq(promises.id, mine.promiseId!)))[0]!
    await t.app.inject({ method: 'POST', url: `${path}/fix`, payload: `item=${mine.id}&text=${encodeURIComponent('deck by Friday please')}`, headers: form })
    await t.app.inject({ method: 'POST', url: `${path}/fix`, payload: `item=${theirs.id}&text=${encodeURIComponent('intro next Monday')}`, headers: form })
    // Yours: unchanged until you accept.
    const still = (await t.ctx.db.select().from(promises).where(eq(promises.id, mine.promiseId!)))[0]!
    expect(still.dueAt?.toISOString()).toBe(before.dueAt?.toISOString())
    expect(still.note).toBeNull()
    // Theirs: applied (note and the new due date).
    const intro = (await t.ctx.db.select().from(promises).where(eq(promises.id, theirs.promiseId!)))[0]!
    expect(intro.note).toBe('intro next Monday')
    expect(intro.dueAt?.toISOString()).toBe(new Date('2026-11-30T18:00:00+04:00').toISOString())
    const home = (await t.app.inject({ method: 'GET', url: '/v1/home', headers: auth(a.token) })).json() as HomeRes
    expect(home.receiptNews?.map(n => `${n.kind} ${n.fix} ${n.needsAccept}`)).toEqual(['changed deck by Friday please true', 'changed intro next Monday false'])
    expect(home.receiptNews?.[0]?.was).toBe('send the deck by Thu, Nov 26')
    const accept = await t.app.inject({ method: 'POST', url: `/v1/receipt-items/${mine.id}/accept`, headers: auth(a.token), payload: {} })
    expect(accept.json()).toEqual({ ok: true, text: 'Due date now Fri.' })
    const after = (await t.ctx.db.select().from(promises).where(eq(promises.id, mine.promiseId!)))[0]!
    expect(after.dueAt?.toISOString()).toBe(new Date('2026-11-27T18:00:00+04:00').toISOString())
    expect(after.note).toBe('deck by Friday please')
    expect((await t.app.inject({ method: 'POST', url: `/v1/receipt-items/${mine.id}/accept`, headers: auth(a.token), payload: {} })).statusCode).toBe(409)
    expect((await t.app.inject({ method: 'POST', url: `/v1/receipt-items/${theirs.id}/accept`, headers: auth(a.token), payload: {} })).statusCode).toBe(409)
    // Another user cannot decide it.
    const other = await demoToken(t)
    expect((await t.app.inject({ method: 'POST', url: `/v1/receipt-items/${mine.id}/decline`, headers: auth(other), payload: {} })).statusCode).toBe(404)
  })

  it('declining a fix (or a meeting fix) leaves the ledger and the calendar as they were', async () => {
    const a = await reviewWithReceipt()
    await a.commit()
    const path = pathOf(a.world.lastLink('/r/')!)
    const items = await t.ctx.db.select().from(receiptItems)
    const mine = items.find(i => i.kind === 'user_owes')!
    const meeting = items.find(i => i.kind === 'meeting')!
    const form = { 'content-type': 'application/x-www-form-urlencoded' }
    await t.app.inject({ method: 'POST', url: `${path}/fix`, payload: `item=${mine.id}&text=next+month`, headers: form })
    await t.app.inject({ method: 'POST', url: `${path}/fix`, payload: `item=${meeting.id}&text=5pm+is+better`, headers: form })
    const events = a.world.events.map(e => `${e.id} ${e.start.toISOString()}`)
    expect((await t.app.inject({ method: 'POST', url: `/v1/receipt-items/${mine.id}/decline`, headers: auth(a.token), payload: {} })).json()).toEqual({ ok: true, text: 'Kept yours. Nothing changed.' })
    expect((await t.app.inject({ method: 'POST', url: `/v1/receipt-items/${meeting.id}/accept`, headers: auth(a.token), payload: {} })).json()).toEqual({ ok: true, text: 'Noted. Calendar unchanged.' })
    expect((await t.ctx.db.select().from(promises).where(eq(promises.id, mine.promiseId!)))[0]!.note).toBeNull()
    expect(a.world.events.map(e => `${e.id} ${e.start.toISOString()}`)).toEqual(events)
  })

  it('fix text: 1 to 140 characters, newlines flattened', async () => {
    const a = await reviewWithReceipt()
    await a.commit()
    const path = pathOf(a.world.lastLink('/r/')!)
    const [item] = await t.ctx.db.select().from(receiptItems)
    const form = { 'content-type': 'application/x-www-form-urlencoded' }
    const long = await t.app.inject({ method: 'POST', url: `${path}/fix`, payload: `item=${item!.id}&text=${'x'.repeat(141)}`, headers: form })
    expect(long.headers.location).toBe(`${path}?done=badfix`)
    const empty = await t.app.inject({ method: 'POST', url: `${path}/fix`, payload: `item=${item!.id}&text=+++`, headers: form })
    expect(empty.headers.location).toBe(`${path}?done=badfix`)
    await t.app.inject({ method: 'POST', url: `${path}/fix`, payload: `item=${item!.id}&text=${encodeURIComponent('a\r\nb')}`, headers: form })
    expect((await t.ctx.db.select().from(receiptItems).where(eq(receiptItems.id, item!.id)))[0]!.fixText).toBe('a b')
  })

  it('the verifier never takes our own receipt email as evidence (D55)', async () => {
    const a = await reviewWithReceipt()
    await a.commit()
    const deck = (await t.ctx.db.select().from(promises).where(and(eq(promises.userId, a.user.id), eq(promises.object, 'deck'))))[0]!
    // The receipt mentions the deck and went to Omar, so it is the kind of mail a judge could mistake for delivery.
    expect(receiptMails(a.world)).toHaveLength(1)
    t.time.now = new Date(t.time.now.getTime() + 10 * 60_000)
    await t.app.inject({ method: 'POST', url: '/v1/verify/run', headers: auth(a.token) })
    expect((await t.ctx.db.select().from(promises).where(eq(promises.id, deck.id)))[0]!.status).toBe('open')
  })

  it('retention: an expired receipt is deleted with every answer on it', async () => {
    const { runRetention } = await import('../src/promises/retention.ts')
    const a = await reviewWithReceipt()
    await a.commit()
    // Demo users are deleted after a day anyway; a linked user shows the 30-day receipt rule itself.
    await t.ctx.db.update(users).set({ demo: false }).where(eq(users.id, a.user.id))
    await runRetention(t.ctx.db, new Date(t.time.now.getTime() + 29 * DAY))
    expect(await t.ctx.db.select().from(receipts)).toHaveLength(1)
    await runRetention(t.ctx.db, new Date(t.time.now.getTime() + 31 * DAY))
    expect(await t.ctx.db.select().from(receipts)).toEqual([])
    expect(await t.ctx.db.select().from(receiptItems)).toEqual([])
  })

  it('the page is rate limited per IP', async () => {
    const a = await reviewWithReceipt()
    await a.commit()
    const path = pathOf(a.world.lastLink('/r/')!)
    const codes: number[] = []
    for (let i = 0; i < 32; i++) codes.push((await t.app.inject({ method: 'GET', url: path })).statusCode)
    expect(codes.slice(0, 30).every(c => c === 200)).toBe(true)
    expect(codes.slice(30)).toEqual([429, 429])
    const posts: number[] = []
    for (let i = 0; i < 11; i++) posts.push((await t.app.inject({ method: 'POST', url: `/r/${'A'.repeat(32)}/confirm`, payload: '', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).statusCode)
    expect(posts.at(-1)).toBe(429)
    // Guessing tokens hits the same limiter.
    expect((await t.app.inject({ method: 'GET', url: `/r/${'B'.repeat(32)}` })).statusCode).toBe(429)
  })
})

describe('Nudge (D49)', () => {
  async function lateIntro(ageDays: number) {
    const token = await demoToken(t)
    const user = await userFromToken(t.ctx.db, token, t.time.now)
    const [omar] = await t.ctx.db.select().from(people).where(and(eq(people.userId, user.id), eq(people.displayName, 'Omar Said')))
    const [p] = await t.ctx.db
      .insert(promises)
      .values({ userId: user.id, personId: omar!.id, direction: 'counterpart_owes', action: 'introduce', object: 'intro to Sara', status: 'open', source: 'session', createdAt: new Date(t.time.now.getTime() - ageDays * DAY) })
      .returning()
    return { token, user, omarId: omar!.id, promiseId: p!.id, world: t.ctx.demo.world(user.id) }
  }

  it('a late promise they owe: Person offers it; prepare drafts a reply in the thread; only send sends; it stays open', async () => {
    const a = await lateIntro(3)
    const person = (await t.app.inject({ method: 'GET', url: `/v1/people/${a.omarId}`, headers: auth(a.token) })).json() as PersonRes
    expect(person.theyOwe.find(p => p.id === a.promiseId)?.canNudge).toBe(true)
    const sentBefore = a.world.sentMail().length
    const prep = (await t.app.inject({ method: 'POST', url: `/v1/promises/${a.promiseId}/nudge/prepare`, headers: auth(a.token), payload: {} })).json() as { draftId: string; subject: string; firstLine: string; to: string }
    expect(prep).toMatchObject({ to: 'omar@acme.example', subject: 'Re: Coffee this week', file: null })
    expect(prep.firstLine).toBe('Hi Omar, a quick reminder about the intro to Sara from Sun, Nov 22.')
    expect(a.world.sentMail()).toHaveLength(sentBefore) // a draft only
    const sent = await t.app.inject({ method: 'POST', url: `/v1/promises/${a.promiseId}/nudge/send`, headers: auth(a.token), payload: { draftId: prep.draftId } })
    expect(sent.json()).toEqual({ nudge: true, to: 'omar@acme.example', object: 'intro to Sara', personName: 'Omar Said' })
    const last = a.world.mail.filter(m => m.box === 'sent').at(-1)!
    expect(last).toMatchObject({ subject: 'Re: Coffee this week', inReplyTo: '<msg-coffee-omar@demo.handshake.local>' })
    expect((await t.ctx.db.select().from(promises).where(eq(promises.id, a.promiseId)))[0]!.status).toBe('open')
    // The same draft never sends twice.
    expect((await t.app.inject({ method: 'POST', url: `/v1/promises/${a.promiseId}/nudge/send`, headers: auth(a.token), payload: { draftId: prep.draftId } })).statusCode).toBe(409)
  })

  it('not late yet: no nudge', async () => {
    const a = await lateIntro(1)
    const person = (await t.app.inject({ method: 'GET', url: `/v1/people/${a.omarId}`, headers: auth(a.token) })).json() as PersonRes
    expect(person.theyOwe.find(p => p.id === a.promiseId)?.canNudge).toBe(false)
    expect((await t.app.inject({ method: 'POST', url: `/v1/promises/${a.promiseId}/nudge/prepare`, headers: auth(a.token), payload: {} })).statusCode).toBe(409)
  })
})
