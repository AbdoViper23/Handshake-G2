// Ports for Google Workspace. The real googleapis adapter and the DemoGoogleAdapter implement the same interfaces.

export interface Attendee {
  email: string
  name: string | null
  self: boolean
  resource: boolean
  responseStatus: 'accepted' | 'declined' | 'tentative' | 'needsAction' | null
}

export interface CalEvent {
  id: string
  summary: string
  start: Date
  end: Date
  allDay: boolean
  /** transparency: 'transparent' (shows as free). */
  transparent: boolean
  attendees: Attendee[]
}

export interface NewEvent {
  summary: string
  start: Date
  end: Date
  timeZone: string
  attendees: { email: string; name?: string }[]
  description: string
  handshakeSessionId?: string
}

export interface CalendarPort {
  primaryTimeZone(): Promise<string>
  /** Events overlapping [timeMin, timeMax), single events expanded, ordered by start. */
  listEvents(timeMin: Date, timeMax: Date, maxResults?: number): Promise<CalEvent[]>
  /** Always sendUpdates: 'none' (Hard rule 3). */
  insertEvent(ev: NewEvent): Promise<CalEvent>
  /** Patch attendees with sendUpdates: 'all'. Only called on Review save. */
  sendInvites(eventId: string, attendees: { email: string; name?: string }[]): Promise<void>
  /** Delete an event we created (sendUpdates: 'none'), e.g. a live booking the user dropped on Review. */
  deleteEvent(eventId: string): Promise<void>
}

export interface MailMeta {
  id: string
  threadId: string | null
  from: string
  to: string[]
  subject: string
  snippet: string
  date: Date
  attachmentNames: string[]
  /** Gmail web link for evidence. */
  url: string
}

export interface GmailPort {
  createDraft(msg: { to: string; subject: string; body: string }): Promise<{ draftId: string }>
  sendDraft(draftId: string): Promise<{ messageId: string }>
  deleteDraft(draftId: string): Promise<void>
  /** Gmail search syntax subset: in:sent, to:, from:, after:<epoch seconds>, quoted names. Newest first. */
  search(query: string, max: number): Promise<MailMeta[]>
}

export interface DriveFile {
  id: string
  name: string
  mimeType: string
  modifiedTime: Date
  webViewLink: string
  ownedByMe: boolean
  /** Shared by link (anyone with the link). null when unknown. */
  sharedByLink: boolean | null
}

export interface DrivePort {
  /** Name-only search (D18): trashed = false and (name contains k1 or name contains k2 ...), newest first. */
  searchByName(keywords: string[], pageSize: number): Promise<DriveFile[]>
}

export interface GoogleWorkspace {
  calendar: CalendarPort
  gmail: GmailPort
  drive: DrivePort
}

/** Typed failure from a Google call. `expired` maps to the relink lens message. */
export class GoogleError extends Error {
  constructor(
    readonly service: 'calendar' | 'gmail' | 'drive' | 'auth',
    readonly kind: 'expired' | 'unavailable' | 'not_found',
    message: string,
  ) {
    super(message)
  }
}

export const evidenceUrl = (messageId: string): string => `https://mail.google.com/mail/u/0/#all/${messageId}`

export function escapeDriveQuery(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

/** Builds the Drive name-only query (D18). */
export function driveNameQuery(keywords: string[]): string {
  const terms = keywords
    .map(k => k.trim())
    .filter(k => k.length > 0)
    .map(k => `name contains '${escapeDriveQuery(k)}'`)
  return terms.length > 0 ? `trashed = false and (${terms.join(' or ')})` : 'trashed = false'
}
