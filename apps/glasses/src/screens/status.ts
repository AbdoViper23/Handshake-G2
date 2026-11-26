import type { App } from '../app.ts'
import type { Input } from '../input.ts'
import { MODE, splitStatus, STATUS } from '../ui/copy.ts'
import { wrap } from '../ui/fit.ts'
import { COLOR, TEXT_W, type HeaderPart, type View } from '../ui/layout.ts'
import { Screen } from './base.ts'

/** Title (bright, up to 2 lines) plus detail (dim, up to `rows` lines). */
export function messageBlocks(title: string, detail: string, rows = 3): View['blocks'] {
  const blocks: View['blocks'] = [{ lines: wrap(title, 2, TEXT_W) }]
  if (detail) blocks.push({ lines: wrap(detail, rows, TEXT_W), color: COLOR.secondary })
  return blocks
}

/** S12: an error or status that says what did not happen and what to do next. Tap or double tap returns. */
export class StatusScreen extends Screen {
  readonly name = 'status' as const

  constructor(
    app: App,
    private readonly text: string,
    private readonly mode: string = MODE.notDone,
  ) {
    super(app)
  }

  view(): View {
    const { title, detail } = splitStatus(this.text)
    return { header: [this.mode], blocks: messageBlocks(title, detail), footer: STATUS.footer }
  }

  override onInput(i: Input): void {
    if (i.type === 'tap' || i.type === 'double') this.app.back()
  }
}

/**
 * Cold start (D44): the free server sleeps when idle and takes up to a minute to wake. Shown when /healthz has not
 * answered within 3 s; App.wake() retries with backoff for up to 90 s. Double tap skips to the offline view.
 */
export class WakeScreen extends Screen {
  readonly name = 'status' as const
  tries = 1
  skipped = false
  private wakeSleep: (() => void) | null = null

  view(): View {
    return {
      header: [MODE.waking],
      blocks: messageBlocks(STATUS.waking, STATUS.wakingDetail(this.tries)),
      footer: STATUS.wakingFooter,
    }
  }

  /** Waits `ms` on the app clock; ends early when the user skips. */
  sleep(ms: number): Promise<void> {
    return new Promise(resolve => {
      const h = this.app.env.setTimeout(() => {
        this.wakeSleep = null
        resolve()
      }, ms)
      this.wakeSleep = () => {
        this.app.env.clearTimeout(h)
        this.wakeSleep = null
        resolve()
      }
    })
  }

  override onInput(i: Input): void {
    if (i.type !== 'double') return
    this.skipped = true
    this.wakeSleep?.()
    this.app.back()
  }
}

/** Short confirmation (S3b, Review saved, Linked). Leaves after `ms` by calling `then`; a tap leaves at once. */
export class ToastScreen extends Screen {
  readonly name = 'toast' as const
  private timer: unknown = null

  constructor(
    app: App,
    private readonly header: HeaderPart[],
    private readonly lines: string[],
    private readonly then: () => void,
    private readonly ms = 2000,
    private readonly footer = STATUS.footer,
  ) {
    super(app)
  }

  view(): View {
    const [title = '', ...rest] = this.lines
    return { header: this.header, blocks: messageBlocks(title, rest.join(' ')), footer: this.footer }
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
