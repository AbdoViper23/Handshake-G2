import { z } from 'zod'
import { Direction } from './common.ts'

// Tool input schemas for Claude (docs/07). The server converts them to JSON Schema with z.toJSONSchema
// and validates every tool call with them.

export const ReportScheduling = z.object({
  has_meeting_intent: z.boolean(),
  status: z.enum(['proposed', 'agreed', 'rejected', 'none']),
  start_iso: z.string().nullable().optional().describe('ISO 8601 with offset, resolved against NOW'),
  duration_min: z.number().int().positive().max(480).optional().describe('default 30'),
  title: z.string().max(60).optional().describe("max 40 chars, e.g. 'Follow-up with Omar'"),
  with_counterpart: z.boolean().optional(),
  confidence: z.number().min(0).max(1),
  quote: z.string().describe('shortest exact span from the transcript, max 120 chars'),
})
export type ReportScheduling = z.infer<typeof ReportScheduling>

export const ReportSchedulingList = z.object({ meetings: z.array(ReportScheduling).max(3) })
export type ReportSchedulingList = z.infer<typeof ReportSchedulingList>

export const CommitmentItem = z.object({
  direction: Direction,
  action: z.string().describe("verb phrase, max 30 chars, e.g. 'send'"),
  object: z.string().describe("noun phrase, max 30 chars, e.g. 'the pitch deck'"),
  due_text: z.string().nullable().optional(),
  due_iso: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1),
  quote: z.string().describe('exact span, max 120 chars'),
  dedupe_key: z.string().describe("lowercase action+object, e.g. 'send pitch deck'"),
})
export type CommitmentItem = z.infer<typeof CommitmentItem>

export const ReportCommitments = z.object({ items: z.array(CommitmentItem).max(5) })
export type ReportCommitments = z.infer<typeof ReportCommitments>

export const JudgeFulfillment = z.object({
  fulfilled: z.boolean(),
  message_index: z.number().int().nullable().optional(),
  confidence: z.number().min(0).max(1),
  reason: z.string().describe('max 80 chars'),
})
export type JudgeFulfillment = z.infer<typeof JudgeFulfillment>

export const DraftEmail = z.object({
  subject: z.string().min(1).describe('max 50 chars'),
  body: z
    .string()
    .min(1)
    .describe('max 600 chars, plain text, include {{FILE_LINK}} placeholder once when a file is given, sign with user first name'),
})
export type DraftEmail = z.infer<typeof DraftEmail>

export const AskAnswer = z.object({
  lines: z.array(z.string()).min(1).max(3).describe('max 3 lines, 42 chars each'),
  source_label: z.string(),
})
export type AskAnswer = z.infer<typeof AskAnswer>
