import type { LiveServerMsg } from '@handshake/shared'
import type { App } from '../app.ts'
import type { Input } from '../input.ts'
import type { View } from '../ui/layout.ts'
import type { ScreenName } from '../ui/menu.ts'

export interface HoldResult {
  durationMs: number
  cancelled: boolean
  wasArmed: boolean
}

/** One glasses screen. Screens own their state and call app.render() after changing it. */
export abstract class Screen {
  abstract readonly name: ScreenName

  constructor(protected readonly app: App) {}

  abstract view(): View

  onEnter(): void | Promise<void> {}
  onExit(): void {}

  /** Default: double tap goes back; everything else is ignored. */
  onInput(i: Input): void | Promise<void> {
    if (i.type === 'double') this.app.back()
  }

  /** Press held for the 400 ms debounce without a menu gesture (push-to-talk start). */
  onHoldArmed(): void | Promise<void> {}
  onHoldEnd(_r: HoldResult): void | Promise<void> {}
  onLive(_msg: LiveServerMsg): void {}
  /** Contextual menu items a screen handles itself (e.g. Flip owner on Review). Return true when handled. */
  onMenu(_itemId: number): boolean {
    return false
  }
}

/** Cursor list helper used by most screens. */
export class Cursor {
  constructor(
    public index = 0,
    public count = 0,
  ) {}
  set(count: number, index = 0): void {
    this.count = count
    this.index = Math.max(0, Math.min(index, count - 1))
  }
  up(): void {
    if (this.count > 0) this.index = (this.index - 1 + this.count) % this.count
  }
  down(): void {
    if (this.count > 0) this.index = (this.index + 1) % this.count
  }
}
