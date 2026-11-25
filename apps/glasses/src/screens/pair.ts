import type { Input } from '../input.ts'
import { ApiFailure } from '../net/api.ts'
import { textWidth, INNER_W } from '../ui/fit.ts'
import type { View } from '../ui/layout.ts'
import { spacedCode } from '../ui/format.ts'
import { Screen } from './base.ts'

const POLL_MS = 2000

/** S0 PAIR: shows the code and companion URL, polls /pair/status every 2 s, tap = demo mode. */
export class PairScreen extends Screen {
  readonly name = 'pair' as const
  private code: string | null = null
  private pairId: string | null = null
  private linkLabel = ''
  private expiresAt = 0
  private note = 'Waiting...'
  private timer: unknown = null
  private active = false

  view(): View {
    const body = ['Link your Google account']
    if (this.code) {
      const open = `1. Open  ${this.linkLabel}`
      if (textWidth(open) <= INNER_W) body.push(open)
      else body.push('1. Open', `   ${this.linkLabel}`)
      body.push(`2. Enter code  ${spacedCode(this.code)}`)
    }
    body.push(this.note)
    return { header: ['HANDSHAKE', 'SETUP'], body, footer: 'Tap: demo mode | 2x: exit' }
  }

  override async onEnter(): Promise<void> {
    this.active = true
    await this.newCode()
  }

  override onExit(): void {
    this.active = false
    if (this.timer !== null) this.app.env.clearTimeout(this.timer)
    this.timer = null
  }

  override async onInput(i: Input): Promise<void> {
    if (i.type === 'tap') await this.app.enterDemo()
  }

  private async newCode(): Promise<void> {
    if (!this.active) return
    try {
      const r = await this.app.api.pairStart()
      this.code = r.code
      this.pairId = r.pairId
      this.linkLabel = r.linkLabel
      this.expiresAt = Date.parse(r.expiresAt)
      this.note = 'Waiting...'
    } catch (e) {
      this.note = e instanceof ApiFailure ? `${e.lens} Retrying...` : 'Offline. Retrying...'
    }
    await this.app.render()
    this.schedule()
  }

  private schedule(): void {
    if (!this.active) return
    this.timer = this.app.env.setTimeout(() => void this.poll(), POLL_MS)
  }

  private async poll(): Promise<void> {
    if (!this.active) return
    if (!this.pairId || Date.now() >= this.expiresAt) return this.newCode()
    try {
      const s = await this.app.api.pairStatus(this.pairId)
      if (s.status === 'claimed') {
        this.app.token = s.deviceToken
        this.app.demo = false
        await Promise.all([this.app.store.setToken(s.deviceToken), this.app.store.setDemo(false)])
        this.app.goHome()
        return
      }
      if (s.status === 'expired') return this.newCode()
    } catch {
      // keep polling; the code is still valid until expiresAt
    }
    this.schedule()
  }
}
