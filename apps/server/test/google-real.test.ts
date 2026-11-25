import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildMime, mapGoogleError, oauthClient, realWorkspace, toCalEvent } from '../src/google/real.ts'
import { GoogleError } from '../src/google/types.ts'

// Recorded-shape fixtures of the Google REST API (no network). The real adapter is pointed at this server via rootUrl.
const requests: { method: string; url: string; body: string }[] = []
let server: Server
let root = ''

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.on('data', c => (body += c))
    req.on('end', () => {
      requests.push({ method: req.method ?? '', url: req.url ?? '', body })
      const url = req.url ?? ''
      const json = (code: number, data: unknown) => {
        res.writeHead(code, { 'content-type': 'application/json' })
        res.end(JSON.stringify(data))
      }
      if (url.startsWith('/calendar/v3/calendars/primary/events?')) {
        return json(200, {
          items: [
            { id: 'e1', summary: 'Acme sync with Sara', start: { dateTime: '2026-12-01T14:30:00+04:00' }, end: { dateTime: '2026-12-01T15:30:00+04:00' },
              attendees: [{ email: 'Sara@acme.example', displayName: 'Sara Ali', responseStatus: 'accepted' }, { email: 'me@x.test', self: true, responseStatus: 'accepted' }] },
            { id: 'e2', summary: 'Holiday', start: { date: '2026-12-01' }, end: { date: '2026-12-02' }, transparency: 'transparent' },
          ],
        })
      }
      if (req.method === 'POST' && url.startsWith('/calendar/v3/calendars/primary/events')) {
        const b = JSON.parse(body) as { summary: string; start: unknown; end: unknown }
        return json(200, { id: 'new1', summary: b.summary, start: b.start, end: b.end })
      }
      if (url.startsWith('/gmail/v1/users/me/drafts') && req.method === 'POST' && !url.includes('send')) return json(200, { id: 'd1' })
      if (url.startsWith('/gmail/v1/users/me/messages?')) return json(200, { messages: [{ id: 'm1' }] })
      if (url.startsWith('/gmail/v1/users/me/messages/m1')) {
        return json(200, { id: 'm1', threadId: 't1', snippet: 'Karim, meet Sara', internalDate: '1795569000000',
          payload: { headers: [{ name: 'From', value: 'Omar Said <omar@acme.example>' }, { name: 'Subject', value: 'Intro: Karim <> Sara' }, { name: 'To', value: 'me@x.test' }] } })
      }
      if (url.startsWith('/drive/v3/files')) return json(200, { files: [{ id: 'f1', name: 'Acme_deck_v3', modifiedTime: '2026-11-24T10:00:00Z', webViewLink: 'https://docs.google.com/x', ownedByMe: true, shared: true }] })
      if (url.startsWith('/calendar/v3/calendars/primary') && url.includes('expired')) return json(401, { error: 'invalid_grant' })
      return json(404, { error: { message: 'not found' } })
    })
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()))
  root = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
})
afterAll(() => server.close())

function workspace() {
  const auth = oauthClient({ clientId: 'id', clientSecret: 'secret', redirectUri: 'http://localhost/cb' })
  auth.setCredentials({ access_token: 'test-access', expiry_date: Date.now() + 3_600_000 })
  return realWorkspace(auth, { rootUrl: root })
}

describe('real googleapis adapter (fixtures)', () => {
  it('lists events with singleEvents and maps attendees, all-day and transparency', async () => {
    const evs = await workspace().calendar.listEvents(new Date('2026-12-01T00:00:00+04:00'), new Date('2026-12-02T00:00:00+04:00'))
    expect(evs[0]).toMatchObject({ id: 'e1', allDay: false, transparent: false })
    expect(evs[0]?.attendees.map(a => [a.email, a.self])).toEqual([['sara@acme.example', false], ['me@x.test', true]])
    expect(evs[1]).toMatchObject({ allDay: true, transparent: true })
    const q = requests.find(r => r.url.includes('/events?'))?.url ?? ''
    expect(q).toContain('singleEvents=true')
    expect(q).toContain('orderBy=startTime')
  })

  it('creates events with sendUpdates=none', async () => {
    await workspace().calendar.insertEvent({ summary: 'Omar / Karim - follow-up', start: new Date(), end: new Date(), timeZone: 'Asia/Dubai', attendees: [{ email: 'omar@acme.example' }], description: 'x' })
    const r = requests.find(x => x.method === 'POST' && x.url.includes('/events'))
    expect(r?.url).toContain('sendUpdates=none')
  })

  it('drafts via raw MIME, searches Gmail metadata and Drive by name only', async () => {
    const w = workspace()
    expect(await w.gmail.createDraft({ to: 'omar@acme.example', subject: 'The deck', body: 'Hi' })).toEqual({ draftId: 'd1' })
    const mails = await w.gmail.search('from:omar@acme.example after:1', 5)
    expect(mails[0]).toMatchObject({ from: 'Omar Said <omar@acme.example>', subject: 'Intro: Karim <> Sara', url: 'https://mail.google.com/mail/u/0/#all/m1' })
    const files = await w.drive.searchByName(['deck', "O'Brien"], 3)
    expect(files[0]).toMatchObject({ name: 'Acme_deck_v3', sharedByLink: true })
    const q = decodeURIComponent(requests.find(r => r.url.startsWith('/drive/v3/files'))?.url ?? '').replace(/\+/g, ' ')
    expect(q).toContain("name contains 'deck' or name contains 'O\\'Brien'")
    expect(q).not.toContain('fullText')
  })

  it('maps invalid_grant / 401 to an expired error', () => {
    expect(mapGoogleError('calendar', { response: { status: 400, data: { error: 'invalid_grant' } } })).toMatchObject({ kind: 'expired' })
    expect(mapGoogleError('gmail', { response: { status: 500 } })).toMatchObject({ kind: 'unavailable', service: 'gmail' })
    expect(mapGoogleError('drive', new GoogleError('drive', 'not_found', 'x')).kind).toBe('not_found')
  })
})

describe('MIME builder', () => {
  it('encodes UTF-8 subjects and strips header injection', () => {
    const raw = Buffer.from(buildMime({ to: 'a@b.co\r\nBcc: evil@x.co', subject: 'Café deck', body: 'line1\nline2' }), 'base64url').toString('utf8')
    expect(raw).toContain('To: a@b.co Bcc: evil@x.co')
    expect(raw).not.toMatch(/\r\nBcc:/)
    expect(raw).toContain('Subject: =?UTF-8?B?')
    expect(raw.endsWith('line1\r\nline2')).toBe(true)
  })
  it('maps Google event JSON', () => {
    expect(toCalEvent({ id: 'x', start: { dateTime: '2026-12-01T10:00:00Z' }, end: { dateTime: '2026-12-01T11:00:00Z' } }).summary).toBe('(no title)')
  })
})
