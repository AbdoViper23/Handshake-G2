import type { FastifyInstance } from 'fastify'
import type { VerifyRunRes } from '@handshake/shared'
import type { AppContext } from '../context.ts'
import { verifyUser } from '../promises/verifier.ts'
import { requireUser } from './auth-helpers.ts'

export function verifyRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/v1/verify/run', async (req): Promise<VerifyRunRes> => {
    const user = await requireUser(ctx, req)
    return verifyUser({ db: ctx.db, google: ctx.google.forUser(user), llm: ctx.llm, now: ctx.clock.nowFor(user.id), log: ctx.log }, user)
  })
}
