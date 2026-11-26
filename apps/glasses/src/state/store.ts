import type { HomeRes } from '@handshake/shared'
import type { Bridge } from '../bridge/types.ts'

// Persisted keys (docs/04): device token, demo flag, last Home payload, live session id, pending review session.
const K = {
  token: 'hs.deviceToken',
  demo: 'hs.demo',
  lastHome: 'hs.lastHome',
  liveSession: 'hs.liveSession',
  pendingReview: 'hs.pendingReview',
  onboarded: 'hs.onboarded',
  seenKept: 'hs.seenKept',
  zeroTouch: 'hs.zeroTouch',
} as const

export interface Persisted {
  token: string | null
  demo: boolean
  lastHome: HomeRes | null
  liveSession: string | null
  pendingReview: string | null
  /** The 3-card onboarding was shown (or skipped) once on this device. */
  onboarded: boolean
  /** Promise ids whose Kept toast was shown already (D47). */
  seenKept: string[]
  /** D48 zero-touch agreement; on unless turned off from the menu. */
  zeroTouch: boolean
}

export class Store {
  constructor(private readonly bridge: Bridge) {}

  async load(): Promise<Persisted> {
    const [token, demo, lastHome, liveSession, pendingReview, onboarded, seenKept, zeroTouch] = await Promise.all([
      this.bridge.getItem(K.token),
      this.bridge.getItem(K.demo),
      this.bridge.getItem(K.lastHome),
      this.bridge.getItem(K.liveSession),
      this.bridge.getItem(K.pendingReview),
      this.bridge.getItem(K.onboarded),
      this.bridge.getItem(K.seenKept),
      this.bridge.getItem(K.zeroTouch),
    ])
    let seen: string[]
    try {
      const v: unknown = seenKept ? JSON.parse(seenKept) : []
      seen = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
    } catch {
      seen = []
    }
    let home: HomeRes | null
    try {
      home = lastHome ? (JSON.parse(lastHome) as HomeRes) : null
    } catch {
      home = null
    }
    return {
      token: token || null,
      demo: demo === '1',
      lastHome: home,
      liveSession: liveSession || null,
      pendingReview: pendingReview || null,
      onboarded: onboarded === '1',
      seenKept: seen,
      zeroTouch: zeroTouch !== '0',
    }
  }

  setToken = (t: string | null) => this.bridge.setItem(K.token, t ?? '')
  setDemo = (d: boolean) => this.bridge.setItem(K.demo, d ? '1' : '')
  setLastHome = (h: HomeRes | null) => this.bridge.setItem(K.lastHome, h ? JSON.stringify(h) : '')
  setLiveSession = (id: string | null) => this.bridge.setItem(K.liveSession, id ?? '')
  setPendingReview = (id: string | null) => this.bridge.setItem(K.pendingReview, id ?? '')
  setOnboarded = (v: boolean) => this.bridge.setItem(K.onboarded, v ? '1' : '')
  setZeroTouch = (on: boolean) => this.bridge.setItem(K.zeroTouch, on ? '' : '0')
  setSeenKept = (ids: string[]) => this.bridge.setItem(K.seenKept, JSON.stringify(ids.slice(-50)))
}
