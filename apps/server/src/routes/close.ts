import type { FastifyInstance } from 'fastify'
import { ClosePrepareReq, CloseCancelReq, CloseSendReq, type ClosePrepareRes, type CloseSendRes } from '@handshake/shared'
import type { AppContext } from '../context.ts'
import { cancelClose, prepareClose, sendClose, type CloseDeps } from '../promises/close.ts'
import type { User } from '../db/schema.ts'
import { requireUser } from './auth-helpers.ts'

export function closeRoutes(app: FastifyInstance, ctx: AppContext): void {
  const deps = (user: User): CloseDeps => ({ db: ctx.db, google: ctx.google.forUser(user), llm: ctx.llmFor(user), now: ctx.clock.nowFor(user.id), linkLabel: ctx.config.linkLabel, onKept: id => ctx.mirrorKept(user, id) })

  app.post<{ Params: { id: string } }>('/v1/promises/:id/close/prepare', async (req): Promise<ClosePrepareRes> => {
    const user = await requireUser(ctx, req)
    const body = ClosePrepareReq.parse(req.body ?? {})
    return prepareClose(deps(user), user, req.params.id, body.fileId ?? null)
  })

  app.post<{ Params: { id: string } }>('/v1/promises/:id/close/send', async (req): Promise<CloseSendRes> => {
    const user = await requireUser(ctx, req)
    const body = CloseSendReq.parse(req.body)
    return sendClose(deps(user), user, req.params.id, body.draftId)
  })

  app.post<{ Params: { id: string } }>('/v1/promises/:id/close/cancel', async req => {
    const user = await requireUser(ctx, req)
    const body = CloseCancelReq.parse(req.body)
    await cancelClose(deps(user), user, req.params.id, body.draftId)
    return { ok: true as const }
  })
}
