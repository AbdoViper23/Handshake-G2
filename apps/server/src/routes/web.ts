import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import fastifyStatic from '@fastify/static'
import { eq } from 'drizzle-orm'
import type { FastifyInstance, FastifyReply } from 'fastify'
import type { AppContext } from '../context.ts'
import { auditLog, devices, users } from '../db/schema.ts'
import { bearer } from '../auth/devices.ts'
import { encrypt, hashToken } from '../lib/crypto.ts'
import { AppError } from '../lib/errors.ts'
import { isValidTimeZone } from '../lib/time.ts'
import { GOOGLE_SCOPES } from '../google/real.ts'
import { requireUser } from './auth-helpers.ts'
import { setWebSession, webUserId } from './web-session.ts'

const PAGES = fileURLToPath(new URL('../../../web/pages/', import.meta.url))
const PREVIEW = fileURLToPath(new URL('../../../glasses/dist/', import.meta.url))
const MEDIA = fileURLToPath(new URL('../../../web/public/', import.meta.url))
const STATE_COOKIE = 'hs_oauth_state'
const REQUIRED_SCOPES = GOOGLE_SCOPES.filter(s => s.startsWith('https://'))

export function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  )
}

const cache = new Map<string, string>()
function template(name: string): string {
  let t = cache.get(name)
  if (!t) {
    t = readFileSync(`${PAGES}${name}.html`, 'utf8')
    cache.set(name, t)
  }
  return t
}

/** Fills {{key}} with HTML-escaped values; keys listed in `raw` are trusted fragments built here. */
function fill(t: string, vars: Record<string, string>, raw: string[] = []): string {
  return t.replace(/\{\{(\w+)\}\}/g, (_, k: string) =>
    raw.includes(k) ? (vars[k] ?? '') : escapeHtml(vars[k] ?? ''),
  )
}

function page(reply: FastifyReply, title: string, body: string, status = 200): FastifyReply {
  return reply
    .status(status)
    .header('content-type', 'text/html; charset=utf-8')
    .header(
      'content-security-policy',
      "default-src 'self'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
    )
    .send(fill(template('layout'), { title, body }, ['body']))
}

