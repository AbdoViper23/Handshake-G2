import type { CardOption, Person, PromiseView, ReceiptNews, ReviewItem } from '@handshake/shared'
import { hints } from './layout.ts'

// Every lens string (docs/UX-AUDIT.md). Screens compose these; they never write copy of their own.
// Rules: header = MODE words in caps joined by " | "; footer = "<Gesture> <verb>" joined by " | " in the order
// Tap, Swipe, Hold, 2x; times "Tue 3:00 PM"; counts "1 of 2"; names are first names; "..." only at word ends.

export const MODE = {
  app: 'HANDSHAKE',
  setup: 'SETUP',
  welcome: 'WELCOME',
  linked: 'LINKED',
  offline: 'OFFLINE',
  conflict: 'CONFLICT',
  free: 'FREE SLOT',
  booked: 'BOOKED',
  notBooked: 'NOT BOOKED',
  review: 'REVIEW',
  saved: 'SAVED',
  notSaved: 'NOT SAVED',
  person: 'PERSON',
  send: 'READY TO SEND',
  release: 'RELEASE TO SEND',
  noChange: 'NO CHANGE',
  sending: 'SENDING',
  notSent: 'NOT SENT',
  sent: 'SENT',
  note: 'NOTE',
  ask: 'ASK',
  saving: 'SAVING',
  notDone: 'NOT DONE',
  waiting: 'WAITING',
  waking: 'WAKING UP',
  kept: 'KEPT',
  settings: 'SETTINGS',
  change: 'CHANGE',
  updated: 'UPDATED',
} as const

export const rec = (clock: string) => `REC ${clock}`

// ---------- names and promises ----------

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name
}

/** Longest to shortest: "Omar (Acme)", "Omar". */
export function personAlts(p: Person | null): string[] {
  if (!p) return ['Who?']
  const first = firstName(p.displayName)
  return p.company ? [`${first} (${p.company})`, first] : [first]
}

/** "You owe: deck" / "You owe Lina: model" (other person) / "Omar owes: intro to Sara". Tail is the status. */
export function promiseParts(
  p: PromiseView,
  contextPersonId: string | null = null,
): { head: string; tail: string } {
  const first = firstName(p.personName)
  const who =
    p.direction === 'user_owes'
      ? p.personId === contextPersonId || contextPersonId === null
        ? 'You owe'
        : `You owe ${first}`
      : `${first} owes`
  return { head: `${who}: ${p.object}`, tail: p.dueLabel ? ` - ${p.dueLabel}` : '' }
}

/** "Kept: intro to Sara" + " | Omar's email, Nov 27": the object first, its evidence as the tail (D47). */
export function keptParts(p: PromiseView): { head: string; tail: string } {
  return { head: `Kept: ${p.object}`, tail: p.evidenceLabel ? ` | ${p.evidenceLabel}` : '' }
}

/** First open after the verifier closed something (D47). */
export const KEPT = {
  title: (p: PromiseView) =>
    p.direction === 'counterpart_owes' ? `${firstName(p.personName)} kept: ${p.object}` : `You kept: ${p.object}`,
  detail: (p: PromiseView) =>
    p.evidenceLabel ? `Found in ${p.evidenceLabel}. Closed for you.` : 'Closed for you.',
  footer: hints(['Tap', 'back']),
}

// ---------- S0 Pair ----------

export const PAIR = {
  pitch: 'Catches meetings and promises as you talk',
  title: 'Link your Google account',
  open: (host: string) => `1. Open ${host}`,
  openLabel: '1. Open',
  code: (code: string) => `2. Enter code ${code}`,
  gettingCode: 'Getting a code...',
  waiting: 'Waiting for you to link...',
  offline: 'Offline. Retrying...',
  orDemo: 'Or tap to try a demo first',
  startingDemo: 'Starting the demo...',
  footer: hints(['Tap', 'try demo'], ['2x', 'exit']),
  linkedTitle: 'Google account linked',
  linkedDetail: 'Your calendar, Gmail and Drive are ready.',
  linkedFooter: hints(['Tap', 'continue']),
}

