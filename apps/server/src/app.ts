import { randomUUID } from 'node:crypto'
import cookie from '@fastify/cookie'
import cors from '@fastify/cors'
import websocket from '@fastify/websocket'
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify'
import { ZodError } from 'zod'
import type { HealthRes } from '@handshake/shared'
import type { AppContext } from './context.ts'
import { AppError } from './lib/errors.ts'
import { RateLimiter } from './lib/rate-limit.ts'
import { demoRoutes } from './routes/demo.ts'
import { askRoutes } from './routes/ask.ts'
import { closeRoutes } from './routes/close.ts'
import { receiptRoutes } from './routes/receipts.ts'
import { devSeedRoutes } from './routes/dev-seed.ts'
import { homeRoutes } from './routes/home.ts'
import { liveRoutes } from './routes/live.ts'
import { noteRoutes } from './routes/notes.ts'
import { pairRoutes } from './routes/pair.ts'
import { verifyRoutes } from './routes/verify.ts'
import { webRoutes } from './routes/web.ts'
import { sessionRoutes } from './routes/sessions.ts'

export const VERSION = '1.0.0'

/** Pino options: request ids, no tokens or cookies in logs (CLAUDE.md conventions). */
export function loggerOptions(level: string): FastifyServerOptions['logger'] {
  return {
    level,
    redact: { paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'], remove: true },
    serializers: {
      // Query strings can carry pairId (enough to collect a device token once): log the path only.
      req: (req: { method?: string; url?: string; id?: string }) => ({ id: req.id, method: req.method, path: req.url?.split('?')[0] }),
    },
  }
}

export async function buildApp(
  makeCtx: (log: FastifyInstance['log']) => AppContext,
  opts: { logger?: FastifyServerOptions['logger']; trustProxyHops?: number } = {},
): Promise<{ app: FastifyInstance; ctx: AppContext }> {
  const app = Fastify({
    logger: opts.logger ?? false,
    genReqId: req => {
      const incoming = req.headers['x-request-id']
      return typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID()
    },
    bodyLimit: 1_500_000,
    // Only trust X-Forwarded-For from a known number of proxy hops; otherwise clients could spoof req.ip
    // and bypass the per-IP rate limits (P1 review).
    trustProxy: (_addr: string, hop: number) => hop < (opts.trustProxyHops ?? 0),
  })
  const ctx = makeCtx(app.log)

  await app.register(cors, {
    origin: '*',
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
    maxAge: 600,
  })
  await app.register(cookie)
  await app.register(websocket, { options: { maxPayload: 256 * 1024 } })

  const apiLimiter = new RateLimiter(600, 60_000)
  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/v1/') || req.url.startsWith('/v1/live')) return
    if (!apiLimiter.take(req.ip)) return reply.status(429).send({ error: { code: 'rate_limited', message: 'Too many requests', lens: 'Too many tries. Wait a minute.' } })
  })

  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => done(null, body))
  app.addHook('onSend', async (req, reply) => {
    reply.header('X-Request-Id', req.id)
  })

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) {
      req.log.info({ code: err.code }, 'request failed')
      return reply.status(err.status).send({ error: { code: err.code, message: err.message, lens: err.lens } })
    }
    if (err instanceof ZodError) {
      return reply
        .status(400)
        .send({ error: { code: 'bad_request', message: err.issues[0]?.message ?? 'invalid body', lens: 'Something went wrong. Try again.' } })
    }
    const status = typeof (err as { statusCode?: unknown }).statusCode === 'number' ? (err as { statusCode: number }).statusCode : 500
    if (status >= 500) req.log.error({ err }, 'unhandled error')
    return reply.status(status).send({
      error: { code: status >= 500 ? 'internal' : 'bad_request', message: status >= 500 ? 'Internal error' : (err as Error).message, lens: 'Server error. Nothing changed.' },
    })
  })

  app.get('/healthz', async (): Promise<HealthRes> => ({ ok: true, demo: ctx.config.demoEnabled, version: VERSION }))
  pairRoutes(app, ctx)
  demoRoutes(app, ctx)
  sessionRoutes(app, ctx)
  homeRoutes(app, ctx)
  noteRoutes(app, ctx)
  closeRoutes(app, ctx)
  receiptRoutes(app, ctx)
  devSeedRoutes(app, ctx)
  verifyRoutes(app, ctx)
  askRoutes(app, ctx)
  webRoutes(app, ctx)
  liveRoutes(app, ctx)
  app.addHook('onClose', async () => ctx.live.disposeAll())

  return { app, ctx }
}
