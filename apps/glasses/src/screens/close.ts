import type { ClosePrepareRes, CloseSendRes, NudgeSendRes, PromiseView } from '@handshake/shared'
import type { App } from '../app.ts'
import { HOLD_CONFIRM_MS, type Input } from '../input.ts'
import { ApiFailure } from '../net/api.ts'
import { CLOSE, firstName, MODE, NUDGE, STATUS } from '../ui/copy.ts'
import { fitWords, textWidth, wrap } from '../ui/fit.ts'
import { COLOR, FRAME_W, TEXT_W, type Block, type View } from '../ui/layout.ts'
import { Screen, type HoldResult } from './base.ts'
import { messageBlocks } from './status.ts'

export const UNDO_MS = 2000
const UNDO_TICK_MS = 250

/** To and File never get truncated on the send screens: they wrap onto a second line instead. */
function recipientLines(d: ClosePrepareRes, width: number, fileIndex: number, nudge = false): string[] {
  const to = wrap(CLOSE.to(d.to), 2, width)
  if (nudge) return to // a reminder carries no file
  const file = d.file
    ? wrap(CLOSE.file(d.file.name, fileIndex + 1, d.files.length), 2, width)
    : [CLOSE.noFile]
  return [...to, ...file]
}

/**
 * S7 CLOSE: shows the real To, Subject, first body line and file that will be sent (never a paraphrase).
 * Swipe cycles candidate files. Only a hold of at least 600 ms (not the system menu gesture) moves on to S8.
 */
export class CloseScreen extends Screen {
  readonly name = 'close' as const
  private draft: ClosePrepareRes | null = null
  private error: string | null = null
  private busy = false
  private holding = false

  constructor(
    app: App,
    readonly promise: PromiseView,
    /** D49: "nudge" drafts a polite reminder for a late promise they owe; same screen, hold and undo. */
    readonly kind: 'close' | 'nudge' = 'close',
  ) {
    super(app)
  }

  private get first(): string {
    return firstName(this.promise.personName)
  }

  view(): View {
    const what = headerWhat(this.kind, this.promise.object, this.first)
    if (this.error) {
      return {
        header: [MODE.notSent, what],
        blocks: messageBlocks(this.error, CLOSE.nothingSent),
        footer: CLOSE.backFooter,
      }
    }
    const d = this.draft
    if (!d || this.busy) {
      return {
        header: [MODE.send, what],
        blocks: [{ lines: [this.kind === 'nudge' ? NUDGE.preparing(this.first) : CLOSE.preparing(this.first)], frame: true }],
        footer: CLOSE.cancelFooter,
      }
    }
    const fileIndex = Math.max(
      0,
      d.files.findIndex(f => f.id === d.file?.id),
    )
    const blocks: Block[] = [{ lines: recipientLines(d, FRAME_W, fileIndex, this.kind === 'nudge'), frame: true }]
    blocks.push({
      lines: [
        this.holding ? CLOSE.releaseNow : fitWords(CLOSE.subject(d.subject), TEXT_W),
        // A reminder has no file line, so its first line gets two rows instead of a cut.
        ...(this.kind === 'nudge' ? wrap(CLOSE.quote(d.firstLine), 2, TEXT_W) : [fitWords(CLOSE.quote(d.firstLine), TEXT_W)]),
      ],
      color: this.holding ? COLOR.primary : COLOR.secondary,
    })
    if (d.file && d.fileShared === false)
      blocks.push({ lines: [fitWords(CLOSE.notShared(this.first), TEXT_W)] })
    return {
      header: [this.holding ? MODE.release : MODE.send, what],
      blocks,
      footer: CLOSE.footer(d.files.length),
    }
  }

  override async onEnter(): Promise<void> {
    if (!this.draft && !this.busy) await this.prepare(null)
  }

