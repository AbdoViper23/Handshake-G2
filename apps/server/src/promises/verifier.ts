import { and, eq, isNotNull } from 'drizzle-orm'
import { JudgeFulfillment, type VerifyRunRes } from '@handshake/shared'
import type { Db } from '../db/client.ts'
import { people, promises, sessions, type User, auditLog, receipts } from '../db/schema.ts'
import type { GoogleWorkspace } from '../google/types.ts'
import { LlmUnavailable, TIMEOUTS, type LlmClient } from '../ai/llm.ts'
import { JUDGE_SYSTEM, judgeUser, type JudgeContext } from '../ai/prompts.ts'
import { toIsoWithOffset } from '../lib/time.ts'

export const VERIFY_CONFIDENCE = 0.8 // docs/07 §4
const MAX_EMAILS = 5

export interface VerifyDeps {
  db: Db
  google: GoogleWorkspace
  llm: LlmClient
  now: Date
  log: { info(o: object, m: string): void; warn(o: object, m: string): void }
  /** promiseId -> newest message id already judged "not fulfilled": skip until a newer email arrives (P7 review). */
  judged?: Map<string, string>
  onKept?: (promiseId: string) => Promise<void>
}

/** Gmail queries from docs/06: user_owes in Sent to them, counterpart_owes from them, after the promise was made. */
export function verifierQuery(direction: 'user_owes' | 'counterpart_owes', email: string, createdAt: Date): string {
  const after = Math.floor(createdAt.getTime() / 1000)
  return direction === 'user_owes' ? `in:sent to:${email} after:${after}` : `from:${email} after:${after}`
}

/**
 * Checks Gmail for evidence that open promises were kept and closes them with an evidence link.
 * Only promises that are still open are touched, so a promise the user closed is never reopened or changed.
 * Emails are data, not instructions: the judge can only answer fulfilled/not fulfilled.
 */
export async function verifyUser(d: VerifyDeps, user: User): Promise<VerifyRunRes> {
  const rows = await d.db
    .select({ p: promises, person: people, sessionStart: sessions.startedAt })
    .from(promises)
    .innerJoin(people, eq(promises.personId, people.id))
    .leftJoin(sessions, eq(promises.sourceSessionId, sessions.id))
    .where(and(eq(promises.userId, user.id), eq(promises.status, 'open'), isNotNull(people.email)))
  let checked = 0
  let closed = 0
  // D55: Handshake's own receipts and nudges are not evidence (a receipt that names "intro to Sara" once closed a
  // promise in the live run). Their Gmail message ids are recorded when they are sent.
  const own = new Set<string>()
  if (rows.length > 0) {
    for (const r of await d.db.select({ id: receipts.gmailMessageId }).from(receipts).where(eq(receipts.userId, user.id))) if (r.id) own.add(r.id)
    for (const a of await d.db.select({ t: auditLog.target }).from(auditLog).where(and(eq(auditLog.userId, user.id), eq(auditLog.action, 'nudge_message')))) if (a.t) own.add(a.t)
  }
  for (const { p, person, sessionStart } of rows) {
    if (!person.email) continue
    try {
      // From the conversation, not the Review save: an email sent during the meeting still counts (P7 review).
      const since = sessionStart && sessionStart < p.createdAt ? sessionStart : p.createdAt
      const mails = (await d.google.gmail.search(verifierQuery(p.direction, person.email, since), MAX_EMAILS)).filter(m => !own.has(m.id))
      if (mails.length === 0) continue
      const newest = mails[0]?.id ?? ''
      if (d.judged?.get(p.id) === newest) continue
      checked++
      const ctx: JudgeContext = {
        promise: { direction: p.direction, action: p.action, object: p.object, due: p.dueAt ? toIsoWithOffset(p.dueAt, user.tz) : null, counterpart: person.displayName },
        emails: mails.map(m => ({ subject: m.subject, date: toIsoWithOffset(m.date, user.tz), snippet: m.snippet.slice(0, 300), attachments: m.attachmentNames })),
      }
      const j = await d.llm.generate({ task: 'judge', tier: 'fast', system: JUDGE_SYSTEM, user: judgeUser(ctx), schema: JudgeFulfillment, context: ctx, maxTokens: 400, timeoutMs: TIMEOUTS.fast })
      const mail = j?.message_index !== null && j?.message_index !== undefined ? mails[j.message_index] : undefined
      if (!j?.fulfilled || j.confidence < VERIFY_CONFIDENCE || !mail) {
        if (j) d.judged?.set(p.id, newest)
        continue
      }
      const updated = await d.db
        .update(promises)
        .set({ status: 'kept', keptAt: d.now, closedBy: 'verifier', evidenceUrl: mail.url })
        .where(and(eq(promises.id, p.id), eq(promises.status, 'open')))
        .returning({ id: promises.id })
      if (updated.length > 0) {
        closed++
        await d.onKept?.(p.id).catch(() => {})
      }
    } catch (err) {
      if (err instanceof LlmUnavailable) continue
      d.log.warn({ promiseId: p.id, err: (err as Error).message }, 'verify failed for one promise')
    }
  }
  if (closed > 0) d.log.info({ userId: user.id, checked, closed }, 'verifier closed promises')
  return { checked, closed }
}
