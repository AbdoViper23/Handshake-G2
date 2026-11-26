import { and, eq, inArray } from 'drizzle-orm'
import type { HomeRes, PersonRes, PromiseView } from '@handshake/shared'
import type { Db } from '../db/client.ts'
import { people, promises, type PersonRow, type PromiseRow, type User } from '../db/schema.ts'
import { isBlocking } from '../calendar/rules.ts'
import type { GoogleWorkspace } from '../google/types.ts'
import { dayDiff, dueLabel, formatMonthDay, formatTime, startOfDay, toIsoWithOffset } from '../lib/time.ts'
import { toPerson, upsertPerson } from '../people/service.ts'
import { receiptNews } from './receipt.ts'

const HOUR = 3_600_000
const DAY = 24 * HOUR

export function promiseView(p: PromiseRow, person: PersonRow, now: Date, tz: string): PromiseView {
  const due = dueLabel(p.dueAt, now, tz)
  return {
    id: p.id,
    direction: p.direction,
    action: p.action,
    object: p.object,
    personId: person.id,
    personName: person.displayName,
    dueAt: p.dueAt ? toIsoWithOffset(p.dueAt, tz) : null,
    dueLabel: p.status === 'open' ? due.label : null,
    late: p.status === 'open' && due.late,
    status: p.status,
    evidenceUrl: p.evidenceUrl,
    keptAt: p.keptAt ? toIsoWithOffset(p.keptAt, tz) : null,
    evidenceLabel: evidenceLabel(p, person, tz),
    canNudge: canNudge(p, now),
  }
}

/** An undated promise they owe counts as late after this long (D49 Nudge). */
export const UNDATED_LATE_MS = 2 * DAY

/** Late enough to nudge: they owe it, it is open, and past its due date or undated and older than 2 days. */
export function canNudge(p: PromiseRow, now: Date): boolean {
  if (p.status !== 'open' || p.direction !== 'counterpart_owes') return false
  return p.dueAt ? p.dueAt.getTime() < now.getTime() : now.getTime() - p.createdAt.getTime() > UNDATED_LATE_MS
}

/**
 * Where a kept promise's proof is, for the lens (D47): "Omar's email, Nov 27" when their mail closed it,
 * "your email, Nov 27" when yours did (sent from Close or found by the verifier), else "marked kept, Nov 27".
 */
export function evidenceLabel(p: PromiseRow, person: PersonRow, tz: string): string | null {
  if (p.status !== 'kept' || !p.keptAt) return null
  const day = formatMonthDay(p.keptAt, tz)
  if (!p.evidenceUrl) return `marked kept, ${day}`
  const first = person.displayName.trim().split(/\s+/)[0] ?? person.displayName
  return p.direction === 'counterpart_owes' ? `${first}'s email, ${day}` : `your email, ${day}`
}

/** Most urgent first: user_owes before counterpart_owes, then earliest due, undated last. */
export function urgency(a: PromiseRow, b: PromiseRow): number {
  if (a.direction !== b.direction) return a.direction === 'user_owes' ? -1 : 1
  const da = a.dueAt?.getTime() ?? Infinity
  const db = b.dueAt?.getTime() ?? Infinity
  return da !== db ? da - db : a.createdAt.getTime() - b.createdAt.getTime()
}

async function userPromises(db: Db, userId: string): Promise<{ p: PromiseRow; person: PersonRow }[]> {
  const rows = await db.select({ p: promises, person: people }).from(promises).innerJoin(people, eq(promises.personId, people.id)).where(eq(promises.userId, userId))
  return rows
}

/** Keep rate of the user's promises to one person: kept / (kept + open). Dropped ones do not count. */
export function keepRate(rows: PromiseRow[]): { kept: number; total: number } {
  const mine = rows.filter(r => r.direction === 'user_owes' && r.status !== 'dropped')
  return { kept: mine.filter(r => r.status === 'kept').length, total: mine.length }
}

