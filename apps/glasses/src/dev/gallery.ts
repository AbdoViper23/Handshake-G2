import type { ConflictCard, HomeRes, Person, PromiseView, SlotOkCard } from '@handshake/shared'
import { App } from '../app.ts'
import type { Bridge, RawEvent } from '../bridge/types.ts'
import type { Env } from '../env.ts'
import { normalize } from '../input.ts'
import { LiveController } from '../live-controller.ts'
import { Cursor, type Screen } from '../screens/base.ts'
import { AutoBookedScreen, CardScreen } from '../screens/card.ts'
import { CloseScreen, ReceiptScreen, UndoScreen } from '../screens/close.ts'
import { HomeScreen } from '../screens/home.ts'
import { LiveScreen } from '../screens/live.ts'
import { NoteScreen } from '../screens/note.ts'
import { PairScreen } from '../screens/pair.ts'
import { PersonScreen } from '../screens/person.ts'
import { FixScreen } from '../screens/fix.ts'
import { ReviewScreen } from '../screens/review.ts'
import { AskScreen } from '../screens/ask.ts'
import { OnboardingScreen } from '../screens/onboarding.ts'
import { CARD, KEPT, LIVE, MODE, PAIR, REVIEW, STATUS, ZERO } from '../ui/copy.ts'
import { StatusScreen, ToastScreen, WakeScreen } from '../screens/status.ts'
import { buildPage } from '../ui/layout.ts'
import { menuFor } from '../ui/menu.ts'
import * as F from './fixtures.ts'

// Dev-only lens gallery: every screen in every state, rendered from fixtures through the real screen code.
// Simulator: `npx evenhub-simulator "http://localhost:5173/?gallery"`, tap = next state, swipe up = previous.
// Tests import GALLERY to measure every state. Never shipped: main.ts loads it only in dev builds.

/** Fixed clock so timers and REC show stable values. */
export class GalleryEnv implements Env {
  t = Date.parse('2026-11-25T15:52:00+04:00')
  now = () => this.t
  setTimeout = () => 0
  clearTimeout = () => {}
  setInterval = () => 0
  clearInterval = () => {}
  onVisible = () => () => {}
}

export interface GalleryState {
  name: string
  demo?: boolean
  make(app: App, env: GalleryEnv): Screen
}

/** Writes private screen state (fixtures only). */
function set<T extends object>(obj: T, patch: Record<string, unknown>): T {
  Object.assign(obj as unknown as Record<string, unknown>, patch)
  return obj
}

function live(
  app: App,
  env: GalleryEnv,
  patch: Record<string, unknown> = {},
  counterpart: Person | null = F.omar,
  elapsedMs = 134_000,
): LiveController {
  const l = new LiveController(app, 'sess-1', counterpart)
  set(l, { startedAt: env.t - elapsedMs, ...patch })
  app.live = l
  return l
}

const pair = (app: App, p: Record<string, unknown>) =>
  set(new PairScreen(app), {
    code: '482913',
    pairId: 'x',
    linkLabel: 'handshake.up.railway.app/link',
    expiresAt: Date.now() + 600_000,
    ...p,
  })

const home =
  (h: HomeRes | null, patch: Record<string, unknown> = {}) =>
  (app: App) => ((app.lastHome = h), set(new HomeScreen(app), patch))
const card =
  (c: ConflictCard | SlotOkCard, patch: Record<string, unknown> = {}) =>
  (app: App, env: GalleryEnv) => (live(app, env), set(new CardScreen(app, c), patch))
const close = (p: PromiseView, patch: Record<string, unknown>) => (app: App) =>
  set(new CloseScreen(app, p), patch)
const undo = (patch: Record<string, unknown>) => (app: App, env: GalleryEnv) =>
  set(new UndoScreen(app, F.deck, F.draft, new CloseScreen(app, F.deck)), { startedAt: env.t, ...patch })
const onboarding = (cardIndex: number) => (app: App) => set(new OnboardingScreen(app), { card: cardIndex })
const tail = "Great, and I'll introduce you to Sara from our ops team."

const AUTO = {
  type: 'auto_resolved' as const,
  cardId: 'c1',
  heard: '4:00 PM',
  text: 'Booked Tue 4:00 PM with Omar\nInvite goes out on review',
  undoMs: 6000,
}

