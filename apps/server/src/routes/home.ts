import type { FastifyInstance } from 'fastify'
import type { HomeRes, PersonRes, RecentPeopleRes } from '@handshake/shared'
import type { AppContext } from '../context.ts'
import { Errors } from '../lib/errors.ts'
import { buildHome, buildPerson } from '../promises/ledger.ts'
import { getPerson, recentPeople, toPerson } from '../people/service.ts'
import { requireUser } from './auth-helpers.ts'

export function homeRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/v1/home', async (req): Promise<HomeRes> => {
    const user = await requireUser(ctx, req)
    ctx.onAppOpen(user)
    return buildHome(ctx.db, user, ctx.google.forUser(user), ctx.clock.nowFor(user.id), ctx.config.conversationSource === 'script')
  })

  app.get('/v1/people/recent', async (req): Promise<RecentPeopleRes> => {
    const user = await requireUser(ctx, req)
    return { people: (await recentPeople(ctx.db, user.id)).map(toPerson) }
  })

  app.get<{ Params: { id: string } }>('/v1/people/:id', async (req): Promise<PersonRes> => {
    const user = await requireUser(ctx, req)
    const person = await getPerson(ctx.db, user.id, req.params.id)
    if (!person) throw Errors.notFound('person')
    return buildPerson(ctx.db, user, person, ctx.clock.nowFor(user.id))
  })
}
