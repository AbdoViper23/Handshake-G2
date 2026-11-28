import { google, type calendar_v3 } from 'googleapis'
import type { OAuth2Client } from 'google-auth-library'
import type { User } from '../db/schema.ts'
import { decrypt } from '../lib/crypto.ts'
import {
  type Attendee,
  type CalEvent,
  type DraftMsg,
  type DriveFile,
  type GoogleWorkspace,
  type MailMeta,
  GoogleError,
  driveNameQuery,
  evidenceUrl,
} from './types.ts'

export const GOOGLE_TIMEOUT_MS = 8000

/** Scopes from docs/06 (request exactly these). */
export const GOOGLE_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
]

export interface GoogleOAuthConfig {
  clientId: string
  clientSecret: string
  redirectUri: string
}

export function oauthClient(c: GoogleOAuthConfig): OAuth2Client {
  return new google.auth.OAuth2(c.clientId, c.clientSecret, c.redirectUri)
}

/** Maps googleapis/gaxios failures to typed errors (invalid_grant -> relink message on the lens). */
export function mapGoogleError(service: GoogleError['service'], err: unknown): GoogleError {
  if (err instanceof GoogleError) return err
  const e = err as { response?: { status?: number; data?: { error?: unknown } }; code?: unknown; message?: string }
  const status = e.response?.status ?? (typeof e.code === 'number' ? e.code : undefined)
  const data = e.response?.data?.error
  if (data === 'invalid_grant' || (e.message ?? '').includes('invalid_grant') || status === 401) {
    return new GoogleError('auth', 'expired', 'Google authorization expired')
  }
  if (status === 404) return new GoogleError(service, 'not_found', `${service} resource not found`)
  return new GoogleError(service, 'unavailable', `${service} request failed${status ? ` (${status})` : ''}`)
}

async function call<T>(service: GoogleError['service'], fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    throw mapGoogleError(service, err)
  }
}

function toDate(t: calendar_v3.Schema$EventDateTime | undefined): { date: Date; allDay: boolean } {
  if (t?.dateTime) return { date: new Date(t.dateTime), allDay: false }
  if (t?.date) return { date: new Date(`${t.date}T00:00:00Z`), allDay: true }
  return { date: new Date(0), allDay: false }
}

export function toCalEvent(ev: calendar_v3.Schema$Event): CalEvent {
  const s = toDate(ev.start)
  const e = toDate(ev.end)
  return {
    id: ev.id ?? '',
    summary: ev.summary ?? '(no title)',
    start: s.date,
    end: e.date,
    allDay: s.allDay,
    transparent: ev.transparency === 'transparent',
    attendees: (ev.attendees ?? []).map(
      (a): Attendee => ({
        email: (a.email ?? '').toLowerCase(),
        name: a.displayName ?? null,
        self: Boolean(a.self),
        resource: Boolean(a.resource),
        responseStatus: (a.responseStatus as Attendee['responseStatus']) ?? null,
      }),
    ),
  }
}

