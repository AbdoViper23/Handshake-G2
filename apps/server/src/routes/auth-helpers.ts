import type { FastifyRequest } from 'fastify'
import { bearer, userFromToken } from '../auth/devices.ts'
import type { User } from '../db/schema.ts'
import type { AppContext } from '../context.ts'
import { Errors } from '../lib/errors.ts'

export async function requireUser(ctx: AppContext, req: FastifyRequest): Promise<User> {
  return userFromToken(ctx.db, bearer(req.headers.authorization), ctx.clock.realNow())
}

export async function requireDemoUser(ctx: AppContext, req: FastifyRequest): Promise<User> {
  if (!ctx.config.demoEnabled) throw Errors.forbidden('demo mode disabled')
  const user = await requireUser(ctx, req)
  if (!user.demo) throw Errors.forbidden('demo endpoints are for the demo user only')
  return user
}
