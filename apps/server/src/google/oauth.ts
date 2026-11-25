import { google } from 'googleapis'
import { GOOGLE_SCOPES, oauthClient, type GoogleOAuthConfig } from './real.ts'

export interface LinkedAccount {
  email: string
  name: string
  refreshToken: string
  scopes: string[]
  tz: string | null
}

/** Google OAuth web flow (docs/04 "Authentication and pairing"). Injected so tests never call Google. */
export interface GoogleOAuth {
  authUrl(state: string): string
  exchange(code: string): Promise<LinkedAccount>
}

export function realGoogleOAuth(c: GoogleOAuthConfig): GoogleOAuth {
  return {
    authUrl: state =>
      oauthClient(c).generateAuthUrl({
        access_type: 'offline',
        prompt: 'consent',
        include_granted_scopes: true,
        scope: GOOGLE_SCOPES,
        state,
      }),
    exchange: async code => {
      const auth = oauthClient(c)
      const { tokens } = await auth.getToken(code)
      if (!tokens.refresh_token) throw new Error('Google returned no refresh token')
      auth.setCredentials(tokens)
      const me = await google.oauth2({ version: 'v2', auth }).userinfo.get({}, { timeout: 8000 })
      let tz: string | null = null
      try {
        tz = (await google.calendar({ version: 'v3', auth }).calendars.get({ calendarId: 'primary' }, { timeout: 8000 })).data.timeZone ?? null
      } catch {
        tz = null
      }
      if (!me.data.email) throw new Error('Google returned no email')
      return {
        email: me.data.email.toLowerCase(),
        name: me.data.name ?? me.data.email,
        refreshToken: tokens.refresh_token,
        scopes: (tokens.scope ?? '').split(' ').filter(Boolean),
        tz,
      }
    },
  }
}
