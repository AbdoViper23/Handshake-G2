import { z } from 'zod'

/** ISO 8601 timestamp with offset or Z. */
export const IsoDate = z.string().refine(s => !Number.isNaN(Date.parse(s)), 'invalid ISO date')

export const Direction = z.enum(['user_owes', 'counterpart_owes'])
export type Direction = z.infer<typeof Direction>

export const PromiseStatus = z.enum(['open', 'kept', 'dropped'])
export type PromiseStatus = z.infer<typeof PromiseStatus>

export const Person = z.object({
  id: z.string(),
  displayName: z.string(),
  email: z.string().nullable(),
  company: z.string().nullable(),
})
export type Person = z.infer<typeof Person>

/** A promise as shown on the lens. Labels are pre-formatted by the server in the user's time zone. */
export const PromiseView = z.object({
  id: z.string(),
  direction: Direction,
  action: z.string(),
  object: z.string(),
  personId: z.string(),
  personName: z.string(),
  dueAt: IsoDate.nullable(),
  /** e.g. "1d late", "due today", "due Thu", or null when there is no due date. */
  dueLabel: z.string().nullable(),
  late: z.boolean(),
  status: PromiseStatus,
  evidenceUrl: z.string().nullable(),
  keptAt: IsoDate.nullable(),
  /** Kept only: where the proof is and when, e.g. "Omar's email, Nov 27" or "your email, Nov 27" (D47). */
  evidenceLabel: z.string().nullable().optional(),
  /** D49: they owe it and it is late (past due, or undated and older than 2 days): Person offers "Nudge". */
  canNudge: z.boolean().optional(),
})
export type PromiseView = z.infer<typeof PromiseView>

/** Error body for every non-2xx response. `lens` is a short line the glasses can show as-is. */
export const ApiError = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    lens: z.string(),
  }),
})
export type ApiError = z.infer<typeof ApiError>