export const GALLERY: GalleryState[] = [
  // S0 PAIR and first run
  { name: 'pair-loading', demo: false, make: app => new PairScreen(app) },
  { name: 'pair-code', demo: false, make: app => pair(app, { note: PAIR.waiting }) },
  {
    name: 'pair-long-host',
    demo: false,
    make: app =>
      pair(app, { note: PAIR.waiting, linkLabel: 'handshake-production-7f3a.up.railway.app/link' }),
  },
  { name: 'pair-offline', demo: false, make: app => pair(app, { code: null, note: PAIR.offline }) },
  {
    name: 'pair-starting-demo',
    demo: false,
    make: app => pair(app, { note: PAIR.waiting, startingDemo: true }),
  },
  {
    name: 'linked-toast',
    demo: false,
    make: app =>
      new ToastScreen(
        app,
        [MODE.linked],
        [PAIR.linkedTitle, PAIR.linkedDetail],
        () => {},
        2500,
        PAIR.linkedFooter,
      ),
  },
  { name: 'onboarding-1', make: onboarding(0) },
  { name: 'onboarding-2', make: onboarding(1) },
  { name: 'onboarding-3', make: onboarding(2) },
  // S1 HOME
  { name: 'home-loading', make: home(null) },
  { name: 'home-now-omar', make: home(F.home()) },
  { name: 'home-loops', make: home(F.homeLoops()) },
  {
    name: 'home-loops-cursor',
    make: home(F.homeLoops(), { cursor: set(new Cursor(), { index: 1, count: 3 }) }),
  },
  { name: 'home-kept', make: home(F.homeKept()) },
  // D49 receipt answers
  { name: 'home-receipt-confirmed', make: home(F.homeReceiptConfirmed()) },
  { name: 'home-receipt-fix', make: home(F.homeReceiptFix()) },
  { name: 'home-receipt-long', make: home(F.homeReceiptLong()) },
  { name: 'home-nothing-soon', make: home(F.homeNothingSoon()) },
  { name: 'home-empty', make: home(F.homeEmpty()) },
  { name: 'home-long', make: home(F.homeWorst()) },
  { name: 'home-offline', make: home(F.homeLoops(), { offline: true }) },
  { name: 'home-live-account', demo: false, make: home({ ...F.homeLoops(), demo: false }) },
  { name: 'home-starting', make: app => ((app.starting = true), home(F.home())(app)) },
  // S2 LIVE
  { name: 'live-start', make: (app, env) => (live(app, env, {}, F.omar, 3000), new LiveScreen(app)) },
  {
    name: 'live-checking',
    make: (app, env) => (
      live(
        app,
        env,
        {
          tail: 'Can we follow up next week, Tuesday at three?',
          checking: 'Checking your calendar for Tue...',
        },
        F.omar,
        21_000,
      ),
      new LiveScreen(app)
    ),
  },
  {
    name: 'live-caught-ack',
    make: (app, env) => (
      live(app, env, {
        tail: "I'll send you the deck by Thursday.",
        counts: { meetings: 1, promises: 1 },
        caught: { text: 'deck by Thu', at: env.t - 1000 },
      }),
      new LiveScreen(app)
    ),
  },
  {
    name: 'live-caught',
    make: (app, env) => (live(app, env, { tail, counts: { meetings: 1, promises: 2 } }), new LiveScreen(app)),
  },
  {
    name: 'live-reconnecting',
    make: (app, env) => (
      live(app, env, { tail: 'Tuesday at three works for me.', status: LIVE.reconnecting }),
      new LiveScreen(app)
    ),
  },
  {
    name: 'live-who',
    make: (app, env) => {
      live(app, env, {}, null, 12_000)
      return set(new LiveScreen(app), {
        recent: [F.omar, F.lina, F.youssef, F.sara],
        picker: set(new Cursor(), { index: 0, count: 5 }),
      })
    },
  },
  {
    name: 'live-long-name',
    make: (app, env) => (
      live(
        app,
        env,
        {
          tail: 'Let us circle back after the board meeting next quarter, okay?',
          counts: { meetings: 0, promises: 1 },
        },
        F.longPerson,
        3_599_000,
      ),
      new LiveScreen(app)
    ),
  },
  {
    name: 'live-ending',
    make: (app, env) => (
      live(app, env, { ending: true, counts: { meetings: 1, promises: 2 } }),
      new LiveScreen(app)
    ),
  },
  // S3 CONFLICT, S4 SLOT OK, S3b toasts
  { name: 'conflict', make: card(F.conflict) },
  { name: 'conflict-cursor', make: card(F.conflict, { cursor: set(new Cursor(), { index: 3, count: 4 }) }) },
  { name: 'conflict-working', make: card(F.conflict, { chosen: F.conflict.options[0] }) },
  { name: 'conflict-no-free', make: card(F.conflictNoFree) },
  {
    name: 'conflict-long',
    make: (app, env) => (live(app, env, {}, F.longPerson), new CardScreen(app, F.conflictWorst)),
  },
  { name: 'slot-ok', make: card(F.slotOk) },
  {
    name: 'booked-toast',
    make: (app, env) => (
      live(app, env),
      new ToastScreen(
        app,
        [MODE.booked, 'REC 02:14'],
        [
          'Booked Tue 4:00 PM with Omar',
          `${CARD.resultLine('Invite goes out on review')} ${CARD.untouched('book_free', 'Sara')}`,
        ],
        () => {},
        2500,
        CARD.toastFooter,
      )
    ),
  },
  // D48 zero-touch: the conversation agreed, it booked itself, 6 s to undo
  {
    name: 'auto-booked',
    make: (app, env) => (live(app, env), new AutoBookedScreen(app, AUTO)),
  },
  {
    name: 'auto-booked-undoing',
    make: (app, env) => (live(app, env), set(new AutoBookedScreen(app, AUTO), { undoing: true })),
  },
  {
    name: 'auto-booked-long',
    make: (app, env) => (
      live(app, env, {}, F.longPerson),
      new AutoBookedScreen(app, {
        ...AUTO,
        heard: '12:30 PM',
        text: 'Booked Wed 12:30 PM with Maximilian\nInvite goes out on review',
      })
    ),
  },
  {
    name: 'auto-undo-failed',
    make: (app, env) => (
      live(app, env),
      new ToastScreen(app, [MODE.notDone, 'REC 02:14'], ['Could not reach calendar. Still booked.'], () => {}, 2500, CARD.toastFooter)
    ),
  },
  { name: 'zero-touch-on', make: app => new ToastScreen(app, [MODE.settings], [ZERO.on, ZERO.onDetail], () => {}, 2500, ZERO.footer) },
  { name: 'zero-touch-off', make: app => new ToastScreen(app, [MODE.settings], [ZERO.off, ZERO.offDetail], () => {}, 2500, ZERO.footer) },
  {
    name: 'kept-toast',
    make: (app, env) => (
      live(app, env),
      new ToastScreen(
        app,
        [MODE.noChange, 'REC 02:14'],
        ['Kept Sara. Nothing booked.', ''],
        () => {},
        2500,
        CARD.toastFooter,
      )
    ),
  },
  {
    name: 'not-booked-toast',
    make: (app, env) => (
      live(app, env),
      new ToastScreen(
        app,
        [MODE.notBooked, 'REC 02:14'],
        ['Could not reach calendar. Not booked.', ''],
        () => {},
        2500,
        CARD.toastFooter,
      )
    ),
  },
  // S5 REVIEW
  { name: 'review', make: app => new ReviewScreen(app, 's', F.omar, F.reviewItems) },
  { name: 'review-full', make: app => new ReviewScreen(app, 's', F.omar, F.reviewFull) },
  { name: 'review-receipt', make: app => new ReviewScreen(app, 's', F.omar, F.reviewWithReceipt) },
  {
    name: 'review-receipt-selected',
    make: app => set(new ReviewScreen(app, 's', F.omar, F.reviewWithReceipt), { cursor: set(new Cursor(), { index: 3, count: 4 }) }),
  },
  { name: 'review-full-receipt-long', make: app => new ReviewScreen(app, 's', F.longPerson, F.reviewFullReceipt) },
  {
    name: 'review-unsure-selected',
    make: app =>
      set(new ReviewScreen(app, 's', F.omar, F.reviewFull), {
        cursor: set(new Cursor(), { index: 3, count: 5 }),
      }),
  },
  {
    name: 'review-saving',
    make: app => set(new ReviewScreen(app, 's', F.omar, F.reviewItems), { saving: true }),
  },
  {
    name: 'review-error',
    make: app =>
      new ReviewScreen(app, 's', F.omar, F.reviewItems.slice(1), 'Saved 1. 2 not saved. Hold to try again.'),
  },
  { name: 'review-empty', make: app => new ReviewScreen(app, 's', F.omar, []) },
  { name: 'review-no-person', make: app => new ReviewScreen(app, 's', null, F.reviewItems.slice(1)) },
  {
    name: 'review-note-heard',
    make: app =>
      new ReviewScreen(
        app,
        's',
        F.omar,
        F.reviewItems.slice(1, 2),
        null,
        'Met Omar, I promised to send him the deck by Thursday.',
      ),
  },
  { name: 'review-long', make: app => new ReviewScreen(app, 's', F.longPerson, F.reviewFull) },
  {
    name: 'saved-toast',
    make: app =>
      new ToastScreen(
        app,
        [MODE.saved],
        ['Saved 3. Reminder set for Thu. Receipt sent to Omar.', 'Invite sent to Omar'],
        () => {},
        2500,
        REVIEW.savedFooter,
      ),
  },
  // S6 PERSON
  { name: 'person-loading', make: app => new PersonScreen(app, F.omar.id, F.omar.displayName) },
  {
    name: 'person',
    make: app =>
      set(new PersonScreen(app, F.omar.id), {
        data: F.personOmar,
        cursor: set(new Cursor(), { index: 0, count: 2 }),
      }),
  },
  { name: 'person-empty', make: app => set(new PersonScreen(app, F.sara.id), { data: F.personEmpty }) },
  { name: 'person-kept', make: app => set(new PersonScreen(app, F.omar.id), { data: F.personKept }) },
  {
    name: 'person-nudge',
    make: app => set(new PersonScreen(app, F.omar.id), { data: F.personNudge, cursor: set(new Cursor(), { index: 1, count: 2 }) }),
  },
  { name: 'fix-accept', make: app => new FixScreen(app, F.newsFixMine) },
  { name: 'fix-accept-busy', make: app => set(new FixScreen(app, F.newsFixMine), { busy: true }) },
  { name: 'fix-accept-long', make: app => new FixScreen(app, F.newsFixLong) },
  { name: 'fix-updated', make: app => new ToastScreen(app, [MODE.updated], ['Due date now Fri.'], () => {}, 2500) },
  { name: 'fix-kept-yours', make: app => new ToastScreen(app, [MODE.noChange], ['Kept yours. Nothing changed.'], () => {}, 2500) },
  // D47: first open after the verifier closed a promise
  {
    name: 'verified-toast',
    make: app =>
      new ToastScreen(app, [MODE.kept], [KEPT.title(F.keptIntro), KEPT.detail(F.keptIntro)], () => {}, 2500, KEPT.footer),
  },
  {
    name: 'verified-toast-mine',
    make: app =>
      new ToastScreen(app, [MODE.kept], [KEPT.title(F.keptPricing), KEPT.detail(F.keptPricing)], () => {}, 2500, KEPT.footer),
  },
  {
    name: 'verified-toast-long',
    make: app => {
      const p = F.personWorst.keptItems![0]!
      return new ToastScreen(app, [MODE.kept], [KEPT.title(p), KEPT.detail(p)], () => {}, 2500, KEPT.footer)
    },
  },
  {
    name: 'person-long',
    make: app =>
      set(new PersonScreen(app, F.longPerson.id), {
        data: F.personWorst,
        cursor: set(new Cursor(), { index: 0, count: 4 }),
      }),
  },
  {
    name: 'person-error',
    make: app =>
      set(new PersonScreen(app, F.omar.id, F.omar.displayName), { error: 'Offline. Could not load.' }),
  },
  {
    name: 'person-pending',
    make: app =>
      new StatusScreen(
        app,
        'Omar owes: intro to Sara\nNot kept yet. Gmail is checked every 5 minutes.',
        MODE.waiting,
      ),
  },
  // S7 CLOSE, S8 UNDO, S10 RECEIPT
  { name: 'close-preparing', make: close(F.deck, {}) },
  { name: 'close', make: close(F.deck, { draft: F.draft }) },
  { name: 'nudge', make: app => set(new CloseScreen(app, F.introLate, 'nudge'), { draft: F.draftNudge }) },
  { name: 'nudge-preparing', make: app => set(new CloseScreen(app, F.introLate, 'nudge'), { busy: true }) },
  {
    name: 'nudge-sent',
    make: app => new ReceiptScreen(app, { nudge: true, to: 'omar@acme.example', object: 'intro to Sara', personName: 'Omar Said' }),
  },
  { name: 'close-holding', make: close(F.deck, { draft: F.draft, holding: true }) },
  { name: 'close-private-file', make: close(F.deck, { draft: F.draftPrivate }) },
  { name: 'close-no-file', make: close(F.deck, { draft: F.draftNoFile }) },
  { name: 'close-long', make: close(F.longPromise, { draft: F.draftWorst }) },
  {
    name: 'close-error',
    make: close(F.deck, { error: 'Google link expired. Relink at handshake.up.railway.app/link' }),
  },
  { name: 'undo-2', make: undo({}) },
  { name: 'undo-1', make: (app, env) => undo({ startedAt: env.t - 1250 })(app, env) },
  { name: 'undo-cancelled', make: undo({ cancelled: true, done: true }) },
  {
    name: 'receipt',
    make: app =>
      new ReceiptScreen(app, {
        to: 'omar@acme.example',
        object: 'deck',
        personName: 'Omar Said',
        kept: 2,
        total: 2,
      }),
  },
  {
    name: 'receipt-long',
    make: app =>
      new ReceiptScreen(app, {
        to: F.longPerson.email!,
        object: F.longPromise.object,
        personName: F.longPerson.displayName,
        kept: 120,
        total: 125,
      }),
  },
  // S9 QUICK NOTE
  {
    name: 'note-hold',
    make: (app, env) => set(new NoteScreen(app, { viaMenu: false }), { startedAt: env.t - 4000 }),
  },
  {
    name: 'note-menu',
    make: (app, env) => set(new NoteScreen(app, { viaMenu: true }), { startedAt: env.t - 12_000 }),
  },
  {
    name: 'note-processing',
    make: app => set(new NoteScreen(app, { viaMenu: false }), { state: 'processing' }),
  },
  // S11 ASK
  { name: 'ask-listening', make: app => new AskScreen(app, F.omar.id) },
  { name: 'ask-thinking', make: app => set(new AskScreen(app, F.omar.id), { state: 'thinking' }) },
  {
    name: 'ask-answer',
    make: app =>
      set(new AskScreen(app, F.omar.id), {
        state: 'answer',
        answer: {
          lines: ['You promised Omar:', 'deck by Thu (1d late)'],
          sourceLabel: 'session Nov 25, 4:10 PM',
        },
      }),
  },
  {
    name: 'ask-error',
    make: app =>
      set(new AskScreen(app, F.omar.id), { state: 'answer', error: 'Could not answer. Try again.' }),
  },
  // S12 STATUS
  {
    name: 'status-offline',
    make: app => new StatusScreen(app, 'Offline. Showing saved data.', MODE.offline),
  },
  {
    name: 'status-google-expired',
    make: app => new StatusScreen(app, 'Google link expired. Relink at handshake.up.railway.app/link'),
  },
  { name: 'status-start-failed', make: app => new StatusScreen(app, STATUS.startFailed) },
  { name: 'status-note-short', make: app => new StatusScreen(app, STATUS.tooShort, MODE.notSaved) },
  { name: 'status-send-failed', make: app => new StatusScreen(app, STATUS.sendFailed, MODE.notSent) },
  { name: 'status-waking', make: app => new WakeScreen(app) },
  {
    name: 'status-waking-retry',
    make: app => {
      const w = new WakeScreen(app)
      w.tries = 4
      return w
    },
  },
]

