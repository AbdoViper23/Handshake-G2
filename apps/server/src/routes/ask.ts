import { and, desc, eq } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { AskAnswer, AskReq, type AskRes } from '@handshake/shared'
import type { AppContext } from '../context.ts'
import { people, promises, type User } from '../db/schema.ts'
import { LlmRateLimited, LlmUnavailable, TIMEOUTS } from '../ai/llm.ts'
import { ASK_SYSTEM, askUser, type AskContext } from '../ai/prompts.ts'
import { isUuid } from '../lib/crypto.ts'
import { AppError, Errors } from '../lib/errors.ts'
import { dueLabel, formatMonthDay, formatTime } from '../lib/time.ts'
import { requireUser } from './auth-helpers.ts'

const MAX_RECORDS = 30 // docs/07 §6

/** Records the answer may use: open and recently kept promises, filtered to the person when given. */
export async function askRecords(ctx: AppContext, user: User, personId: string | undefined): Promise<AskContext['records']> {
  const now = ctx.clock.nowFor(user.id)
  const where = personId && isUuid(personId) ? and(eq(promises.userId, user.id), eq(promises.personId, personId)) : eq(promises.userId, user.id)
  const rows = await ctx.db
    .select({ p: promises, person: people })
    .from(promises)
    .innerJoin(people, eq(promises.personId, people.id))
    .where(where)
    .orderBy(desc(promises.createdAt))
    .limit(MAX_RECORDS)
  return rows
    .filter(r => r.p.status !== 'dropped')
    .map(r => ({
      who: r.person.displayName,
      direction: r.p.direction,
      what: `${r.p.action} ${r.p.object}`,
      status: r.p.status,
      due: dueLabel(r.p.dueAt, now, user.tz).label,
      source: `session ${formatMonthDay(r.p.createdAt, user.tz)}, ${formatTime(r.p.createdAt, user.tz)}`,
    }))
}

async function answer(ctx: AppContext, user: User, question: string, personId: string | undefined): Promise<AskRes> {
  const records = await askRecords(ctx, user, personId)
  if (records.length === 0) return { lines: ['No record of that.'], sourceLabel: 'none' }
  const c: AskContext = { question, records }
  let a
  try {
    a = await ctx.llmFor(user).generate({ task: 'ask', tier: 'smart', system: ASK_SYSTEM, user: askUser(c), schema: AskAnswer, context: c, maxTokens: 600, timeoutMs: TIMEOUTS.smart })
  } catch (err) {
    if (err instanceof LlmRateLimited) throw Errors.aiLimited() // S12, D42
    if (err instanceof LlmUnavailable) throw Errors.aiDown()
    throw err
  }
  // Grounding check (P7/8 review): the source must be one of the records given, else we say we have nothing.
  const sources = new Set(records.map(r => r.source))
  if (!a || a.lines.length === 0 || a.source_label === 'none' || !sources.has(a.source_label)) return { lines: ['No record of that.'], sourceLabel: 'none' }
  return { lines: a.lines.slice(0, 3).map(l => l.slice(0, 60)), sourceLabel: a.source_label.slice(0, 60) }
}

export function askRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/v1/ask', async (req): Promise<AskRes> => {
    const user = await requireUser(ctx, req)
    const body = AskReq.parse(req.body)
    return answer(ctx, user, body.question, body.personId)
  })

  // Hold-to-ask on S6: PCM question, transcribed once and dropped (Hard rule 4).
  app.post<{ Querystring: { personId?: string } }>('/v1/ask/audio', { bodyLimit: 16 * 32_000 }, async (req): Promise<AskRes> => {
    const user = await requireUser(ctx, req)
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw Errors.badRequest('expected PCM')
    const transcribe = ctx.noteSttFor(user)
    if (!transcribe) throw Errors.notConfigured('Transcription')
    // Demo users have no microphone script for questions: ask the canonical demo question.
    const text = user.demo ? 'What did I promise Omar?' : await transcribe(req.body).catch(() => '')
    if (!text) throw new AppError('empty_question', 422, 'Nothing heard', 'Nothing heard. Try again.')
    return answer(ctx, user, text, req.query.personId)
  })
}
