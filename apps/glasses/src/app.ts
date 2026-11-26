import type { HomeRes, LiveServerMsg } from '@handshake/shared'
import type { Bridge, RawEvent } from './bridge/types.ts'
import type { Env } from './env.ts'
import { HoldTracker, normalize, type Input } from './input.ts'
import { LiveController } from './live-controller.ts'
import { Api, ApiFailure } from './net/api.ts'
import type { Screen } from './screens/base.ts'
import { HomeScreen } from './screens/home.ts'
import { NoteScreen } from './screens/note.ts'
import { PairScreen } from './screens/pair.ts'
import { ReviewScreen } from './screens/review.ts'
import { OnboardingScreen } from './screens/onboarding.ts'
import { StatusScreen, ToastScreen, WakeScreen } from './screens/status.ts'
import { Store } from './state/store.ts'
import type { PageSpec } from './bridge/types.ts'
import { buildPage, layoutKey } from './ui/layout.ts'
import { KEPT, MODE, PAIR, STATUS, ZERO } from './ui/copy.ts'
import { MENU, menuFor } from './ui/menu.ts'

/** Cold start (D44): Render free spins down after 15 min idle and takes about a minute to come back. */
export const WAKE = {
  /** /healthz slower than this shows "Waking up the server...". */
  slowMs: 3000,
  /** Give up and show the offline view after this long. */
  maxMs: 90_000,
  /** One probe may wait this long: a waking server holds the request open. */
  attemptMs: 15_000,
  /** Pause between probes (the last value repeats). */
  backoffMs: [2000, 4000, 8000, 15_000],
} as const

export interface AppDeps {
  bridge: Bridge
  env: Env
  apiBase: string
  wsUrl: string
  fetchImpl?: typeof fetch
  WebSocketImpl?: typeof WebSocket
  log?: (msg: string) => void
}

/** Router + render loop + input dispatch. Pure TypeScript: runs on the glasses, in /preview and in Node tests. */
export class App {
  readonly bridge: Bridge
  readonly env: Env
  readonly api: Api
  readonly store: Store
  readonly holds: HoldTracker
  token: string | null = null
  demo = false
  onboarded = false
  /** D48 zero-touch agreement, from the contextual menu (persisted). */
  zeroTouch = true
  /** Promise ids whose Kept toast was already shown (D47). */
  private seenKept = new Set<string>()
  lastHome: HomeRes | null = null
  live: LiveController | null = null
  /** A session is being started (Home shows it at once, before the server answers). */
  starting = false
  private stack: Screen[] = []
  private rendered: { screen: Screen | null; page: PageSpec | null; key: string } = {
    screen: null,
    page: null,
    key: '',
  }
  private created = false
  private renderChain: Promise<void> = Promise.resolve()
  private audioSink: ((pcm: Uint8Array) => void) | null = null

  constructor(readonly deps: AppDeps) {
    this.bridge = deps.bridge
    this.env = deps.env
    this.api = new Api(deps.apiBase, () => this.token, deps.fetchImpl)
    this.store = new Store(deps.bridge)
    this.holds = new HoldTracker(deps.env)
  }

  log(msg: string): void {
    this.deps.log?.(msg)
  }

  // ---------- lifecycle ----------

  async start(): Promise<void> {
    const p = await this.store.load()
    this.token = p.token
    this.demo = p.demo
    this.onboarded = p.onboarded
    this.seenKept = new Set(p.seenKept)
    this.zeroTouch = p.zeroTouch
    this.lastHome = p.lastHome
    this.bridge.onEvent(e => void this.onRaw(e))
    this.env.onVisible(() => void this.resume('visible'))
    const root: Screen = this.token ? new HomeScreen(this) : new PairScreen(this)
    this.stack = [root]
    await this.render() // createStartUpPage: must exist before audioControl (docs/05)
    if (!(await this.wake())) await root.onEnter()
    if (this.token && p.liveSession) await this.resumeLive(p.liveSession)
    else if (this.token && p.pendingReview) await this.openPendingReview(p.pendingReview)
  }

