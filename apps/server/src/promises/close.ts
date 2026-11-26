import { and, eq } from 'drizzle-orm'
import { DraftEmail, type ClosePrepareRes, type CloseSendRes, type DraftEmail as DraftEmailT } from '@handshake/shared'
import type { Db } from '../db/client.ts'
import { drafts, people, promises, type PersonRow, type PromiseRow, type User } from '../db/schema.ts'
import type { DriveFile, GoogleWorkspace } from '../google/types.ts'
import { evidenceUrl, GoogleError } from '../google/types.ts'
import { threaded } from '../google/thread.ts'
import { LlmUnavailable, TIMEOUTS, type LlmClient } from '../ai/llm.ts'
import { DRAFT_SYSTEM, draftUser } from '../ai/prompts.ts'
import { isUuid } from '../lib/crypto.ts'
import { AppError, Errors } from '../lib/errors.ts'
import { keepRate } from './ledger.ts'
import { firstName } from '../live/pipeline.ts'

const STOPWORDS = new Set(['the', 'a', 'an', 'our', 'my', 'your', 'to', 'of', 'for', 'and', 'with', 'updated', 'new', 'latest'])
const FILE_ACTIONS = /^(send|share|forward|email)/i

export interface CloseDeps {
  db: Db
  google: GoogleWorkspace
  llm: LlmClient
  now: Date
  linkLabel: string
  onKept?: (promiseId: string) => Promise<void>
}

/** Drive keywords: the promise object plus the counterpart company (docs/06). */
export function driveKeywords(object: string, company: string | null): string[] {
  const words = object
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(w => w.length > 2 && !STOPWORDS.has(w))
  return [...new Set([...words, ...(company ? [company] : [])])].slice(0, 4)
}

function googleToApp(err: unknown, linkLabel: string, fallback: () => AppError): AppError {
  if (err instanceof GoogleError && err.kind === 'expired') return Errors.googleExpired(linkLabel)
  return err instanceof AppError ? err : fallback()
}

async function loadOpenPromise(db: Db, user: User, promiseId: string): Promise<{ p: PromiseRow; person: PersonRow }> {
  if (!isUuid(promiseId)) throw Errors.notFound('promise')
  const rows = await db
    .select({ p: promises, person: people })
    .from(promises)
    .innerJoin(people, eq(promises.personId, people.id))
    .where(and(eq(promises.id, promiseId), eq(promises.userId, user.id)))
    .limit(1)
  const row = rows[0]
  if (!row) throw Errors.notFound('promise')
  if (row.p.status !== 'open') throw new AppError('promise_closed', 409, 'Promise already closed', 'Already closed.')
  if (row.p.direction !== 'user_owes') throw new AppError('not_yours', 400, 'Only promises you owe can be closed by email', 'They owe this one. Nothing to send.')
  return row
}

function fallbackDraft(c: { userFirstName: string; counterpartFirstName: string; object: string; fileName: string | null }): DraftEmailT {
  const obj = c.object.replace(/^(the|a|an)\s+/i, '')
  return {
    subject: `The ${obj}, as promised`.slice(0, 50),
    body: c.fileName
      ? `Hi ${c.counterpartFirstName}, great talking today. Here is the ${obj} I promised: {{FILE_LINK}}\n\nBest,\n${c.userFirstName}`
      : `Hi ${c.counterpartFirstName}, great talking today. Following up on the ${obj} as promised.\n\nBest,\n${c.userFirstName}`,
  }
}

/** Puts the real link in place of {{FILE_LINK}}; removes any placeholder when there is no file. */
export function fillLink(body: string, file: DriveFile | null): string {
  if (!file) return body.replace(/\s*\{\{FILE_LINK\}\}/g, '').trim()
  return body.includes('{{FILE_LINK}}') ? body.replace('{{FILE_LINK}}', file.webViewLink) : `${body.trim()}\n\n${file.webViewLink}`
}