// ---------- Onboarding (shown once) ----------

export const ONBOARD = {
  count: 3,
  intro: {
    title: 'Handshake keeps your word',
    body: 'Listens only when you start it. Nothing is sent until you hold.',
  },
  gestures: {
    title: 'Five gestures',
    lines: [
      'Tap - choose',
      'Swipe - move',
      'Hold - talk or confirm',
      'Double tap - back',
      'Tap, then hold - menu',
    ],
  },
  tryIt: {
    title: 'Try it now',
    demo: 'Tap Start listening. A short chat with Omar plays. When he asks for Tuesday at 3:00, watch the lens.',
    live: 'Before a meeting, tap Start listening. When it ends, hold to save what was caught.',
  },
  footer: (last: boolean) => hints(['Tap', last ? 'start' : 'next'], ['2x', 'skip']),
}

// ---------- S1 Home ----------

export const HOME = {
  loading: 'Loading your day...',
  starting: 'Starting to listen...',
  listen: 'Start listening',
  now: (who: string) => `Now with ${who}`,
  inMin: (who: string, min: number) => `${who} in ${min} min`,
  at: (who: string, time: string) => `${who} at ${time}`,
  noMeeting: 'No meetings coming up',
  allClear: 'All clear',
  emptyDetail: 'Nothing owed either way.',
  emptyHint: 'Tap Start listening in your next chat.',
  openWith: (n: number, first: string) => `${n} open with ${first}`,
  counts: (due: number, owed: number, kept: number, total: number) =>
    `Due today ${due} | Owed to you ${owed} | Kept ${kept} of ${total}`,
  offline: 'Offline. Showing saved data.',
  footer: (tap: 'listen' | 'follow up' | 'details' | 'review', rows: number) =>
    hints(['Tap', tap], rows > 1 && ['Swipe', 'move'], ['Hold', 'note'], ['2x', 'exit']),
}

// ---------- S2 Live ----------

export const LIVE = {
  listening: 'Listening',
  hint: 'Say a time or a promise. I will catch it.',
  caught: (what: string) => `Caught: ${what}`,
  nothingYet: 'Nothing caught yet',
  counts: (meetings: number, promises: number) =>
    [
      meetings ? `${meetings} meeting${meetings === 1 ? '' : 's'}` : '',
      promises ? `${promises} promise${promises === 1 ? '' : 's'}` : '',
    ]
      .filter(Boolean)
      .join(' | '),
  reconnecting: 'Reconnecting... not hearing you right now',
  footer: hints(['Tap', 'stop and review']),
  whoTitle: 'Who are you with?',
  someoneElse: 'Someone else',
  whoFooter: hints(['Tap', 'pick'], ['Swipe', 'move']),
  endingTitle: 'Wrapping up...',
  endingDetail: 'Mic off. Building your review.',
  endingFooter: 'Your review opens in a moment',
  ended: 'Session ended.',
  endedFooter: hints(['Tap', 'home']),
}

// ---------- S3 Conflict, S4 Slot OK, S3b toast ----------

/** "Busy: Sara - Acme sync 2:30-3:30 PM" -> who "Sara", detail "Sara - Acme sync 2:30-3:30 PM". */
export function parseBusy(busyLine: string): { who: string | null; detail: string } {
  const detail = busyLine.replace(/^Busy:\s*/, '')
  const m = /^(.+?) - /.exec(detail)
  return { who: m?.[1] ?? null, detail }
}

