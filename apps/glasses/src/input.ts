import { Ev, type RawEvent } from './bridge/types.ts'

export type Input =
  | { type: 'tap' }
  | { type: 'double' }
  | { type: 'up' }
  | { type: 'down' }
  | { type: 'holdStart' }
  | { type: 'holdEnd' }
  | { type: 'menu'; itemId: number }
  | { type: 'fgEnter' }
  | { type: 'fgExit' }
  | { type: 'exit' }

/** Reads the event type of one envelope. CLICK (0) arrives as undefined because protobuf omits zero values. */
function typeOf(env: { eventType?: number } | undefined): number | null {
  if (!env) return null
  return env.eventType ?? Ev.CLICK
}

/**
 * Maps one SDK event to an app input (docs/04 "Input normalization"). Audio frames are not inputs.
 * Taps and double taps can come on textEvent, listEvent or sysEvent; long press only on sysEvent.
 */
export function normalize(e: RawEvent): Input | null {
  if (e.menuItemClickEvent) {
    const id = e.menuItemClickEvent.itemID
    return typeof id === 'number' && id > 0 ? { type: 'menu', itemId: id } : null
  }
  for (const t of [typeOf(e.sysEvent), typeOf(e.textEvent), typeOf(e.listEvent)]) {
    if (t === null) continue
    switch (t) {
      case Ev.CLICK:
        return { type: 'tap' }
      case Ev.DOUBLE_CLICK:
        return { type: 'double' }
      case Ev.SCROLL_TOP:
        return { type: 'up' }
      case Ev.SCROLL_BOTTOM:
        return { type: 'down' }
      case Ev.LONG_PRESS:
        return { type: 'holdStart' }
      case Ev.LONG_PRESS_RELEASE:
        return { type: 'holdEnd' }
      case Ev.FOREGROUND_ENTER:
        return { type: 'fgEnter' }
      case Ev.FOREGROUND_EXIT:
        return { type: 'fgExit' }
      case Ev.SYSTEM_EXIT:
      case Ev.ABNORMAL_EXIT:
        return { type: 'exit' }
      default:
        return null // IMU and unknown
    }
  }
  return null
}

export const HOLD_DEBOUNCE_MS = 400
export const HOLD_CONFIRM_MS = 600
/** A long press this soon after a tap is the system menu gesture (tap then long press), not ours. */
export const MENU_GESTURE_WINDOW_MS = 600

export interface Timers {
  now(): number
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

/**
 * Long-press handling shared by every screen (D16):
 * - `onArmed` fires 400 ms after a press starts, unless a menu event, FOREGROUND_ENTER/EXIT or the release
 *   arrives first, or the press started right after a tap (menu gesture). Used for push-to-talk.
 * - `release()` returns how long the press lasted and whether it was cancelled. Used for hold-to-confirm (>= 600 ms).
 */
export class HoldTracker {
  private startedAt: number | null = null
  private cancelled = false
  private lastTapAt = -Infinity
  private timer: unknown = null
  armed = false

  constructor(private readonly timers: Timers) {}

  get active(): boolean {
    return this.startedAt !== null
  }

  tap(): void {
    this.lastTapAt = this.timers.now()
  }

  start(onArmed: () => void): void {
    const now = this.timers.now()
    this.clear()
    this.startedAt = now
    this.armed = false
    this.cancelled = now - this.lastTapAt < MENU_GESTURE_WINDOW_MS
    if (this.cancelled) return
    this.timer = this.timers.setTimeout(() => {
      this.timer = null
      if (this.cancelled || this.startedAt === null) return
      this.armed = true
      onArmed()
    }, HOLD_DEBOUNCE_MS)
  }

  /** Menu click, FOREGROUND_ENTER/EXIT: the press belongs to the system menu. */
  cancel(): void {
    if (this.startedAt === null) return
    this.cancelled = true
    this.clear()
  }

  release(): { durationMs: number; cancelled: boolean; wasArmed: boolean } | null {
    if (this.startedAt === null) return null
    const res = {
      durationMs: this.timers.now() - this.startedAt,
      cancelled: this.cancelled,
      wasArmed: this.armed,
    }
    this.clear()
    this.startedAt = null
    this.armed = false
    this.cancelled = false
    return res
  }

  private clear(): void {
    if (this.timer !== null) this.timers.clearTimeout(this.timer)
    this.timer = null
  }
}