/** A detached App for rendering fixtures: no network (every call fails), fixed clock, never started. */
export function galleryApp(bridge: Bridge, env = new GalleryEnv()): { app: App; env: GalleryEnv } {
  const fetchImpl = (async () => {
    throw new Error('gallery: no network')
  }) as typeof fetch
  const app = new App({
    bridge,
    env,
    apiBase: 'http://gallery.invalid',
    wsUrl: 'ws://gallery.invalid',
    fetchImpl,
  })
  app.token = 'gallery'
  return { app, env }
}

/** Builds one state on a fresh App: the screen, its demo flag and whether a live session is running. */
export function buildState(bridge: Bridge, st: GalleryState): { app: App; screen: Screen } {
  const { app, env } = galleryApp(bridge)
  app.demo = st.demo ?? true
  const screen = st.make(app, env)
  return { app, screen }
}

/** Runs the gallery on a bridge: tap = next, swipe up = previous, swipe down = next. Logs "GALLERY i/N name". */
export async function runGallery(
  bridge: Bridge,
  start = '',
  log: (m: string) => void = m => console.info(m),
): Promise<void> {
  let i = Math.max(
    0,
    GALLERY.findIndex(s => s.name === start),
  )
  let created = false
  const show = async () => {
    const st = GALLERY[i]!
    const { app, screen } = buildState(bridge, st)
    const page = buildPage(screen.view(), app.demo, menuFor(screen.name, app.live !== null))
    if (!created) {
      created = (await bridge.createStartUpPage(page)) === 0
    } else await bridge.rebuildPage(page)
    log(`GALLERY ${i + 1}/${GALLERY.length} ${st.name}`)
  }
  bridge.onEvent((e: RawEvent) => {
    const inp = normalize(e)
    if (!inp) return
    if (inp.type === 'tap' || inp.type === 'down') i = (i + 1) % GALLERY.length
    else if (inp.type === 'up') i = (i - 1 + GALLERY.length) % GALLERY.length
    else return
    void show()
  })
  await show()
}
