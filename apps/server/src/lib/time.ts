// Time-zone helpers built on Intl (no external tz library). All "wall" values are in the given IANA zone.

export interface ZonedParts {
  year: number
  month: number // 1-12
  day: number
  hour: number
  minute: number
  second: number
  weekday: number // 0 = Sunday
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>()

function partsFormatter(tz: string): Intl.DateTimeFormat {
  let f = partsFormatters.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    })
    partsFormatters.set(tz, f)
  }
  return f
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function zonedParts(date: Date, tz: string): ZonedParts {
  const map: Record<string, string> = {}
  for (const p of partsFormatter(tz).formatToParts(date)) map[p.type] = p.value
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
    second: Number(map.second),
    weekday: WEEKDAYS.indexOf(map.weekday ?? 'Sun'),
  }
}

/** Offset of `tz` from UTC at `date`, in minutes (Asia/Dubai = +240). */
export function tzOffsetMinutes(date: Date, tz: string): number {
  const p = zonedParts(date, tz)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  const whole = Math.floor(date.getTime() / 1000) * 1000
  return Math.round((asUtc - whole) / 60000)
}

/** The instant whose wall time in `tz` is y-m-d h:min. Day overflow (day 32) is normalized. */
export function zonedTime(year: number, month: number, day: number, hour: number, minute: number, tz: string): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute)
  const off1 = tzOffsetMinutes(new Date(guess), tz)
  let t = guess - off1 * 60000
  const off2 = tzOffsetMinutes(new Date(t), tz)
  if (off2 !== off1) t = guess - off2 * 60000
  return new Date(t)
}

export function startOfDay(date: Date, tz: string): Date {
  const p = zonedParts(date, tz)
  return zonedTime(p.year, p.month, p.day, 0, 0, tz)
}

/** Same wall-clock time `n` calendar days later in `tz`. */
export function addDays(date: Date, n: number, tz: string): Date {
  const p = zonedParts(date, tz)
  return zonedTime(p.year, p.month, p.day + n, p.hour, p.minute, tz)
}

/** Wall time h:min on the calendar day `n` days after `date`'s day. */
export function atDayOffset(date: Date, n: number, hour: number, minute: number, tz: string): Date {
  const p = zonedParts(date, tz)
  return zonedTime(p.year, p.month, p.day + n, hour, minute, tz)
}

/** Calendar-day difference b - a in `tz`. */
export function dayDiff(a: Date, b: Date, tz: string): number {
  const pa = zonedParts(a, tz)
  const pb = zonedParts(b, tz)
  return Math.round((Date.UTC(pb.year, pb.month - 1, pb.day) - Date.UTC(pa.year, pa.month - 1, pa.day)) / 86400000)
}

/** Weekday `wd` (0=Sun) in the next calendar week (weeks start Monday), at h:min. docs/13 "next Tuesday". */
export function nextWeekWeekday(now: Date, wd: number, hour: number, minute: number, tz: string): Date {
  const p = zonedParts(now, tz)
  const mondayIndex = (p.weekday + 6) % 7 // days since this week's Monday
  const daysToNextMonday = 7 - mondayIndex
  const targetIndex = (wd + 6) % 7
  return atDayOffset(now, daysToNextMonday + targetIndex, hour, minute, tz)
}

/** "4:00 PM" */
export function formatTime(date: Date, tz: string): string {
  const p = zonedParts(date, tz)
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12
  return `${h12}:${String(p.minute).padStart(2, '0')} ${p.hour < 12 ? 'AM' : 'PM'}`
}

/** "2:30" (12-hour, no suffix) for compact ranges like "2:30-3:30". */
export function formatShortTime(date: Date, tz: string): string {
  const p = zonedParts(date, tz)
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12
  return `${h12}:${String(p.minute).padStart(2, '0')}`
}

export function formatWeekday(date: Date, tz: string): string {
  return WEEKDAYS[zonedParts(date, tz).weekday] ?? ''
}

/** "Tue 3:00 PM" */
export function formatDayTime(date: Date, tz: string): string {
  return `${formatWeekday(date, tz)} ${formatTime(date, tz)}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Nov 25" */
export function formatMonthDay(date: Date, tz: string): string {
  const p = zonedParts(date, tz)
  return `${MONTHS[p.month - 1]} ${p.day}`
}

/** "2026-12-01T15:00:00+04:00" */
export function toIsoWithOffset(date: Date, tz: string): string {
  const p = zonedParts(date, tz)
  const off = tzOffsetMinutes(date, tz)
  const sign = off >= 0 ? '+' : '-'
  const abs = Math.abs(off)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}

/** Lens lateness label (docs/03): "1d late", "due today", "due Thu", "due Dec 5". */
export function dueLabel(dueAt: Date | null, now: Date, tz: string): { label: string | null; late: boolean } {
  if (!dueAt) return { label: null, late: false }
  const d = dayDiff(now, dueAt, tz)
  if (d < 0) return { label: `${-d}d late`, late: true }
  if (d === 0) return { label: 'due today', late: false }
  if (d <= 6) return { label: `due ${formatWeekday(dueAt, tz)}`, late: false }
  return { label: `due ${formatMonthDay(dueAt, tz)}`, late: false }
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/**
 * Parses a model-provided ISO time. With an offset or Z it is exact; without one it is read as wall time in `tz`
 * (never in the server's zone, P4 review). Returns null when it is not an ISO date-time.
 */
export function parseIsoInTz(s: string | null | undefined, tz: string): Date | null {
  if (!s) return null
  const t = s.trim()
  if (/(Z|[+-]\d\d:?\d\d)$/i.test(t)) {
    const d = new Date(t)
    return Number.isNaN(d.getTime()) ? null : d
  }
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?$/)
  if (!m) return null
  return zonedTime(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4] ?? 18), Number(m[5] ?? 0), tz)
}
