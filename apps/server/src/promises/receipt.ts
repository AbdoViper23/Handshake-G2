import { randomBytes } from 'node:crypto'
import * as chrono from 'chrono-node'
import { and, desc, eq, gt, inArray } from 'drizzle-orm'
import type { ReceiptNews } from '@handshake/shared'
import type { Db } from '../db/client.ts'
import {
  auditLog,
  meetings,
  people,
  promises,
  receiptItems,
  receipts,
  users,
  type PersonRow,
  type ReceiptItemRow,
  type ReceiptRow,
  type User,
} from '../db/schema.ts'
import { threaded } from '../google/thread.ts'
import type { GoogleWorkspace } from '../google/types.ts'
import { hashToken } from '../lib/crypto.ts'
import { AppError } from '../lib/errors.ts'
import { atDayOffset, dayDiff, formatMonthDay, formatTime, formatWeekday, toIsoWithOffset, tzOffsetMinutes } from '../lib/time.ts'

// D49 Handshake Receipt: after the hold-to-save, the counterpart gets the agreement by email with a link to confirm
// or fix each item. No account; the link carries a random token whose hash is all the server keeps.

const DAY = 86_400_000
export const RECEIPT_TTL_MS = 30 * DAY
/** A fix is a short note, never an essay (and never more counterpart data than needed). */
export const FIX_MAX = 140
/** How long a "confirmed" or "changed" line stays on Home and Person after the answer. */
const NEWS_MS = 7 * DAY

/** 192 random bits, base64url (32 chars). Only its SHA-256 is stored. */
export function newReceiptToken(): { token: string; hash: string } {
  const token = randomBytes(24).toString('base64url')
  return { token, hash: hashToken(token) }
}

/** A link token has exactly this shape; anything else is rejected before touching the database. */
export function validTokenShape(token: string): boolean {
  return /^[A-Za-z0-9_-]{32}$/.test(token)
}

const first = (name: string) => name.trim().split(/\s+/)[0] ?? name

/** "Tue, Dec 1" */
function day(d: Date, tz: string): string {
  return `${formatWeekday(d, tz)}, ${formatMonthDay(d, tz)}`
}

/** "send the deck", "make the intro to Sara", "share the numbers". */
function deed(action: string, object: string): string {
  const obj = /^(the|a|an|my|our|your|his|her|their)\s/i.test(object) ? object : `the ${object}`
  if (/^intro\b/i.test(object)) return `make ${obj}`
  return `${action} ${obj}`.trim()
}

export interface ReceiptLine {
  kind: ReceiptItemRow['kind']
  label: string
  promiseId: string | null
  meetingId: string | null
}

/** What the session saved, as receipt lines with first names only (what the counterpart will see). */
export async function receiptLines(db: Db, user: User, person: PersonRow, sessionId: string): Promise<ReceiptLine[]> {
  const tz = user.tz
  const me = first(user.name)
  const them = first(person.displayName)
  const ms = await db.select().from(meetings).where(and(eq(meetings.userId, user.id), eq(meetings.createdFromSessionId, sessionId)))
  const ps = await db.select().from(promises).where(and(eq(promises.userId, user.id), eq(promises.sourceSessionId, sessionId)))
  const lines: ReceiptLine[] = ms
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime())
    .map(m => ({
      kind: 'meeting' as const,
      label: `Meeting: ${day(m.startAt, tz)} at ${formatTime(m.startAt, tz)} (${Math.round((m.endAt.getTime() - m.startAt.getTime()) / 60_000)} min)`,
      promiseId: null,
      meetingId: m.id,
    }))
  for (const dir of ['user_owes', 'counterpart_owes'] as const) {
    for (const p of ps.filter(x => x.direction === dir)) {
      const who = dir === 'user_owes' ? me : them
      lines.push({
        kind: dir,
        label: `${who} will ${deed(p.action, p.object)}${p.dueAt ? ` by ${day(p.dueAt, tz)}` : ''}`,
        promiseId: p.id,
        meetingId: null,
      })
    }
  }
  return lines
}

export function receiptBody(o: { toFirst: string; fromFirst: string; lines: ReceiptLine[]; link: string; privacy: string }): string {
  return [
    `Hi ${o.toFirst},`,
    '',
    'Here is what we agreed, so we both have the same list:',
    '',
    ...o.lines.map(l => `- ${l.label}`),
    '',
    `Confirm it, or fix anything that is wrong (no account needed): ${o.link}`,
    '',
    `This summary was created with Handshake from notes taken during our conversation. How your data is handled: ${o.privacy}`,
    '',
    o.fromFirst,
  ].join('\n')
}

export interface ReceiptDeps {
  db: Db
  google: GoogleWorkspace
  now: Date
  publicBaseUrl: string
}