function encodeHeader(v: string): string {
  // eslint-disable-next-line no-control-regex
  return /^[\x00-\x7F]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, 'utf8').toString('base64')}?=`
}

/** RFC 2822 message, base64url, for gmail drafts.create (docs/06). Header injection via CR/LF is stripped. */
export function buildMime(m: DraftMsg): string {
  const clean = (s: string) => s.replace(/[\r\n]+/g, ' ').trim()
  const raw = [
    `To: ${clean(m.to)}`,
    `Subject: ${encodeHeader(clean(m.subject))}`,
    // Reply threading (D46): RFC 2822 headers; Gmail also needs the threadId and a matching subject.
    ...(m.reply ? [`In-Reply-To: ${clean(m.reply.inReplyTo)}`, `References: ${clean(m.reply.references)}`] : []),
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    m.body.replace(/\r?\n/g, '\r\n'),
  ].join('\r\n')
  return Buffer.from(raw, 'utf8').toString('base64url')
}

function header(headers: { name?: string | null; value?: string | null }[] | undefined, name: string): string {
  return headers?.find(h => h.name?.toLowerCase() === name.toLowerCase())?.value ?? ''
}

/**
 * D55: kept-alive connections (D54) can be closed by Google while idle; the next request on one fails before it is
 * sent. Reads (GET and friends) are retried; writes (send, insert) never are, so nothing can be sent or booked twice.
 */
google.options({
  retryConfig: { retry: 2, noResponseRetries: 2, retryDelay: 200, httpMethodsToRetry: ['GET', 'HEAD', 'OPTIONS'] },
})

/** Real Google Workspace over googleapis. `rootUrl` lets tests point it at a local fixture server. */
export function realWorkspace(auth: OAuth2Client, opts: { rootUrl?: string } = {}): GoogleWorkspace {
  const base = { auth, ...(opts.rootUrl ? { rootUrl: opts.rootUrl } : {}) }
  const cal = google.calendar({ version: 'v3', ...base })
  const gmail = google.gmail({ version: 'v1', ...base })
  const drive = google.drive({ version: 'v3', ...base })
  const t = { timeout: GOOGLE_TIMEOUT_MS }
  return {
    calendar: {
      primaryTimeZone: () => call('calendar', async () => (await cal.calendars.get({ calendarId: 'primary' }, t)).data.timeZone ?? 'UTC'),
      listEvents: (timeMin, timeMax, maxResults = 250) =>
        call('calendar', async () => {
          const r = await cal.events.list(
            { calendarId: 'primary', timeMin: timeMin.toISOString(), timeMax: timeMax.toISOString(), singleEvents: true, orderBy: 'startTime', maxResults },
            t,
          )
          return (r.data.items ?? []).map(toCalEvent)
        }),
      insertEvent: ev =>
        call('calendar', async () => {
          const r = await cal.events.insert(
            {
              calendarId: 'primary',
              sendUpdates: 'none', // Hard rule 3: no invites until Review save
              requestBody: {
                summary: ev.summary,
                description: ev.description,
                start: { dateTime: ev.start.toISOString(), timeZone: ev.timeZone },
                end: { dateTime: ev.end.toISOString(), timeZone: ev.timeZone },
                attendees: ev.attendees.map(a => ({ email: a.email, ...(a.name ? { displayName: a.name } : {}) })),
                ...(ev.handshakeSessionId ? { extendedProperties: { private: { handshakeSessionId: ev.handshakeSessionId } } } : {}),
              },
            },
            t,
          )
          return toCalEvent(r.data)
        }),
      deleteEvent: eventId =>
        call('calendar', async () => {
          await cal.events.delete({ calendarId: 'primary', eventId, sendUpdates: 'none' }, t)
        }),
      sendInvites: (eventId, attendees) =>
        call('calendar', async () => {
          await cal.events.patch({ calendarId: 'primary', eventId, sendUpdates: 'all', requestBody: { attendees: attendees.map(a => ({ email: a.email })) } }, t)
        }),
    },
    gmail: {
      createDraft: m =>
        call('gmail', async () => {
          const message = { raw: buildMime(m), ...(m.reply ? { threadId: m.reply.threadId } : {}) }
          const r = await gmail.users.drafts.create({ userId: 'me', requestBody: { message } }, t)
          if (!r.data.id) throw new GoogleError('gmail', 'unavailable', 'draft without id')
          return { draftId: r.data.id }
        }),
      sendDraft: draftId =>
        call('gmail', async () => {
          const r = await gmail.users.drafts.send({ userId: 'me', requestBody: { id: draftId } }, t)
          return { messageId: r.data.id ?? '' }
        }),
      deleteDraft: draftId =>
        call('gmail', async () => {
          await gmail.users.drafts.delete({ userId: 'me', id: draftId }, t)
        }),
      lastThreadWith: email =>
        call('gmail', async () => {
          const addr = email.replace(/[\s"()]/g, '')
          if (!addr) return null
          // Newest message to or from them, sent or received; our own unsent drafts do not count.
          const q = `(from:${addr} OR to:${addr}) -in:drafts -in:chats`
          const list = await gmail.users.messages.list({ userId: 'me', q, maxResults: 1 }, t)
          const id = list.data.messages?.[0]?.id
          if (!id) return null
          const m = await gmail.users.messages.get(
            { userId: 'me', id, format: 'metadata', metadataHeaders: ['Subject', 'Message-ID', 'References'], fields: 'id,threadId,payload(headers)' },
            t,
          )
          const h = m.data.payload?.headers ?? undefined
          if (!m.data.threadId) return null
          return { threadId: m.data.threadId, messageId: header(h, 'Message-ID'), references: header(h, 'References'), subject: header(h, 'Subject') }
        }),
      search: (q, max) =>
        call('gmail', async () => {
          const list = await gmail.users.messages.list({ userId: 'me', q, maxResults: max }, t)
          const out: MailMeta[] = []
          for (const m of list.data.messages ?? []) {
            if (!m.id) continue
            // format full with a field mask: headers plus attachment file names, never bodies (docs/06 verifier input).
            const full = await gmail.users.messages.get(
              { userId: 'me', id: m.id, format: 'full', fields: 'id,threadId,snippet,internalDate,payload(headers,filename,parts(filename,parts(filename)))' },
              t,
            )
            const h = full.data.payload?.headers ?? undefined
            out.push({
              id: m.id,
              threadId: full.data.threadId ?? null,
              from: header(h, 'From'),
              to: header(h, 'To').split(',').map(s => s.trim()).filter(Boolean),
              subject: header(h, 'Subject'),
              snippet: full.data.snippet ?? '',
              date: new Date(Number(full.data.internalDate ?? 0)),
              attachmentNames: fileNames(full.data.payload),
              url: evidenceUrl(m.id),
            })
          }
          return out
        }),
    },
    drive: {
      searchByName: (keywords, pageSize) =>
        call('drive', async () => {
          const r = await drive.files.list(
            {
              q: driveNameQuery(keywords), // name only, no fullText (D18)
              orderBy: 'modifiedTime desc',
              pageSize,
              fields: 'files(id,name,mimeType,modifiedTime,webViewLink,ownedByMe,shared)',
            },
            t,
          )
          return (r.data.files ?? []).map(
            (f): DriveFile => ({
              id: f.id ?? '',
              name: f.name ?? '',
              mimeType: f.mimeType ?? '',
              modifiedTime: new Date(f.modifiedTime ?? 0),
              webViewLink: f.webViewLink ?? '',
              ownedByMe: Boolean(f.ownedByMe),
              sharedByLink: typeof f.shared === 'boolean' ? f.shared : null,
            }),
          )
        }),
    },
  }
}

/** Factory used by GoogleProvider for linked users: decrypts the refresh token and builds an authed client. */
export function realWorkspaceFactory(c: GoogleOAuthConfig, encKey: Buffer): (user: User) => GoogleWorkspace {
  // D54: one client per user (and per stored token), so the access token is refreshed about once an hour instead of
  // on every request; a relink stores a new encrypted token and gets a new client.
  const cache = new Map<string, { enc: string; ws: GoogleWorkspace }>()
  return user => {
    if (!user.googleRefreshTokenEnc) throw new GoogleError('auth', 'expired', 'user has no Google link')
    const hit = cache.get(user.id)
    if (hit && hit.enc === user.googleRefreshTokenEnc) return hit.ws
    const auth = oauthClient(c)
    auth.setCredentials({ refresh_token: decrypt(user.googleRefreshTokenEnc, encKey) })
    const ws = realWorkspace(auth)
    cache.set(user.id, { enc: user.googleRefreshTokenEnc, ws })
    return ws
  }
}

interface PartLike {
  filename?: string | null
  parts?: PartLike[] | null
}

/** Attachment file names in a Gmail message payload (nested parts). */
export function fileNames(part: PartLike | null | undefined): string[] {
  if (!part) return []
  const own = part.filename ? [part.filename] : []
  return [...own, ...(part.parts ?? []).flatMap(fileNames)].slice(0, 10)
}
