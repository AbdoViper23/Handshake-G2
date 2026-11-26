import type { ClosePrepareRes, ConflictCard, HomeRes, Person, PersonRes, PromiseView, ReceiptNews, ReviewItem, SlotOkCard } from '@handshake/shared'

// Lens fixtures: docs/13 demo values plus worst-case long values. Used by the dev gallery (simulator and preview
// screenshots) and by the text-fit tests, so every state that is photographed is also measured.

export const omar: Person = {
  id: 'p-omar',
  displayName: 'Omar Said',
  email: 'omar@acme.example',
  company: 'Acme',
}
export const sara: Person = {
  id: 'p-sara',
  displayName: 'Sara Ali',
  email: 'sara@acme.example',
  company: 'Acme',
}
export const lina: Person = {
  id: 'p-lina',
  displayName: 'Lina Farouk',
  email: 'lina@northwind.example',
  company: 'Northwind Capital',
}
export const youssef: Person = {
  id: 'p-youssef',
  displayName: 'Youssef Adel',
  email: 'youssef@gridline.example',
  company: 'Gridline',
}
export const longPerson: Person = {
  id: 'p-long',
  displayName: 'Maximilian Alexander-Fitzgerald',
  email: 'maximilian.alexander-fitzgerald@some-very-long-company-name.example',
  company: 'Some Very Long Company Name Holdings',
}

export const deck: PromiseView = {
  id: 'pr-deck',
  direction: 'user_owes',
  action: 'send',
  object: 'deck',
  personId: omar.id,
  personName: omar.displayName,
  dueAt: null,
  dueLabel: '1d late',
  late: true,
  status: 'open',
  evidenceUrl: null,
  keptAt: null,
}
export const intro: PromiseView = {
  ...deck,
  id: 'pr-intro',
  direction: 'counterpart_owes',
  action: 'introduce',
  object: 'intro to Sara',
  dueLabel: null,
  late: false,
}
export const model: PromiseView = {
  ...deck,
  id: 'pr-model',
  object: 'updated model',
  personId: lina.id,
  personName: lina.displayName,
  dueLabel: 'due today',
  late: false,
}
export const noor: PromiseView = {
  ...intro,
  id: 'pr-noor',
  object: 'intro to Noor',
  personId: youssef.id,
  personName: youssef.displayName,
}
export const longPromise: PromiseView = {
  ...deck,
  id: 'pr-long',
  object: 'the complete updated financial model with all appendices',
  personId: longPerson.id,
  personName: longPerson.displayName,
  dueLabel: '12d late',
}

export const home = (over: Partial<HomeRes> = {}): HomeRes => ({
  now: '2026-11-25T15:52:00+04:00',
  nowLabel: '3:52 PM',
  demo: true,
  userName: 'Karim Hassan',
  nextMeeting: {
    title: 'Coffee with Omar',
    startAt: '2026-11-25T15:42:00+04:00',
    endAt: '2026-11-25T16:42:00+04:00',
    startLabel: '3:42 PM',
    inProgress: true,
    person: omar,
  },
  loops: [],
  recentlyKept: [],
  counts: { openLoopsToday: 0, dueToday: 1, owedToYou: 1, keptThisWeek: 1, totalThisWeek: 1 },
  ...over,
})

export const homeLoops = (): HomeRes =>
  home({
    nowLabel: '4:20 PM',
    nextMeeting: {
      title: 'Acme follow-up with Omar',
      startAt: '2026-11-27T16:30:00+04:00',
      endAt: '2026-11-27T17:00:00+04:00',
      startLabel: '4:30 PM',
      inProgress: false,
      person: omar,
    },
    loops: [deck, intro],
    counts: { openLoopsToday: 2, dueToday: 1, owedToYou: 2, keptThisWeek: 1, totalThisWeek: 2 },
  })

export const homeNothingSoon = (): HomeRes =>
  home({
    nowLabel: '11:05 AM',
    nextMeeting: null,
    loops: [model, noor],
    counts: { openLoopsToday: 0, dueToday: 1, owedToYou: 2, keptThisWeek: 6, totalThisWeek: 8 },
  })

export const homeEmpty = (): HomeRes =>
  home({
    nowLabel: '9:12 AM',
    nextMeeting: null,
    loops: [],
    counts: { openLoopsToday: 0, dueToday: 0, owedToYou: 0, keptThisWeek: 0, totalThisWeek: 0 },
  })

export const homeWorst = (): HomeRes =>
  home({
    nowLabel: '12:59 PM',
    nextMeeting: { ...home().nextMeeting!, startLabel: '12:30 PM', inProgress: true, person: longPerson },
    loops: [longPromise, { ...longPromise, id: 'l2', direction: 'counterpart_owes' }, longPromise],
    recentlyKept: [{ ...longPromise, id: 'l3', direction: 'counterpart_owes', status: 'kept', evidenceLabel: "Maximilian's email, Sep 30" }],
    counts: { openLoopsToday: 99, dueToday: 99, owedToYou: 99, keptThisWeek: 99, totalThisWeek: 120 },
  })