/**
 * Sends the receipt email (a reply in the latest thread with them when there is one) and stores the receipt.
 * Called only from commitSession, i.e. only after the hold-to-save on Review (hard rule 3). Nothing is stored when
 * the send fails, so a retry starts clean. Returns false when there was nothing to put on it.
 */
export async function sendReceipt(d: ReceiptDeps, user: User, person: PersonRow, sessionId: string): Promise<boolean> {
  if (!person.email) return false
  const lines = await receiptLines(d.db, user, person, sessionId)
  if (lines.length === 0) return false
  const { token, hash } = newReceiptToken()
  const base = d.publicBaseUrl.replace(/\/+$/, '')
  const body = receiptBody({ toFirst: first(person.displayName), fromFirst: first(user.name), lines, link: `${base}/r/${token}`, privacy: `${base}/privacy` })
  const msg = await threaded(d.google.gmail, { to: person.email, subject: 'What we agreed today', body })
  const { draftId } = await d.google.gmail.createDraft(msg)
  const { messageId } = await d.google.gmail.sendDraft(draftId)
  const [row] = await d.db
    .insert(receipts)
    .values({ userId: user.id, personId: person.id, sessionId, tokenHash: hash, gmailMessageId: messageId || null, createdAt: d.now, expiresAt: new Date(d.now.getTime() + RECEIPT_TTL_MS) })
    .returning({ id: receipts.id })
  if (!row) throw new Error('receipt insert failed')
  await d.db.insert(receiptItems).values(lines.map(l => ({ receiptId: row.id, kind: l.kind, label: l.label, promiseId: l.promiseId, meetingId: l.meetingId })))
  await d.db.insert(auditLog).values({ userId: user.id, action: 'receipt_sent', target: row.id })
  return true
}

// ---------------- the public page (/r/:token) ----------------

export interface PublicReceipt {
  receipt: ReceiptRow
  items: ReceiptItemRow[]
  fromFirst: string
  toFirst: string
}

/** The receipt behind a link, or null when the token is malformed, unknown or expired (30 days). */
export async function receiptByToken(db: Db, token: string, now: Date): Promise<PublicReceipt | null> {
  if (!validTokenShape(token)) return null
  const rows = await db
    .select({ r: receipts, person: people })
    .from(receipts)
    .innerJoin(people, eq(receipts.personId, people.id))
    .where(and(eq(receipts.tokenHash, hashToken(token)), gt(receipts.expiresAt, now)))
    .limit(1)
  const hit = rows[0]
  if (!hit) return null
  const [u] = await db.select({ name: users.name }).from(users).where(eq(users.id, hit.r.userId)).limit(1)
  const items = await db.select().from(receiptItems).where(eq(receiptItems.receiptId, hit.r.id))
  const order = { meeting: 0, user_owes: 1, counterpart_owes: 2 } as const
  items.sort((a, b) => order[a.kind] - order[b.kind] || a.label.localeCompare(b.label))
  return { receipt: hit.r, items, fromFirst: first(u?.name ?? ''), toFirst: first(hit.person.displayName) }
}

/** "Confirm all": every item not yet answered becomes confirmed. Each item is answered once (confirm or fix). */
export async function confirmAll(db: Db, r: PublicReceipt, now: Date): Promise<number> {
  const rows = await db
    .update(receiptItems)
    .set({ status: 'confirmed', respondedAt: now })
    .where(and(eq(receiptItems.receiptId, r.receipt.id), eq(receiptItems.status, 'pending')))
    .returning({ id: receiptItems.id })
  return rows.length
}

/** Due date from a fix ("next week", "Friday"): 18:00 local on that day, like spoken due dates (docs/07). */
export function dueFromFix(text: string, now: Date, tz: string): Date | null {
  const r = chrono.parse(text, { instant: now, timezone: tzOffsetMinutes(now, tz) }, { forwardDate: true })[0]
  if (!r) return null
  const days = dayDiff(now, r.start.date(), tz)
  return days < 0 ? null : atDayOffset(now, days, 18, 0, tz)
}

/** Writes a fix into the ledger: the note always, the due date when the fix names one. */
async function applyToPromise(db: Db, promiseId: string, text: string, now: Date, tz: string): Promise<string> {
  const due = dueFromFix(text, now, tz)
  await db
    .update(promises)
    .set({ note: text, ...(due ? { dueAt: due } : {}) })
    .where(eq(promises.id, promiseId))
  return due ? `Due date now ${formatWeekday(due, tz)}.` : 'Note added.'
}

/**
 * "Something's wrong" on one item, once. Their own promise (counterpart_owes): applied to the ledger at once.
 * Your promise or the meeting: stored, and the ledger waits for your tap on the lens (acceptance "pending").
 */
