import type { FastifyInstance } from 'fastify'
import { PairClaimReq, type PairStartRes, type PairStatusRes } from '@handshake/shared'
import type { AppContext } from '../context.ts'
import { Errors } from '../lib/errors.ts'
import { webUserId } from './web-session.ts'

export function pairRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post('/v1/pair/start', async (): Promise<PairStartRes> => {
    const p = await ctx.pairing.start()
    return { pairId: p.pairId, code: p.code, expiresAt: p.expiresAt.toISOString(), linkLabel: ctx.config.linkLabel }
  })

  app.get<{ Querystring: { pairId?: string } }>('/v1/pair/status', async (req): Promise<PairStatusRes> => {
    return ctx.pairing.status(req.query.pairId ?? '')
  })

  // Web cookie auth (the signed-in user on the companion /link page).
  app.post('/v1/pair/claim', async req => {
    const userId = webUserId(ctx, req)
    if (!userId) throw Errors.unauthorized()
    const body = PairClaimReq.parse(req.body)
    await ctx.pairing.claim(body.code, userId, req.ip)
    return { ok: true as const }
  })
}
