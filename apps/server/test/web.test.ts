import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { users } from '../src/db/schema.ts'
import { decrypt } from '../src/lib/crypto.ts'
import type { GoogleOAuth } from '../src/google/oauth.ts'
import { escapeHtml } from '../src/routes/web.ts'
import { GOOGLE_SCOPES } from '../src/google/real.ts'
import { auth, demoToken, makeTestApp, type TestEnv } from './helpers.ts'

let t: TestEnv | null = null
afterEach(async () => {
  await t?.close()
  t = null
})

const fakeOAuth: GoogleOAuth = {
  authUrl: state => `https://accounts.google.test/o/oauth2/auth?state=${state}`,
  exchange: async code => {
    if (code !== 'good-code' && code !== 'partial') throw new Error('bad code')
    return {
      email: 'Karim@Example.com',
      name: 'Karim <b>Hassan</b>',
      refreshToken: 'refresh-123',
      scopes: code === 'partial' ? ['openid'] : GOOGLE_SCOPES,
      tz: 'Asia/Dubai',
    }
  },
}

function cookieFrom(res: { headers: Record<string, unknown> }, name: string): string {
  const raw = res.headers['set-cookie']
  const list = Array.isArray(raw) ? raw : [String(raw ?? '')]
  const c = list.find(x => String(x).startsWith(`${name}=`))
  return c ? String(c).split(';')[0]! : ''
}

async function signIn(): Promise<string> {
  const start = await t!.app.inject({ method: 'GET', url: '/v1/oauth/google/start' })
  const state = cookieFrom(start, 'hs_oauth_state')
  const cb = await t!.app.inject({
    method: 'GET',
    url: `/v1/oauth/google/callback?code=good-code&state=${state.split('=')[1]}`,
    headers: { cookie: state },
  })
  expect(cb.statusCode).toBe(302)
  return cookieFrom(cb, 'hs_web')
}

describe('/link and Google OAuth (P10)', () => {
  it('without Google config the page says so and points to demo mode', async () => {
    t = await makeTestApp()
    const r = await t!.app.inject({ method: 'GET', url: '/link' })
    expect(r.statusCode).toBe(200)
    expect(r.body).toContain('demo mode')
    const landing = await t.app.inject({ method: 'GET', url: '/' })
    expect(landing.statusCode).toBe(200)
    for (const x of ['Try the live demo', 'href="/preview/"', 'href="/privacy"', '/media/lens/32-conflict.png'])
      expect(landing.body).toContain(x)
    expect(r.headers['content-security-policy']).toContain("default-src 'self'")
  })

  it('start sets a state cookie; a wrong state is refused', async () => {
    t = await makeTestApp({}, {}, { googleOAuth: fakeOAuth })
    const start = await t!.app.inject({ method: 'GET', url: '/v1/oauth/google/start' })
    expect(start.statusCode).toBe(302)
    expect(String(start.headers.location)).toContain('accounts.google.test')
    const bad = await t!.app.inject({
      method: 'GET',
      url: '/v1/oauth/google/callback?code=good-code&state=nope',
      headers: { cookie: cookieFrom(start, 'hs_oauth_state') },
    })
    expect(bad.body).toContain('Sign-in expired')
  })

  it('callback stores the refresh token encrypted, signs in, and the code step shows the recording notice', async () => {
    t = await makeTestApp({}, {}, { googleOAuth: fakeOAuth })
    const web = await signIn()
    const [u] = await t!.ctx.db.select().from(users).where(eq(users.email, 'karim@example.com'))
    expect(u?.googleRefreshTokenEnc).not.toContain('refresh-123')
    expect(decrypt(u!.googleRefreshTokenEnc!, t!.ctx.config.tokenEncKey)).toBe('refresh-123')
    expect(u?.tz).toBe('Asia/Dubai')
    const page = await t!.app.inject({ method: 'GET', url: '/link', headers: { cookie: web } })
    expect(page.body).toContain('Enter the code from your glasses')
    expect(page.body).toContain('Audio is transcribed and never stored')
  })

  it('the code form links the glasses; a wrong code shows the lens error', async () => {
    t = await makeTestApp({}, {}, { googleOAuth: fakeOAuth })
    const web = await signIn()
    const start = (await t!.app.inject({ method: 'POST', url: '/v1/pair/start' })).json() as {
      pairId: string
      code: string
    }
    const wrong = await t!.app.inject({
      method: 'POST',
      url: '/link/claim',
      headers: { cookie: web, 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'code=000001',
    })
    expect(wrong.statusCode).toBe(400)
    expect(wrong.body).toContain('Code not valid.')
    const ok = await t!.app.inject({
      method: 'POST',
      url: '/link/claim',
      headers: { cookie: web, 'content-type': 'application/x-www-form-urlencoded' },
      payload: `code=${start.code.slice(0, 3)}+${start.code.slice(3)}`,
    })
    expect(ok.headers.location).toBe('/link?done=1')
    expect(
      (
        (await t!.app.inject({ method: 'GET', url: `/v1/pair/status?pairId=${start.pairId}` })).json() as {
          status: string
        }
      ).status,
    ).toBe('claimed')
  })
})

describe('/privacy, unlink, delete', () => {
  it('privacy names the backend host and every data category', async () => {
    t = await makeTestApp({
      PUBLIC_BASE_URL: 'https://hs.up.railway.app',
      PRIVACY_CONTACT: 'privacy@team.example',
    })
    const r = await t!.app.inject({ method: 'GET', url: '/privacy' })
    for (const s of [
      'hs.up.railway.app',
      'privacy@team.example',
      'No audio is stored',
      'Deepgram',
      'Anthropic',
      'Google APIs',
      '30 days',
    ])
      expect(r.body).toContain(s)
  })

  it('unlink removes only this device; DELETE /v1/me removes the user', async () => {
    t = await makeTestApp()
    const a = await demoToken(t!)
    expect((await t!.app.inject({ method: 'POST', url: '/v1/unlink', headers: auth(a) })).statusCode).toBe(
      200,
    )
    expect((await t!.app.inject({ method: 'GET', url: '/v1/home', headers: auth(a) })).statusCode).toBe(401)
    const b = await demoToken(t!)
    expect((await t!.app.inject({ method: 'DELETE', url: '/v1/me', headers: auth(b) })).statusCode).toBe(200)
    expect((await t!.app.inject({ method: 'GET', url: '/v1/home', headers: auth(b) })).statusCode).toBe(401)
  })

  it('sign-in with missing scopes links nothing', async () => {
    t = await makeTestApp({}, {}, { googleOAuth: fakeOAuth })
    const start = await t!.app.inject({ method: 'GET', url: '/v1/oauth/google/start' })
    const state = cookieFrom(start, 'hs_oauth_state')
    const cb = await t!.app.inject({
      method: 'GET',
      url: `/v1/oauth/google/callback?code=partial&state=${state.split('=')[1]}`,
      headers: { cookie: state },
    })
    expect(cb.body).toContain('Please allow Calendar, Gmail and Drive access')
    expect(await t!.ctx.db.select().from(users).where(eq(users.email, 'karim@example.com'))).toHaveLength(0)
  })

  it('escapes HTML', () => {
    expect(escapeHtml('<b>"x"&\'')).toBe('&lt;b&gt;&quot;x&quot;&amp;&#39;')
  })
})
