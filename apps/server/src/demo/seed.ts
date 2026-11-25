import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import type { Db } from '../db/client.ts'
import { drafts, meetings, people, promises, sessions, users } from '../db/schema.ts'
import { evidenceUrl } from '../google/types.ts'
import { atDayOffset } from '../lib/time.ts'
import { DEMO_PEOPLE, DEMO_TZ, DEMO_USER, type DemoPersonKey } from './constants.ts'

const DAY = 86_400_000

/**
 * Creates one isolated demo user (D28): every POST /v1/demo/session gets its own seeded copy of docs/13,
 * so judges trying the demo at the same time do not see each other's actions.
 */
export async function createDemoUser(db: Db): Promise<string> {
  const [u] = await db
    .insert(users)
    .values({
      email: `demo-${randomUUID()}@demo.handshake.local`,
      name: DEMO_USER.name,
      tz: DEMO_TZ,
      demo: true,
    })
    .returning({ id: users.id })
  if (!u) throw new Error('demo user insert failed')
  return u.id
}

/** Writes the docs/13 people and pre-existing ledger for a demo user, relative to `anchor`. */
export async function seedDemoLedger(db: Db, userId: string, anchor: Date): Promise<Record<DemoPersonKey, string>> {
  const ids = {} as Record<DemoPersonKey, string>
  for (const key of Object.keys(DEMO_PEOPLE) as DemoPersonKey[]) {
    const p = DEMO_PEOPLE[key]
    const [row] = await db
      .insert(people)
      .values({
        userId,
        displayName: p.displayName,
        email: p.email,
        company: p.company,
        source: 'calendar',
        lastSeenAt: new Date(anchor.getTime() - DAY),
      })
      .returning({ id: people.id })
    if (!row) throw new Error('demo person insert failed')
    ids[key] = row.id
  }
  await db.insert(promises).values([
    {
      userId,
      personId: ids.lina,
      direction: 'user_owes',
      action: 'send',
      object: 'updated model',
      dueAt: atDayOffset(anchor, 0, 18, 0, DEMO_TZ),
      status: 'open',
      source: 'session',
      quote: "I'll send you the updated model by next week.",
      createdAt: new Date(anchor.getTime() - 6 * DAY),
    },
    {
      userId,
      personId: ids.youssef,
      direction: 'counterpart_owes',
      action: 'make',
      object: 'intro to Noor',
      dueAt: null,
      status: 'open',
      source: 'session',
      quote: "I'll intro you to Noor.",
      createdAt: new Date(anchor.getTime() - 3 * DAY),
    },
    {
      userId,
      personId: ids.omar,
      direction: 'user_owes',
      action: 'send',
      object: 'Acme pricing',
      dueAt: new Date(anchor.getTime() - 8 * DAY),
      status: 'kept',
      source: 'session',
      quote: "I'll send you our pricing.",
      evidenceUrl: evidenceUrl('msg-pricing-omar'),
      keptAt: new Date(anchor.getTime() - 7 * DAY),
      closedBy: 'verifier',
      createdAt: new Date(anchor.getTime() - 8 * DAY),
    },
  ])
  return ids
}

/** Deletes all ledger data for a demo user (POST /v1/demo/reset). The user and devices stay. */
export async function wipeDemoData(db: Db, userId: string): Promise<void> {
  await db.delete(drafts).where(eq(drafts.userId, userId))
  await db.delete(promises).where(eq(promises.userId, userId))
  await db.delete(meetings).where(eq(meetings.userId, userId))
  await db.delete(sessions).where(eq(sessions.userId, userId))
  await db.delete(people).where(eq(people.userId, userId))
}