  private async prepare(fileId: string | null): Promise<void> {
    this.busy = true
    await this.app.render()
    try {
      this.draft =
        this.kind === 'nudge'
          ? await this.app.api.nudgePrepare(this.promise.id)
          : await this.app.api.closePrepare(this.promise.id, fileId)
      this.error = null
    } catch (e) {
      // Never keep a draft the lens no longer shows (S7 shows the real email).
      if (this.draft) void this.app.api.closeCancel(this.promise.id, this.draft.draftId).catch(() => {})
      this.draft = null
      this.error = e instanceof ApiFailure ? e.lens : 'Could not prepare. Nothing sent.'
    }
    this.busy = false
    if (this.app.top() === this) await this.app.render()
  }

  override async onInput(i: Input): Promise<void> {
    if (i.type === 'double') {
      if (this.draft) void this.app.api.closeCancel(this.promise.id, this.draft.draftId).catch(() => {})
      this.draft = null
      this.app.back()
      return
    }
    if (this.busy) return
    if ((i.type === 'up' || i.type === 'down') && this.draft && this.draft.files.length > 1) {
      const files = this.draft.files
      const cur = files.findIndex(f => f.id === this.draft?.file?.id)
      const next = files[(cur + (i.type === 'down' ? 1 : files.length - 1)) % files.length]
      if (next) await this.prepare(next.id)
    }
    // Tap is never a send (docs/03 gesture map).
  }

  /** Hold progress (400 ms in): the header says what letting go will do. */
  override async onHoldArmed(): Promise<void> {
    if (!this.draft || this.busy || this.error) return
    this.holding = true
    await this.app.render()
  }

  override onHoldEnd(r: HoldResult): void {
    const wasHolding = this.holding
    this.holding = false
    if (!this.draft || this.busy || this.error || r.cancelled || r.durationMs < HOLD_CONFIRM_MS) {
      if (wasHolding) void this.app.render()
      return
    }
    const draft = this.draft
    this.draft = null // a new hold must not reuse a draft that is about to be sent or cancelled
    this.app.push(new UndoScreen(this.app, this.promise, draft, this))
  }

  /** Called by S8 when the user undoes: the draft was deleted, prepare a fresh one. */
  async afterUndo(): Promise<void> {
    await this.prepare(null)
  }
}

function headerWhat(kind: 'close' | 'nudge', object: string, first: string): string[] {
  return kind === 'nudge' ? NUDGE.headerWhat(object, first) : CLOSE.headerWhat(object, first)
}

/** "━━━━━━━━──────" filled for the time left: drains as the send gets closer. */
function bar(fraction: number, width = TEXT_W): string {
  const n = Math.max(1, Math.floor(width / Math.max(1, textWidth('━'))))
  const filled = Math.round(Math.max(0, Math.min(1, fraction)) * n)
  return '━'.repeat(filled) + '─'.repeat(n - filled)
}

/** S8 UNDO: a 2 s countdown with a draining bar, then the client calls /close/send. Tap cancels with no side effects. */
export class UndoScreen extends Screen {
  readonly name = 'undo' as const
  private startedAt: number | null = null
  private ticker: unknown = null
  private done = false
  private cancelled = false

  constructor(
    app: App,
    private readonly promise: PromiseView,
    private readonly draft: ClosePrepareRes,
    private readonly closeScreen: CloseScreen,
  ) {
    super(app)
  }

  private get leftMs(): number {
    return this.startedAt === null ? UNDO_MS : Math.max(0, UNDO_MS - (this.app.env.now() - this.startedAt))
  }

  view(): View {
    const first = firstName(this.promise.personName)
    const nudge = this.closeScreen.kind === 'nudge'
    const what = headerWhat(this.closeScreen.kind, this.promise.object, first)
    if (this.cancelled) {
      return {
        header: [MODE.notSent, what],
        blocks: messageBlocks(CLOSE.cancelled, nudge ? NUDGE.stillOpen(this.promise.object, first) : CLOSE.stillOpen(this.promise.object, first)),
        footer: CLOSE.cancelledFooter,
      }
    }
    const left = this.leftMs
    const file = this.draft.file ? [fitWords(`File: ${this.draft.file.name}`, TEXT_W)] : []
    return {
      header: [MODE.sending, what],
      blocks: [
        { lines: [CLOSE.countdown(Math.max(1, Math.ceil(left / 1000)))] },
        { lines: [bar(left / UNDO_MS)] },
        {
          lines: [...wrap(CLOSE.to(this.draft.to), 2, TEXT_W), ...file],
          color: COLOR.secondary,
          rows: 2 + file.length,
        },
      ],
      footer: CLOSE.undoFooter,
    }
  }

