import {
  bigserial,
  boolean,
  char,
  index,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core'

// Data model from docs/04. Postgres dialect only (PGlite locally, D25).

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })

export const personSource = pgEnum('person_source', ['calendar', 'gmail', 'manual'])
export const sessionStatus = pgEnum('session_status', ['live', 'review', 'committed', 'discarded'])
export const itemKind = pgEnum('item_kind', ['meeting', 'promise', 'reschedule_draft', 'receipt'])
export const itemDecision = pgEnum('item_decision', ['pending', 'kept', 'dropped'])
export const direction = pgEnum('direction', ['user_owes', 'counterpart_owes'])
export const promiseStatus = pgEnum('promise_status', ['open', 'kept', 'dropped'])
export const promiseSource = pgEnum('promise_source', ['session', 'note', 'manual'])
export const draftStatus = pgEnum('draft_status', ['prepared', 'sent', 'cancelled'])
export const closedBy = pgEnum('closed_by', ['user', 'verifier'])
export const receiptItemKind = pgEnum('receipt_item_kind', ['meeting', 'user_owes', 'counterpart_owes'])
export const receiptItemStatus = pgEnum('receipt_item_status', ['pending', 'confirmed', 'fixed'])
export const fixAcceptance = pgEnum('fix_acceptance', ['none', 'pending', 'accepted', 'declined', 'applied'])

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  tz: text('tz').notNull(),
  googleRefreshTokenEnc: text('google_refresh_token_enc'),
  googleScopes: text('google_scopes').array(),
  createdAt: ts('created_at').notNull().defaultNow(),
  demo: boolean('demo').notNull().default(false),
})

export const devices = pgTable('devices', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: ts('created_at').notNull().defaultNow(),
  lastSeenAt: ts('last_seen_at'),
})

export const pairings = pgTable('pairings', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: char('code', { length: 6 }).notNull().unique(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  deviceId: uuid('device_id').references(() => devices.id, { onDelete: 'cascade' }),
  /** Device token handed to the polling glasses exactly once, then cleared. Encrypted at rest. */
  pendingTokenEnc: text('pending_token_enc'),
  expiresAt: ts('expires_at').notNull(),
  claimedAt: ts('claimed_at'),
})

export const people = pgTable(
  'people',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    displayName: text('display_name').notNull(),
    email: text('email'),
    company: text('company'),
    source: personSource('source').notNull(),
    lastSeenAt: ts('last_seen_at'),
  },
  t => [unique('people_user_email').on(t.userId, t.email)],
)

export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  personId: uuid('person_id').references(() => people.id, { onDelete: 'set null' }),
  startedAt: ts('started_at').notNull().defaultNow(),
  endedAt: ts('ended_at'),
  calendarEventId: text('calendar_event_id'),
  status: sessionStatus('status').notNull().default('live'),
})

export const sessionItems = pgTable(
  'session_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    kind: itemKind('kind').notNull(),
    payload: jsonb('payload').notNull(),
    confidence: real('confidence').notNull(),
    quote: text('quote'),
    decision: itemDecision('decision').notNull().default('pending'),
  },
  t => [index('session_items_session').on(t.sessionId)],
)

export const promises = pgTable(
  'promises',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    personId: uuid('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    direction: direction('direction').notNull(),
    action: text('action').notNull(),
    object: text('object').notNull(),
    dueAt: ts('due_at'),
    status: promiseStatus('status').notNull().default('open'),
    source: promiseSource('source').notNull(),
    sourceSessionId: uuid('source_session_id').references(() => sessions.id, { onDelete: 'set null' }),
    quote: text('quote'),
    evidenceUrl: text('evidence_url'),
    keptAt: ts('kept_at'),
    /** Who closed it. The verifier never reopens or changes a promise closed by the user (docs/07 §4). */
    closedBy: closedBy('closed_by'),
    reminderEventId: text('reminder_event_id'),
    /** D49: the counterpart's fix from a receipt, once applied (theirs) or accepted on the lens (yours). Max 140. */
    note: text('note'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  t => [index('promises_user_status').on(t.userId, t.status)],
)

export const meetings = pgTable('meetings', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  personId: uuid('person_id').references(() => people.id, { onDelete: 'set null' }),
  calendarEventId: text('calendar_event_id').notNull(),
  startAt: ts('start_at').notNull(),
  endAt: ts('end_at').notNull(),
  createdFromSessionId: uuid('created_from_session_id').references(() => sessions.id, { onDelete: 'set null' }),
  inviteSent: boolean('invite_sent').notNull().default(false),
})

export const drafts = pgTable('drafts', {
  id: uuid('id').primaryKey().defaultRandom(),
  promiseId: uuid('promise_id').references(() => promises.id, { onDelete: 'cascade' }),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  gmailDraftId: text('gmail_draft_id').notNull(),
  toEmail: text('to_email').notNull(),
  subject: text('subject').notNull(),
  firstLine: text('first_line').notNull(),
  driveFileId: text('drive_file_id'),
  driveFileName: text('drive_file_name'),
  status: draftStatus('status').notNull().default('prepared'),
  createdAt: ts('created_at').notNull().defaultNow(),
})

/**
 * D49 Handshake Receipt: one per saved session that emailed the counterpart. Only the SHA-256 of the link token is
 * stored; the link expires after 30 days and retention deletes the row (and its items) then.
 */
export const receipts = pgTable('receipts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  personId: uuid('person_id')
    .notNull()
    .references(() => people.id, { onDelete: 'cascade' }),
  sessionId: uuid('session_id').references(() => sessions.id, { onDelete: 'set null' }),
  tokenHash: char('token_hash', { length: 64 }).notNull().unique(),
  gmailMessageId: text('gmail_message_id'),
  createdAt: ts('created_at').notNull().defaultNow(),
  expiresAt: ts('expires_at').notNull(),
})

/** One agreed item on a receipt, and what the counterpart said about it (confirm or a short fix, once). */
export const receiptItems = pgTable(
  'receipt_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    receiptId: uuid('receipt_id')
      .notNull()
      .references(() => receipts.id, { onDelete: 'cascade' }),
    kind: receiptItemKind('kind').notNull(),
    /** As shown to the counterpart, first names only, e.g. "Karim will send the deck by Thu, Nov 26". */
    label: text('label').notNull(),
    promiseId: uuid('promise_id').references(() => promises.id, { onDelete: 'set null' }),
    meetingId: uuid('meeting_id').references(() => meetings.id, { onDelete: 'set null' }),
    status: receiptItemStatus('status').notNull().default('pending'),
    fixText: text('fix_text'),
    respondedAt: ts('responded_at'),
    /** For a fix: "pending" until you accept or decline on the lens (your promise, the meeting); "applied" for theirs. */
    acceptance: fixAcceptance('acceptance').notNull().default('none'),
    decidedAt: ts('decided_at'),
  },
  t => [index('receipt_items_receipt').on(t.receiptId)],
)

export const auditLog = pgTable('audit_log', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: uuid('user_id'),
  action: text('action').notNull(),
  target: text('target'),
  createdAt: ts('created_at').notNull().defaultNow(),
})

export type User = typeof users.$inferSelect
export type PersonRow = typeof people.$inferSelect
export type PromiseRow = typeof promises.$inferSelect
export type SessionRow = typeof sessions.$inferSelect
export type SessionItemRow = typeof sessionItems.$inferSelect
export type ReceiptRow = typeof receipts.$inferSelect
export type ReceiptItemRow = typeof receiptItems.$inferSelect
export type DraftRow = typeof drafts.$inferSelect