export const CARD = {
  clash: (slot: string, who: string | null) =>
    who ? `${slot} clashes with ${who}` : `${slot} is already booked`,
  noFree: (slot: string) => `No free time near ${slot}`,
  free: (slot: string) => `${slot} is free`,
  freeDetail: 'Book it now, or decide in review',
  /** Server option labels -> short verbs that name who gets booked. */
  option(o: CardOption, counterpartFirst: string | null): string {
    const with_ = counterpartFirst ? ` ${counterpartFirst}` : ''
    switch (o.kind) {
      case 'book_free':
        return `Book${with_} at ${o.label.replace(/^Free:\s*/, '')}`
      case 'book_anyway':
        return o.label.replace(/\s*\+\s*/, ', ')
      case 'keep':
        return `${o.label.replace(/,?\s*skip$/i, '')}, don't book`
      case 'book':
        return counterpartFirst ? `Book it with ${counterpartFirst}` : 'Book it'
      case 'skip':
        return "Don't book"
    }
  },
  working: (o: CardOption, counterpartFirst: string | null) =>
    o.kind === 'keep' || o.kind === 'skip'
      ? 'Okay, not booking...'
      : `Booking${counterpartFirst ? ` ${counterpartFirst}` : ''}...`,
  footer: hints(['Tap', 'choose'], ['Swipe', 'move'], ['2x', 'later']),
  /** What did not happen, for the result toast (Hard rule: say what did not change). */
  untouched: (kind: CardOption['kind'], busyWho: string | null) =>
    kind === 'book_free' && busyWho
      ? `${busyWho}'s meeting unchanged.`
      : kind === 'book_anyway' && busyWho
        ? `Nothing sent to ${busyWho}.`
        : '',
  toastFooter: hints(['Tap', 'continue']),
  workingFooter: 'One moment',
  /** Server result lines, reworded for the lens without changing what they say. */
  resultLine: (line: string) =>
    line === 'Invite goes out on review' ? 'Invite goes out when you save.' : line,
  /** D48 zero-touch toast: "Heard: 4:00 PM agreed | Booked | Tap to undo". */
  autoHeard: (time: string) => `Heard: ${time} agreed`,
  autoFooter: hints(['Tap', 'to undo'], ['2x', 'keep']),
  undoing: 'Undoing...',
}

/** D48: the contextual-menu switch for zero-touch agreement. */
export const ZERO = {
  on: 'Zero-touch on',
  onDetail: 'Agreed free times book themselves.',
  off: 'Zero-touch off',
  offDetail: 'Cards wait for your tap.',
  footer: hints(['Tap', 'back']),
}

// ---------- S5 Review ----------

export const REVIEW = {
  check: (keep: boolean) => (keep ? '■ ' : '□ '),
  meeting: (start: string, invite: boolean) => `Meeting ${start}${invite ? ' + invite' : ''}`,
  draft: (toFirst: string) => `Draft note to ${toFirst}: reschedule`,
  promise: (owner: string, object: string) => `${owner}: ${object}`,
  youOwe: 'You owe',
  owes: (first: string) => `${first} owes`,
  theyOwe: 'They owe',
  due: (label: string) => ` by ${label}`,
  unsure: ' (unsure)',
  ask: (kept: number, total: number) => (kept === 0 ? 'Keep nothing?' : `Save ${kept} of ${total}?`),
  saving: (n: number) => `Saving ${n}...`,
  release: 'Release to save',
  savingFooter: 'One moment',
  heard: (text: string) => `Heard: "${text}"`,
  invites: (n: number, first: string | null) =>
    n === 1 && first ? `Saving sends the invite to ${first}` : `Saving sends ${n} invites`,
  nothingSent: 'Nothing is sent until you hold',
  /** D49: the receipt row and what saving does with it. */
  receipt: (first: string) => `Send receipt to ${first}`,
  receiptOn: (first: string) => `Saving emails ${first} a receipt to confirm`,
  flipHint: 'Wrong way round? Menu: Flip owner',
  footer: hints(['Tap', 'keep/drop'], ['Swipe', 'move'], ['Hold', 'save'], ['2x', 'later']),
  emptyTitle: 'Nothing caught this time',
  emptyDetail: 'No meetings or promises were heard.',
  emptyFooter: hints(['Tap', 'home']),
  savedInvite: (first: string | null, n: number) =>
    n === 1 && first ? `Invite sent to ${first}` : `${n} invites sent`,
  savedDraft: 'Draft is in Gmail, not sent',
  savedFooter: hints(['Tap', 'home']),
  retryFooter: hints(['Tap', 'keep/drop'], ['Swipe', 'move'], ['Hold', 'try again'], ['2x', 'later']),
}

