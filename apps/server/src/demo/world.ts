import { randomUUID } from 'node:crypto'
import {
  type Attendee,
  type CalEvent,
  type CalendarPort,
  type DraftMsg,
  type DriveFile,
  type DrivePort,
  type GmailPort,
  type GoogleWorkspace,
  type MailMeta,
  type NewEvent,
  type ThreadRef,
  GoogleError,
  evidenceUrl,
} from '../google/types.ts'
import { addDays, atDayOffset, nextWeekWeekday, zonedParts } from '../lib/time.ts'
import { DEMO_PEOPLE, DEMO_TZ, DEMO_USER, type DemoPersonKey } from './constants.ts'

const self: Attendee = { email: DEMO_USER.email, name: DEMO_USER.name, self: true, resource: false, responseStatus: 'accepted' }

function attendee(key: DemoPersonKey): Attendee {
  const p = DEMO_PEOPLE[key]
  return { email: p.email, name: p.displayName, self: false, resource: false, responseStatus: 'accepted' }
}

interface StoredMail extends MailMeta {
  box: 'inbox' | 'sent'
  /** RFC 2822 Message-ID, References and In-Reply-To, as Gmail would store them (D46). */
  rfcId: string
  references: string
  inReplyTo: string | null
  /** Full text of what was sent (demo world only, in memory; real Gmail keeps its own copy). */
  body?: string
}

const rfcId = (id: string) => `<${id}@demo.handshake.local>`

/**
 * In-memory Google Workspace for one demo user (DemoGoogleAdapter). Seeded per docs/13 relative to `anchor`.
 * Never touches a real Google account.
 */
export class DemoWorld implements GoogleWorkspace {
  readonly events: CalEvent[] = []
  readonly mail: StoredMail[] = []
  readonly drafts = new Map<string, DraftMsg>()
  readonly files: DriveFile[] = []
  /** Record of invite sends (eventId + emails) so tests can assert "invites only after save". */
  readonly invitesSent: { eventId: string; emails: string[] }[] = []

  readonly calendar: CalendarPort
  readonly gmail: GmailPort
  readonly drive: DrivePort

  constructor(
    anchor: Date,
    private readonly now: () => Date,
  ) {
    this.seed(anchor)
    this.calendar = {
      primaryTimeZone: async () => DEMO_TZ,
      listEvents: async (timeMin, timeMax, maxResults = 250) => this.listEvents(timeMin, timeMax).slice(0, maxResults),
      insertEvent: async ev => this.insertEvent(ev),
      sendInvites: async (eventId, attendees) => this.sendInvites(eventId, attendees),
      deleteEvent: async eventId => {
        const i = this.events.findIndex(e => e.id === eventId)
        if (i >= 0) this.events.splice(i, 1)
      },
    }
    this.gmail = {
      createDraft: async msg => {
        const draftId = `draft-${randomUUID()}`
        this.drafts.set(draftId, { ...msg })
        return { draftId }
      },
      sendDraft: async draftId => this.sendDraft(draftId),
      lastThreadWith: async email => this.lastThreadWith(email),
      deleteDraft: async draftId => {
        this.drafts.delete(draftId)
      },
      search: async (query, max) => this.search(query, max),
    }
    this.drive = {
      searchByName: async (keywords, pageSize) => {
        const ks = keywords.map(k => k.toLowerCase()).filter(Boolean)
        return this.files
          .filter(f => ks.some(k => f.name.toLowerCase().includes(k)))
          .sort((a, b) => b.modifiedTime.getTime() - a.modifiedTime.getTime())
          .slice(0, pageSize)
      },
    }
  }

