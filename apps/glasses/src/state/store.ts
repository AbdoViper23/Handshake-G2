import type { HomeRes } from '@handshake/shared'
import type { Bridge } from '../bridge/types.ts'

// Persisted keys (docs/04): device token, demo flag, last Home payload, live session id, pending review session.
const K = {
  token: 'hs.deviceToken',
  demo: 'hs.demo',
  lastHome: 'hs.lastHome',
  liveSession: 'hs.liveSession',
  pendingReview: 'hs.pendingReview',
} as const

export interface Persisted {
  token: string | null
  demo: boolean
  lastHome: HomeRes | null
  liveSession: string | null
  pendingReview: string | null
}

export class Store {
  constructor(private readonly bridge: Bridge) {}

  async load(): Promise<Persisted> {
    const [token, demo, lastHome, liveSession, pendingReview] = await Promise.all([
      this.bridge.getItem(K.token),
      this.bridge.getItem(K.demo),
      this.bridge.getItem(K.lastHome),
      this.bridge.getItem(K.liveSession),
      this.bridge.getItem(K.pendingReview),
    ])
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
    }
  }

  setToken = (t: string | null) => this.bridge.setItem(K.token, t ?? '')
  setDemo = (d: boolean) => this.bridge.setItem(K.demo, d ? '1' : '')
  setLastHome = (h: HomeRes | null) => this.bridge.setItem(K.lastHome, h ? JSON.stringify(h) : '')
  setLiveSession = (id: string | null) => this.bridge.setItem(K.liveSession, id ?? '')
  setPendingReview = (id: string | null) => this.bridge.setItem(K.pendingReview, id ?? '')
}
