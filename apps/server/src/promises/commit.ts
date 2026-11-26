import { and, eq } from 'drizzle-orm'
import type { CommitDecision, ReviewItem, SessionCommitRes } from '@handshake/shared'
import type { Db } from '../db/client.ts'
import { auditLog, meetings, people, promises, sessionItems, sessions, type PersonRow, type User } from '../db/schema.ts'
import { GoogleError, type GoogleWorkspace } from '../google/types.ts'
import { threaded } from '../google/thread.ts'
import { atDayOffset, dayDiff, formatWeekday } from '../lib/time.ts'
import { sql } from 'drizzle-orm'
import { AppError, Errors } from '../lib/errors.ts'
import { loadReview } from '../live/persist.ts'
import { sendReceipt } from './receipt.ts'
import { firstName } from '../live/pipeline.ts'

export interface CommitDeps {
  db: Db
  google: GoogleWorkspace
  now: Date
  /** For the relink message when Google says the token expired. */
  linkLabel: string
  /** For the receipt link (D49). */
  publicBaseUrl: string
  /** Mirror of confirmed promises (Notion, S4). Failures never block the commit. */
  onPromiseSaved?: (p: { id: string; direction: string; object: string; dueAt: Date | null; personLabel: string }) => Promise<void>
}

/** Placeholder when a session ended without a known counterpart (promises need a person). */
async function unknownPerson(db: Db, userId: string, now: Date): Promise<PersonRow> {
  const rows = await db.select().from(people).where(and(eq(people.userId, userId), eq(people.displayName, 'Unknown contact'))).limit(1)
  if (rows[0]) return rows[0]
  const [row] = await db.insert(people).values({ userId, displayName: 'Unknown contact', source: 'manual', lastSeenAt: now }).returning()
  if (!row) throw new Error('person insert failed')
  return row
}

/**
 * POST /v1/sessions/:id/commit (docs/04): writes kept promises and meetings, sends invites only for kept meetings,
 * creates 09:00 reminder events for user_owes with a due date, and turns kept reschedule notes into Gmail drafts
 * (never sent). Runs once: the session moves review -> committed atomically first.
 */
export async function commitSession(d: CommitDeps, user: User, sessionId: string, decisions: CommitDecision[]): Promise<SessionCommitRes> {
  const claimed = await d.db
    .update(sessions)
    .set({ status: 'committed' })
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, user.id), eq(sessions.status, 'review')))
    .returning()
  const session = claimed[0]
  if (!session) throw new AppError('not_in_review', 409, 'Session is not awaiting review', 'Already saved.')
  const items = await loadReview(d.db, sessionId)
  const byId = new Map(decisions.map(x => [x.id, x]))
  const person = session.personId
    ? ((await d.db.select().from(people).where(eq(people.id, session.personId)).limit(1))[0] ?? (await unknownPerson(d.db, user.id, d.now)))
    : await unknownPerson(d.db, user.id, d.now)
  const tz = user.tz
  const res = { saved: 0, invitesSent: 0, remindersSet: 0, draftsCreated: 0, remindersFailed: 0 }
  const reminderDays: Date[] = []
  const failures: string[] = []
  let expired = false

  const receiptItem = items.find(i => i.kind === 'receipt')
  for (const item of items) {
    if (item.kind === 'receipt') continue // after everything else: it lists what was saved
    const decision = byId.get(item.id)
    const keep = decision ? decision.keep : item.keep
    if (!keep) {
      // A live booking the user dropped is removed again; no invite was ever sent for it (D38).
      if (item.kind === 'meeting' && item.calendarEventId) await d.google.calendar.deleteEvent(item.calendarEventId).catch(() => {})
      await d.db.update(sessionItems).set({ decision: 'dropped', quote: null }).where(eq(sessionItems.id, item.id))
      continue
    }
    try {
      // saveItem marks the item kept as soon as its record exists, so a retry never duplicates it (P5/6 review).
      await saveItem(d, user, person, session.id, item, decision?.direction, res, reminderDays)
      res.saved++
    } catch (err) {
      // The item stays pending so the user can retry; nothing is half-sent.
      failures.push(item.kind)
      if (err instanceof GoogleError && err.kind === 'expired') expired = true
    }
  }
  let receiptSent = false
  if (receiptItem) {
    const keep = byId.get(receiptItem.id)?.keep ?? receiptItem.keep
    if (!keep || failures.length > 0) {
      // Dropped, or other items still pending (a retry sends it once everything is saved).
      if (!keep) await d.db.update(sessionItems).set({ decision: 'dropped' }).where(eq(sessionItems.id, receiptItem.id))
    } else {
      try {
        // D49: the one email that goes out on save, and only because the user held to save.
        receiptSent = await sendReceipt(d, user, person, session.id)
        await markKept(d.db, receiptItem.id)
      } catch (err) {
        failures.push('receipt')
        if (err instanceof GoogleError && err.kind === 'expired') expired = true
      }
    }
  }
  if (failures.length > 0) await d.db.update(sessions).set({ status: 'review' }).where(eq(sessions.id, session.id))

  const firstDue = reminderDays.sort((a, b) => a.getTime() - b.getTime())[0]
  let toast = `Saved ${res.saved}.`
  if (firstDue) toast += ` Reminder set for ${dayDiff(d.now, firstDue, tz) === 0 ? 'today' : formatWeekday(firstDue, tz)}.`
  if (res.remindersFailed > 0) toast += ' Reminder not set.'
  if (receiptSent) toast += ` Receipt sent to ${firstName(person.displayName) ?? person.displayName}.`
  if (failures.length > 0) toast += expired ? ` ${Errors.googleExpired(d.linkLabel).lens}` : ` ${failures.length} not saved. Try again.`
  return { saved: res.saved, invitesSent: res.invitesSent, remindersSet: res.remindersSet, draftsCreated: res.draftsCreated, failed: failures.length, toast, receiptSent }
}