export function reviewLabel(
  it: ReviewItem,
  direction: 'user_owes' | 'counterpart_owes' | null,
  counterpart: Person | null,
): { head: string; tail: string } {
  const unsure = it.uncertain ? REVIEW.unsure : ''
  if (it.kind === 'meeting') return { head: REVIEW.meeting(it.startLabel, it.sendInvite), tail: unsure }
  if (it.kind === 'reschedule_draft') return { head: REVIEW.draft(firstName(it.toName)), tail: unsure }
  if (it.kind === 'receipt') return { head: REVIEW.receipt(firstName(it.toName)), tail: '' }
  const owner =
    direction === 'user_owes'
      ? REVIEW.youOwe
      : counterpart
        ? REVIEW.owes(firstName(counterpart.displayName))
        : REVIEW.theyOwe
  return {
    head: REVIEW.promise(owner, it.object),
    tail: `${it.dueLabel ? REVIEW.due(it.dueLabel) : ''}${unsure}`,
  }
}

// ---------- S6 Person ----------

export const PERSON = {
  loading: 'Loading...',
  keptRate: (kept: number, total: number, first: string) =>
    total === 0 ? `No promises to ${first} yet` : `You kept ${kept} of ${total} promises to ${first}`,
  nothingOpen: 'Nothing open either way',
  waiting: ' - waiting',
  pending: (first: string, object: string) => ({
    title: `${first} owes: ${object}`,
    detail: 'Not kept yet. Gmail is checked every 5 minutes.',
  }),
  errorDetail: 'Try again in a moment.',
  footer: (tap: 'follow up' | 'details' | 'nudge' | null, rows = 2, canAsk = true) =>
    hints(tap && ['Tap', tap], tap && rows > 1 && ['Swipe', 'move'], canAsk && ['Hold', 'ask'], [
      '2x',
      'back',
    ]),
  nothingWith: (first: string) => `Nothing open with ${first}`,
  /** D49 Nudge: they owe it and it is late. */
  nudgeTail: ' - nudge?',
}

/** D49 Handshake Receipt answers on Home and Person, and the accept screen for a fix to your side. */
export const RECEIPT = {
  confirmed: (first: string) => `${first} confirmed the agreement`,
  changed: (first: string, fix: string) => `${first} changed: ${fix}`,
  acceptTitle: (first: string) => `${first} changed your agreement`,
  was: (s: string) => `Was: ${s}`,
  now: (s: string) => `Now: ${s}`,
  acceptFooter: hints(['Tap', 'accept'], ['2x', 'keep yours']),
  deciding: 'Updating...',
  workingFooter: 'One moment',
  /** Ledger changes only on this tap (D49). */
  ledgerNote: 'Your ledger changes only if you accept.',
}

/** D49 Nudge (S7 in nudge mode): same To/Subject/first-line screen, hold + 2 s undo. */
export const NUDGE = {
  headerWhat: (object: string, first: string) => [`nudge ${first}: ${object}`, `nudge ${first}`],
  preparing: (first: string) => `Writing a reminder to ${first}...`,
  sentTitle: (first: string) => `Nudge sent to ${first}`,
  stillOpen: (object: string, first: string) => `${first} still owes: ${object}`,
}

// ---------- S7 Close, S8 Undo, S10 Receipt ----------

