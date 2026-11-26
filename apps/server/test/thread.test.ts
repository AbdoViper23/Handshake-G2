import { describe, expect, it } from 'vitest'
import { DemoWorld } from '../src/demo/world.ts'
import { replySubject, replyTo, threaded, validMessageId } from '../src/google/thread.ts'
import { buildMime } from '../src/google/real.ts'
import type { GmailPort, ThreadRef } from '../src/google/types.ts'

// D46: every email we draft goes as a reply in the latest thread with that person, else as a new email.

const ref: ThreadRef = { threadId: 't9', messageId: '<b@x.example>', references: '<a@x.example>', subject: 'Coffee this week' }
const port = (lookup: () => Promise<ThreadRef | null>): GmailPort => ({
  createDraft: async () => ({ draftId: 'd' }),
  sendDraft: async () => ({ messageId: 'm' }),
  deleteDraft: async () => {},
  search: async () => [],
  lastThreadWith: lookup,
})

describe('reply headers', () => {
  it('Re: subject without stacking prefixes', () => {
    expect(replySubject('Coffee this week')).toBe('Re: Coffee this week')
    expect(replySubject('Re: Coffee this week')).toBe('Re: Coffee this week')
    expect(replySubject('RE:Coffee')).toBe('Re: Coffee')
    expect(replySubject('a\r\nBcc: x@y.z')).toBe('Re: a Bcc: x@y.z')
  })
  it('In-Reply-To is the last Message-ID; References chains the old References plus it, once', () => {
    expect(replyTo(ref)).toEqual({ threadId: 't9', inReplyTo: '<b@x.example>', references: '<a@x.example> <b@x.example>' })
    expect(replyTo({ ...ref, references: '' }).references).toBe('<b@x.example>')
    expect(replyTo({ ...ref, references: '<a@x.example>  <b@x.example>' }).references).toBe('<a@x.example> <b@x.example>')
  })
  it('only well-formed Message-IDs are used', () => {
    expect(validMessageId('<b@x.example>')).toBe(true)
    expect(validMessageId('b@x.example')).toBe(false)
    expect(validMessageId('')).toBe(false)
    expect(validMessageId('<a b@x>')).toBe(false)
  })
  it('MIME carries In-Reply-To and References, with header injection stripped', () => {
    const raw = Buffer.from(
      buildMime({ to: 'o@x.example', subject: 'Re: Coffee', body: 'Hi', reply: { threadId: 't', inReplyTo: '<b@x>\r\nBcc: e@x', references: '<a@x> <b@x>' } }),
      'base64url',
    ).toString('utf8')
    expect(raw).toContain('\r\nIn-Reply-To: <b@x> Bcc: e@x\r\n')
    expect(raw).toContain('\r\nReferences: <a@x> <b@x>\r\n')
    expect(raw).not.toMatch(/\r\nBcc:/)
  })
})

describe('threaded()', () => {
  const msg = { to: 'omar@acme.example', subject: 'The deck, as promised', body: 'Hi Omar' }
  it('replies in the latest thread when one exists', async () => {
    expect(await threaded(port(async () => ref), msg)).toEqual({
      ...msg,
      subject: 'Re: Coffee this week',
      reply: { threadId: 't9', inReplyTo: '<b@x.example>', references: '<a@x.example> <b@x.example>' },
    })
  })
  it('falls back to a new email: no thread, unusable Message-ID, or a failed lookup', async () => {
    expect(await threaded(port(async () => null), msg)).toEqual(msg)
    expect(await threaded(port(async () => ({ ...ref, messageId: '' })), msg)).toEqual(msg)
    expect(await threaded(port(async () => Promise.reject(new Error('gmail down'))), msg)).toEqual(msg)
  })
})

describe('demo adapter threads', () => {
  const anchor = new Date('2026-11-25T11:52:00Z')
  it('Omar: the deck goes as a reply to his "Coffee this week"; the next email continues the chain', async () => {
    const w = new DemoWorld(anchor, () => anchor)
    const first = await threaded(w.gmail, { to: 'omar@acme.example', subject: 'The deck, as promised', body: 'Hi Omar' })
    expect(first.subject).toBe('Re: Coffee this week')
    expect(first.reply).toEqual({
      threadId: 'thread-omar-coffee',
      inReplyTo: '<msg-coffee-omar@demo.handshake.local>',
      references: '<msg-coffee-omar@demo.handshake.local>',
    })
    const { draftId } = await w.gmail.createDraft(first)
    const { messageId } = await w.gmail.sendDraft(draftId)
    const sent = w.mail.find(m => m.id === messageId)!
    expect(sent).toMatchObject({ threadId: 'thread-omar-coffee', subject: 'Re: Coffee this week', inReplyTo: '<msg-coffee-omar@demo.handshake.local>' })
    const next = await w.gmail.lastThreadWith('omar@acme.example')
    expect(next).toEqual({ threadId: 'thread-omar-coffee', messageId: sent.rfcId, references: '<msg-coffee-omar@demo.handshake.local>', subject: 'Re: Coffee this week' })
    expect(replyTo(next!).references).toBe(`<msg-coffee-omar@demo.handshake.local> ${sent.rfcId}`)
  })
  it('Lina: no thread, so a new email with its own subject and a new thread', async () => {
    const w = new DemoWorld(anchor, () => anchor)
    const msg = await threaded(w.gmail, { to: 'lina@northwind.example', subject: 'Updated model', body: 'Hi Lina' })
    expect(msg).toEqual({ to: 'lina@northwind.example', subject: 'Updated model', body: 'Hi Lina' })
    const { messageId } = await w.gmail.sendDraft((await w.gmail.createDraft(msg)).draftId)
    const sent = w.mail.find(m => m.id === messageId)!
    expect(sent.inReplyTo).toBeNull()
    expect(sent.threadId).toBe(`thread-${messageId}`)
  })
})
