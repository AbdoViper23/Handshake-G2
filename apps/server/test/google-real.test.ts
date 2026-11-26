import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildMime, mapGoogleError, oauthClient, realWorkspace, toCalEvent } from '../src/google/real.ts'
import { GoogleError } from '../src/google/types.ts'
import { threaded } from '../src/google/thread.ts'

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
      if (url.startsWith('/gmail/v1/users/me/messages?') && decodeURIComponent(url).includes('nobody@')) return json(200, { resultSizeEstimate: 0 })
      if (url.startsWith('/gmail/v1/users/me/messages?')) return json(200, { messages: [{ id: 'm1' }] })
      if (url.startsWith('/gmail/v1/users/me/messages/m1')) {
        return json(200, { id: 'm1', threadId: 't1', snippet: 'Karim, meet Sara', internalDate: '1795569000000',
          payload: { headers: [{ name: 'From', value: 'Omar Said <omar@acme.example>' }, { name: 'Subject', value: 'Intro: Karim <> Sara' }, { name: 'To', value: 'me@x.test' },
            { name: 'Message-ID', value: '<m1@mail.example>' }, { name: 'References', value: '<m0@mail.example>' }] } })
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

describe('thread replies, real adapter (D46)', () => {
  it('finds the latest thread with a person, excluding drafts, with its Message-ID and References', async () => {
    const before = requests.length
    expect(await workspace().gmail.lastThreadWith('omar@acme.example')).toEqual({
      threadId: 't1',
      messageId: '<m1@mail.example>',
      references: '<m0@mail.example>',
      subject: 'Intro: Karim <> Sara',
    })
    const list = decodeURIComponent(requests.slice(before).find(r => r.url.startsWith('/gmail/v1/users/me/messages?'))?.url ?? '').replace(/\+/g, ' ')
    expect(list).toContain('(from:omar@acme.example OR to:omar@acme.example) -in:drafts')
    expect(list).toContain('maxResults=1')
    expect(await workspace().gmail.lastThreadWith('nobody@x.test')).toBeNull()
  })
  it('creates the reply draft with threadId, In-Reply-To, References and the Re: subject', async () => {
    const w = workspace()
    const msg = await threaded(w.gmail, { to: 'omar@acme.example', subject: 'The deck, as promised', body: 'Hi Omar' })
    const before = requests.length
    await w.gmail.createDraft(msg)
    const req = requests.slice(before).find(r => r.url.startsWith('/gmail/v1/users/me/drafts'))!
    const body = JSON.parse(req.body) as { message: { raw: string; threadId?: string } }
    expect(body.message.threadId).toBe('t1')
    const raw = Buffer.from(body.message.raw, 'base64url').toString('utf8')
    expect(raw).toContain('\r\nSubject: Re: Intro: Karim <> Sara\r\n')
    expect(raw).toContain('\r\nIn-Reply-To: <m1@mail.example>\r\n')
    expect(raw).toContain('\r\nReferences: <m0@mail.example> <m1@mail.example>\r\n')
  })
  it('a new email (no thread) has no threadId and no reply headers', async () => {
    const w = workspace()
    const msg = await threaded(w.gmail, { to: 'nobody@x.test', subject: 'Hello', body: 'Hi' })
    expect(msg).toEqual({ to: 'nobody@x.test', subject: 'Hello', body: 'Hi' })
    const before = requests.length
    await w.gmail.createDraft(msg)
    const body = JSON.parse(requests.slice(before).find(r => r.url.startsWith('/gmail/v1/users/me/drafts'))!.body) as { message: { raw: string; threadId?: string } }
    expect(body.message).not.toHaveProperty('threadId')
    const raw = Buffer.from(body.message.raw, 'base64url').toString('utf8')
    expect(raw).not.toMatch(/In-Reply-To|References/)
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