export function webRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(String(body))))
  })

  if (existsSync(PREVIEW)) {
    // S3 browser preview: the real glasses app on a mock bridge (apps/glasses build).
    void app.register(fastifyStatic, { root: PREVIEW, prefix: '/preview/', decorateReply: false })
  }

  if (existsSync(MEDIA))
    void app.register(fastifyStatic, { root: MEDIA, prefix: '/media/', decorateReply: false })

  // Landing page: the pitch, the lens GIF, "Try the demo" (/preview/) and the privacy link.
  app.get('/', async (_req, reply) => page(reply, 'Keep every promise', template('landing')))

  const signinPage = async (reply: FastifyReply, error?: string) => {
    const signin = ctx.googleOAuth
      ? `<a class="btn" href="/v1/oauth/google/start">Sign in with Google</a>${error ? `<p class="error">${escapeHtml(error)}</p>` : ''}`
      : '<p>Google sign-in is not set up on this server yet. Use demo mode on the glasses to try Handshake with sample data.</p>'
    return page(reply, 'Link', fill(template('link-signin'), { signin }, ['signin']))
  }

  const codePage = async (reply: FastifyReply, email: string, error?: string, status = 200) =>
    page(
      reply,
      'Enter code',
      fill(
        template('link-code'),
        { email, error: error ? `<p class="error">${escapeHtml(error)}</p>` : '' },
        ['error'],
      ),
      status,
    )

  app.get<{ Querystring: { done?: string } }>('/link', async (req, reply) => {
    const userId = webUserId(ctx, req)
    const user = userId
      ? (await ctx.db.select().from(users).where(eq(users.id, userId)).limit(1))[0]
      : undefined
    if (!user) return signinPage(reply)
    if (req.query.done) return page(reply, 'Linked', fill(template('link-done'), { email: user.email }))
    return codePage(reply, user.email)
  })

  app.post<{ Body: { code?: string } }>('/link/claim', async (req, reply) => {
    const userId = webUserId(ctx, req)
    const user = userId
      ? (await ctx.db.select().from(users).where(eq(users.id, userId)).limit(1))[0]
      : undefined
    if (!user) return reply.redirect('/link')
    const code = String(req.body?.code ?? '').replace(/\s+/g, '')
    if (!/^\d{6}$/.test(code))
      return codePage(reply, user.email, 'Enter the 6 digits shown on the lens.', 400)
    try {
      await ctx.pairing.claim(code, user.id, req.ip)
    } catch (err) {
      return codePage(
        reply,
        user.email,
        err instanceof AppError ? err.lens : 'Something went wrong. Try again.',
        err instanceof AppError ? err.status : 500,
      )
    }
    return reply.redirect('/link?done=1')
  })

  app.get('/v1/oauth/google/start', async (_req, reply) => {
    if (!ctx.googleOAuth) return reply.redirect('/link')
    const state = randomBytes(24).toString('base64url')
    reply.setCookie(STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: ctx.config.publicBaseUrl.startsWith('https://'),
      path: '/',
      maxAge: 600,
    })
    return reply.redirect(ctx.googleOAuth.authUrl(state))
  })

  app.get<{ Querystring: { code?: string; state?: string; error?: string } }>(
    '/v1/oauth/google/callback',
    async (req, reply) => {
      const expected = req.cookies[STATE_COOKIE]
      reply.clearCookie(STATE_COOKIE, { path: '/' })
      if (!ctx.googleOAuth || req.query.error) return signinPage(reply, 'Google sign-in was cancelled.')
      if (!req.query.code || !req.query.state || !expected || req.query.state !== expected)
        return signinPage(reply, 'Sign-in expired. Try again.')
      let account
      try {
        account = await ctx.googleOAuth.exchange(req.query.code)
      } catch (err) {
        ctx.log.warn({ err: (err as Error).message }, 'google oauth exchange failed')
        return signinPage(reply, 'Google sign-in failed. Try again.')
      }
      // Granular consent lets people untick scopes; Handshake needs all of them (docs/06).
      const missing = REQUIRED_SCOPES.filter(s => !account.scopes.includes(s))
      if (missing.length > 0)
        return signinPage(reply, 'Please allow Calendar, Gmail and Drive access. Nothing was linked.')
      const tz = account.tz && isValidTimeZone(account.tz) ? account.tz : ctx.config.defaultTz
      const values = {
        email: account.email.trim().toLowerCase(),
        name: account.name,
        tz,
        googleRefreshTokenEnc: encrypt(account.refreshToken, ctx.config.tokenEncKey),
        googleScopes: account.scopes,
        demo: false,
      }
      const [row] = await ctx.db
        .insert(users)
        .values(values)
        .onConflictDoUpdate({
          target: users.email,
          set: {
            name: values.name,
            tz,
            googleRefreshTokenEnc: values.googleRefreshTokenEnc,
            googleScopes: values.googleScopes,
          },
        })
        .returning({ id: users.id })
      if (!row) throw new Error('user upsert failed')
      setWebSession(ctx, reply, row.id)
      return reply.redirect('/link')
    },
  )

  app.get('/privacy', async (_req, reply) => {
    const host = new URL(ctx.config.publicBaseUrl).host
    const contact = ctx.config.privacyContact ?? 'Contact the Handshake team through the project repository.'
    return page(reply, 'Privacy', fill(template('privacy'), { host, contact }))
  })

  /** Unlink this device only (menu item 5). */
  app.post('/v1/unlink', async req => {
    const token = bearer(req.headers.authorization)
    const user = await requireUser(ctx, req)
    if (token) await ctx.db.delete(devices).where(eq(devices.tokenHash, hashToken(token)))
    // Last device gone: drop and revoke the Google token too (/privacy: kept "until you unlink").
    const left = await ctx.db
      .select({ id: devices.id })
      .from(devices)
      .where(eq(devices.userId, user.id))
      .limit(1)
    if (left.length === 0 && user.googleRefreshTokenEnc) {
      if (ctx.revokeGoogle) await ctx.revokeGoogle(user).catch(() => {})
      await ctx.db
        .update(users)
        .set({ googleRefreshTokenEnc: null, googleScopes: null })
        .where(eq(users.id, user.id))
    }
    return { ok: true as const }
  })

  /** Delete all user data and revoke the Google token (docs/11). */
  app.delete('/v1/me', async req => {
    const user = await requireUser(ctx, req)
    if (user.googleRefreshTokenEnc && ctx.revokeGoogle) await ctx.revokeGoogle(user).catch(() => {})
    for (const s of ctx.live.forUser(user.id)) {
      s.discard()
      ctx.live.remove(s.id)
    }
    await ctx.db.delete(auditLog).where(eq(auditLog.userId, user.id)) // no FK, delete explicitly
    await ctx.db.delete(users).where(eq(users.id, user.id)) // cascades to devices, people, sessions, promises, drafts
    ctx.demo.drop(user.id)
    return { ok: true as const }
  })
}