export const homeKept = (): HomeRes => ({
  ...homeLoops(),
  loops: [],
  recentlyKept: [{ ...intro, status: 'kept', dueLabel: null, evidenceLabel: "Omar's email, Nov 27" }],
  nowLabel: '4:31 PM',
})

const opt = (id: string, kind: ConflictCard['options'][number]['kind'], label: string) => ({
  id,
  kind,
  label,
  startAt: null,
})

export const conflict: ConflictCard = {
  type: 'conflict',
  cardId: 'card-1',
  slotStart: '2026-12-01T15:00:00+04:00',
  slotLabel: 'Tue 3:00 PM',
  busyLine: 'Busy: Sara - Acme sync 2:30-3:30',
  options: [
    opt('o1', 'book_free', 'Free: 4:00 PM'),
    opt('o2', 'book_free', 'Free: 5:00 PM'),
    opt('o3', 'book_anyway', 'Book 3:00 anyway + note to Sara'),
    opt('o4', 'keep', 'Keep Sara, skip'),
  ],
  defaultIndex: 0,
  timeoutMs: 20_000,
}
export const conflictNoFree: ConflictCard = {
  ...conflict,
  cardId: 'card-2',
  options: [
    opt('o3', 'book_anyway', 'Book 3:00 anyway + note to Sara'),
    opt('o4', 'keep', 'Keep Sara, skip'),
  ],
  defaultIndex: 1,
}
export const conflictWorst: ConflictCard = {
  ...conflict,
  cardId: 'card-3',
  slotLabel: 'Wed 12:30 PM',
  busyLine: 'Busy: Maximilian - Quarterly strategy offsite with the whole leadership team 10:30-12:30',
  options: [
    opt('o1', 'book_free', 'Free: 10:00 AM'),
    opt('o2', 'book_free', 'Free: 11:00 AM'),
    opt('o3', 'book_anyway', 'Book 12:30 anyway + note to Maximilian'),
    opt('o4', 'keep', 'Keep Maximilian, skip'),
  ],
}
export const slotOk: SlotOkCard = {
  type: 'slot_ok',
  cardId: 'card-4',
  slotStart: '2026-12-01T15:00:00+04:00',
  slotLabel: 'Tue 3:00 PM',
  options: [opt('o1', 'book', 'Book Omar Tue 3:00 PM'), opt('o2', 'skip', 'Skip')],
  defaultIndex: 0,
  timeoutMs: 10_000,
}

const base = { confidence: 0.9, quote: null, keep: true, uncertain: false }
export const reviewItems: ReviewItem[] = [
  {
    ...base,
    kind: 'meeting',
    id: 'r-m',
    title: 'Acme follow-up',
    startAt: '2026-12-01T16:00:00+04:00',
    durationMin: 30,
    startLabel: 'Tue 4:00 PM',
    calendarEventId: 'e1',
    sendInvite: true,
  },
  {
    ...base,
    kind: 'promise',
    id: 'r-a',
    direction: 'user_owes',
    action: 'send',
    object: 'deck',
    dueAt: null,
    dueLabel: 'Thu',
  },
  {
    ...base,
    kind: 'promise',
    id: 'r-b',
    direction: 'counterpart_owes',
    action: 'introduce',
    object: 'intro to Sara',
    dueAt: null,
    dueLabel: null,
  },
]
export const reviewFull: ReviewItem[] = [
  reviewItems[0]!,
  {
    ...base,
    kind: 'reschedule_draft',
    id: 'r-r',
    toName: 'Sara Ali',
    toEmail: 'sara@acme.example',
    eventTitle: 'Acme sync with Sara',
  },
  reviewItems[1]!,
  {
    ...base,
    kind: 'promise',
    id: 'r-b2',
    direction: 'counterpart_owes',
    action: 'introduce',
    object: 'intro to Sara',
    dueAt: null,
    dueLabel: null,
    confidence: 0.6,
    keep: false,
    uncertain: true,
  },
  {
    ...base,
    kind: 'promise',
    id: 'r-c',
    direction: 'user_owes',
    action: 'share',
    object: 'the pricing numbers for the enterprise tier',
    dueAt: null,
    dueLabel: 'Dec 15',
    confidence: 0.6,
    keep: false,
    uncertain: true,
  },
]

/** Kept promises with their evidence (D47). */
export const keptPricing: PromiseView = {
  ...deck,
  id: 'k1',
  object: 'Acme pricing',
  status: 'kept',
  dueLabel: null,
  late: false,
  evidenceLabel: 'your email, Nov 18',
}
export const keptIntro: PromiseView = { ...intro, status: 'kept', dueLabel: null, evidenceLabel: "Omar's email, Nov 27" }

