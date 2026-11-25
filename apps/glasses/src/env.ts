import type { Timers } from './input.ts'

/** Platform services, injectable so the whole app runs in Node tests and in the browser preview. */
export interface Env extends Timers {
  setInterval(fn: () => void, ms: number): unknown
  clearInterval(handle: unknown): void
  /** Calls `cb` when the WebView becomes visible again (resume signal, D15). Returns an unsubscribe. */
  onVisible(cb: () => void): () => void
}

export const browserEnv: Env = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: h => clearTimeout(h as ReturnType<typeof setTimeout>),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: h => clearInterval(h as ReturnType<typeof setInterval>),
  onVisible: cb => {
    if (typeof document === 'undefined') return () => {}
    const h = () => {
      if (document.visibilityState === 'visible') cb()
    }
    document.addEventListener('visibilitychange', h)
    return () => document.removeEventListener('visibilitychange', h)
  },
}
