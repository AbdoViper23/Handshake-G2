import type { FastifyInstance } from 'fastify'
import type { VerifyRunRes } from '@handshake/shared'
import type { AppContext } from '../context.ts'
import { requireUser } from './auth-helpers.ts'

export function verifyRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/v1/verify/run', async (req): Promise<VerifyRunRes> => {
    const user = await requireUser(ctx, req)
    return ctx.verifier.runFor(user)
  })
}
