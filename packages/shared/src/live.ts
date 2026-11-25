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