  private seed(anchor: Date): void {
    const tz = DEMO_TZ
    const min = 60_000
    this.events.push(
      {
        id: 'ev-coffee-omar',
        summary: 'Coffee with Omar',
        start: new Date(anchor.getTime() - 10 * min),
        end: new Date(anchor.getTime() + 50 * min),
        allDay: false,
        transparent: false,
        attendees: [self, attendee('omar')],
      },
      {
        id: 'ev-acme-sync-sara',
        summary: 'Acme sync with Sara',
        start: nextWeekWeekday(anchor, 2, 14, 30, tz),
        end: nextWeekWeekday(anchor, 2, 15, 30, tz),
        allDay: false,
        transparent: false,
        attendees: [self, attendee('sara')],
      },
      {
        id: 'ev-prep-acme',
        summary: 'Prep: Acme sync',
        start: nextWeekWeekday(anchor, 2, 14, 0, tz),
        end: nextWeekWeekday(anchor, 2, 14, 30, tz),
        allDay: false,
        transparent: false,
        attendees: [],
      },
      {
        // Flow C (D37): after POST /v1/demo/advance {days: 2} this meeting starts in 10 minutes.
        id: 'ev-acme-followup-omar',
        summary: 'Acme follow-up with Omar',
        start: new Date(anchor.getTime() + 2 * 86_400_000 + 10 * min),
        end: new Date(anchor.getTime() + 2 * 86_400_000 + 40 * min),
        allDay: false,
        transparent: false,
        attendees: [self, attendee('omar')],
      },
      {
        id: 'ev-investor-lina',
        summary: 'Investor call - Lina',
        start: nextWeekWeekday(anchor, 4, 11, 0, tz),
        end: nextWeekWeekday(anchor, 4, 11, 45, tz),
        allDay: false,
        transparent: false,
        attendees: [self, attendee('lina')],
      },
    )
    const day = 86_400_000
    this.files.push(
      {
        id: 'file-acme-deck-v3',
        name: 'Acme_deck_v3',
        mimeType: 'application/vnd.google-apps.presentation',
        modifiedTime: new Date(anchor.getTime() - day),
        webViewLink: 'https://docs.google.com/presentation/d/demo-acme-deck-v3/view',
        ownedByMe: true,
        sharedByLink: true,
      },
      {
        id: 'file-acme-pricing-2026',
        name: 'Acme_pricing_2026',
        mimeType: 'application/vnd.google-apps.spreadsheet',
        modifiedTime: new Date(anchor.getTime() - 8 * day),
        webViewLink: 'https://docs.google.com/spreadsheets/d/demo-acme-pricing-2026/view',
        ownedByMe: true,
        sharedByLink: false,
      },
      {
        id: 'file-northwind-model-v2',
        name: 'Northwind_model_v2',
        mimeType: 'application/vnd.google-apps.spreadsheet',
        modifiedTime: new Date(anchor.getTime() - 2 * day),
        webViewLink: 'https://docs.google.com/spreadsheets/d/demo-northwind-model-v2/view',
        ownedByMe: true,
        sharedByLink: false,
      },
    )
    // Evidence for the pre-existing kept promise with Omar (kept 7 days ago).
    this.mail.push({
      box: 'sent',
      id: 'msg-pricing-omar',
      threadId: 'thread-acme-pricing',
      rfcId: rfcId('msg-pricing-omar'),
      references: '',
      inReplyTo: null,
      from: DEMO_USER.email,
      to: [DEMO_PEOPLE.omar.email],
      subject: 'Acme pricing',
      snippet: 'Hi Omar, as promised, here is our pricing for 2026.',
      date: new Date(anchor.getTime() - 7 * day),
      attachmentNames: [],
      url: evidenceUrl('msg-pricing-omar'),
    })
    // Omar's note before today's coffee: the latest thread with him, so the deck email goes out as its reply (D46).
    this.mail.push({
      box: 'inbox',
      id: 'msg-coffee-omar',
      threadId: 'thread-omar-coffee',
      rfcId: rfcId('msg-coffee-omar'),
      references: '',
      inReplyTo: null,
      from: `${DEMO_PEOPLE.omar.displayName} <${DEMO_PEOPLE.omar.email}>`,
      to: [DEMO_USER.email],
      subject: 'Coffee this week',
      snippet: 'Hi Karim, still on for coffee? Happy to meet near your office.',
      date: new Date(anchor.getTime() - day),
      attachmentNames: [],
      url: evidenceUrl('msg-coffee-omar'),
    })
  }

  /** Newest message to or from `email` in either box: the thread a reply goes into (D46). */
  private lastThreadWith(email: string): ThreadRef | null {
    const e = email.toLowerCase()
    const m = this.mail
      .filter(x => x.threadId && (x.from.toLowerCase().includes(e) || x.to.some(a => a.toLowerCase().includes(e))))
      .sort((a, b) => b.date.getTime() - a.date.getTime())[0]
    return m?.threadId ? { threadId: m.threadId, messageId: m.rfcId, references: m.references, subject: m.subject } : null
  }

  /** Team standup, every weekday 09:30-09:45 (recurring, expanded like singleEvents=true). */
  private standups(timeMin: Date, timeMax: Date): CalEvent[] {
    const out: CalEvent[] = []
    let cursor = atDayOffset(timeMin, -1, 9, 30, DEMO_TZ)
    while (cursor < timeMax) {
      const wd = zonedParts(cursor, DEMO_TZ).weekday
      if (wd >= 1 && wd <= 5) {
        const start = cursor
        const end = new Date(start.getTime() + 15 * 60_000)
        const p = zonedParts(start, DEMO_TZ)
        out.push({
          id: `ev-standup-${p.year}${String(p.month).padStart(2, '0')}${String(p.day).padStart(2, '0')}`,
          summary: 'Team standup',
          start,
          end,
          allDay: false,
          transparent: false,
          attendees: [],
        })
      }
      cursor = addDays(cursor, 1, DEMO_TZ)
    }
    return out
  }

