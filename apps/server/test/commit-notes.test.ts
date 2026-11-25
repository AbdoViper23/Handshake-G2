import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import type { ReviewItem, ReviewRes } from '@handshake/shared'
import { userFromToken } from '../src/auth/devices.ts'
import { promises, sessions } from '../src/db/schema.ts'
import { saveReview } from '../src/live/persist.ts'
import { deepgramNoteTranscriber, deepgramNoteUrl } from '../src/stt/prerecorded.ts'
import { auth, demoToken, makeTestApp, type TestEnv } from './helpers.ts'

let t: TestEnv
beforeEach(async () => {
  t = await makeTestApp()
})
afterEach(async () => t.close())

async function reviewSession(token: string, items: ReviewItem[]) {
  const user = await userFromToken(t.ctx.db, token, t.time.now)
  const world = t.ctx.demo.world(user.id)
  const omar = (await t.app.inject({ method: 'GET', url: '/v1/people/recent', headers: auth(token) })).json().people.find((p: { displayName: string }) => p.displayName === 'Omar Said')
  const [s] = await t.ctx.db.insert(sessions).values({ userId: user.id, personId: omar.id, status: 'live' }).returning()
  await saveReview(t.ctx.db, s!.id, items, t.time.now)
  return { user, world, sessionId: s!.id }
}

const ev = '2026-12-01T16:00:00+04:00'
const items = (eventId: string): ReviewItem[] => [
  { kind: 'meeting', id: crypto.randomUUID(), title: 'Omar / Karim - follow-up', startAt: ev, durationMin: 30, startLabel: 'Tue 4:00 PM', calendarEventId: eventId, sendInvite: true, confidence: 0.9, quote: 'q', keep: true, uncertain: false },
  { kind: 'promise', id: crypto.randomUUID(), direction: 'user_owes', action: 'send', object: 'deck', dueAt: '2026-11-26T18:00:00+04:00', dueLabel: 'Thu', confidence: 0.9, quote: 'q', keep: true, uncertain: false },
  { kind: 'promise', id: crypto.randomUUID(), direction: 'counterpart_owes', action: 'introduce', object: 'intro to Sara', dueAt: null, dueLabel: null, confidence: 0.6, quote: 'q', keep: false, uncertain: true },
  { kind: 'reschedule_draft', id: crypto.randomUUID(), toName: 'Sara Ali', toEmail: 'sara@acme.example', eventTitle: 'Acme sync with Sara', confidence: 0.9, quote: 'q', keep: true, uncertain: false },
]

