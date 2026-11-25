import type { Person } from '@handshake/shared'
import { App } from '../app.ts'
import type { Bridge, RawEvent } from '../bridge/types.ts'
import type { Env } from '../env.ts'
import { normalize } from '../input.ts'
import { LiveController } from '../live-controller.ts'
import type { Screen } from '../screens/base.ts'
import { CardScreen } from '../screens/card.ts'
import { CloseScreen, ReceiptScreen, UndoScreen } from '../screens/close.ts'
import { HomeScreen } from '../screens/home.ts'
import { LiveScreen } from '../screens/live.ts'
import { NoteScreen } from '../screens/note.ts'
import { PairScreen } from '../screens/pair.ts'
import { PersonScreen } from '../screens/person.ts'
import { ReviewScreen } from '../screens/review.ts'
import { AskScreen } from '../screens/ask.ts'
import { StatusScreen, ToastScreen } from '../screens/status.ts'
import { buildPage, renderTexts } from '../ui/layout.ts'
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

export const GALLERY: GalleryState[] = [
  // S0 PAIR
  { name: 'pair-loading', demo: false, make: app => new PairScreen(app) },
  { name: 'pair-code', demo: false, make: app => pair(app, {}) },
  {
    name: 'pair-long-host',
    demo: false,
    make: app => pair(app, { linkLabel: 'handshake-production-7f3a.up.railway.app/link' }),
  },
  { name: 'pair-offline', demo: false, make: app => pair(app, { code: null, note: 'Offline. Retrying...' }) },
  // S1 HOME
  { name: 'home-loading', make: app => ((app.lastHome = null), new HomeScreen(app)) },
  { name: 'home-now-omar', make: app => ((app.lastHome = F.home()), new HomeScreen(app)) },
  { name: 'home-loops', make: app => ((app.lastHome = F.homeLoops()), new HomeScreen(app)) },
  { name: 'home-kept', make: app => ((app.lastHome = F.homeKept()), new HomeScreen(app)) },
  { name: 'home-nothing-soon', make: app => ((app.lastHome = F.homeNothingSoon()), new HomeScreen(app)) },
  { name: 'home-empty', make: app => ((app.lastHome = F.homeEmpty()), new HomeScreen(app)) },
  { name: 'home-long', make: app => ((app.lastHome = F.homeWorst()), new HomeScreen(app)) },
  {
    name: 'home-offline',
    make: app => ((app.lastHome = F.homeLoops()), set(new HomeScreen(app), { offline: true })),
  },
  {
    name: 'home-live-account',
    demo: false,
    make: app => ((app.lastHome = { ...F.homeLoops(), demo: false }), new HomeScreen(app)),
  },
  // S2 LIVE
  { name: 'live-start', make: (app, env) => (live(app, env, {}, F.omar, 3000), new LiveScreen(app)) },
  {
    name: 'live-caught',
    make: (app, env) => (
      live(app, env, {
        tail: "Great, and I'll introduce you to Sara from our ops team.",
        counts: { meetings: 1, promises: 2 },
      }),
      new LiveScreen(app)
    ),
  },
  {
    name: 'live-reconnecting',
    make: (app, env) => (
      live(app, env, { tail: 'Tuesday at three works for me.', status: 'Reconnecting...' }),
      new LiveScreen(app)
    ),
  },
  {
    name: 'live-who',
    make: (app, env) => {
      live(app, env, {}, null, 12_000)
      const s = new LiveScreen(app)
      set(s, { recent: [F.omar, F.lina, F.youssef, F.sara] })
      const picker = (s as unknown as { picker: { set(n: number): void } }).picker
      picker.set(4)
      return s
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
  // S3 CONFLICT, S4 SLOT OK, S3b toast
  { name: 'conflict', make: (app, env) => (live(app, env), new CardScreen(app, F.conflict)) },
  {
    name: 'conflict-working',
    make: (app, env) => (live(app, env), set(new CardScreen(app, F.conflict), { pending: true })),
  },
  { name: 'conflict-no-free', make: (app, env) => (live(app, env), new CardScreen(app, F.conflictNoFree)) },
  { name: 'conflict-long', make: (app, env) => (live(app, env), new CardScreen(app, F.conflictWorst)) },
  { name: 'slot-ok', make: (app, env) => (live(app, env), new CardScreen(app, F.slotOk)) },
  {
    name: 'booked-toast',
    make: (app, env) => (
      live(app, env),
      new ToastScreen(app, ['DONE'], ['Booked Tue 4:00 PM with Omar', 'Invite goes out on review'], () => {})
    ),
  },
  {
    name: 'not-booked-toast',
    make: (app, env) => (
      live(app, env),
      new ToastScreen(app, ['NOT DONE'], ['Could not reach calendar. Not booked.'], () => {})
    ),
  },
  // S5 REVIEW
  { name: 'review', make: app => new ReviewScreen(app, 's', F.omar, F.reviewItems) },
  { name: 'review-full', make: app => new ReviewScreen(app, 's', F.omar, F.reviewFull) },
  {
    name: 'review-saving',
    make: app => set(new ReviewScreen(app, 's', F.omar, F.reviewItems), { saving: true }),
  },
  {
    name: 'review-error',
    make: app =>
      new ReviewScreen(app, 's', F.omar, F.reviewItems, 'Saved 2. 1 not saved. Hold to try again.'),
  },
  { name: 'review-empty', make: app => new ReviewScreen(app, 's', F.omar, []) },
  { name: 'review-no-person', make: app => new ReviewScreen(app, 's', null, F.reviewItems.slice(1)) },
  { name: 'review-long', make: app => new ReviewScreen(app, 's', F.longPerson, F.reviewFull) },
  {
    name: 'saved-toast',
    make: app => new ToastScreen(app, ['SAVED'], ['Saved 3. Reminder set for Thu.'], () => {}),
  },
  // S6 PERSON
  { name: 'person-loading', make: app => new PersonScreen(app, F.omar.id) },
  { name: 'person', make: app => set(new PersonScreen(app, F.omar.id), { data: F.personOmar }) },
  { name: 'person-empty', make: app => set(new PersonScreen(app, F.sara.id), { data: F.personEmpty }) },
  { name: 'person-long', make: app => set(new PersonScreen(app, F.longPerson.id), { data: F.personWorst }) },
  {
    name: 'person-error',
    make: app => set(new PersonScreen(app, F.omar.id), { error: 'Offline. Nothing changed.' }),
  },
  // S7 CLOSE, S8 UNDO, S10 RECEIPT
  { name: 'close-preparing', make: app => new CloseScreen(app, F.deck) },
  { name: 'close', make: app => set(new CloseScreen(app, F.deck), { draft: F.draft }) },
  { name: 'close-private-file', make: app => set(new CloseScreen(app, F.deck), { draft: F.draftPrivate }) },
  { name: 'close-no-file', make: app => set(new CloseScreen(app, F.deck), { draft: F.draftNoFile }) },
  { name: 'close-long', make: app => set(new CloseScreen(app, F.longPromise), { draft: F.draftWorst }) },
  {
    name: 'close-error',
    make: app => set(new CloseScreen(app, F.deck), { error: 'Google link expired. Nothing sent.' }),
  },
  { name: 'undo-2', make: app => new UndoScreen(app, F.deck, F.draft, new CloseScreen(app, F.deck)) },
  {
    name: 'undo-1',
    make: app => set(new UndoScreen(app, F.deck, F.draft, new CloseScreen(app, F.deck)), { remaining: 1 }),
  },
  {
    name: 'undo-cancelled',
    make: app =>
      set(new UndoScreen(app, F.deck, F.draft, new CloseScreen(app, F.deck)), {
        cancelled: true,
        done: true,
      }),
  },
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
  { name: 'status-offline', make: app => new StatusScreen(app, 'Offline. Showing saved data.') },
  {
    name: 'status-google-expired',
    make: app => new StatusScreen(app, 'Google link expired. Relink at handshake.up.railway.app/link'),
  },
  { name: 'status-start-failed', make: app => new StatusScreen(app, 'Could not start. Nothing recorded.') },
  { name: 'status-note-short', make: app => new StatusScreen(app, 'Too short. Nothing saved.') },
  {
    name: 'status-pending',
    make: app => new StatusScreen(app, 'Omar owes: intro to Sara\nPending. Gmail is checked every 5 min.'),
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
    const page = buildPage(renderTexts(screen.view(), app.demo), menuFor(screen.name, app.live !== null))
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
