import { and, eq } from 'drizzle-orm'
import type { ClosePrepareRes, NudgeSendRes } from '@handshake/shared'
import type { Db } from '../db/client.ts'
import { auditLog, drafts, people, promises, type PersonRow, type PromiseRow, type User } from '../db/schema.ts'
import { threaded } from '../google/thread.ts'
import { GoogleError } from '../google/types.ts'
import { isUuid } from '../lib/crypto.ts'
import { AppError, Errors } from '../lib/errors.ts'
import { formatMonthDay, formatWeekday } from '../lib/time.ts'
import { firstName } from '../live/pipeline.ts'
import { claimDraft, type CloseDeps } from './close.ts'
import { canNudge } from './ledger.ts'

// D49 Nudge: a short, polite reminder for a late promise the counterpart owes, in the same Gmail thread.
// Prepared as a Gmail draft and sent only after the hold plus the 2 s undo, like Close. The promise stays open.


async function loadNudgeable(db: Db, user: User, promiseId: string, now: Date): Promise<{ p: PromiseRow; person: PersonRow }> {
  if (!isUuid(promiseId)) throw Errors.notFound('promise')
  const rows = await db
    .select({ p: promises, person: people })
    .from(promises)
    .innerJoin(people, eq(promises.personId, people.id))
    .where(and(eq(promises.id, promiseId), eq(promises.userId, user.id)))
    .limit(1)
  const row = rows[0]
  if (!row) throw Errors.notFound('promise')
  if (!canNudge(row.p, now)) throw new AppError('not_nudgeable', 409, 'Only a late promise they owe can be nudged', 'Not late yet. Nothing sent.')
  if (!row.person.email) throw new AppError('no_email', 400, 'No email for this person', `No email for ${firstName(row.person.displayName)}. Not drafted.`)
  return row
}

export function nudgeBody(o: { toFirst: string; fromFirst: string; object: string; since: string }): string {
  return `Hi ${o.toFirst}, a quick reminder about the ${o.object.replace(/^(the|a|an)\s+/i, '')} from ${o.since}.\nNo rush if it is already on its way.\n\nThanks,\n${o.fromFirst}`
}

/** POST /v1/promises/:id/nudge/prepare: the exact email, stored as a Gmail draft (reply in the latest thread). */
export async function prepareNudge(d: CloseDeps, user: User, promiseId: string): Promise<ClosePrepareRes> {
  const { p, person } = await loadNudgeable(d.db, user, promiseId, d.now)
  const since = `${formatWeekday(p.createdAt, user.tz)}, ${formatMonthDay(p.createdAt, user.tz)}`
  const body = nudgeBody({ toFirst: firstName(person.displayName) ?? person.displayName, fromFirst: firstName(user.name) ?? user.name, object: p.object, since })
  const msg = await threaded(d.google.gmail, { to: person.email!, subject: `Quick reminder: ${p.object}`.slice(0, 80), body })
  for (const old of await d.db.select().from(drafts).where(and(eq(drafts.promiseId, p.id), eq(drafts.status, 'prepared')))) {
    await d.google.gmail.deleteDraft(old.gmailDraftId).catch(() => {})
    await d.db.update(drafts).set({ status: 'cancelled' }).where(eq(drafts.id, old.id))
  }
  let gmailDraftId: string
  try {
    gmailDraftId = (await d.google.gmail.createDraft(msg)).draftId
  } catch (err) {
    if (err instanceof GoogleError && err.kind === 'expired') throw Errors.googleExpired(d.linkLabel)
    throw Errors.gmailDown()
  }
  const firstLine = body.split('\n').find(l => l.trim().length > 0)?.trim() ?? ''
  const [row] = await d.db
    .insert(drafts)
    .values({ promiseId: p.id, userId: user.id, gmailDraftId, toEmail: person.email!, subject: msg.subject, firstLine, status: 'prepared', createdAt: d.now })
    .returning({ id: drafts.id })
  if (!row) throw new Error('draft insert failed')
  return { draftId: row.id, to: person.email!, subject: msg.subject, firstLine, file: null, files: [], fileShared: null }
}

/** POST /v1/promises/:id/nudge/send: only after the hold and the 2 s undo on the lens. Sends once. */
export async function sendNudge(d: CloseDeps, user: User, promiseId: string, draftId: string): Promise<NudgeSendRes> {
  const { p, person } = await loadNudgeable(d.db, user, promiseId, d.now)
  const draft = await claimDraft(d.db, user, promiseId, draftId, 'sent')
  let messageId: string
  try {
    messageId = (await d.google.gmail.sendDraft(draft.gmailDraftId)).messageId
  } catch (err) {
    await d.db.update(drafts).set({ status: 'prepared' }).where(eq(drafts.id, draft.id))
    if (err instanceof GoogleError && err.kind === 'expired') throw Errors.googleExpired(d.linkLabel)
    throw Errors.gmailDown()
  }
  await d.db.insert(auditLog).values({ userId: user.id, action: 'nudge_sent', target: p.id })
  // The verifier must not take our own reminder as evidence (D55).
  if (messageId) await d.db.insert(auditLog).values({ userId: user.id, action: 'nudge_message', target: messageId })
  return { nudge: true, to: draft.toEmail, object: p.object, personName: person.displayName }
}