describe('session commit (M5)', () => {
  it('saves kept items, sends invites only for kept meetings, sets a 09:00 reminder, drafts (never sends) the note', async () => {
    const token = await demoToken(t)
    const user0 = await userFromToken(t.ctx.db, token, t.time.now)
    const w0 = t.ctx.demo.world(user0.id)
    const booked = await w0.calendar.insertEvent({ summary: 'Omar / Karim - follow-up', start: new Date(ev), end: new Date(Date.parse(ev) + 1800_000), timeZone: 'Asia/Dubai', attendees: [{ email: 'omar@acme.example' }], description: '' })
    const its = items(booked.id)
    const { user, world, sessionId } = await reviewSession(token, its)
    expect(world.invitesSent).toEqual([])
    const res = await t.app.inject({
      method: 'POST', url: `/v1/sessions/${sessionId}/commit`, headers: auth(token),
      payload: { decisions: [{ id: its[0]!.id, keep: true }, { id: its[1]!.id, keep: true, direction: 'user_owes' }, { id: its[2]!.id, keep: true, direction: 'counterpart_owes' }, { id: its[3]!.id, keep: true }] },
    })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ saved: 4, invitesSent: 1, remindersSet: 1, draftsCreated: 1, toast: 'Saved 4. Reminder set for Thu.' })
    expect(world.invitesSent).toEqual([{ eventId: booked.id, emails: ['omar@acme.example'] }])
    const reminder = world.events.find(e => e.summary === 'Handshake: deck to Omar')
    expect(reminder?.start.toISOString()).toBe(new Date('2026-11-26T09:00:00+04:00').toISOString())
    expect(reminder?.attendees.filter(a => !a.self)).toEqual([])
    expect([...world.drafts.values()].map(d => d.to)).toEqual(['sara@acme.example'])
    expect(world.sentMail().filter(m => m.to.includes('sara@acme.example'))).toEqual([])
    const saved = await t.ctx.db.select().from(promises).where(eq(promises.userId, user.id))
    expect(saved.filter(p => p.sourceSessionId === sessionId).map(p => `${p.direction}:${p.object}`).sort()).toEqual(['counterpart_owes:intro to Sara', 'user_owes:deck'])
    const again = await t.app.inject({ method: 'POST', url: `/v1/sessions/${sessionId}/commit`, headers: auth(token), payload: { decisions: [] } })
    expect(again.statusCode).toBe(409)
  })

  it('dropped meetings get no invite; flipped direction is saved', async () => {
    const token = await demoToken(t)
    const its = items('ev-x')
    const { world, sessionId, user } = await reviewSession(token, its)
    await t.app.inject({ method: 'POST', url: `/v1/sessions/${sessionId}/commit`, headers: auth(token), payload: { decisions: [{ id: its[0]!.id, keep: false }, { id: its[1]!.id, keep: true, direction: 'counterpart_owes' }, { id: its[3]!.id, keep: false }] } })
    expect(world.invitesSent).toEqual([])
    const saved = await t.ctx.db.select().from(promises).where(eq(promises.sourceSessionId, sessionId))
    expect(saved.map(p => p.direction)).toEqual(['counterpart_owes'])
    expect(world.events.some(e => e.summary.startsWith('Handshake:'))).toBe(false)
    expect(user.demo).toBe(true)
  })
})

describe('Quick Note (M6)', () => {
  it('demo note becomes a review: deck by Thu (you owe) and intro to Sara (Omar owes)', async () => {
    const token = await demoToken(t)
    const res = await t.app.inject({ method: 'POST', url: '/v1/notes', headers: { ...auth(token), 'content-type': 'application/octet-stream' }, payload: Buffer.alloc(32_000) })
    expect(res.statusCode).toBe(200)
    const r = res.json() as ReviewRes
    expect(r.counterpart?.displayName).toBe('Omar Said')
    expect(r.items.map(i => (i.kind === 'promise' ? `${i.direction} ${i.object} ${i.dueLabel}` : i.kind))).toEqual(['user_owes deck Thu', 'counterpart_owes intro to Sara null'])
    const review = await t.app.inject({ method: 'GET', url: `/v1/sessions/${r.sessionId}/review`, headers: auth(token) })
    expect(review.statusCode).toBe(200)
  })

  it('rejects empty bodies and notes over 30 s', async () => {
    const token = await demoToken(t)
    expect((await t.app.inject({ method: 'POST', url: '/v1/notes', headers: { ...auth(token), 'content-type': 'application/octet-stream' }, payload: Buffer.alloc(0) })).statusCode).toBe(400)
    expect((await t.app.inject({ method: 'POST', url: '/v1/notes', headers: { ...auth(token), 'content-type': 'application/octet-stream' }, payload: Buffer.alloc(31 * 32_000 + 40_000) })).statusCode).toBe(413)
  })
})

describe('Deepgram pre-recorded', () => {
  it('uses the note params with mip_opt_out and returns the transcript', async () => {
    expect(new URL(deepgramNoteUrl('nova-3')).searchParams.get('mip_opt_out')).toBe('true')
    let seen: { url: string; auth: string | null } | null = null
    const fakeFetch = (async (url: string, init: RequestInit) => {
      seen = { url, auth: new Headers(init.headers).get('authorization') }
      return new Response(JSON.stringify({ results: { channels: [{ alternatives: [{ transcript: ' Met Omar. ' }] }] } }))
    }) as unknown as typeof fetch
    expect(await deepgramNoteTranscriber('key', 'nova-3', fakeFetch)(Buffer.alloc(10))).toBe('Met Omar.')
    expect(seen).toMatchObject({ auth: 'Token key' })
  })
})
