import { isUuid } from '../lib/crypto.ts'
import { and, desc, eq, isNotNull } from 'drizzle-orm'
import type { Person } from '@handshake/shared'
import type { Db } from '../db/client.ts'
import { people, type PersonRow } from '../db/schema.ts'

const FREE_MAIL = new Set(['gmail', 'googlemail', 'outlook', 'hotmail', 'yahoo', 'icloud', 'live', 'proton', 'protonmail'])

/** "omar@acme.example" -> "Acme". null for free-mail domains. */
export function companyFromEmail(email: string): string | null {
  const domain = email.split('@')[1]?.toLowerCase()
  const label = domain?.split('.')[0]
  if (!label || FREE_MAIL.has(label)) return null
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function toPerson(p: PersonRow): Person {
  return { id: p.id, displayName: p.displayName, email: p.email, company: p.company }
}

/** Finds a person by email for this user or creates one (source calendar/gmail). */
export async function upsertPerson(
  db: Db,
  userId: string,
  input: { email: string; name: string | null; source: 'calendar' | 'gmail' | 'manual' },
  now: Date,
): Promise<PersonRow> {
  const email = input.email.toLowerCase()
  const found = await db.select().from(people).where(and(eq(people.userId, userId), eq(people.email, email))).limit(1)
  if (found[0]) {
    await db.update(people).set({ lastSeenAt: now }).where(eq(people.id, found[0].id))
    return found[0]
  }
  const [row] = await db
    .insert(people)
    .values({
      userId,
      email,
      displayName: input.name ?? email.split('@')[0] ?? email,
      company: companyFromEmail(email),
      source: input.source,
      lastSeenAt: now,
    })
    .onConflictDoNothing()
    .returning()
  if (row) return row
  const again = await db.select().from(people).where(and(eq(people.userId, userId), eq(people.email, email))).limit(1)
  if (!again[0]) throw new Error('person upsert failed')
  return again[0]
}

export async function getPerson(db: Db, userId: string, personId: string): Promise<PersonRow | null> {
  if (!isUuid(personId)) return null
  const rows = await db.select().from(people).where(and(eq(people.userId, userId), eq(people.id, personId))).limit(1)
  return rows[0] ?? null
}

export async function recentPeople(db: Db, userId: string, limit = 6): Promise<PersonRow[]> {
  return db
    .select()
    .from(people)
    .where(and(eq(people.userId, userId), isNotNull(people.lastSeenAt)))
    .orderBy(desc(people.lastSeenAt))
    .limit(limit)
}
