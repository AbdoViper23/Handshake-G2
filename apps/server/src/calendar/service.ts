import type { User, PersonRow } from '../db/schema.ts'
import type { Db } from '../db/client.ts'
import type { CalEvent, GoogleWorkspace } from '../google/types.ts'
import { upsertPerson } from '../people/service.ts'
import { isBlocking } from './rules.ts'

const MIN = 60_000

/** The event in progress now (docs/06: timeMin now-15min, timeMax now+15min). */
export async function eventNow(g: GoogleWorkspace, now: Date): Promise<CalEvent | null> {
  const events = await g.calendar.listEvents(new Date(now.getTime() - 15 * MIN), new Date(now.getTime() + 15 * MIN), 10)
  return events.find(e => !e.allDay && e.start <= now && e.end > now && isBlocking(e)) ?? null
}

/** Counterpart from the meeting happening now: first attendee that is not the user and not a room. */
export async function counterpartFromCalendar(db: Db, user: User, g: GoogleWorkspace, now: Date): Promise<{ person: PersonRow; event: CalEvent } | null> {
  const ev = await eventNow(g, now)
  const a = ev?.attendees.find(x => !x.self && !x.resource)
  if (!ev || !a) return null
  const person = await upsertPerson(db, user.id, { email: a.email, name: a.name, source: 'calendar' }, now)
  return { person, event: ev }
}
