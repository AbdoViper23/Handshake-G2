import type { ConflictCard, LiveServerMsg, SlotOkCard } from '@handshake/shared'
import type { App } from '../app.ts'
import type { Input } from '../input.ts'
import { withCursor, type View } from '../ui/layout.ts'
import { Cursor, Screen } from './base.ts'
import { ToastScreen } from './status.ts'

/**
 * S3 CONFLICT and S4 SLOT OK, pushed during a live session. Swipe moves, tap chooses, double tap dismisses.
 * The cursor starts on the server's defaultIndex: the first free alternative, never a double-booking (D14).
 */
export class CardScreen extends Screen {
  readonly name: 'conflict' | 'slot_ok'
  private cursor: Cursor
  private timer: unknown = null
  private pending = false
  private result: string | null = null

  constructor(
    app: App,
    private readonly card: ConflictCard | SlotOkCard,
  ) {
    super(app)
    this.name = card.type === 'conflict' ? 'conflict' : 'slot_ok'
    this.cursor = new Cursor(card.defaultIndex, card.options.length)
  }

  view(): View {
    const c = this.card
    const header = [c.type === 'conflict' ? 'CONFLICT' : 'FREE', c.slotLabel]
    const options = withCursor(
      c.options.map(o => o.label),
      this.cursor.index,
    )
    const body = c.type === 'conflict' ? [c.busyLine, ...options] : options
    if (this.pending) body.push('Working...')
    const footer = c.type === 'conflict' ? 'Tap: choose | Swipe: next | 2x: dismiss' : 'Tap: choose | 2x: dismiss'
    return { header, body, footer }
  }

  override onEnter(): void {
    if (this.timer === null) this.timer = this.app.env.setTimeout(() => this.dismiss(), this.card.timeoutMs)
  }

  override onExit(): void {
    if (this.timer !== null) this.app.env.clearTimeout(this.timer)
    this.timer = null
  }

  override async onInput(i: Input): Promise<void> {
    if (this.pending) return
    if (i.type === 'up') this.cursor.up()
    else if (i.type === 'down') this.cursor.down()
    else if (i.type === 'double') return this.dismiss()
    else if (i.type === 'tap') {
      const opt = this.card.options[this.cursor.index]
      if (!opt || !this.app.live) return
      this.pending = true
      this.onExit() // no auto-dismiss while the server works
      this.app.live.sendAction(this.card.cardId, opt.id)
    } else return
    await this.app.render()
  }

  override onLive(msg: LiveServerMsg): void {
    if (msg.type !== 'card_result' || msg.cardId !== this.card.cardId) return
    this.result = msg.text
    const lines = this.result.split('\n')
    this.app.replace(this, new ToastScreen(this.app, [msg.ok ? 'DONE' : 'NOT DONE'], lines, () => this.backToLive()))
  }

  /** Auto-dismiss or double tap: keep existing, item stays in review as unresolved (docs/03). */
  private dismiss(): void {
    if (this.app.top() !== this) return
    this.onExit()
    this.app.live?.dismiss(this.card.cardId)
    this.app.back()
  }

  private backToLive(): void {
    this.app.back()
  }
}
