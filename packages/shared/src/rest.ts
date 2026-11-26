import { z } from 'zod'
import { Direction, IsoDate, Person, PromiseView } from './common.ts'
import { ReviewItem } from './cards.ts'

// ---- Pairing and demo (docs/04 "Authentication and pairing") ----

export const PairStartRes = z.object({
  pairId: z.string(),
  code: z.string().regex(/^\d{6}$/),
  expiresAt: IsoDate,
  /** Host of PUBLIC_BASE_URL plus /link, for the lens (D17). */
  linkLabel: z.string(),
})
export type PairStartRes = z.infer<typeof PairStartRes>

export const PairStatusRes = z.discriminatedUnion('status', [
  z.object({ status: z.literal('pending') }),
  z.object({ status: z.literal('expired') }),
  z.object({ status: z.literal('claimed'), deviceToken: z.string() }),
])
export type PairStatusRes = z.infer<typeof PairStatusRes>

export const PairClaimReq = z.object({ code: z.string().regex(/^\d{6}$/) })
export type PairClaimReq = z.infer<typeof PairClaimReq>

export const PairClaimRes = z.object({ ok: z.literal(true) })
export type PairClaimRes = z.infer<typeof PairClaimRes>

export const DemoSessionRes = z.object({ deviceToken: z.string(), demo: z.literal(true) })
export type DemoSessionRes = z.infer<typeof DemoSessionRes>

export const DemoAdvanceReq = z.object({ days: z.number().int().min(0).max(30) })
export type DemoAdvanceReq = z.infer<typeof DemoAdvanceReq>

export const DemoAdvanceRes = z.object({ now: IsoDate, offsetDays: z.number().int() })
export type DemoAdvanceRes = z.infer<typeof DemoAdvanceRes>

export const DemoInjectEmailReq = z.object({
  from: z.string().email(),
  subject: z.string().min(1).max(200),
  snippet: z.string().max(500),
})
export type DemoInjectEmailReq = z.infer<typeof DemoInjectEmailReq>

export const OkRes = z.object({ ok: z.literal(true) })
export type OkRes = z.infer<typeof OkRes>

// ---- Home and people (M7) ----

export const NextMeeting = z.object({
  title: z.string(),
  startAt: IsoDate,
  endAt: IsoDate,
  /** e.g. "4:00 PM". */
  startLabel: z.string(),
  inProgress: z.boolean(),
  person: Person.nullable(),
})
export type NextMeeting = z.infer<typeof NextMeeting>

/**
 * D49: what the counterpart did with a receipt, for Home and Person. "confirmed": every item confirmed.
 * "changed": one item fixed; `needsAccept` when it is your promise or the meeting (the ledger waits for your tap).
 */
export const ReceiptNews = z.object({
  id: z.string(),
  personId: z.string(),
  personName: z.string(),
  kind: z.enum(['confirmed', 'changed']),
  /** The item as sent, e.g. "send the deck by Thu" (changed only). */
  was: z.string().nullable(),
  /** Their fix, max 140 chars (changed only). */
  fix: z.string().nullable(),
  needsAccept: z.boolean(),
  at: IsoDate,
})
export type ReceiptNews = z.infer<typeof ReceiptNews>

export const HomeRes = z.object({
  now: IsoDate,
  /** e.g. "3:52 PM" in the user's tz. */
  nowLabel: z.string(),
  demo: z.boolean(),
  userName: z.string(),
  nextMeeting: NextMeeting.nullable(),
  /** Open loops with the next meeting's attendee(s), most urgent first. */
  loops: z.array(PromiseView),
  /** Promises closed by the verifier since the last view (Flow E). */
  recentlyKept: z.array(PromiseView),
  /** D49: receipt answers from counterparts (confirmed / changed), newest first. */
  receiptNews: z.array(ReceiptNews).optional(),
  counts: z.object({
    openLoopsToday: z.number().int(),
    dueToday: z.number().int(),
    owedToYou: z.number().int(),
    keptThisWeek: z.number().int(),
    totalThisWeek: z.number().int(),
  }),
})
export type HomeRes = z.infer<typeof HomeRes>

export const PersonRes = z.object({
  person: Person,
  youOwe: z.array(PromiseView),
  theyOwe: z.array(PromiseView),
  /** Keep rate of the user's promises to this person (docs/02 M7). */
  kept: z.number().int(),
  total: z.number().int(),
  /** Most recently kept promises between you two, newest first, with their evidence (D47). */
  keptItems: z.array(PromiseView).optional(),
  /** D49: receipt answers from this person, newest first. */
  receiptNews: z.array(ReceiptNews).optional(),
})
export type PersonRes = z.infer<typeof PersonRes>

export const RecentPeopleRes = z.object({ people: z.array(Person) })
export type RecentPeopleRes = z.infer<typeof RecentPeopleRes>

