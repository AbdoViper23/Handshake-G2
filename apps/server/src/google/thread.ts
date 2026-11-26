import type { DraftMsg, GmailPort, ReplyTo, ThreadRef } from './types.ts'

// Thread replies (D46): every email we draft goes into the latest Gmail thread with that person when one exists.

/** "Re: <subject>", without stacking prefixes ("Re: Re: x" never happens). */
export function replySubject(subject: string): string {
  const s = subject.replace(/[\r\n]+/g, ' ').trim()
  return `Re: ${s.replace(/^re:\s*/i, '')}`.trim()
}

/** RFC 5322 3.6.4: In-Reply-To is the parent's Message-ID; References is the parent's References plus its Message-ID. */
export function replyTo(t: ThreadRef): ReplyTo {
  const refs = t.references.split(/\s+/).filter(Boolean)
  if (!refs.includes(t.messageId)) refs.push(t.messageId)
  return { threadId: t.threadId, inReplyTo: t.messageId, references: refs.join(' ') }
}

/** A Message-ID is usable only in its "<id@host>" form, without whitespace. */
export function validMessageId(id: string): boolean {
  return /^<[^<>\s]+@[^<>\s]+>$/.test(id.trim())
}

/**
 * Turns a new message into a reply in the latest thread with `msg.to` when there is one: same To and body,
 * subject "Re: <thread subject>", threadId plus In-Reply-To / References. Falls back to a new email when there is
 * no thread, the last message has no usable Message-ID, or the lookup fails (a lookup failure never blocks a draft).
 */
export async function threaded(gmail: GmailPort, msg: DraftMsg): Promise<DraftMsg> {
  let t: ThreadRef | null
  try {
    t = await gmail.lastThreadWith(msg.to)
  } catch {
    t = null
  }
  if (!t || !t.threadId || !validMessageId(t.messageId)) return msg
  return { ...msg, subject: replySubject(t.subject).slice(0, 120), reply: replyTo({ ...t, messageId: t.messageId.trim() }) }
}
