import { google } from 'googleapis'
import type { OAuth2Client } from 'google-auth-library'
import { atDayOffset, nextWeekWeekday, toIsoWithOffset } from '../lib/time.ts'

// pnpm seed:google (D51): the docs/13 calendar in a REAL Google account, relative to now in Asia/Dubai, for live
// recording. Idempotent: every event carries extendedProperties.private.handshakeSeed=<key> and is updated, never
// duplicated. Events never notify anyone (sendUpdates 'none'). Drive is read-only for us, so files are only checked.

export const SEED_TZ = 'Asia/Dubai'
export const SEED_TAG = 'handshakeSeed'

export interface SeedPerson {
  email: string
  name: string
}

export interface SeedEvent {
  key: string
  summary: string
  start: Date
  end: Date
  attendees: SeedPerson[]
  recurrence?: string[]
}

const MIN = 60_000
const DAY = 86_400_000

/** docs/13 "Calendar", relative to `now`. */
export function seedPlan(now: Date, omar: SeedPerson, sara: SeedPerson, tz = SEED_TZ): SeedEvent[] {
  return [
    { key: 'coffee-omar', summary: 'Coffee with Omar', start: new Date(now.getTime() - 10 * MIN), end: new Date(now.getTime() + 50 * MIN), attendees: [omar] },
    { key: 'acme-sync-sara', summary: 'Acme sync with Sara', start: nextWeekWeekday(now, 2, 14, 30, tz), end: nextWeekWeekday(now, 2, 15, 30, tz), attendees: [sara] },
    { key: 'prep-acme', summary: 'Prep: Acme sync', start: nextWeekWeekday(now, 2, 14, 0, tz), end: nextWeekWeekday(now, 2, 14, 30, tz), attendees: [] },
    { key: 'acme-followup-omar', summary: 'Acme follow-up with Omar', start: new Date(now.getTime() + 2 * DAY + 10 * MIN), end: new Date(now.getTime() + 2 * DAY + 40 * MIN), attendees: [omar] },
    {
      key: 'team-standup',
      summary: 'Team standup',
      start: atDayOffset(now, 0, 9, 30, tz),
      end: atDayOffset(now, 0, 9, 45, tz),
      attendees: [],
      recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'],
    },
    // Lina has no address in the seed config: the event exists for the calendar's shape only.
    { key: 'investor-lina', summary: 'Investor call - Lina', start: nextWeekWeekday(now, 4, 11, 0, tz), end: nextWeekWeekday(now, 4, 11, 45, tz), attendees: [] },
  ]
}

export interface SeedResult {
  key: string
  summary: string
  action: 'created' | 'updated'
  start: string
  removedDuplicates: number
}

/** Creates or refreshes each event (matched by its seed tag). `rootUrl` lets tests use a fixture server. */
export async function seedCalendar(auth: OAuth2Client, plan: SeedEvent[], opts: { rootUrl?: string; tz?: string } = {}): Promise<SeedResult[]> {
  const tz = opts.tz ?? SEED_TZ
  const cal = google.calendar({ version: 'v3', auth, ...(opts.rootUrl ? { rootUrl: opts.rootUrl } : {}) })
  const out: SeedResult[] = []
  for (const e of plan) {
    const body = {
      summary: e.summary,
      description: 'Handshake demo seed (docs/13). Refreshed by pnpm seed:google; safe to delete.',
      start: { dateTime: toIsoWithOffset(e.start, tz), timeZone: tz },
      end: { dateTime: toIsoWithOffset(e.end, tz), timeZone: tz },
      attendees: e.attendees.map(a => ({ email: a.email, displayName: a.name })),
      ...(e.recurrence ? { recurrence: e.recurrence } : {}),
      extendedProperties: { private: { [SEED_TAG]: e.key } },
    }
    const found = await cal.events.list({ calendarId: 'primary', privateExtendedProperty: [`${SEED_TAG}=${e.key}`], showDeleted: false, maxResults: 10 })
    const items = (found.data.items ?? []).filter(i => i.id)
    let removed = 0
    if (items[0]?.id) {
      await cal.events.update({ calendarId: 'primary', eventId: items[0].id, sendUpdates: 'none', requestBody: body })
      for (const dup of items.slice(1)) {
        await cal.events.delete({ calendarId: 'primary', eventId: dup.id!, sendUpdates: 'none' })
        removed++
      }
      out.push({ key: e.key, summary: e.summary, action: 'updated', start: body.start.dateTime, removedDuplicates: removed })
    } else {
      await cal.events.insert({ calendarId: 'primary', sendUpdates: 'none', requestBody: body })
      out.push({ key: e.key, summary: e.summary, action: 'created', start: body.start.dateTime, removedDuplicates: 0 })
    }
  }
  return out
}

export interface DriveNeed {
  name: string
  kind: 'Slides' | 'Sheets'
  sharing: 'anyone with the link can view' | 'private'
  found: boolean
  shared: boolean | null
}

/** docs/13 "Drive files": what must exist, and whether it does (name-only, read-only scope). */
export async function driveChecklist(auth: OAuth2Client, opts: { rootUrl?: string } = {}): Promise<DriveNeed[]> {
  const drive = google.drive({ version: 'v3', auth, ...(opts.rootUrl ? { rootUrl: opts.rootUrl } : {}) })
  const needs: Omit<DriveNeed, 'found' | 'shared'>[] = [
    { name: 'Acme_deck_v3', kind: 'Slides', sharing: 'anyone with the link can view' },
    { name: 'Acme_pricing_2026', kind: 'Sheets', sharing: 'private' },
    { name: 'Northwind_model_v2', kind: 'Sheets', sharing: 'private' },
  ]
  const out: DriveNeed[] = []
  for (const n of needs) {
    const r = await drive.files.list({ q: `name = '${n.name}' and trashed = false`, fields: 'files(id,shared)', pageSize: 1 })
    const f = r.data.files?.[0]
    out.push({ ...n, found: Boolean(f), shared: f ? Boolean(f.shared) : null })
  }
  return out
}
