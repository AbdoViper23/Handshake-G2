import { and, eq, gt, isNull, lt } from 'drizzle-orm'
import type { Db } from '../db/client.ts'
import { pairings } from '../db/schema.ts'
import { decrypt, encrypt, newPairCode , isUuid } from '../lib/crypto.ts'
import { AppError, Errors } from '../lib/errors.ts'
import { RateLimiter } from '../lib/rate-limit.ts'
import { createDevice } from './devices.ts'

export const PAIR_TTL_MS = 10 * 60_000

/** Pairing codes (docs/04, docs/11): 6 digits, 10-minute expiry, single use, 5 claim attempts per IP per minute. */
export class PairingService {
  private readonly claimLimiter: RateLimiter

  constructor(
    private readonly db: Db,
    private readonly encKey: Buffer,
    private readonly now: () => Date,
  ) {
    this.claimLimiter = new RateLimiter(5, 60_000, () => this.now().getTime())
  }

  async start(): Promise<{ pairId: string; code: string; expiresAt: Date }> {
    const now = this.now()
    await this.db.delete(pairings).where(and(lt(pairings.expiresAt, now), isNull(pairings.claimedAt)))
    // A claimed token the glasses never collected must not stay in the database (docs/04).
    await this.db.update(pairings).set({ pendingTokenEnc: null }).where(lt(pairings.expiresAt, now))
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newPairCode()
      const expiresAt = new Date(now.getTime() + PAIR_TTL_MS)
      const rows = await this.db
        .insert(pairings)
        .values({ code, expiresAt })
        .onConflictDoNothing()
        .returning({ id: pairings.id })
      const row = rows[0]
      if (row) return { pairId: row.id, code, expiresAt }
    }
    throw new AppError('pair_code_busy', 503, 'Could not allocate a pairing code', 'Try again in a moment.')
  }

  /** Binds the code to the signed-in web user and mints the device token. */
  async claim(code: string, userId: string, ip: string): Promise<void> {
    if (!this.claimLimiter.take(ip)) throw Errors.rateLimited()
    const now = this.now()
    const rows = await this.db
      .select()
      .from(pairings)
      .where(and(eq(pairings.code, code), isNull(pairings.claimedAt), gt(pairings.expiresAt, now)))
      .limit(1)
    const p = rows[0]
    if (!p) throw new AppError('pair_code_invalid', 400, 'Code is wrong, used or expired', 'Code not valid.')
    // Claim the code first so a lost race never leaves an orphan device behind.
    const claimed = await this.db
      .update(pairings)
      .set({ userId, claimedAt: now })
      .where(and(eq(pairings.id, p.id), isNull(pairings.claimedAt)))
      .returning({ id: pairings.id })
    if (claimed.length === 0) throw new AppError('pair_code_invalid', 400, 'Code already used', 'Code not valid.')
    const { deviceId, token } = await createDevice(this.db, userId)
    await this.db.update(pairings).set({ deviceId, pendingTokenEnc: encrypt(token, this.encKey) }).where(eq(pairings.id, p.id))
  }

  /** Polled by the glasses. Hands the token out exactly once. */
  async status(pairId: string): Promise<{ status: 'pending' } | { status: 'expired' } | { status: 'claimed'; deviceToken: string }> {
    if (!isUuid(pairId)) return { status: 'expired' }
    const rows = await this.db.select().from(pairings).where(eq(pairings.id, pairId)).limit(1)
    const p = rows[0]
    if (!p) return { status: 'expired' }
    if (p.claimedAt) {
      if (!p.pendingTokenEnc || p.expiresAt <= this.now()) return { status: 'expired' }
      const cleared = await this.db
        .update(pairings)
        .set({ pendingTokenEnc: null })
        .where(and(eq(pairings.id, p.id), eq(pairings.pendingTokenEnc, p.pendingTokenEnc)))
        .returning({ id: pairings.id })
      if (cleared.length === 0) return { status: 'expired' }
      return { status: 'claimed', deviceToken: decrypt(p.pendingTokenEnc, this.encKey) }
    }
    if (p.expiresAt <= this.now()) return { status: 'expired' }
    return { status: 'pending' }
  }
}
