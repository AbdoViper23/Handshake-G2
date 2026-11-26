import { and, eq, gt, isNotNull, or } from 'drizzle-orm'
import type { AppContext } from '../context.ts'
import { devices, users, type User } from '../db/schema.ts'
import type { VerifyRunRes } from '@handshake/shared'
import { verifyUser } from './verifier.ts'

export const VERIFY_INTERVAL_MS = 5 * 60_000 // docs/02 M9
const APP_OPEN_THROTTLE_MS = VERIFY_INTERVAL_MS // Home refreshes every 60 s; checking Gmail every 5 min is enough (P7 review)

/** Runs the verifier for one user, at most once per minute on app open. */
export class VerifyScheduler {
  private readonly lastRun = new Map<string, number>()
  private readonly running = new Map<string, Promise<VerifyRunRes>>()
  private readonly judged = new Map<string, string>()
  private timer: NodeJS.Timeout | null = null

  constructor(private readonly ctx: () => AppContext) {}

  /** One run per user at a time: the job, app open and POST /v1/verify/run share it (P7 review). */
  runFor(user: User): Promise<VerifyRunRes> {
    const inFlight = this.running.get(user.id)
    if (inFlight) return inFlight
    this.lastRun.set(user.id, Date.now())
    const c = this.ctx()
    const run = verifyUser({ db: c.db, google: c.google.forUser(user), llm: c.llmFor(user), now: c.clock.nowFor(user.id), log: c.log, judged: this.judged, onKept: id => c.mirrorKept(user, id) }, user)
      .catch(err => {
        c.log.warn({ err: (err as Error).message }, 'verifier run failed')
        return { checked: 0, closed: 0 }
      })
      .finally(() => this.running.delete(user.id))
    this.running.set(user.id, run)
    return run
  }

  /** GET /v1/home calls this: background run, throttled. */
  onAppOpen(user: User): void {
    if (Date.now() - (this.lastRun.get(user.id) ?? 0) < APP_OPEN_THROTTLE_MS) return
    void this.runFor(user)
  }

  /** Every 5 minutes: linked users, and demo users seen in the last hour. */
  start(): void {
    this.timer = setInterval(() => {
      this.tick().catch(err => this.ctx().log.warn({ err: (err as Error).message }, 'verifier tick failed'))
    }, VERIFY_INTERVAL_MS)
    this.timer.unref()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
  }

  async tick(): Promise<void> {
    const c = this.ctx()
    const since = new Date(Date.now() - 3600_000)
    const rows = await c.db
      .selectDistinct({ user: users })
      .from(users)
      .innerJoin(devices, eq(devices.userId, users.id))
      .where(or(isNotNull(users.googleRefreshTokenEnc), and(eq(users.demo, true), gt(devices.lastSeenAt, since))))
    for (const { user } of rows) await this.runFor(user)
  }
}