  /**
   * Cold start (D44): probe /healthz. Answered within 3 s: nothing shows. Otherwise "Waking up the server..." and
   * retries with backoff (never a tight loop) for up to 90 s; then the root shows its normal offline state.
   * Returns true when the wake screen was shown (leaving it already re-entered the root screen).
   */
  private async wake(): Promise<boolean> {
    const t0 = this.env.now()
    const w: { screen: WakeScreen | null } = { screen: null }
    const show = () => {
      if (w.screen) return
      w.screen = new WakeScreen(this)
      this.push(w.screen)
    }
    const slow = this.env.setTimeout(show, WAKE.slowMs)
    const left = () => WAKE.maxMs - (this.env.now() - t0)
    try {
      for (let attempt = 0; ; attempt++) {
        if (await this.ping(Math.max(500, Math.min(WAKE.attemptMs, left())))) break
        show() // a fast failure also means "not up yet"
        const screen = w.screen as WakeScreen | null
        if (!screen || screen.skipped) break
        const wait = Math.min(WAKE.backoffMs[Math.min(attempt, WAKE.backoffMs.length - 1)] ?? 15_000, left())
        if (wait <= 0) break
        await screen.sleep(wait)
        if (screen.skipped || left() <= 0) break
        screen.tries = attempt + 2
        await this.render()
      }
    } finally {
      this.env.clearTimeout(slow)
    }
    if (!w.screen) return false
    if (this.top() === w.screen) this.back()
    return true
  }

  /** One /healthz probe, bounded on the app clock. */
  private ping(ms: number): Promise<boolean> {
    return new Promise(resolve => {
      const h = this.env.setTimeout(() => resolve(false), ms)
      void this.api.health(ms).then(
        () => true,
        () => false,
      ).then(ok => {
        this.env.clearTimeout(h)
        resolve(ok)
      })
    })
  }

  /** Resume after WebView suspension (D15): visibilitychange, socket drop or cold boot. Never on events 4/5. */
  async resume(reason: 'visible' | 'drop'): Promise<void> {
    this.log(`resume:${reason}`)
    if (this.live) this.live.reconnect()
    else await this.top()?.onEnter()
    this.rendered.screen = null // force a full rebuild from current state
    await this.render()
  }

  private async resumeLive(sessionId: string): Promise<void> {
    const live = new LiveController(this, sessionId, null)
    this.live = live
    const { LiveScreen } = await import('./screens/live.ts')
    this.push(new LiveScreen(this))
    live.reconnect()
  }

  async openPendingReview(sessionId: string): Promise<void> {
    try {
      const r = await this.api.review(sessionId)
      this.push(new ReviewScreen(this, r.sessionId, r.counterpart, r.items))
    } catch (e) {
      if (e instanceof ApiFailure && e.status === 404) await this.store.setPendingReview(null)
    }
  }

  // ---------- navigation ----------

  top(): Screen | undefined {
    return this.stack[this.stack.length - 1]
  }
  isRoot(s: Screen): boolean {
    return this.stack[0] === s
  }
  get depth(): number {
    return this.stack.length
  }

  push(s: Screen): void {
    this.top()?.onExit()
    this.stack.push(s)
    this.renderThenEnter(s)
  }

  /**
   * Replaces `expected` with `next`. Does nothing when `expected` is no longer on top: a late async result
   * must never replace a screen the user already left (P2 review).
   */
  replace(expected: Screen, next: Screen): void {
    if (this.top() !== expected) return
    this.stack.pop()?.onExit()
    this.stack.push(next)
    this.renderThenEnter(next)
  }

  back(): void {
    if (this.stack.length <= 1) return
    this.stack.pop()?.onExit()
    const t = this.top()
    if (t) this.renderThenEnter(t)
  }

  private renderThenEnter(s: Screen): void {
    void this.render().then(() => {
      if (this.top() === s) return s.onEnter()
    })
  }

  /** Go to Home (or Pair when not linked) and refresh it. */
  goHome(): void {
    for (const s of this.stack.slice(1).reverse()) s.onExit()
    const root = this.stack[0]
    if (this.token && !(root instanceof HomeScreen)) {
      root?.onExit()
      this.stack = [new HomeScreen(this)]
    } else if (!this.token && !(root instanceof PairScreen)) {
      root?.onExit()
      this.stack = [new PairScreen(this)]
    } else {
      this.stack = root ? [root] : []
    }
    const t = this.top()
    if (t) this.renderThenEnter(t)
  }