export const personOmar: PersonRes = { person: omar, youOwe: [deck], theyOwe: [intro], kept: 1, total: 2, keptItems: [keptPricing] }
export const personKept: PersonRes = { person: omar, youOwe: [], theyOwe: [], kept: 2, total: 2, keptItems: [keptIntro, keptPricing] }
export const personEmpty: PersonRes = { person: sara, youOwe: [], theyOwe: [], kept: 0, total: 0 }
export const personWorst: PersonRes = {
  person: longPerson,
  youOwe: [longPromise, { ...longPromise, id: 'w2' }],
  theyOwe: [
    { ...longPromise, id: 'w3', direction: 'counterpart_owes', dueLabel: null },
    { ...longPromise, id: 'w4', direction: 'counterpart_owes' },
  ],
  kept: 120,
  total: 125,
  keptItems: [{ ...longPromise, id: 'w5', status: 'kept', dueLabel: null, evidenceLabel: 'your email, Sep 30' }],
}

export const draft: ClosePrepareRes = {
  draftId: 'd1',
  to: 'omar@acme.example',
  subject: 'The deck, as promised',
  firstLine: 'Hi Omar, great talking today. Here is the deck I promised.',
  file: { id: 'f1', name: 'Acme_deck_v3' },
  files: [
    { id: 'f1', name: 'Acme_deck_v3' },
    { id: 'f2', name: 'Acme_pricing_2026' },
  ],
  fileShared: true,
}
export const draftPrivate: ClosePrepareRes = {
  ...draft,
  file: { id: 'f2', name: 'Acme_pricing_2026' },
  fileShared: false,
}
export const draftNoFile: ClosePrepareRes = { ...draft, file: null, files: [], fileShared: null }
export const draftWorst: ClosePrepareRes = {
  draftId: 'd2',
  to: longPerson.email!,
  subject: 'The complete updated financial model with all appendices, as promised last week',
  firstLine:
    'Hi Maximilian, it was great to see you at the offsite. As promised, here is the complete model.',
  file: { id: 'f3', name: 'Some_Very_Long_Company_Financial_Model_FINAL_v12_reviewed.xlsx' },
  files: [
    { id: 'f3', name: 'x' },
    { id: 'f4', name: 'y' },
    { id: 'f5', name: 'z' },
  ],
  fileShared: false,
}

// ---- D49 Handshake Receipt ----
export const receiptRow: ReviewItem = { kind: 'receipt', id: 'r-rcpt', toName: 'Omar Said', toEmail: 'omar@acme.example', confidence: 1, quote: null, keep: true, uncertain: false }
export const reviewWithReceipt: ReviewItem[] = [...reviewItems, receiptRow]
export const reviewFullReceipt: ReviewItem[] = [...reviewFull, { ...receiptRow, toName: longPerson.displayName }]
export const newsConfirmed: ReceiptNews = { id: 'n1', personId: omar.id, personName: omar.displayName, kind: 'confirmed', was: null, fix: null, needsAccept: false, at: '2026-11-25T17:10:00+04:00' }
export const newsChangedTheirs: ReceiptNews = { id: 'n2', personId: omar.id, personName: omar.displayName, kind: 'changed', was: 'make the intro to Sara', fix: 'intro next week', needsAccept: false, at: '2026-11-25T17:10:00+04:00' }
export const newsFixMine: ReceiptNews = { id: 'n3', personId: omar.id, personName: omar.displayName, kind: 'changed', was: 'send the deck by Thu, Nov 26', fix: 'deck by Friday please', needsAccept: true, at: '2026-11-25T17:12:00+04:00' }
export const newsFixLong: ReceiptNews = {
  ...newsFixMine,
  personName: longPerson.displayName,
  was: 'send the complete updated financial model with all appendices by Wed, Dec 30',
  fix: 'Could you send the model with the Q4 appendix and the cap table by the Friday after next, please?',
}
export const homeReceiptConfirmed = (): HomeRes => ({ ...homeLoops(), receiptNews: [newsConfirmed] })
export const homeReceiptFix = (): HomeRes => ({ ...homeLoops(), receiptNews: [newsFixMine, newsChangedTheirs] })
export const homeReceiptLong = (): HomeRes => ({ ...homeWorst(), receiptNews: [newsFixLong, { ...newsChangedTheirs, personName: longPerson.displayName, fix: newsFixLong.fix }] })
export const introLate: PromiseView = { ...intro, canNudge: true }
export const personNudge: PersonRes = { person: omar, youOwe: [deck], theyOwe: [introLate], kept: 1, total: 2, receiptNews: [newsConfirmed] }
export const draftNudge: ClosePrepareRes = {
  draftId: 'd-n',
  to: 'omar@acme.example',
  subject: 'Re: Coffee this week',
  firstLine: 'Hi Omar, a quick reminder about the intro to Sara from Wed, Nov 25.',
  file: null,
  files: [],
  fileShared: null,
}
