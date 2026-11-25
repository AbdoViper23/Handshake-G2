import { createHmac, timingSafeEqual } from 'node:crypto'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { AppContext } from '../context.ts'

export const WEB_COOKIE = 'hs_web'
const MAX_AGE_S = 60 * 60

/** Signed cookie "userId.expiresEpoch.hmac" for the companion web page only (not used by the API from glasses). */
export function setWebSession(ctx: AppContext, reply: FastifyReply, userId: string): void {
  const exp = Math.floor(ctx.clock.realNow().getTime() / 1000) + MAX_AGE_S
  const payload = `${userId}.${exp}`
  const sig = createHmac('sha256', ctx.config.sessionSecret).update(payload).digest('base64url')
  reply.setCookie(WEB_COOKIE, `${payload}.${sig}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: ctx.config.publicBaseUrl.startsWith('https://'),
    path: '/',
    maxAge: MAX_AGE_S,
  })
}

export function webUserId(ctx: AppContext, req: FastifyRequest): string | null {
  const raw = req.cookies[WEB_COOKIE]
  if (!raw) return null
  const parts = raw.split('.')
  if (parts.length !== 3) return null
  const [userId, exp, sig] = parts as [string, string, string]
  const expected = createHmac('sha256', ctx.config.sessionSecret).update(`${userId}.${exp}`).digest('base64url')
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  if (Number(exp) * 1000 < ctx.clock.realNow().getTime()) return null
  return userId
}
