import type { App } from '../app.ts'
import type { Input } from '../input.ts'
import type { View } from '../ui/layout.ts'
import { Screen } from './base.ts'

/** S12: an error or status line that always says what did not happen. Tap or double tap returns. */
export class StatusScreen extends Screen {
  readonly name = 'status' as const

  constructor(
    app: App,
    private readonly text: string,
  ) {
    super(app)
  }

  view(): View {
    return { header: ['HANDSHAKE'], body: this.text.split('\n'), footer: 'Tap: back' }
  }

  override onInput(i: Input): void {
    if (i.type === 'tap' || i.type === 'double') this.app.back()
  }
}

/** Short confirmation (S3b, Review saved). Leaves after `ms` by calling `then`. */
export class ToastScreen extends Screen {
  readonly name = 'toast' as const
  private timer: unknown = null

  constructor(
    app: App,
    private readonly header: string[],
    private readonly lines: string[],
    private readonly then: () => void,
    private readonly ms = 2000,
  ) {
    super(app)
  }

  view(): View {
    return { header: this.header, body: this.lines, footer: '' }
  }

  override onEnter(): void {
    this.timer = this.app.env.setTimeout(() => this.leave(), this.ms)
  }

  override onExit(): void {
    if (this.timer !== null) this.app.env.clearTimeout(this.timer)
    this.timer = null
  }

  override onInput(i: Input): void {
    if (i.type === 'tap' || i.type === 'double') this.leave()
  }

  private leave(): void {
    if (this.timer === null && this.app.top() !== this) return
    this.onExit()
    this.then()
  }
}
