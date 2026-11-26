import { isUuid } from '../lib/crypto.ts'
import { and, eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { SessionCommitReq, SessionStartReq, type ReviewRes, type SessionCommitRes, type SessionStartRes } from '@handshake/shared'
import { commitSession } from '../promises/commit.ts'
import { counterpartFromCalendar } from '../calendar/service.ts'
import type { AppContext } from '../context.ts'
import { people, sessionItems, sessions, type User } from '../db/schema.ts'
import { loadReview, saveReview } from '../live/persist.ts'
import { LiveSession } from '../live/session.ts'
import { AppError, Errors } from '../lib/errors.ts'
import { getPerson, toPerson } from '../people/service.ts'
import { requireUser } from './auth-helpers.ts'

export async function findSession(ctx: AppContext, userId: string, id: string) {
  if (!isUuid(id)) throw Errors.notFound('session')
  const rows = await ctx.db.select().from(sessions).where(and(eq(sessions.id, id), eq(sessions.userId, userId))).limit(1)
  const s = rows[0]
  if (!s) throw Errors.notFound('session')
  return s
}

export function sessionRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/v1/sessions', async (req): Promise<SessionStartRes> => {
    const user = await requireUser(ctx, req)
    const body = SessionStartReq.parse(req.body ?? {})
    const now = ctx.clock.nowFor(user.id)
    let person = body.counterpartHint ? await getPerson(ctx.db, user.id, body.counterpartHint) : null
    let calendarEventId: string | null = null
    if (!person) {
      try {
        const found = await counterpartFromCalendar(ctx.db, user, ctx.google.forUser(user), now)
        person = found?.person ?? null
        calendarEventId = found?.event.id ?? null
      } catch (err) {
        // No counterpart is fine: the glasses show the "Who?" picker.
        ctx.log.warn({ err: String(err) }, 'counterpart lookup failed')
      }
    }
    const [row] = await ctx.db
      .insert(sessions)
      .values({ userId: user.id, personId: person?.id ?? null, startedAt: now, calendarEventId, status: 'live' })
      .returning({ id: sessions.id })
    if (!row) throw new Error('session insert failed')
    const live = new LiveSession(
      row.id,
      user,
      person,
      ctx.sttFor(user),
      ctx.makePipeline(user),
      ctx.log,
      async (s, items) => {
        await saveReview(ctx.db, s.id, items, ctx.clock.nowFor(user.id))
        ctx.live.retire(s)
      },
      now,
    )
    ctx.live.add(live)
    return { sessionId: row.id, counterpart: person ? toPerson(person) : null }
  })

  app.get<{ Params: { id: string } }>('/v1/sessions/:id/review', async (req): Promise<ReviewRes> => {
    const user = await requireUser(ctx, req)
    const s = await findSession(ctx, user.id, req.params.id)
    if (s.status !== 'review') throw new AppError('not_in_review', 404, 'Session has no pending review', 'Nothing to review.')
    const person = s.personId ? (await ctx.db.select().from(people).where(eq(people.id, s.personId)).limit(1))[0] : undefined
    return { sessionId: s.id, counterpart: person ? toPerson(person) : null, items: await loadReview(ctx.db, s.id) }
  })

  app.post<{ Params: { id: string } }>('/v1/sessions/:id/commit', async (req): Promise<SessionCommitRes> => {
    const user = await requireUser(ctx, req)
    const s = await findSession(ctx, user.id, req.params.id)
    const body = SessionCommitReq.parse(req.body)
    return commitSession(
      { db: ctx.db, google: ctx.google.forUser(user), now: ctx.clock.nowFor(user.id), linkLabel: ctx.config.linkLabel, publicBaseUrl: ctx.config.publicBaseUrl, onPromiseSaved: p => ctx.mirrorPromise(user, p) },
      user,
      s.id,
      body.decisions,
    )
  })

  app.post<{ Params: { id: string } }>('/v1/sessions/:id/discard', async req => {
    const user = await requireUser(ctx, req)
    const s = await findSession(ctx, user.id, req.params.id)
    if (s.status !== 'live' && s.status !== 'review') throw new AppError('not_discardable', 409, 'Session already saved', 'Already saved.')
    await discardSession(ctx, user, s)
    return { ok: true as const }
  })
}

/**
 * Drops an unsaved session. Events booked during it (no invite was ever sent) are deleted too, like dropping the
 * meeting on Review (D38): discarding never leaves a stray event in the calendar (found in the live run, D54).
 */
export async function discardSession(ctx: AppContext, user: User, s: { id: string }): Promise<void> {
  const ids = new Set<string>()
  const live = ctx.live.get(s.id)
  for (const m of (live?.pipeline as { meetings?: { calendarEventId: string | null }[] } | undefined)?.meetings ?? [])
    if (m.calendarEventId) ids.add(m.calendarEventId)
  for (const row of await ctx.db.select().from(sessionItems).where(and(eq(sessionItems.sessionId, s.id), eq(sessionItems.decision, 'pending')))) {
    const it = row.payload as { kind?: string; calendarEventId?: string | null }
    if (it.kind === 'meeting' && it.calendarEventId) ids.add(it.calendarEventId)
  }
  live?.discard()
  ctx.live.remove(s.id)
  const cal = ctx.google.forUser(user).calendar
  for (const id of ids) await cal.deleteEvent(id).catch(() => {})
  await ctx.db.delete(sessionItems).where(eq(sessionItems.sessionId, s.id))
  await ctx.db.update(sessions).set({ status: 'discarded' }).where(eq(sessions.id, s.id))
}
