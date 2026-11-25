import type { ClosePrepareRes, CloseSendRes, PromiseView } from '@handshake/shared'
import type { App } from '../app.ts'
import { HOLD_CONFIRM_MS, type Input } from '../input.ts'
import { ApiFailure } from '../net/api.ts'
import type { View } from '../ui/layout.ts'
import { firstName } from '../ui/format.ts'
import { Screen, type HoldResult } from './base.ts'

export const UNDO_MS = 2000

/**
 * S7 CLOSE: shows the real To, Subject, first body line and file that will be sent (never a paraphrase).
 * Swipe cycles candidate files. Only a hold of at least 600 ms (not the system menu gesture) moves on to S8.
 */
export class CloseScreen extends Screen {
  readonly name = 'close' as const
  private draft: ClosePrepareRes | null = null
  private error: string | null = null
  private busy = false

  constructor(
    app: App,
    readonly promise: PromiseView,
  ) {
    super(app)
  }

  view(): View {
    const header = ['SEND?', `${this.promise.object} to ${firstName(this.promise.personName)}`]
    if (this.error) return { header, body: [this.error], footer: '2x: back' }
    const d = this.draft
    if (!d || this.busy) return { header, body: ['Preparing the email...'], footer: '2x: cancel' }
    const body = [`To: ${d.to}`, `Subj: ${d.subject}`, `"${d.firstLine}"`]
    if (d.file) body.push(`File: ${d.file.name}${d.fileShared === false ? ' (not shared)' : ''}`)
    const footer = d.files.length > 1 ? 'Hold: send | Swipe: other file | 2x: cancel' : 'Hold: send | 2x: cancel'
    return { header, body, footer }
  }

  override async onEnter(): Promise<void> {
    if (!this.draft && !this.busy) await this.prepare(null)
  }

  private async prepare(fileId: string | null): Promise<void> {
    this.busy = true
    await this.app.render()
    try {
      this.draft = await this.app.api.closePrepare(this.promise.id, fileId)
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

  override onHoldEnd(r: HoldResult): void {
    if (!this.draft || this.busy || this.error || r.cancelled || r.durationMs < HOLD_CONFIRM_MS) return
    const draft = this.draft
    this.draft = null // a new hold must not reuse a draft that is about to be sent or cancelled
    this.app.push(new UndoScreen(this.app, this.promise, draft, this))
  }

  /** Called by S8 when the user undoes: the draft was deleted, prepare a fresh one. */
  async afterUndo(): Promise<void> {
    await this.prepare(null)
  }
}

/** S8 UNDO: "Sending in 2", "Sending in 1", then the client calls /close/send. Tap cancels with no side effects. */
export class UndoScreen extends Screen {
  readonly name = 'undo' as const
  private remaining = UNDO_MS / 1000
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

  view(): View {
    if (this.cancelled) return { header: ['NOT SENT'], body: ['Not sent. Draft deleted.'], footer: 'Tap: back' }
    return { header: ['SENDING'], body: [`Sending in ${this.remaining}`, `To: ${this.draft.to}`, 'Tap to undo'], footer: '' }
  }

  override onEnter(): void {
    if (this.ticker !== null || this.done) return
    this.ticker = this.app.env.setInterval(() => void this.tick(), 1000)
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
    this.remaining -= 1
    if (this.remaining > 0) {
      await this.app.render()
      return
    }
    this.done = true
    this.stopTicker()
    try {
      const res = await this.app.api.closeSend(this.promise.id, this.draft.draftId)
      this.app.replace(this, new ReceiptScreen(this.app, res))
    } catch (e) {
      const { StatusScreen } = await import('./status.ts')
      this.app.replace(this, new StatusScreen(this.app, e instanceof ApiFailure ? e.lens : 'Could not send. Not sent.'))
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
    private readonly res: CloseSendRes,
  ) {
    super(app)
  }

  view(): View {
    const r = this.res
    return {
      header: ['DONE'],
      body: [`Sent to ${r.to}`, `${r.object} - promise kept`, `Kept with ${firstName(r.personName)}: ${r.kept}/${r.total}`],
      footer: 'Tap: home',
    }
  }

  override onInput(i: Input): void {
    if (i.type === 'tap' || i.type === 'double') this.app.goHome()
  }
}