async function saveItem(
  d: CommitDeps,
  user: User,
  person: PersonRow,
  sessionId: string,
  item: ReviewItem,
  directionOverride: 'user_owes' | 'counterpart_owes' | undefined,
  res: { invitesSent: number; remindersSet: number; draftsCreated: number; remindersFailed: number },
  reminderDays: Date[],
): Promise<void> {
  const tz = user.tz
  if (item.kind === 'meeting') {
    const start = new Date(item.startAt)
    const end = new Date(start.getTime() + item.durationMin * 60_000)
    const invitees = person.email ? [{ email: person.email, name: person.displayName }] : []
    let eventId = item.calendarEventId
    if (!eventId) {
      const ev = await d.google.calendar.insertEvent({
        summary: item.title,
        start,
        end,
        timeZone: tz,
        attendees: invitees,
        description: 'Booked with Handshake during your conversation.',
        handshakeSessionId: sessionId,
      })
      eventId = ev.id
      // Remember the event at once: a retry after an invite failure must not create a second one.
      await d.db
        .update(sessionItems)
        .set({ payload: sql`jsonb_set(${sessionItems.payload}, '{calendarEventId}', to_jsonb(${eventId}::text))` })
        .where(eq(sessionItems.id, item.id))
    }
    let inviteSent = false
    if (item.sendInvite && invitees.length > 0) {
      // The only place invites go out: the user held to save on Review (Hard rule 3, D9).
      await d.google.calendar.sendInvites(eventId, invitees)
      inviteSent = true
      res.invitesSent++
      await d.db.insert(auditLog).values({ userId: user.id, action: 'invite_sent', target: eventId })
    }
    await d.db.insert(meetings).values({ userId: user.id, personId: person.id, calendarEventId: eventId, startAt: start, endAt: end, createdFromSessionId: sessionId, inviteSent })
    await markKept(d.db, item.id)
    return
  }
  if (item.kind === 'receipt') return
  if (item.kind === 'reschedule_draft') {
    if (!item.toEmail) throw new AppError('no_recipient', 400, 'No email for the reschedule note', 'No email address. Not drafted.')
    const who = firstName(item.toName) ?? 'there'
    const me = firstName(user.name) ?? user.name
    await d.google.gmail.createDraft(
      await threaded(d.google.gmail, {
        to: item.toEmail,
        subject: `Rescheduling: ${item.eventTitle}`.slice(0, 80),
        body: `Hi ${who},\n\nSomething came up at the time of "${item.eventTitle}". Could we find another slot? Happy to work around your calendar.\n\nThanks,\n${me}`,
      }),
    )
    res.draftsCreated++
    await d.db.insert(auditLog).values({ userId: user.id, action: 'draft_created', target: 'reschedule' })
    await markKept(d.db, item.id)
    return
  }
  const direction = directionOverride ?? item.direction
  const dueAt = item.dueAt ? new Date(item.dueAt) : null
  const [row] = await d.db
    .insert(promises)
    .values({
      userId: user.id,
      personId: person.id,
      direction,
      action: item.action,
      object: item.object,
      dueAt,
      status: 'open',
      source: 'session',
      sourceSessionId: sessionId,
      quote: item.quote?.slice(0, 200) ?? null,
      createdAt: d.now,
    })
    .returning({ id: promises.id })
  if (!row) throw new Error('promise insert failed')
  await markKept(d.db, item.id)
  if (direction === 'user_owes' && dueAt) {
    // 15-minute reminder at 09:00 on the due date, never with invites (docs/06). Never in the past:
    // when 09:00 on the due day has passed, remind at the next quarter hour (P5/6 review).
    const days = dayDiff(d.now, dueAt, tz)
    let start = atDayOffset(d.now, Math.max(0, days), 9, 0, tz)
    if (start <= d.now) start = new Date(Math.ceil((d.now.getTime() + 60_000) / 900_000) * 900_000)
    try {
      await reminder(d, user, person, item.object, start, row.id)
      res.remindersSet++
      reminderDays.push(dueAt)
    } catch {
      res.remindersFailed++ // the promise is saved; only the reminder is missing (told on the toast)
    }
  }
  await d.onPromiseSaved?.({ id: row.id, direction, object: item.object, dueAt, personLabel: person.company ? `${person.displayName} (${person.company})` : person.displayName }).catch(() => {})
}

async function markKept(db: Db, itemId: string): Promise<void> {
  await db.update(sessionItems).set({ decision: 'kept' }).where(eq(sessionItems.id, itemId))
}

async function reminder(d: CommitDeps, user: User, person: PersonRow, object: string, start: Date, promiseId: string): Promise<void> {
  {
    const ev = await d.google.calendar.insertEvent({
      summary: `Handshake: ${object} to ${firstName(person.displayName) ?? person.displayName}`,
      start,
      end: new Date(start.getTime() + 15 * 60_000),
      timeZone: user.tz,
      attendees: [],
      description: 'Reminder from Handshake.',
    })
    await d.db.update(promises).set({ reminderEventId: ev.id }).where(eq(promises.id, promiseId))
  }
}