/** POST /close/prepare: builds the exact email (To, Subject, first line, file) and stores it as a Gmail draft. */
export async function prepareClose(d: CloseDeps, user: User, promiseId: string, fileId: string | null): Promise<ClosePrepareRes> {
  const { p, person } = await loadOpenPromise(d.db, user, promiseId)
  if (!person.email) throw new AppError('no_email', 400, 'No email for this person', `No email for ${firstName(person.displayName)}. Not drafted.`)
  const needsFile = FILE_ACTIONS.test(p.action)
  let candidates: DriveFile[] = []
  if (needsFile) {
    try {
      candidates = await d.google.drive.searchByName(driveKeywords(p.object, person.company), 3)
    } catch (err) {
      throw googleToApp(err, d.linkLabel, Errors.driveDown)
    }
  }
  const file = (fileId ? candidates.find(f => f.id === fileId) : undefined) ?? candidates[0] ?? null
  const ctx = { userFirstName: firstName(user.name) ?? user.name, counterpartFirstName: firstName(person.displayName) ?? person.displayName, action: p.action, object: p.object, fileName: file?.name ?? null }
  let draft: DraftEmailT | null = null
  try {
    draft = await d.llm.generate({ task: 'draft', tier: 'smart', system: DRAFT_SYSTEM, user: draftUser(ctx), schema: DraftEmail, context: ctx, maxTokens: 1500, timeoutMs: TIMEOUTS.smart })
  } catch (err) {
    if (!(err instanceof LlmUnavailable)) throw err
  }
  draft ??= fallbackDraft(ctx) // the lens shows the real text either way
  let subject = draft.subject.replace(/[\r\n]+/g, ' ').slice(0, 80)
  const body = fillLink(draft.body.slice(0, 900), file)
  // Only one prepared draft per promise: delete the previous one (file swap or re-open).
  for (const old of await d.db.select().from(drafts).where(and(eq(drafts.promiseId, p.id), eq(drafts.status, 'prepared')))) {
    await d.google.gmail.deleteDraft(old.gmailDraftId).catch(() => {})
    await d.db.update(drafts).set({ status: 'cancelled' }).where(eq(drafts.id, old.id))
  }
  let gmailDraftId: string
  // A reply in the latest thread with them when there is one (D46); the lens shows the real "Re:" subject.
  const msg = await threaded(d.google.gmail, { to: person.email, subject, body })
  subject = msg.subject
  try {
    gmailDraftId = (await d.google.gmail.createDraft(msg)).draftId
  } catch (err) {
    throw googleToApp(err, d.linkLabel, Errors.gmailDown)
  }
  const firstLine = body.split('\n').find(l => l.trim().length > 0)?.trim() ?? ''
  const [row] = await d.db
    .insert(drafts)
    .values({ promiseId: p.id, userId: user.id, gmailDraftId, toEmail: person.email, subject, firstLine, driveFileId: file?.id ?? null, driveFileName: file?.name ?? null, status: 'prepared', createdAt: d.now })
    .returning({ id: drafts.id })
  if (!row) throw new Error('draft insert failed')
  return {
    draftId: row.id,
    to: person.email,
    subject,
    firstLine,
    file: file ? { id: file.id, name: file.name } : null,
    files: candidates.map(f => ({ id: f.id, name: f.name })),
    fileShared: file ? file.sharedByLink : null,
  }
}

export async function claimDraft(db: Db, user: User, promiseId: string, draftId: string, to: 'sent' | 'cancelled') {
  if (!isUuid(draftId) || !isUuid(promiseId)) throw Errors.notFound('draft')
  const rows = await db
    .update(drafts)
    .set({ status: to })
    .where(and(eq(drafts.id, draftId), eq(drafts.promiseId, promiseId), eq(drafts.userId, user.id), eq(drafts.status, 'prepared')))
    .returning()
  const row = rows[0]
  if (!row) throw new AppError('draft_not_prepared', 409, 'Draft was already sent or cancelled', 'Already handled. Nothing sent.')
  return row
}

/**
 * POST /close/send: called by the glasses only after a hold >= 600 ms and the 2 s undo window (docs/03 S7/S8).
 * The prepared -> sent claim is atomic, so a retry or double call can never send twice.
 */
export async function sendClose(d: CloseDeps, user: User, promiseId: string, draftId: string): Promise<CloseSendRes> {
  const { p, person } = await loadOpenPromise(d.db, user, promiseId)
  const draft = await claimDraft(d.db, user, p.id, draftId, 'sent')
  let messageId: string
  try {
    messageId = (await d.google.gmail.sendDraft(draft.gmailDraftId)).messageId
  } catch (err) {
    // A timeout can hide a send that happened. Look in Sent before allowing another try (P5/6 review).
    const sent = await findSent(d.google, draft.toEmail, draft.subject, draft.createdAt).catch(() => null)
    if (!sent) {
      await d.db.update(drafts).set({ status: 'prepared' }).where(eq(drafts.id, draft.id))
      throw googleToApp(err, d.linkLabel, Errors.gmailDown)
    }
    messageId = sent
  }
  // No other prepared draft for this promise may stay behind in Gmail.
  for (const other of await d.db.select().from(drafts).where(and(eq(drafts.promiseId, p.id), eq(drafts.status, 'prepared')))) {
    await d.google.gmail.deleteDraft(other.gmailDraftId).catch(() => {})
    await d.db.update(drafts).set({ status: 'cancelled' }).where(eq(drafts.id, other.id))
  }
  await d.db
    .update(promises)
    .set({ status: 'kept', keptAt: d.now, closedBy: 'user', evidenceUrl: messageId ? evidenceUrl(messageId) : null })
    .where(eq(promises.id, p.id))
  await d.onKept?.(p.id).catch(() => {})
  const all = await d.db.select().from(promises).where(and(eq(promises.userId, user.id), eq(promises.personId, person.id)))
  return { to: draft.toEmail, object: p.object, personName: person.displayName, ...keepRate(all) }
}

/** POST /close/cancel: undo. Deletes the Gmail draft; nothing was sent. */
export async function cancelClose(d: CloseDeps, user: User, promiseId: string, draftId: string): Promise<void> {
  const draft = await claimDraft(d.db, user, promiseId, draftId, 'cancelled')
  await d.google.gmail.deleteDraft(draft.gmailDraftId).catch(() => {})
}

/** The message id of an already-sent email with this recipient and subject, if Gmail has one. */
async function findSent(g: GoogleWorkspace, to: string, subject: string, since: Date): Promise<string | null> {
  const hits = await g.gmail.search(`in:sent to:${to} after:${Math.floor(since.getTime() / 1000) - 60}`, 5)
  return hits.find(m => m.subject === subject)?.id ?? null
}