export async function fixItem(db: Db, r: PublicReceipt, itemId: string, rawText: string, now: Date, tz: string): Promise<'fixed'> {
  const text = rawText.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (text.length === 0 || text.length > FIX_MAX) throw new AppError('bad_fix', 400, 'Fix must be 1 to 140 characters', 'Fix must be short.')
  const item = r.items.find(i => i.id === itemId)
  if (!item) throw new AppError('not_found', 404, 'Item not on this receipt', 'Not found.')
  const theirs = item.kind === 'counterpart_owes'
  const rows = await db
    .update(receiptItems)
    .set({ status: 'fixed', fixText: text, respondedAt: now, acceptance: theirs ? 'applied' : 'pending', ...(theirs ? { decidedAt: now } : {}) })
    .where(and(eq(receiptItems.id, item.id), eq(receiptItems.status, 'pending')))
    .returning({ id: receiptItems.id })
  if (rows.length === 0) throw new AppError('already_answered', 409, 'Item already answered', 'Already answered.')
  if (theirs && item.promiseId) await applyToPromise(db, item.promiseId, text, now, tz)
  return 'fixed'
}

// ---------------- the user's side (lens) ----------------

/** Accept or decline a fix to your promise or the meeting (POST /v1/receipt-items/:id/accept|decline). */
export async function decideFix(db: Db, user: User, itemId: string, accept: boolean, now: Date): Promise<string> {
  const rows = await db
    .select({ item: receiptItems })
    .from(receiptItems)
    .innerJoin(receipts, eq(receiptItems.receiptId, receipts.id))
    .where(and(eq(receiptItems.id, itemId), eq(receipts.userId, user.id)))
    .limit(1)
  const item = rows[0]?.item
  if (!item) throw new AppError('not_found', 404, 'Receipt item not found', 'Not found.')
  const claimed = await db
    .update(receiptItems)
    .set({ acceptance: accept ? 'accepted' : 'declined', decidedAt: now })
    .where(and(eq(receiptItems.id, item.id), eq(receiptItems.acceptance, 'pending')))
    .returning({ id: receiptItems.id })
  if (claimed.length === 0) throw new AppError('already_decided', 409, 'Fix already decided', 'Already handled.')
  if (!accept) return 'Kept yours. Nothing changed.'
  if (item.promiseId && item.fixText) return applyToPromise(db, item.promiseId, item.fixText, now, user.tz)
  return 'Noted. Calendar unchanged.' // a meeting fix never moves the event by itself
}

/** "Karim will send the deck by Tue, Dec 1" -> "send the deck by Tue, Dec 1" (the lens already says whose). */
function withoutWho(label: string): string {
  return label.replace(/^\S+ will /, '').replace(/^Meeting: /, 'meeting ')
}

/** Receipt answers for Home (all people) or Person (one), newest first. */
export async function receiptNews(db: Db, user: User, now: Date, personId?: string): Promise<ReceiptNews[]> {
  const rs = await db
    .select({ r: receipts, person: people })
    .from(receipts)
    .innerJoin(people, eq(receipts.personId, people.id))
    .where(and(eq(receipts.userId, user.id), gt(receipts.expiresAt, now), ...(personId ? [eq(receipts.personId, personId)] : [])))
    .orderBy(desc(receipts.createdAt))
    .limit(20)
  if (rs.length === 0) return []
  const items = await db.select().from(receiptItems).where(inArray(receiptItems.receiptId, rs.map(x => x.r.id)))
  const out: ReceiptNews[] = []
  const recent = (d: Date | null) => Boolean(d && now.getTime() - d.getTime() < NEWS_MS)
  for (const { r, person } of rs) {
    const mine = items.filter(i => i.receiptId === r.id)
    if (mine.length === 0) continue
    const last = mine.reduce<Date | null>((m, i) => (i.respondedAt && (!m || i.respondedAt > m) ? i.respondedAt : m), null)
    if (mine.every(i => i.status === 'confirmed') && recent(last)) {
      out.push({ id: r.id, personId: person.id, personName: person.displayName, kind: 'confirmed', was: null, fix: null, needsAccept: false, at: toIsoWithOffset(last!, user.tz) })
    }
    for (const i of mine.filter(x => x.status === 'fixed')) {
      const needsAccept = i.acceptance === 'pending'
      if (!needsAccept && !recent(i.respondedAt)) continue
      out.push({ id: i.id, personId: person.id, personName: person.displayName, kind: 'changed', was: withoutWho(i.label), fix: i.fixText, needsAccept, at: toIsoWithOffset(i.respondedAt ?? now, user.tz) })
    }
  }
  return out.sort((a, b) => Number(b.needsAccept) - Number(a.needsAccept) || Date.parse(b.at) - Date.parse(a.at))
}
