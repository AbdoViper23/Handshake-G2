import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ClosePrepareRes, ReviewItem } from '@handshake/shared'
import { userFromToken } from '../src/auth/devices.ts'
import { people, promises, sessions } from '../src/db/schema.ts'
import { saveReview } from '../src/live/persist.ts'
import { auth, demoToken, makeTestApp, type TestEnv } from './helpers.ts'

let t: TestEnv
beforeEach(async () => {
  t = await makeTestApp()
})
afterEach(async () => t.close())

async function setup(items: ReviewItem[]) {
  const token = await demoToken(t)
  const user = await userFromToken(t.ctx.db, token, t.time.now)
  const world = t.ctx.demo.world(user.id)
  const [omar] = await t.ctx.db.select().from(people).where(and(eq(people.userId, user.id), eq(people.displayName, 'Omar Said')))
  const [s] = await t.ctx.db.insert(sessions).values({ userId: user.id, personId: omar!.id, status: 'live' }).returning()
  await saveReview(t.ctx.db, s!.id, items, t.time.now)
  return { token, user, world, sessionId: s!.id, omarId: omar!.id }
}
const commit = (token: string, sessionId: string, decisions: unknown[] = []) =>
  t.app.inject({ method: 'POST', url: `/v1/sessions/${sessionId}/commit`, headers: auth(token), payload: { decisions } })

const meeting = (id = crypto.randomUUID()): ReviewItem => ({ kind: 'meeting', id, title: 'Follow-up', startAt: '2026-12-01T16:00:00+04:00', durationMin: 30, startLabel: 'Tue 4:00 PM', calendarEventId: null, sendInvite: true, confidence: 0.9, quote: 'q', keep: true, uncertain: false })
const deck = (dueAt: string, id = crypto.randomUUID()): ReviewItem => ({ kind: 'promise', id, direction: 'user_owes', action: 'send', object: 'deck', dueAt, dueLabel: 'Thu', confidence: 0.9, quote: 'q', keep: true, uncertain: false })

describe('P5/6 review: commit retries never duplicate', () => {
  it('reminder failure: promise saved once, toast says the reminder is missing, nothing left to retry', async () => {
    const { token, world, sessionId, user } = await setup([deck('2026-11-26T18:00:00+04:00')])
    const insert = world.calendar.insertEvent
    world.calendar.insertEvent = async () => { throw new Error('calendar down') }
    const r = (await commit(token, sessionId)).json()
    world.calendar.insertEvent = insert
    expect(r).toMatchObject({ saved: 1, failed: 0 })
    expect(r.toast).toContain('Reminder not set.')
    const rows = await t.ctx.db.select().from(promises).where(and(eq(promises.userId, user.id), eq(promises.object, 'deck')))
    expect(rows).toHaveLength(1)
  })

  it('invite failure: retry reuses the event and sends invites once', async () => {
    const { token, world, sessionId } = await setup([meeting()])
    const send = world.calendar.sendInvites
    world.calendar.sendInvites = async () => { throw new Error('gmail down') }
    const first = (await commit(token, sessionId)).json()
    expect(first).toMatchObject({ saved: 0, failed: 1 })
    world.calendar.sendInvites = send
    const second = (await commit(token, sessionId)).json()
    expect(second).toMatchObject({ saved: 1, failed: 0, invitesSent: 1 })
    expect(world.events.filter(e => e.summary === 'Follow-up')).toHaveLength(1)
    expect(world.invitesSent).toHaveLength(1)
  })

  it('a due-today reminder is never in the past', async () => {
    const { token, world, sessionId } = await setup([deck('2026-11-25T18:00:00+04:00')])
    await commit(token, sessionId)
    const rem = world.events.find(e => e.summary === 'Handshake: deck to Omar')
    expect(rem!.start.getTime()).toBeGreaterThan(t.time.now.getTime())
  })

  it('dropping a live-booked meeting removes its event; committed sessions cannot be discarded', async () => {
    const { token, world, sessionId, user } = await setup([])
    const ev = await world.calendar.insertEvent({ summary: 'Booked live', start: new Date('2026-12-01T16:00:00+04:00'), end: new Date('2026-12-01T16:30:00+04:00'), timeZone: 'Asia/Dubai', attendees: [], description: '' })
    const [s2] = await t.ctx.db.insert(sessions).values({ userId: user.id, status: 'live' }).returning()
    const m = { ...meeting(), calendarEventId: ev.id } as ReviewItem
    await saveReview(t.ctx.db, s2!.id, [m], t.time.now)
    await commit(token, s2!.id, [{ id: m.id, keep: false }])
    expect(world.events.some(e => e.id === ev.id)).toBe(false)
    expect((await t.app.inject({ method: 'POST', url: `/v1/sessions/${s2!.id}/discard`, headers: auth(token) })).statusCode).toBe(409)
    expect(sessionId).toBeTruthy()
  })
})

describe('P5/6 review: close and notes', () => {
  it('a send that timed out after Gmail sent it is not sent again', async () => {
    const { token, world, user, omarId } = await setup([])
    const [p] = await t.ctx.db.insert(promises).values({ userId: user.id, personId: omarId, direction: 'user_owes', action: 'send', object: 'deck', status: 'open', source: 'session' }).returning()
    const r = (await t.app.inject({ method: 'POST', url: `/v1/promises/${p!.id}/close/prepare`, headers: auth(token), payload: {} })).json() as ClosePrepareRes
    const realSend = world.gmail.sendDraft
    world.gmail.sendDraft = async id => {
      await realSend(id)
      throw new Error('timeout')
    }
    const res = await t.app.inject({ method: 'POST', url: `/v1/promises/${p!.id}/close/send`, headers: auth(token), payload: { draftId: r.draftId } })
    expect(res.statusCode).toBe(200)
    expect(world.sentMail().filter(m => m.subject === 'The deck, as promised')).toHaveLength(1)
    const [row] = await t.ctx.db.select().from(promises).where(eq(promises.id, p!.id))
    expect(row?.status).toBe('kept')
  })

  it('cross-user close and commit are 404', async () => {
    const a = await setup([deck('2026-11-26T18:00:00+04:00')])
    const intruder = await demoToken(t)
    expect((await commit(intruder, a.sessionId)).statusCode).toBe(404)
    const [p] = await t.ctx.db.insert(promises).values({ userId: a.user.id, personId: a.omarId, direction: 'user_owes', action: 'send', object: 'deck', status: 'open', source: 'session' }).returning()
    expect((await t.app.inject({ method: 'POST', url: `/v1/promises/${p!.id}/close/prepare`, headers: auth(intruder), payload: {} })).statusCode).toBe(404)
  })

  it('a contact name with regex characters does not break Quick Note', async () => {
    const { token, user } = await setup([])
    await t.ctx.db.insert(people).values({ userId: user.id, displayName: 'Omar( Weird', email: 'weird@x.example', source: 'calendar', lastSeenAt: t.time.now })
    const r = await t.app.inject({ method: 'POST', url: '/v1/notes', headers: { ...auth(token), 'content-type': 'application/octet-stream' }, payload: Buffer.alloc(32_000) })
    expect(r.statusCode).toBe(200)
  })
})