// ---- Sessions (M2, M5) ----

export const SessionStartReq = z.object({ counterpartHint: z.string().optional() })
export type SessionStartReq = z.infer<typeof SessionStartReq>

export const SessionStartRes = z.object({ sessionId: z.string(), counterpart: Person.nullable() })
export type SessionStartRes = z.infer<typeof SessionStartRes>

export const CommitDecision = z.object({
  id: z.string(),
  keep: z.boolean(),
  /** Direction after "Flip owner" (promises only). */
  direction: Direction.optional(),
})
export type CommitDecision = z.infer<typeof CommitDecision>

export const SessionCommitReq = z.object({ decisions: z.array(CommitDecision) })
export type SessionCommitReq = z.infer<typeof SessionCommitReq>

export const SessionCommitRes = z.object({
  saved: z.number().int(),
  invitesSent: z.number().int(),
  remindersSet: z.number().int(),
  draftsCreated: z.number().int(),
  /** Items not saved (they stay pending; the session is back in review so the user can retry). */
  failed: z.number().int(),
  /** e.g. "Saved 3. Reminder set for Thu." */
  toast: z.string(),
  /** D49: the receipt email went to the counterpart in this save. */
  receiptSent: z.boolean().optional(),
})
export type SessionCommitRes = z.infer<typeof SessionCommitRes>

/** Review payload for Quick Note and for fetching a pending review after resume. */
export const ReviewRes = z.object({
  sessionId: z.string(),
  counterpart: Person.nullable(),
  items: z.array(ReviewItem),
  /** Quick Note only: what was heard, shown above the extracted items (never stored with the audio). */
  heard: z.string().max(400).optional(),
})
export type ReviewRes = z.infer<typeof ReviewRes>

// ---- Close (M8) ----

export const DriveFileView = z.object({ id: z.string(), name: z.string() })
export type DriveFileView = z.infer<typeof DriveFileView>

export const ClosePrepareReq = z.object({ fileId: z.string().nullable().optional() })
export type ClosePrepareReq = z.infer<typeof ClosePrepareReq>

/** Exactly what will be sent (docs/03 S7: never a paraphrase). */
export const ClosePrepareRes = z.object({
  draftId: z.string(),
  to: z.string(),
  subject: z.string(),
  firstLine: z.string(),
  file: DriveFileView.nullable(),
  /** Up to 3 candidate files for swipe. */
  files: z.array(DriveFileView).max(3),
  /** Whether the chosen file is shared by link (warn on the card if not). */
  fileShared: z.boolean().nullable(),
})
export type ClosePrepareRes = z.infer<typeof ClosePrepareRes>

export const CloseSendReq = z.object({ draftId: z.string() })
export type CloseSendReq = z.infer<typeof CloseSendReq>

export const CloseSendRes = z.object({
  to: z.string(),
  object: z.string(),
  personName: z.string(),
  kept: z.number().int(),
  total: z.number().int(),
})
export type CloseSendRes = z.infer<typeof CloseSendRes>

export const CloseCancelReq = z.object({ draftId: z.string() })
export type CloseCancelReq = z.infer<typeof CloseCancelReq>

/** D49 Nudge: a polite reminder for a late promise they owe, sent like Close (hold + 2 s undo). It stays open. */
export const NudgeSendRes = z.object({
  nudge: z.literal(true),
  to: z.string(),
  object: z.string(),
  personName: z.string(),
})
export type NudgeSendRes = z.infer<typeof NudgeSendRes>

/** Demo only (D49): the receipt link just "emailed" to Omar, so /preview can open it as he would. */
export const DemoReceiptLinkRes = z.object({ url: z.string() })
export type DemoReceiptLinkRes = z.infer<typeof DemoReceiptLinkRes>

export const ReceiptDecisionRes = z.object({
  ok: z.literal(true),
  /** What happened, for the lens, e.g. "Due date now Fri." or "Kept yours. Nothing changed." */
  text: z.string(),
})
export type ReceiptDecisionRes = z.infer<typeof ReceiptDecisionRes>

// ---- Ask (S1) and verify (M9) ----

export const AskReq = z.object({ question: z.string().min(1).max(300), personId: z.string().optional() })
export type AskReq = z.infer<typeof AskReq>

export const AskRes = z.object({ lines: z.array(z.string()).min(1).max(3), sourceLabel: z.string() })
export type AskRes = z.infer<typeof AskRes>

export const VerifyRunRes = z.object({ checked: z.number().int(), closed: z.number().int() })
export type VerifyRunRes = z.infer<typeof VerifyRunRes>

export const HealthRes = z.object({ ok: z.literal(true), demo: z.boolean(), version: z.string() })
export type HealthRes = z.infer<typeof HealthRes>