  override onEnter(): void {
    if (this.ticker !== null || this.done) return
    this.startedAt = this.app.env.now()
    this.ticker = this.app.env.setInterval(() => void this.tick(), UNDO_TICK_MS)
  }

  override onExit(): void {
    this.stopTicker()
    if (!this.done) {
      // Leaving S8 any other way (menu, demo toggle) counts as undo: a send needs the hold right before it.
      this.done = true
      this.cancelled = true
      void this.app.api.closeCancel(this.promise.id, this.draft.draftId).catch(() => {})
    }
  }

  private stopTicker(): void {
    if (this.ticker !== null) this.app.env.clearInterval(this.ticker)
    this.ticker = null
  }

  private async tick(): Promise<void> {
    if (this.done) return
    if (this.leftMs > 0) {
      await this.app.render() // in-place: countdown line and bar only
      return
    }
    this.done = true
    this.stopTicker()
    try {
      const res =
        this.closeScreen.kind === 'nudge'
          ? await this.app.api.nudgeSend(this.promise.id, this.draft.draftId)
          : await this.app.api.closeSend(this.promise.id, this.draft.draftId)
      this.app.replace(this, new ReceiptScreen(this.app, res))
    } catch (e) {
      const { StatusScreen } = await import('./status.ts')
      this.app.replace(
        this,
        new StatusScreen(this.app, e instanceof ApiFailure ? e.lens : STATUS.sendFailed, MODE.notSent),
      )
    }
  }

  override async onInput(i: Input): Promise<void> {
    if (this.cancelled && (i.type === 'tap' || i.type === 'double')) {
      this.app.back()
      return
    }
    if (this.done) return
    if (i.type === 'tap' || i.type === 'double') {
      this.done = true
      this.stopTicker()
      try {
        await this.app.api.closeCancel(this.promise.id, this.draft.draftId)
      } catch {
        // The draft was never sent; a failed delete leaves an unsent Gmail draft, which is harmless.
      }
      this.app.back()
      await this.closeScreen.afterUndo()
    }
  }
}

/** S10 RECEIPT */
export class ReceiptScreen extends Screen {
  readonly name = 'receipt' as const

  constructor(
    app: App,
    private readonly res: CloseSendRes | NudgeSendRes,
  ) {
    super(app)
  }

  view(): View {
    const r = this.res
    const first = firstName(r.personName)
    if ('nudge' in r) {
      return {
        header: [MODE.sent],
        blocks: [
          { lines: [fitWords(NUDGE.sentTitle(first), TEXT_W)] },
          { lines: [fitWords(CLOSE.to(r.to), TEXT_W), fitWords(NUDGE.stillOpen(r.object, first), TEXT_W)], color: COLOR.secondary },
        ],
        footer: CLOSE.sentFooter,
      }
    }
    const sent = CLOSE.sentTitle(r.object, first)
    return {
      header: [MODE.sent],
      blocks: [
        { lines: [textWidth(sent[0]!) <= TEXT_W ? sent[0]! : sent[1]!] },
        {
          lines: [fitWords(CLOSE.to(r.to), TEXT_W), fitWords(CLOSE.kept(r.kept, r.total, first), TEXT_W)],
          color: COLOR.secondary,
        },
      ],
      footer: CLOSE.sentFooter,
    }
  }

  override onInput(i: Input): void {
    if (i.type === 'tap' || i.type === 'double') this.app.goHome()
  }
}
