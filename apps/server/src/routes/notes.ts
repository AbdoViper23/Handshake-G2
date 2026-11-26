import type { FastifyInstance } from 'fastify'
import type { ReviewRes } from '@handshake/shared'
import { counterpartFromCalendar } from '../calendar/service.ts'
import type { AppContext } from '../context.ts'
import { sessions, type PersonRow } from '../db/schema.ts'
import { AppError, Errors } from '../lib/errors.ts'
import { extractReview } from '../live/extraction.ts'
import { saveReview } from '../live/persist.ts'
import { recentPeople, toPerson } from '../people/service.ts'
import { requireUser } from './auth-helpers.ts'

const MAX_NOTE_BYTES = 30 * 32_000 + 32_000 // 30 s of 16 kHz s16le mono (docs/04), small margin

/** A person named in the note ("Met Omar..."), else the meeting happening now. */
async function noteCounterpart(
  ctx: AppContext,
  userId: string,
  text: string,
  fallback: () => Promise<PersonRow | null>,
): Promise<PersonRow | null> {
  const people = await recentPeople(ctx.db, userId, 50)
  const lower = text.toLowerCase()
  const named = people.find(p => {
    const first = p.displayName.split(/\s+/)[0]?.toLowerCase()
    return (
      first &&
      first.length > 1 &&
      new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lower)
    )
  })
  return named ?? (await fallback())
}

export function noteRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/v1/notes', { bodyLimit: MAX_NOTE_BYTES }, async (req): Promise<ReviewRes> => {
    const user = await requireUser(ctx, req)
    const pcm = req.body
    if (!Buffer.isBuffer(pcm) || pcm.length === 0)
      throw Errors.badRequest('expected application/octet-stream PCM')
    const transcribe = ctx.noteSttFor(user)
    if (!transcribe) throw Errors.notConfigured('Transcription')
    let text: string
    try {
      text = await transcribe(pcm)
    } catch {
      throw Errors.sttDown()
    }
    if (!text) throw new AppError('empty_note', 422, 'Nothing heard', 'Nothing heard. Nothing saved.')
    const now = ctx.clock.nowFor(user.id)
    const person = await noteCounterpart(ctx, user.id, text, async () => {
      try {
        return (await counterpartFromCalendar(ctx.db, user, ctx.google.forUser(user), now))?.person ?? null
      } catch {
        return null
      }
    })
    const items = await extractReview(
      { user, llm: ctx.llmFor(user), now: () => now, log: ctx.log },
      {
        now,
        tz: user.tz,
        userName: user.name,
        counterpart: person
          ? { name: person.displayName, email: person.email, company: person.company }
          : null,
        lines: [{ speaker: 'USER', text }],
        mode: 'dictated',
      },
      { meetings: [], notes: [], commitments: [] },
    )
    const [row] = await ctx.db
      .insert(sessions)
      .values({ userId: user.id, personId: person?.id ?? null, startedAt: now, status: 'live' })
      .returning({ id: sessions.id })
    if (!row) throw new Error('session insert failed')
    await saveReview(ctx.db, row.id, items, now)
    // `heard` goes back to the lens only (shown above the items); the audio is already gone (Hard rule 4).
    return {
      sessionId: row.id,
      counterpart: person ? toPerson(person) : null,
      items,
      heard: text.slice(0, 400),
    }
  })
}