export const CLOSE = {
  headerWhat: (object: string, first: string) => [`${object} to ${first}`, `to ${first}`],
  preparing: (first: string) => `Writing the email to ${first}...`,
  to: (to: string) => `To: ${to}`,
  file: (name: string, i: number, n: number) => `File: ${name}${n > 1 ? ` (${i} of ${n})` : ''}`,
  noFile: 'No file attached',
  subject: (s: string) => `Subject: ${s}`,
  quote: (s: string) => `"${s}"`,
  notShared: (first: string) => `${first} can't open this file yet: it is not shared`,
  nothingSent: 'Nothing was sent.',
  footer: (files: number) => hints(files > 1 && ['Swipe', 'other file'], ['Hold', 'send'], ['2x', 'cancel']),
  backFooter: hints(['2x', 'back']),
  cancelFooter: hints(['2x', 'cancel']),
  countdown: (n: number) => `Sending in ${n} - tap to undo`,
  undoFooter: hints(['Tap', 'undo']),
  cancelled: 'Cancelled. Nothing was sent.',
  stillOpen: (object: string, first: string) => `The ${object} for ${first} is still open.`,
  cancelledFooter: hints(['Tap', 'back']),
  sentTitle: (object: string, first: string) => [`Sent the ${object} to ${first}`, `Sent to ${first}`],
  kept: (kept: number, total: number, first: string) =>
    `Promise kept. ${kept} of ${total} kept with ${first}.`,
  sentFooter: hints(['Tap', 'home']),
  releaseNow: 'Release to send now',
}

// ---------- S9 Quick Note, S11 Ask ----------

export const NOTE = {
  listeningHold: 'Listening... release when done',
  listeningTap: 'Listening... tap when done',
  prompt: 'Say who, what you agreed, and when.',
  example: '"Met Omar, I will send the deck Thursday"',
  holdFooter: hints(['Release', 'to finish']),
  tapFooter: hints(['Tap', 'done'], ['2x', 'cancel']),
  thinking: 'Thinking...',
  thinkingDetail: 'Finding meetings and promises',
  thinkingFooter: 'Your review opens next',
}

export const ASK = {
  listening: 'Listening... release to ask',
  example: 'Try: "What do I owe Omar?"',
  listenFooter: hints(['Release', 'to ask']),
  thinking: 'Thinking...',
  thinkingDetail: 'Looking only at your saved promises',
  thinkingFooter: 'Answer in a moment',
  source: (label: string) => `From ${label}`,
  answerFooter: hints(['Hold', 'ask again'], ['2x', 'back']),
  errorFooter: hints(['Hold', 'ask again'], ['2x', 'back']),
  errorDetail: 'Hold to ask again.',
}

// ---------- S12 Status ----------

/** "Could not reach calendar. Not booked." -> title "Could not reach calendar.", detail "Not booked." */
export function splitStatus(text: string): { title: string; detail: string } {
  const [first, ...rest] = text.split('\n')
  const line = first ?? ''
  const m = /^(.+?[.!?])\s+(.+)$/.exec(line)
  const title = m ? m[1]! : line
  const detail = [m ? m[2]! : '', ...rest].filter(Boolean).join(' ')
  return { title, detail }
}

export const STATUS = {
  footer: hints(['Tap', 'back']),
  tooShort: 'Too short. Nothing saved.\nHold and say a full sentence.',
  startFailed: 'Could not start. Nothing recorded.',
  noteFailed: 'Note failed. Nothing saved.',
  sendFailed: 'Could not send. Not sent.',
  generic: 'Something went wrong. Nothing changed.',
  /** Cold start of the free server (D44). */
  waking: 'Waking up the server...',
  wakingDetail: (tries: number) =>
    tries > 1 ? `Free server was asleep. Try ${tries}, up to 90 s.` : 'Free server was asleep. Up to 90 s.',
  wakingFooter: hints(['2x', 'skip']),
  demoUnavailable: 'Demo not available. Try again.',
}

/** D49: the one-line Home/Person summary of a receipt answer. */
export function newsLine(n: ReceiptNews): string {
  const first = firstName(n.personName)
  return n.kind === 'confirmed' ? RECEIPT.confirmed(first) : RECEIPT.changed(first, n.fix ?? '')
}
