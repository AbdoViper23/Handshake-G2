import { and, eq, inArray, isNotNull, lt } from 'drizzle-orm'
import type { Db } from '../db/client.ts'
import { promises, receipts, sessionItems, sessions, users } from '../db/schema.ts'

const HOUR = 3_600_000
export const UNSAVED_SESSION_TTL_MS = 24 * HOUR // docs/11: uncommitted session text deleted after 24 h
export const QUOTE_TTL_MS = 30 * 24 * HOUR // docs/11: quotes purged after 30 days
export const DEMO_USER_TTL_MS = 24 * HOUR // demo visitors (D28) are removed after a day

/**
 * Retention promised on /privacy and in docs/11, enforced hourly:
 * - sessions never saved (live, review, discarded) older than 24 h are deleted with their items and quotes;
 * - quotes on saved promises and items older than 30 days are cleared;
 * - demo users older than 24 h are deleted with all their data;
 * - receipts (D49) are deleted with their items and the counterpart's answers when the link expires (30 days),
 *   and a counterpart's fix kept as a promise note is cleared on the same 30-day rule as quotes.
 */
export async function runRetention(db: Db, now: Date): Promise<{ sessions: number; quotes: number; demoUsers: string[] }> {
  const dayAgo = new Date(now.getTime() - UNSAVED_SESSION_TTL_MS)
  const monthAgo = new Date(now.getTime() - QUOTE_TTL_MS)
  const deleted = await db
    .delete(sessions)
    .where(and(inArray(sessions.status, ['live', 'review', 'discarded']), lt(sessions.startedAt, dayAgo)))
    .returning({ id: sessions.id })
  const q1 = await db.update(promises).set({ quote: null }).where(and(isNotNull(promises.quote), lt(promises.createdAt, monthAgo))).returning({ id: promises.id })
  await db.update(promises).set({ note: null }).where(and(isNotNull(promises.note), lt(promises.createdAt, monthAgo)))
  await db.delete(receipts).where(lt(receipts.expiresAt, now))
  const oldSessions = db.select({ id: sessions.id }).from(sessions).where(lt(sessions.startedAt, monthAgo))
  const q2 = await db.update(sessionItems).set({ quote: null }).where(and(isNotNull(sessionItems.quote), inArray(sessionItems.sessionId, oldSessions))).returning({ id: sessionItems.id })
  const demo = await db
    .delete(users)
    .where(and(eq(users.demo, true), lt(users.createdAt, new Date(now.getTime() - DEMO_USER_TTL_MS))))
    .returning({ id: users.id })
  return { sessions: deleted.length, quotes: q1.length + q2.length, demoUsers: demo.map(d => d.id) }
}