  /** S12: show what did not happen, then return. `mode` is the header word (default NOT DONE). */
  showStatus(text: string, mode?: string): void {
    this.push(new StatusScreen(this, text, mode))
  }

  /**
   * D47: the first time the app opens after the verifier closed a promise, a short Kept toast says so with its
   * evidence. Each promise is announced once per device. Returns true when a toast was pushed.
   */
  async announceKept(h: HomeRes): Promise<boolean> {
    const fresh = h.recentlyKept.filter(p => !this.seenKept.has(p.id))
    if (fresh.length === 0) return false
    for (const p of h.recentlyKept) this.seenKept.add(p.id)
    await this.store.setSeenKept([...this.seenKept])
    const p = fresh[0]!
    this.push(new ToastScreen(this, [MODE.kept], [KEPT.title(p), KEPT.detail(p)], () => this.back(), 2500, KEPT.footer))
    return true
  }

  /** First run: the 3 gesture cards on top of Home, once per device (persisted). */
  maybeOnboard(): void {
    if (this.onboarded || !this.token) return
    this.onboarded = true
    this.push(new OnboardingScreen(this))
  }

  /** Pairing claimed on the companion page: confirm on the lens, then Home and the first-run cards. */
  async linked(deviceToken: string): Promise<void> {
    this.token = deviceToken
    this.demo = false
    await Promise.all([this.store.setToken(deviceToken), this.store.setDemo(false)])
    this.goHome()
    this.push(
      new ToastScreen(
        this,
        [MODE.linked],
        [PAIR.linkedTitle, PAIR.linkedDetail],
        () => {
          this.back()
          this.maybeOnboard()
        },
        2500,
        PAIR.linkedFooter,
      ),
    )
  }

  showError(e: unknown, fallback: string = STATUS.generic): void {
    this.showStatus(e instanceof ApiFailure ? e.lens : fallback)
  }

  // ---------- rendering ----------

  /** Serialized: full rebuild on screen change, in-place upgrades for changed boxes otherwise. */
  render(): Promise<void> {
    this.renderChain = this.renderChain
      .then(() => this.renderNow())
      .catch(e => this.log(`render error: ${String(e)}`))
    return this.renderChain
  }

  private async renderNow(): Promise<void> {
    const s = this.top()
    if (!s) return
    const page = buildPage(s.view(), this.demo, menuFor(s.name, this.live !== null))
    const key = `${layoutKey(page)}#${page.menu.map(m => m.id).join(',')}`
    if (!this.created) {
      const code = await this.bridge.createStartUpPage(page)
      if (code !== 0) {
        // Keep created=false so the next render retries; the mic needs the startup page (docs/05).
        this.log(`createStartUpPage failed: ${code}`)
        return
      }
      this.created = true
    } else if (this.rendered.screen !== s || this.rendered.key !== key || !this.rendered.page) {
      // Screen change or new structure: one rebuild (re-sends the menu).
      await this.bridge.rebuildPage(page)
    } else {
      // Same structure: flicker-free upgrades of only the containers whose text or brightness changed.
      const prev = new Map(this.rendered.page.boxes.map(b => [b.id, b]))
      for (const b of page.boxes) {
        const p = prev.get(b.id)
        if (p && (p.content !== b.content || p.color !== b.color))
          await this.bridge.upgradeText(b.id, b.name, b.content, p.color !== b.color ? b.color : undefined)
      }
    }
    this.rendered = { screen: s, page, key }
  }

  // ---------- input ----------

  /** Audio goes to whoever holds the mic (live session or quick note). */
  setAudioSink(sink: ((pcm: Uint8Array) => void) | null): void {
    this.audioSink = sink
  }

  private async onRaw(e: RawEvent): Promise<void> {
    if (e.audioEvent?.audioPcm) {
      this.audioSink?.(e.audioEvent.audioPcm)
      return
    }
    const input = normalize(e)
    if (input) await this.dispatch(input)
  }