  listEvents(timeMin: Date, timeMax: Date): CalEvent[] {
    return [...this.events, ...this.standups(timeMin, timeMax)]
      .filter(e => e.start < timeMax && e.end > timeMin)
      .sort((a, b) => a.start.getTime() - b.start.getTime())
  }

  private insertEvent(ev: NewEvent): CalEvent {
    const created: CalEvent = {
      id: `ev-${randomUUID()}`,
      summary: ev.summary,
      start: ev.start,
      end: ev.end,
      allDay: false,
      transparent: false,
      attendees: [
        self,
        ...ev.attendees.map(a => ({
          email: a.email,
          name: a.name ?? null,
          self: false,
          resource: false,
          responseStatus: 'needsAction' as const,
        })),
      ],
    }
    this.events.push(created)
    return created
  }

  private sendInvites(eventId: string, attendees: { email: string }[]): void {
    if (!this.events.some(e => e.id === eventId)) throw new GoogleError('calendar', 'not_found', 'event not found')
    this.invitesSent.push({ eventId, emails: attendees.map(a => a.email) })
  }

  private sendDraft(draftId: string): { messageId: string } {
    const d = this.drafts.get(draftId)
    if (!d) throw new GoogleError('gmail', 'not_found', 'draft not found')
    this.drafts.delete(draftId)
    const id = `msg-${randomUUID()}`
    this.mail.push({
      box: 'sent',
      id,
      threadId: d.reply?.threadId ?? `thread-${id}`,
      rfcId: rfcId(id),
      references: d.reply?.references ?? '',
      inReplyTo: d.reply?.inReplyTo ?? null,
      body: d.body,
      from: DEMO_USER.email,
      to: [d.to],
      subject: d.subject,
      snippet: d.body.slice(0, 160),
      date: this.now(),
      attachmentNames: [],
      url: evidenceUrl(id),
    })
    return { messageId: id }
  }

  /** POST /v1/demo/inject-email. */
  injectInbox(m: { from: string; subject: string; snippet: string }): MailMeta {
    const id = `msg-${randomUUID()}`
    const mail: StoredMail = {
      box: 'inbox',
      id,
      threadId: `thread-${id}`,
      rfcId: rfcId(id),
      references: '',
      inReplyTo: null,
      from: m.from,
      to: [DEMO_USER.email],
      subject: m.subject,
      snippet: m.snippet,
      date: this.now(),
      attachmentNames: [],
      url: evidenceUrl(id),
    }
    this.mail.push(mail)
    return mail
  }

  /** The newest link containing `marker` in a sent email (the receipt link for the /preview demo, D49). */
  lastLink(marker: string): string | null {
    const sent = this.mail.filter(m => m.box === 'sent' && m.body?.includes(marker)).sort((a, b) => b.date.getTime() - a.date.getTime())
    const m = sent[0]?.body?.match(/https?:\/\/\S+/g)?.find(u => u.includes(marker))
    return m ?? null
  }

  sentMail(): MailMeta[] {
    return this.mail.filter(m => m.box === 'sent')
  }

  private search(query: string, max: number): MailMeta[] {
    const tokens = query.match(/(\w+:"[^"]*"|\w+:\S+|"[^"]*"|\S+)/g) ?? []
    let box: 'inbox' | 'sent' | null = null
    const from: string[] = []
    const to: string[] = []
    let after: number | null = null
    for (const t of tokens) {
      const [k, ...rest] = t.split(':')
      const v = rest.join(':').replace(/^"|"$/g, '').toLowerCase()
      if (k === 'in') box = v === 'sent' ? 'sent' : 'inbox'
      else if (k === 'from') from.push(v)
      else if (k === 'to') to.push(v)
      else if (k === 'after') after = Number(v) * 1000
    }
    return this.mail
      .filter(m => (box ? m.box === box : true))
      .filter(m => from.length === 0 || from.some(f => m.from.toLowerCase().includes(f)))
      .filter(m => to.length === 0 || to.some(x => m.to.some(addr => addr.toLowerCase().includes(x))))
      .filter(m => after === null || m.date.getTime() > after)
      .sort((a, b) => b.date.getTime() - a.date.getTime())
      .slice(0, max)
      .map(({ box: _box, ...meta }) => meta)
  }
}
