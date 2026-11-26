import { z } from 'zod'
import { Person } from './common.ts'
import { Card, ReviewItem } from './cards.ts'

// Glasses -> server JSON frames on /v1/live. Binary frames are raw PCM s16le 16 kHz mono.
export const LiveClientMsg = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), token: z.string(), sessionId: z.string() }),
  z.object({ type: z.literal('action'), cardId: z.string(), optionId: z.string() }),
  z.object({ type: z.literal('dismiss'), cardId: z.string() }),
  z.object({ type: z.literal('end') }),
  /** Picked from the "Who?" list when the calendar gave no counterpart (docs/03 S2). */
  z.object({ type: z.literal('counterpart'), personId: z.string() }),
  /** Tap on the zero-touch toast: undo the booking the conversation made (D48). */
  z.object({ type: z.literal('undo_auto'), cardId: z.string() }),
  /** Device settings, sent after every connect and on change (D48: zero-touch on/off from the menu). */
  z.object({ type: z.literal('settings'), zeroTouch: z.boolean() }),
])
export type LiveClientMsg = z.infer<typeof LiveClientMsg>

// Server -> glasses: JSON only.
export const LiveServerMsg = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready'), sessionId: z.string(), counterpart: Person.nullable() }),
  z.object({ type: z.literal('transcript'), text: z.string(), final: z.boolean() }),
  z.object({
    type: z.literal('counts'),
    meetings: z.number().int(),
    promises: z.number().int(),
    /** Short label of the item just caught, e.g. "deck by Thu" (the lens shows "Caught: deck by Thu"). */
    last: z.string().max(80).optional(),
  }),
  /** A time was heard and the calendar is being checked (text), or the check finished without a card (null). */
  z.object({ type: z.literal('checking'), text: z.string().max(80).nullable() }),
  z.object({ type: z.literal('card'), card: Card }),
  z.object({ type: z.literal('card_result'), cardId: z.string(), ok: z.boolean(), text: z.string() }),
  /**
   * D48: the conversation settled the open card (mutual agreement), so the free slot was booked with no gesture
   * (sendUpdates none, invites only on Review save). `heard` is the agreed time ("4:00 PM"); a tap within
   * `undoMs` sends undo_auto.
   */
  z.object({
    type: z.literal('auto_resolved'),
    cardId: z.string(),
    heard: z.string().max(40),
    text: z.string(),
    undoMs: z.number().int().positive(),
  }),
  /** Answer to undo_auto: ok means the event is gone and nothing else changed; the card is sent again. */
  z.object({ type: z.literal('auto_undone'), cardId: z.string(), ok: z.boolean(), text: z.string() }),
  z.object({
    type: z.literal('review'),
    sessionId: z.string(),
    counterpart: Person.nullable(),
    items: z.array(ReviewItem),
  }),
  z.object({ type: z.literal('status'), level: z.enum(['info', 'warn', 'error']), text: z.string() }),
  z.object({ type: z.literal('error'), code: z.string(), text: z.string() }),
])
export type LiveServerMsg = z.infer<typeof LiveServerMsg>

export const PCM_SAMPLE_RATE = 16000
/** ~100 ms of s16le mono audio per SDK audio event. */
export const PCM_CHUNK_BYTES = 3200