/** GET /v1/home (docs/02 M7, docs/03 S1). */
export async function buildHome(db: Db, user: User, g: GoogleWorkspace, now: Date, scripted = false): Promise<HomeRes> {
  const tz = user.tz
  const all = await userPromises(db, user.id)

  // Next meeting within 60 min (in progress counts), from Calendar.
  let next: HomeRes['nextMeeting'] = null
  let meetingPersonIds: string[] = []
  let todayPersonIds = new Set<string>()
  try {
    const endOfDay = new Date(startOfDay(now, tz).getTime() + DAY)
    const until = new Date(Math.max(endOfDay.getTime(), now.getTime() + HOUR)) // 23:30 still sees a 00:15 meeting
    const events = (await g.calendar.listEvents(now, until)).filter(e => !e.allDay && isBlocking(e))
    for (const ev of events.filter(e => e.start < endOfDay)) {
      for (const a of ev.attendees.filter(x => !x.self && !x.resource)) {
        const known = all.find(r => r.person.email === a.email.toLowerCase())?.person
        if (known) todayPersonIds.add(known.id)
      }
    }
    // Next meeting = first event within 60 min with another person (focus blocks are not meetings, P3 review).
    const ev = events.find(e => e.start.getTime() <= now.getTime() + HOUR && e.attendees.some(x => !x.self && !x.resource))
    if (ev) {
      const a = ev.attendees.find(x => !x.self && !x.resource)
      const person = a ? await upsertPerson(db, user.id, { email: a.email, name: a.name, source: 'calendar' }, now) : null
      meetingPersonIds = person ? [person.id] : []
      next = {
        title: ev.summary,
        startAt: toIsoWithOffset(ev.start, tz),
        endAt: toIsoWithOffset(ev.end, tz),
        startLabel: formatTime(ev.start, tz),
        inProgress: ev.start <= now,
        person: person ? toPerson(person) : null,
      }
    }
  } catch {
    // Calendar down: Home still shows the ledger.
    todayPersonIds = new Set()
  }

  const open = all.filter(r => r.p.status === 'open')
  const loopsRows = next
    ? open.filter(r => meetingPersonIds.includes(r.person.id))
    : open.filter(r => r.p.direction === 'user_owes' && r.p.dueAt && dayDiff(now, r.p.dueAt, tz) <= 0)
  const loops = loopsRows.sort((a, b) => urgency(a.p, b.p)).slice(0, 3).map(r => promiseView(r.p, r.person, now, tz))

  const recentlyKept = all
    .filter(r => r.p.status === 'kept' && r.p.closedBy === 'verifier' && r.p.keptAt && now.getTime() - r.p.keptAt.getTime() < DAY)
    .filter(r => (next ? meetingPersonIds.includes(r.person.id) : true))
    .sort((a, b) => (b.p.keptAt?.getTime() ?? 0) - (a.p.keptAt?.getTime() ?? 0))
    .slice(0, 2)
    .map(r => promiseView(r.p, r.person, now, tz))

  const weekAgo = now.getTime() - 7 * DAY
  const week = all.filter(
    r =>
      r.p.direction === 'user_owes' &&
      r.p.status !== 'dropped' &&
      ((r.p.dueAt && r.p.dueAt.getTime() >= weekAgo && r.p.dueAt <= now) || (r.p.keptAt && r.p.keptAt.getTime() >= weekAgo)),
  )

  return {
    now: toIsoWithOffset(now, tz),
    nowLabel: formatTime(now, tz),
    // Hard rule 8: DEMO when the data is seeded or the conversation is scripted (D52).
    demo: user.demo || scripted,
    userName: user.name,
    nextMeeting: next,
    loops,
    recentlyKept,
    receiptNews: await receiptNews(db, user, now),
    counts: {
      openLoopsToday: open.filter(r => todayPersonIds.has(r.person.id)).length,
      // Due today or already late (variant B shows them together).
      dueToday: open.filter(r => r.p.direction === 'user_owes' && r.p.dueAt && dayDiff(now, r.p.dueAt, tz) <= 0).length,
      owedToYou: open.filter(r => r.p.direction === 'counterpart_owes').length,
      keptThisWeek: week.filter(r => r.p.status === 'kept').length,
      totalThisWeek: week.length,
    },
  }
}

/** GET /v1/people/:id (docs/03 S6). */
export async function buildPerson(db: Db, user: User, person: PersonRow, now: Date): Promise<PersonRes> {
  const rows = await db.select().from(promises).where(and(eq(promises.userId, user.id), eq(promises.personId, person.id)))
  const open = rows.filter(r => r.status === 'open').sort(urgency)
  return {
    person: toPerson(person),
    youOwe: open.filter(r => r.direction === 'user_owes').map(r => promiseView(r, person, now, user.tz)),
    theyOwe: open.filter(r => r.direction === 'counterpart_owes').map(r => promiseView(r, person, now, user.tz)),
    ...keepRate(rows),
    keptItems: rows
      .filter(r => r.status === 'kept' && r.keptAt)
      .sort((a, b) => (b.keptAt?.getTime() ?? 0) - (a.keptAt?.getTime() ?? 0))
      .slice(0, 2)
      .map(r => promiseView(r, person, now, user.tz)),
    receiptNews: await receiptNews(db, user, now, person.id),
  }
}

export async function promisesByIds(db: Db, userId: string, ids: string[]): Promise<PromiseRow[]> {
  if (ids.length === 0) return []
  return db.select().from(promises).where(and(eq(promises.userId, userId), inArray(promises.id, ids)))
}