  async dispatch(i: Input): Promise<void> {
    const s = this.top()
    if (!s) return
    switch (i.type) {
      case 'menu':
        this.holds.cancel()
        await this.onMenu(i.itemId)
        return
      case 'fgEnter':
      case 'fgExit':
        // Also fired around the contextual menu: cancel holds, never rebuild or re-arm the mic (D15).
        this.holds.cancel()
        return
      case 'exit':
        this.shutdownResources()
        return
      case 'double':
        if (this.isRoot(s)) {
          // Root-page exit contract (Hard rule 7): system confirm dialog, never mode 0, never a custom dialog.
          await this.bridge.shutDown(1)
          return
        }
        await s.onInput(i)
        return
      case 'tap':
        this.holds.tap()
        await s.onInput(i)
        return
      case 'holdStart':
        this.holds.start(() => void this.top()?.onHoldArmed())
        return
      case 'holdEnd': {
        const r = this.holds.release()
        if (r) await this.top()?.onHoldEnd(r)
        return
      }
      default:
        await s.onInput(i)
    }
  }

  private async onMenu(itemId: number): Promise<void> {
    if (this.top()?.onMenu(itemId)) return
    switch (itemId) {
      case MENU.startSession.id:
        await this.startSession()
        return
      case MENU.endSession.id:
        this.live?.end()
        return
      case MENU.quickNote.id:
        // The mic belongs to the live session while one runs.
        if (this.token && !this.live) this.push(new NoteScreen(this, { viaMenu: true }))
        return
      case MENU.demoToggle.id:
        await (this.demo ? this.leaveDemo() : this.enterDemo())
        return
      case MENU.unlink.id:
        await this.unlink()
        return
      case MENU.zeroTouch.id:
        await this.toggleZeroTouch()
        return
    }
  }

  /** D48: flip zero-touch, persist it, tell a running session, and say what it now does. */
  async toggleZeroTouch(): Promise<void> {
    this.zeroTouch = !this.zeroTouch
    await this.store.setZeroTouch(this.zeroTouch)
    this.live?.sendSettings()
    const lines = this.zeroTouch ? [ZERO.on, ZERO.onDetail] : [ZERO.off, ZERO.offDetail]
    this.push(new ToastScreen(this, [MODE.settings], lines, () => this.back(), 2500, ZERO.footer))
  }

  // ---------- actions shared by screens ----------

  onLiveMessage(msg: LiveServerMsg): void {
    this.top()?.onLive(msg)
  }

  async startSession(counterpartHint?: string): Promise<void> {
    if (!this.token || this.live || this.starting) return
    this.starting = true
    void this.render()
    try {
      const res = await this.api.startSession(counterpartHint)
      const live = new LiveController(this, res.sessionId, res.counterpart)
      this.live = live
      const { LiveScreen } = await import('./screens/live.ts')
      this.push(new LiveScreen(this))
      await live.begin()
    } catch (e) {
      this.live = null
      this.showError(e, STATUS.startFailed)
    } finally {
      this.starting = false
    }
  }

  async enterDemo(): Promise<void> {
    try {
      const res = await this.api.demoSession()
      this.token = res.deviceToken
      this.demo = true
      await Promise.all([this.store.setToken(res.deviceToken), this.store.setDemo(true)])
      this.goHome()
      this.maybeOnboard()
    } catch (e) {
      this.showError(e, STATUS.demoUnavailable)
    }
  }

  async leaveDemo(): Promise<void> {
    await this.clearLink()
  }

  async unlink(): Promise<void> {
    if (!this.token) return
    try {
      await this.api.unlink()
    } catch {
      // Unlinking locally is still correct: the token is dropped from this device either way.
    }
    await this.clearLink()
  }

  private async clearLink(): Promise<void> {
    this.live?.stop()
    this.live = null
    this.token = null
    this.demo = false
    this.lastHome = null
    await Promise.all([
      this.store.setToken(null),
      this.store.setDemo(false),
      this.store.setLastHome(null),
      this.store.setLiveSession(null),
    ])
    this.goHome()
  }

  private shutdownResources(): void {
    this.live?.stop()
    this.setAudioSink(null)
    void this.bridge.audioControl(false)
  }
}
