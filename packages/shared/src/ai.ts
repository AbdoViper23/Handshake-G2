import { z } from 'zod'
import { Direction } from './common.ts'

// Output schemas for Claude (docs/07). Sent as structured outputs (output_config.format) and validated with zod.
// Every field is required (nullable where "unknown" is valid) so the schema works as a strict JSON schema.

export const ReportScheduling = z.object({
  has_meeting_intent: z.boolean(),
  status: z.enum(['proposed', 'agreed', 'rejected', 'none']),
  start_iso: z
    .string()
    .nullable()
    .describe('ISO 8601 with offset, resolved against NOW; null if no specific time'),
  duration_min: z.number().int().min(5).max(480).describe('meeting length in minutes, 30 when not said'),
  title: z.string().max(80).describe("max 40 chars, e.g. 'Follow-up with Omar'"),
  with_counterpart: z.boolean(),
  confidence: z.number().min(0).max(1).describe('0 to 1'),
  quote: z.string().describe('shortest exact span from the transcript, max 120 chars'),
})
export type ReportScheduling = z.infer<typeof ReportScheduling>

/**
 * Live scheduling while a card may be showing (D48, zero-touch agreement). Same fields plus whether the latest lines
 * settle the open card: which offered option was agreed, and how. Only "mutual" with confidence >= 0.8 auto-resolves.
 */
export const ReportSchedulingLive = ReportScheduling.extend({
  resolves_card_option_id: z
    .string()
    .nullable()
    .describe('id of the OPEN CARD option both people agreed on; null when none or no card is open'),
  agreement_type: z
    .enum(['mutual', 'one_sided', 'none'])
    .describe(
      'mutual: one speaker proposes and the OTHER speaker accepts, or a joint "let\'s do X" the other confirms; one_sided: only one speaker; none: no agreement, hesitation or sarcasm',
    ),
})
export type ReportSchedulingLive = z.infer<typeof ReportSchedulingLive>

export const ReportSchedulingList = z.object({ meetings: z.array(ReportScheduling).max(3) })
export type ReportSchedulingList = z.infer<typeof ReportSchedulingList>

export const CommitmentItem = z.object({
  direction: Direction,
  action: z.string().describe("verb phrase, max 30 chars, e.g. 'send'"),
  object: z.string().describe("noun phrase, max 30 chars, e.g. 'pitch deck'"),
  due_text: z.string().nullable(),
  due_iso: z
    .string()
    .nullable()
    .describe('ISO 8601 with offset; 18:00 local on the day when only a day is said'),
  confidence: z.number().min(0).max(1).describe('0 to 1'),
  quote: z.string().describe('exact span from the transcript, max 120 chars'),
  dedupe_key: z.string().describe("lowercase action+object, e.g. 'send pitch deck'"),
})
export type CommitmentItem = z.infer<typeof CommitmentItem>

export const ReportCommitments = z.object({ items: z.array(CommitmentItem).max(5) })
export type ReportCommitments = z.infer<typeof ReportCommitments>

/** Final session extraction (docs/07 §3): both lists in one call. */
export const ReportSession = z.object({
  meetings: z.array(ReportScheduling).max(3),
  items: z.array(CommitmentItem).max(5),
})
export type ReportSession = z.infer<typeof ReportSession>

export const JudgeFulfillment = z.object({
  fulfilled: z.boolean(),
  message_index: z.number().int().nullable(),
  confidence: z.number().min(0).max(1).describe('0 to 1'),
  reason: z.string().describe('max 80 chars'),
})
export type JudgeFulfillment = z.infer<typeof JudgeFulfillment>

export const DraftEmail = z.object({
  subject: z.string().describe('max 50 chars'),
  body: z
    .string()
    .describe(
      'max 600 chars, plain text, include {{FILE_LINK}} exactly once when a file is given, sign with the user first name',
    ),
})
export type DraftEmail = z.infer<typeof DraftEmail>

export const AskAnswer = z.object({
  lines: z.array(z.string()).max(3).describe('1 to 3 lines, max 42 chars each'),
  source_label: z.string(),
})
export type AskAnswer = z.infer<typeof AskAnswer>
