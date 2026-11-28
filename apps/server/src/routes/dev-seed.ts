import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { AppContext } from '../context.ts'
import { drafts, meetings, promises, receipts, sessions, users, type User } from '../db/schema.ts'
import { discardSession } from './sessions.ts'
import { driveChecklist, seedCalendar, seedPlan } from '../demo/google-seed.ts'
import { oauthClient } from '../google/real.ts'
import { decrypt } from '../lib/crypto.ts'
import { AppError } from '../lib/errors.ts'
import type { Config } from '../config.ts'
import type { Db } from '../db/client.ts'

/** Only a direct call on this machine: no proxy or tunnel headers, a localhost Host, a loopback socket. */
export function isDirectLocal(req: FastifyRequest): boolean {
  const h = req.headers
  if (h['x-forwarded-for'] || h['cf-connecting-ip'] || h['forwarded'] || h['x-real-ip']) return false
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(String(h.host ?? ''))) return false
  const ip = req.socket.remoteAddress ?? ''
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'
}

/** The linked (non-demo) account to seed: by email, or the only linked account on the allowlist. */
export async function seedTarget(db: Db, config: Config, email?: string): Promise<User> {
  const allow = config.seedGoogle.allowlist
  if (allow.length === 0) throw new AppError('seed_disabled', 403, 'SEED_GOOGLE_ALLOWLIST is empty', 'Seeding is off.')
  const linked = await db.select().from(users).where(and(eq(users.demo, false), isNotNull(users.googleRefreshTokenEnc)))
  const candidates = linked.filter(u => allow.includes(u.email.toLowerCase()) && (!email || u.email.toLowerCase() === email.toLowerCase()))
  if (candidates.length === 0) throw new AppError('not_allowed', 403, 'No linked Google account on SEED_GOOGLE_ALLOWLIST (link it at /link first)', 'Not allowed.')
  if (candidates.length > 1) throw new AppError('ambiguous', 400, `Several allowlisted accounts are linked; pass one: ${candidates.map(c => c.email).join(', ')}`, 'Pick one.')
  return candidates[0]!
}

/** Runs the seed for one user (the server endpoint and the stopped-server path of scripts/seed-google.ts). */
export async function runSeed(config: Config, user: User, now: Date) {
  const { omarEmail, saraEmail } = config.seedGoogle
  if (!omarEmail || !saraEmail) throw new AppError('seed_config', 400, `Missing environment variable ${omarEmail ? 'DEMO_SARA_EMAIL' : 'DEMO_OMAR_EMAIL'}`, 'Seed not configured.')
  if (!config.google) throw new AppError('not_configured', 503, 'Google is not configured', 'Google not set up.')
  if (!user.googleRefreshTokenEnc) throw new AppError('not_linked', 400, 'Account has no Google link', 'Not linked.')
  const auth = oauthClient(config.google)
  auth.setCredentials({ refresh_token: decrypt(user.googleRefreshTokenEnc, config.tokenEncKey) })
  // The calendar's own time zone (what Handshake reads "Tuesday at three" in), unless SEED_TZ forces one: a seed in
  // Asia/Dubai on a Cairo calendar puts Sara at 4:30 Cairo time and the docs/13 conflict never happens.
  const tz = process.env.SEED_TZ?.trim() || user.tz
  const events = await seedCalendar(auth, seedPlan(now, { email: omarEmail, name: 'Omar Said' }, { email: saraEmail, name: 'Sara Ali' }, tz), { tz })
  const drive = await driveChecklist(auth)
  return { account: user.email, tz, events, drive }
}

/** POST /v1/dev/seed-google (D51): localhost only, never in production, allowlisted linked accounts only. */
export function devSeedRoutes(app: FastifyInstance, ctx: AppContext): void {
  if (ctx.config.nodeEnv === 'production') return
  app.post<{ Body: { email?: string } }>('/v1/dev/seed-google', async (req, reply) => {
    if (!isDirectLocal(req)) return reply.status(404).send({ error: { code: 'not_found', message: 'not found', lens: 'Not found.' } })
    const user = await seedTarget(ctx.db, ctx.config, req.body?.email)
    return runSeed(ctx.config, user, ctx.clock.realNow())
  })

  /** Live-flow hygiene: discard every unsaved session of the seed account (and the events they booked). */
  app.post<{ Body: { email?: string; ledger?: boolean } }>('/v1/dev/cleanup', async (req, reply) => {
    if (!isDirectLocal(req)) return reply.status(404).send({ error: { code: 'not_found', message: 'not found', lens: 'Not found.' } })
    const user = await seedTarget(ctx.db, ctx.config, req.body?.email)
    const open = await ctx.db.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.userId, user.id), inArray(sessions.status, ['live', 'review'])))
    for (const s of open) await discardSession(ctx, user, s)
    if (!req.body?.ledger) return { discarded: open.length }
    // Test runs only: forget what earlier runs saved on this allowlisted account, and delete the calendar events those
    // runs created (meetings and reminders; sendUpdates none). Seeded events and real mail are untouched.
    const cal = ctx.google.forUser(user).calendar
    const ms = await ctx.db.select().from(meetings).where(eq(meetings.userId, user.id))
    const ps = await ctx.db.select().from(promises).where(eq(promises.userId, user.id))
    for (const id of [...ms.map(m => m.calendarEventId), ...ps.map(p => p.reminderEventId)]) if (id) await cal.deleteEvent(id).catch(() => {})
    await ctx.db.delete(receipts).where(eq(receipts.userId, user.id))
    await ctx.db.delete(meetings).where(eq(meetings.userId, user.id))
    await ctx.db.delete(drafts).where(eq(drafts.userId, user.id))
    await ctx.db.delete(promises).where(eq(promises.userId, user.id))
    return { discarded: open.length, meetings: ms.length, promises: ps.length }
  })

  /** Live-flow checks (scripts/live-flows.ts): real Calendar events and Gmail Sent, summaries only, localhost only. */
  app.post<{ Body: { email?: string; from?: string; to?: string } }>('/v1/dev/inspect', async (req, reply) => {
    if (!isDirectLocal(req)) return reply.status(404).send({ error: { code: 'not_found', message: 'not found', lens: 'Not found.' } })
    const user = await seedTarget(ctx.db, ctx.config, req.body?.email)
    const g = ctx.google.forUser(user)
    const from = new Date(req.body?.from ?? Date.now() - 86_400_000)
    const to = new Date(req.body?.to ?? Date.now() + 14 * 86_400_000)
    const events = (await g.calendar.listEvents(from, to)).map(e => ({ id: e.id, summary: e.summary, start: e.start.toISOString(), attendees: e.attendees.filter(a => !a.self).map(a => `${a.email}:${a.responseStatus}`) }))
    const sent = (await g.gmail.search(`in:sent after:${Math.floor(from.getTime() / 1000)}`, 10)).map(m => ({ id: m.id, threadId: m.threadId, to: m.to, subject: m.subject, snippet: m.snippet.slice(0, 120), date: m.date.toISOString() }))
    return { account: user.email, events, sent }
  })
}
