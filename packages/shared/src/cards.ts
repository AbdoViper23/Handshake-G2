import { z } from 'zod'
import { Direction, IsoDate } from './common.ts'

/** What tapping an option does. See docs/03 S3/S4 and docs/12 D14. */
export const CardOptionKind = z.enum(['book_free', 'book_anyway', 'keep', 'book', 'skip'])
export type CardOptionKind = z.infer<typeof CardOptionKind>

export const CardOption = z.object({
  id: z.string(),
  kind: CardOptionKind,
  /** Exact lens text, e.g. "Free: 4:00 PM". */
  label: z.string(),
  startAt: IsoDate.nullable(),
})
export type CardOption = z.infer<typeof CardOption>

export const ConflictCard = z.object({
  type: z.literal('conflict'),
  cardId: z.string(),
  slotStart: IsoDate,
  /** e.g. "Tue 3:00 PM" in the user's tz. */
  slotLabel: z.string(),
  /** e.g. "Busy: Sara - Acme sync 2:30-3:30". */
  busyLine: z.string(),
  options: z.array(CardOption).min(1),
  /** Index of the highlighted option. Never a double-booking (D14). */
  defaultIndex: z.number().int().nonnegative(),
  /** Auto-dismiss after this many ms (docs/03: 20 s). */
  timeoutMs: z.number().int().positive(),
})
export type ConflictCard = z.infer<typeof ConflictCard>

export const SlotOkCard = z.object({
  type: z.literal('slot_ok'),
  cardId: z.string(),
  slotStart: IsoDate,
  slotLabel: z.string(),
  options: z.array(CardOption).min(1),
  defaultIndex: z.number().int().nonnegative(),
  timeoutMs: z.number().int().positive(),
})
export type SlotOkCard = z.infer<typeof SlotOkCard>

export const StatusCard = z.object({
  type: z.literal('status'),
  cardId: z.string(),
  level: z.enum(['info', 'warn', 'error']),
  text: z.string(),
})
export type StatusCard = z.infer<typeof StatusCard>

export const Card = z.discriminatedUnion('type', [ConflictCard, SlotOkCard, StatusCard])
export type Card = z.infer<typeof Card>

const ReviewBase = z.object({
  id: z.string(),
  confidence: z.number().min(0).max(1),
  quote: z.string().nullable(),
  /** Default checkbox state: confidence >= 0.7 (docs/03 S5). */
  keep: z.boolean(),
  /** true when 0.5 <= confidence < 0.7: shown with "?". */
  uncertain: z.boolean(),
})

export const ReviewMeeting = ReviewBase.extend({
  kind: z.literal('meeting'),
  title: z.string(),
  startAt: IsoDate,
  durationMin: z.number().int().positive(),
  /** e.g. "Tue 4:00 PM". */
  startLabel: z.string(),
  /** Calendar event already created during the session (no invite yet). */
  calendarEventId: z.string().nullable(),
  sendInvite: z.boolean(),
})
export type ReviewMeeting = z.infer<typeof ReviewMeeting>

export const ReviewPromise = ReviewBase.extend({
  kind: z.literal('promise'),
  direction: Direction,
  action: z.string(),
  object: z.string(),
  dueAt: IsoDate.nullable(),
  /** e.g. "Thu" for "by Thu". */
  dueLabel: z.string().nullable(),
})
export type ReviewPromise = z.infer<typeof ReviewPromise>

/** Minimal reschedule note queued by "Book anyway + note to X" (D14). Saving creates a Gmail draft, never sends. */
export const ReviewRescheduleDraft = ReviewBase.extend({
  kind: z.literal('reschedule_draft'),
  toName: z.string(),
  toEmail: z.string().nullable(),
  eventTitle: z.string(),
})
export type ReviewRescheduleDraft = z.infer<typeof ReviewRescheduleDraft>

/**
 * Handshake Receipt (D49): on save, email the counterpart what was agreed, with a link to confirm or fix it.
 * Default on when their email is known. Sent only by the hold-to-save, never on its own.
 */
export const ReviewReceipt = ReviewBase.extend({
  kind: z.literal('receipt'),
  toName: z.string(),
  toEmail: z.string(),
})
export type ReviewReceipt = z.infer<typeof ReviewReceipt>

export const ReviewItem = z.discriminatedUnion('kind', [ReviewMeeting, ReviewPromise, ReviewRescheduleDraft, ReviewReceipt])
export type ReviewItem = z.infer<typeof ReviewItem>
