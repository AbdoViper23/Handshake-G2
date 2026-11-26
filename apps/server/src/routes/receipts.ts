import type { FastifyInstance } from 'fastify'
import { CloseSendReq, type ClosePrepareRes, type NudgeSendRes, type ReceiptDecisionRes } from '@handshake/shared'
import type { AppContext } from '../context.ts'
import type { User } from '../db/schema.ts'
import { isUuid } from '../lib/crypto.ts'
import { Errors } from '../lib/errors.ts'
import type { CloseDeps } from '../promises/close.ts'
import { prepareNudge, sendNudge } from '../promises/nudge.ts'
import { decideFix } from '../promises/receipt.ts'
import { requireUser } from './auth-helpers.ts'

/** D49: accept/decline a counterpart's fix on the lens, and Nudge (cancel reuses /close/cancel). */
export function receiptRoutes(app: FastifyInstance, ctx: AppContext): void {
  const deps = (user: User): CloseDeps => ({ db: ctx.db, google: ctx.google.forUser(user), llm: ctx.llmFor(user), now: ctx.clock.nowFor(user.id), linkLabel: ctx.config.linkLabel })

  for (const verb of ['accept', 'decline'] as const) {
    app.post<{ Params: { id: string } }>(`/v1/receipt-items/:id/${verb}`, async (req): Promise<ReceiptDecisionRes> => {
      const user = await requireUser(ctx, req)
      if (!isUuid(req.params.id)) throw Errors.notFound('receipt item')
      return { ok: true, text: await decideFix(ctx.db, user, req.params.id, verb === 'accept', ctx.clock.nowFor(user.id)) }
    })
  }

  app.post<{ Params: { id: string } }>('/v1/promises/:id/nudge/prepare', async (req): Promise<ClosePrepareRes> => {
    const user = await requireUser(ctx, req)
    return prepareNudge(deps(user), user, req.params.id)
  })

  app.post<{ Params: { id: string } }>('/v1/promises/:id/nudge/send', async (req): Promise<NudgeSendRes> => {
    const user = await requireUser(ctx, req)
    const body = CloseSendReq.parse(req.body)
    return sendNudge(deps(user), user, req.params.id, body.draftId)
  })
}
