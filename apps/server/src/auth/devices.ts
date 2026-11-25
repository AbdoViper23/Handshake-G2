import { eq } from 'drizzle-orm'
import type { Db } from '../db/client.ts'
import { devices, users, type User } from '../db/schema.ts'
import { hashToken, newToken } from '../lib/crypto.ts'
import { Errors } from '../lib/errors.ts'

/** Creates a device for the user and returns the raw token. Only the SHA-256 hash is stored. */
export async function createDevice(db: Db, userId: string): Promise<{ deviceId: string; token: string }> {
  const token = newToken()
  const [row] = await db.insert(devices).values({ userId, tokenHash: hashToken(token) }).returning({ id: devices.id })
  if (!row) throw new Error('device insert failed')
  return { deviceId: row.id, token }
}

/** Resolves `Authorization: Bearer <token>` to the user. Throws 401 when invalid. */
export async function userFromToken(db: Db, token: string | undefined, now: Date): Promise<User> {
  if (!token) throw Errors.unauthorized()
  const rows = await db
    .select({ user: users, deviceId: devices.id })
    .from(devices)
    .innerJoin(users, eq(devices.userId, users.id))
    .where(eq(devices.tokenHash, hashToken(token)))
    .limit(1)
  const row = rows[0]
  if (!row) throw Errors.unauthorized()
  await db.update(devices).set({ lastSeenAt: now }).where(eq(devices.id, row.deviceId))
  return row.user
}

export function bearer(header: string | undefined): string | undefined {
  const m = header?.match(/^Bearer\s+(\S+)$/i)
  return m?.[1]
}
