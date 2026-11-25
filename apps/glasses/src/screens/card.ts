import type { CardOption, ConflictCard, LiveServerMsg, SlotOkCard } from '@handshake/shared'
import type { App } from '../app.ts'
import type { Input } from '../input.ts'
import { CARD, firstName, MODE, parseBusy, rec } from '../ui/copy.ts'
import { firstFit } from '../ui/fit.ts'
import { COLOR, FRAME_W, TEXT_W, withCursor, type Block, type View } from '../ui/layout.ts'
import { clock } from '../ui/format.ts'
import { Cursor, Screen } from './base.ts'
import { ToastScreen } from './status.ts'

/**
 * S3 CONFLICT and S4 SLOT OK, pushed during a live session. Swipe moves, tap chooses, double tap = decide later.
 * The cursor starts on the server's defaultIndex: the first free alternative, never a double-booking (D14).
 */
export class CardScreen extends Screen {
  readonly name: 'conflict' | 'slot_ok'
  private cursor: Cursor
  private timer: unknown = null
  private ticker: unknown = null
  private chosen: CardOption | null = null

  constructor(
    app: App,
    private readonly card: ConflictCard | SlotOkCard,
  ) {
    super(app)
    this.name = card.type === 'conflict' ? 'conflict' : 'slot_ok'
    this.cursor = new Cursor(card.defaultIndex, card.options.length)
  }

  private get counterpartFirst(): string | null {
    const p = this.app.live?.counterpart
    return p ? firstName(p.displayName) : null
  }

  view(): View {
    const c = this.card
    const live = this.app.live
    const header = [
      c.type === 'conflict' ? MODE.conflict : MODE.free,
      live ? rec(clock(this.app.env.now() - live.startedAt)) : c.slotLabel,
    ]
    const labels = c.options.map(o => CARD.option(o, this.counterpartFirst))
    // Working: the frame keeps its size (in-place update) and says what is being done.
    const choices = this.chosen
      ? [CARD.working(this.chosen, this.counterpartFirst)]
      : withCursor(labels, this.cursor.index, FRAME_W)
    const frame: Block = { lines: choices, frame: true, rows: c.options.length }
    if (c.type === 'slot_ok') {
      return {
        header,
        blocks: [
          { lines: [CARD.free(c.slotLabel)] },
          { lines: [CARD.freeDetail], color: COLOR.secondary },
          frame,
        ],
        footer: this.chosen ? CARD.workingFooter : CARD.footer,
      }
    }
    const busy = parseBusy(c.busyLine)
    const context = [firstFit([busy.detail], TEXT_W)]
    if (!c.options.some(o => o.kind === 'book_free')) context.push(CARD.noFree(c.slotLabel))
    return {
      header,
      blocks: [
        { lines: [firstFit([CARD.clash(c.slotLabel, busy.who), CARD.clash(c.slotLabel, null)], TEXT_W)] },
        { lines: context, color: COLOR.secondary },
        frame,
      ],
      footer: this.chosen ? CARD.workingFooter : CARD.footer,
    }
  }

  override onEnter(): void {
    if (this.timer === null && !this.chosen)
      this.timer = this.app.env.setTimeout(() => this.dismiss(), this.card.timeoutMs)
    if (this.ticker === null) this.ticker = this.app.env.setInterval(() => void this.app.render(), 1000) // REC timer
  }

  override onExit(): void {
    this.stopTimeout()
    if (this.ticker !== null) this.app.env.clearInterval(this.ticker)
    this.ticker = null
  }

  private stopTimeout(): void {
    if (this.timer !== null) this.app.env.clearTimeout(this.timer)
    this.timer = null
  }

  override async onInput(i: Input): Promise<void> {
    if (this.chosen) return
    if (i.type === 'up') this.cursor.up()
    else if (i.type === 'down') this.cursor.down()
    else if (i.type === 'double') return this.dismiss()
    else if (i.type === 'tap') {
      const opt = this.card.options[this.cursor.index]
      if (!opt || !this.app.live) return
      this.chosen = opt
      this.stopTimeout() // no auto-dismiss while the server works
      this.app.live.sendAction(this.card.cardId, opt.id)
    } else return
    await this.app.render()
  }

  override onLive(msg: LiveServerMsg): void {
    if (msg.type !== 'card_result' || msg.cardId !== this.card.cardId) return
    const [title = '', ...rest] = msg.text.split('\n').map(CARD.resultLine)
    const busyWho = this.card.type === 'conflict' ? parseBusy(this.card.busyLine).who : null
    const untouched = msg.ok && this.chosen ? CARD.untouched(this.chosen.kind, busyWho) : ''
    const live = this.app.live
    const header: string[] = [
      msg.ok
        ? this.chosen?.kind === 'keep' || this.chosen?.kind === 'skip'
          ? MODE.noChange
          : MODE.booked
        : MODE.notBooked,
    ]
    if (live) header.push(rec(clock(this.app.env.now() - live.startedAt)))
    this.app.replace(
      this,
      new ToastScreen(
        this.app,
        header,
        [title, [...rest, untouched].filter(Boolean).join(' ')],
        () => this.app.back(),
        2500,
        CARD.toastFooter,
      ),
    )
  }

  /** Auto-dismiss or double tap: keep existing, item stays in review as unresolved (docs/03). */
  private dismiss(): void {
    if (this.app.top() !== this) return
    this.onExit()
    this.app.live?.dismiss(this.card.cardId)
    this.app.back()
  }
}
