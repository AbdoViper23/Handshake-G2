import type { Card, LiveServerMsg, Person } from '@handshake/shared'
import type { App } from './app.ts'
import { LiveClient } from './net/live.ts'
import { LIVE } from './ui/copy.ts'

const GRACE_MS = 120_000 // server keeps the session 120 s after a disconnect (docs/04)
/** How long "Caught: ..." stays on the Live screen. */
export const CAUGHT_MS = 5000

/** Owns one live session on the glasses side: socket, mic, transcript tail, counters, cards. */
export class LiveController {
  counterpart: Person | null
  readonly startedAt: number
  tail = ''
  counts = { meetings: 0, promises: 0 }
  ending = false
  status: string | null = null
  /** "Checking your calendar for Tue..." from the moment a date is heard until the card or a clear. */
  checking: string | null = null
  /** Last thing caught, shown as "Caught: ..." for CAUGHT_MS without taking focus. */
  caught: { text: string; at: number } | null = null
  private client: LiveClient | null = null
  private stopped = false
  private dropStartedAt: number | null = null
  private retry = 0
  private retryTimer: unknown = null
  private lastTailRender = 0
  private tailTimer: unknown = null

  constructor(
    private readonly app: App,
    readonly sessionId: string,
    counterpart: Person | null,
  ) {
    this.counterpart = counterpart
    this.startedAt = app.env.now()
  }

  async begin(): Promise<void> {
    await this.app.store.setLiveSession(this.sessionId)
    this.connect()
    await this.armMic()
  }

  private connect(): void {
    if (!this.app.token) return
    this.client = new LiveClient(
      this.app.deps.wsUrl,
      this.app.token,
      this.sessionId,
      { onMessage: m => this.onMessage(m), onDrop: () => this.onDrop() },
      this.app.deps.WebSocketImpl,
    )
    this.client.connect()
  }

  private async armMic(): Promise<void> {
    this.app.setAudioSink(pcm => this.client?.sendPcm(pcm))
    if (!this.ending) await this.app.bridge.audioControl(true)
  }

  /** Resume (D15): re-open the socket with the same sessionId and re-arm the mic. */
  reconnect(): void {
    if (this.stopped) return
    if (this.retryTimer !== null) this.app.env.clearTimeout(this.retryTimer)
    this.retryTimer = null
    this.client?.close()
    this.connect()
    void this.armMic()
  }

  private onDrop(): void {
    if (this.stopped) return
    const now = this.app.env.now()
    this.dropStartedAt ??= now
    if (now - this.dropStartedAt > GRACE_MS) {
      // Server auto-ends after the grace period and keeps a review for the next open.
      void this.app.store.setPendingReview(this.sessionId)
      this.stop()
      this.app.goHome()
      return
    }
    this.status = LIVE.reconnecting
    void this.app.render()
    const delay = Math.min(30_000, 1000 * 2 ** this.retry++)
    this.retryTimer = this.app.env.setTimeout(() => this.reconnect(), delay)
  }

  private onMessage(m: LiveServerMsg): void {
    switch (m.type) {
      case 'ready':
        this.dropStartedAt = null
        this.retry = 0
        this.status = null
        if (m.counterpart) this.counterpart = m.counterpart
        this.sendSettings()
        break
      case 'transcript':
        this.tail = m.text
        this.throttledRender()
        return
      case 'counts':
        this.counts = { meetings: m.meetings, promises: m.promises }
        if (m.last) this.caught = { text: m.last, at: this.app.env.now() }
        break
      case 'checking':
        this.checking = m.text
        break
      case 'card':
        this.checking = null
        void this.showCard(m.card)
        return
      case 'auto_resolved':
        this.checking = null
        void this.showAutoBooked(m)
        return
      case 'auto_undone':
        break
      case 'review':
        void this.finish(m)
        return
      case 'status':
        this.status = m.text
        break
      case 'error':
        this.status = m.text
        break
      case 'card_result':
        break
    }
    this.app.onLiveMessage(m)
    void this.app.render()
  }

  /** Transcript tail: at most one update every 500 ms (docs/03 S2). */
  private throttledRender(): void {
    const now = this.app.env.now()
    const wait = 500 - (now - this.lastTailRender)
    if (wait <= 0) {
      this.lastTailRender = now
      void this.app.render()
    } else if (this.tailTimer === null) {
      this.tailTimer = this.app.env.setTimeout(() => {
        this.tailTimer = null
        this.lastTailRender = this.app.env.now()
        void this.app.render()
      }, wait)
    }
  }

  private async showCard(card: Card): Promise<void> {
    if (card.type === 'status') {
      this.status = card.text
      void this.app.render()
      return
    }
    const { CardScreen } = await import('./screens/card.ts')
    const top = this.app.top()
    const screen = new CardScreen(this.app, card)
    if (top && top.name !== 'live') this.app.replace(top, screen)
    else this.app.push(screen)
  }

  /** D48: the conversation settled the card. Replace the card (or whatever sits on top) with the undo toast. */
  private async showAutoBooked(m: Extract<LiveServerMsg, { type: 'auto_resolved' }>): Promise<void> {
    const { AutoBookedScreen } = await import('./screens/card.ts')
    const top = this.app.top()
    const screen = new AutoBookedScreen(this.app, m)
    if (top && top.name !== 'live') this.app.replace(top, screen)
    else this.app.push(screen)
  }

  undoAuto(cardId: string): void {
    this.client?.send({ type: 'undo_auto', cardId })
  }

  /** Device settings after every (re)connect and on change from the menu. */
  sendSettings(): void {
    this.client?.send({ type: 'settings', zeroTouch: this.app.zeroTouch })
  }

  sendAction(cardId: string, optionId: string): void {
    this.client?.send({ type: 'action', cardId, optionId })
  }

  dismiss(cardId: string): void {
    this.client?.send({ type: 'dismiss', cardId })
  }

  setCounterpart(person: Person): void {
    this.counterpart = person
    this.client?.send({ type: 'counterpart', personId: person.id })
  }

  /** End session: the server stops STT, runs the final extraction and sends `review`. */
  end(): void {
    if (this.ending || this.stopped) return
    this.ending = true
    this.client?.send({ type: 'end' })
    this.app.setAudioSink(null)
    void this.app.bridge.audioControl(false)
    void this.app.render()
  }

  private async finish(m: Extract<LiveServerMsg, { type: 'review' }>): Promise<void> {
    this.stop()
    await this.app.store.setPendingReview(m.sessionId)
    const { ReviewScreen } = await import('./screens/review.ts')
    this.app.goHome()
    this.app.push(new ReviewScreen(this.app, m.sessionId, m.counterpart ?? this.counterpart, m.items))
  }

  stop(): void {
    if (this.stopped) return
    this.stopped = true
    if (this.retryTimer !== null) this.app.env.clearTimeout(this.retryTimer)
    if (this.tailTimer !== null) this.app.env.clearTimeout(this.tailTimer)
    this.client?.close()
    this.app.setAudioSink(null)
    void this.app.bridge.audioControl(false)
    void this.app.store.setLiveSession(null)
    if (this.app.live === this) this.app.live = null
  }
}
