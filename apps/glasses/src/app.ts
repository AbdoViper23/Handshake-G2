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
import { StatusScreen } from './screens/status.ts'
import { Store } from './state/store.ts'
import { buildPage, renderTexts, type Texts } from './ui/layout.ts'
import { MENU, menuFor } from './ui/menu.ts'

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
  lastHome: HomeRes | null = null
  live: LiveController | null = null
  private starting = false
  private stack: Screen[] = []
  private rendered: { screen: Screen | null; texts: Texts | null; menuKey: string } = { screen: null, texts: null, menuKey: '' }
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
    this.lastHome = p.lastHome
    this.bridge.onEvent(e => void this.onRaw(e))
    this.env.onVisible(() => void this.resume('visible'))
    const root: Screen = this.token ? new HomeScreen(this) : new PairScreen(this)
    this.stack = [root]
    await this.render() // createStartUpPage: must exist before audioControl (docs/05)
    await root.onEnter()
    if (this.token && p.liveSession) await this.resumeLive(p.liveSession)
    else if (this.token && p.pendingReview) await this.openPendingReview(p.pendingReview)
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

  /** S12: show what did not happen, then return. */
  showStatus(text: string): void {
    this.push(new StatusScreen(this, text))
  }

  showError(e: unknown, fallback = 'Something went wrong. Nothing changed.'): void {
    this.showStatus(e instanceof ApiFailure ? e.lens : fallback)
  }

  // ---------- rendering ----------

  /** Serialized: full rebuild on screen change, in-place upgrades for changed boxes otherwise. */
  render(): Promise<void> {
    this.renderChain = this.renderChain.then(() => this.renderNow()).catch(e => this.log(`render error: ${String(e)}`))
    return this.renderChain
  }

  private async renderNow(): Promise<void> {
    const s = this.top()
    if (!s) return
    const texts = renderTexts(s.view(), this.demo)
    const menu = menuFor(s.name, this.live !== null)
    const menuKey = menu.map(m => m.id).join(',')
    if (!this.created) {
      const code = await this.bridge.createStartUpPage(buildPage(texts, menu))
      if (code !== 0) {
        // Keep created=false so the next render retries; the mic needs the startup page (docs/05).
        this.log(`createStartUpPage failed: ${code}`)
        return
      }
      this.created = true
    } else if (this.rendered.screen !== s || this.rendered.menuKey !== menuKey || !this.rendered.texts) {
      await this.bridge.rebuildPage(buildPage(texts, menu))
    } else {
      const prev = this.rendered.texts
      if (prev.hdr !== texts.hdr) await this.bridge.upgradeText(1, 'hdr', texts.hdr)
      if (prev.body !== texts.body || prev.bodyColor !== texts.bodyColor)
        await this.bridge.upgradeText(2, 'body', texts.body, prev.bodyColor !== texts.bodyColor ? texts.bodyColor : undefined)
      if (prev.ftr !== texts.ftr) await this.bridge.upgradeText(3, 'ftr', texts.ftr)
    }
    this.rendered = { screen: s, texts, menuKey }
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
    }
  }

  // ---------- actions shared by screens ----------

  onLiveMessage(msg: LiveServerMsg): void {
    this.top()?.onLive(msg)
  }

  async startSession(counterpartHint?: string): Promise<void> {
    if (!this.token || this.live || this.starting) return
    this.starting = true
    try {
      const res = await this.api.startSession(counterpartHint)
      const live = new LiveController(this, res.sessionId, res.counterpart)
      this.live = live
      const { LiveScreen } = await import('./screens/live.ts')
      this.push(new LiveScreen(this))
      await live.begin()
    } catch (e) {
      this.live = null
      this.showError(e, 'Could not start. Nothing recorded.')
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
    } catch (e) {
      this.showError(e, 'Demo not available. Try again.')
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
    await Promise.all([this.store.setToken(null), this.store.setDemo(false), this.store.setLastHome(null), this.store.setLiveSession(null)])
    this.goHome()
  }

  private shutdownResources(): void {
    this.live?.stop()
    this.setAudioSink(null)
    void this.bridge.audioControl(false)
  }
}
