import { and, eq } from 'drizzle-orm'
import { ReviewItem, type ReviewItem as ReviewItemT } from '@handshake/shared'
import type { Db } from '../db/client.ts'
import { sessionItems, sessions } from '../db/schema.ts'

const QUOTE_MAX = 200 // docs/04 retention: quotes max 200 chars

/** Stores the Review items (pending decision) and moves the session to `review`. */
export async function saveReview(
  db: Db,
  sessionId: string,
  items: ReviewItemT[],
  endedAt: Date,
): Promise<void> {
  // Only a live session moves to review: a discarded one stays discarded (P3 review).
  const moved = await db
    .update(sessions)
    .set({ status: 'review', endedAt })
    .where(and(eq(sessions.id, sessionId), eq(sessions.status, 'live')))
    .returning({ id: sessions.id })
  if (moved.length === 0) return
  if (items.length > 0) {
    await db.insert(sessionItems).values(
      items.map(it => ({
        id: it.id,
        sessionId,
        kind: it.kind,
        payload: it,
        confidence: it.confidence,
        quote: it.quote ? it.quote.slice(0, QUOTE_MAX) : null,
        decision: 'pending' as const,
      })),
    )
  }
}

export async function loadReview(db: Db, sessionId: string): Promise<ReviewItemT[]> {
  const rows = await db
    .select()
    .from(sessionItems)
    .where(and(eq(sessionItems.sessionId, sessionId), eq(sessionItems.decision, 'pending')))
  return rows.map(r => ReviewItem.parse(r.payload)).sort((a, b) => order(a) - order(b))
}

/** Review order (docs/07 §3): meetings, then reschedule notes, then user_owes, then counterpart_owes. */
export function order(it: ReviewItemT): number {
  if (it.kind === 'meeting') return 0
  if (it.kind === 'reschedule_draft') return 1
  if (it.kind === 'receipt') return 4 // always last: it lists what the others save
  return it.direction === 'user_owes' ? 2 : 3
}
