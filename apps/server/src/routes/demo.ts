import type { FastifyInstance } from 'fastify'
import { DemoAdvanceReq, DemoInjectEmailReq, type DemoAdvanceRes, type DemoSessionRes } from '@handshake/shared'
import { createDevice } from '../auth/devices.ts'
import type { AppContext } from '../context.ts'
import { createDemoUser, seedDemoLedger, wipeDemoData } from '../demo/seed.ts'
import { Errors } from '../lib/errors.ts'
import { RateLimiter } from '../lib/rate-limit.ts'
import { toIsoWithOffset } from '../lib/time.ts'
import { requireDemoUser } from './auth-helpers.ts'

export function demoRoutes(app: FastifyInstance, ctx: AppContext): void {
  const sessionLimiter = new RateLimiter(20, 60_000)

  app.post('/v1/demo/session', async (req): Promise<DemoSessionRes> => {
    if (!ctx.config.demoEnabled) throw Errors.forbidden('demo mode disabled')
    if (!sessionLimiter.take(req.ip)) throw Errors.rateLimited()
    const userId = await createDemoUser(ctx.db)
    await seedDemoLedger(ctx.db, userId, ctx.clock.nowFor(userId))
    ctx.demo.reset(userId)
    const { token } = await createDevice(ctx.db, userId)
    return { deviceToken: token, demo: true }
  })

  app.post('/v1/demo/advance', async (req): Promise<DemoAdvanceRes> => {
    const user = await requireDemoUser(ctx, req)
    const { days } = DemoAdvanceReq.parse(req.body)
    ctx.clock.advanceDays(user.id, days)
    return { now: toIsoWithOffset(ctx.clock.nowFor(user.id), user.tz), offsetDays: ctx.clock.offsetDays(user.id) }
  })

  app.post('/v1/demo/inject-email', async req => {
    const user = await requireDemoUser(ctx, req)
    const body = DemoInjectEmailReq.parse(req.body)
    ctx.demo.world(user.id).injectInbox(body)
    return { ok: true as const }
  })

  /** D49 /preview: the link in the receipt just "emailed" to Omar, so the guided demo can open it as he would. */
  app.get('/v1/demo/receipt-link', async req => {
    const user = await requireDemoUser(ctx, req)
    const url = ctx.demo.world(user.id).lastLink('/r/')
    if (!url) throw Errors.notFound('receipt')
    return { url }
  })

  app.post('/v1/demo/reset', async req => {
    const user = await requireDemoUser(ctx, req)
    await wipeDemoData(ctx.db, user.id)
    ctx.clock.reset(user.id)
    await seedDemoLedger(ctx.db, user.id, ctx.clock.nowFor(user.id))
    ctx.demo.reset(user.id)
    return { ok: true as const }
  })
}
