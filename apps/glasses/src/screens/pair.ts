import type { Input } from '../input.ts'
import { ApiFailure } from '../net/api.ts'
import { MODE, PAIR } from '../ui/copy.ts'
import { textWidth } from '../ui/fit.ts'
import { COLOR, FRAME_W, type Block, type View } from '../ui/layout.ts'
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
  private note: string = PAIR.gettingCode
  private timer: unknown = null
  private active = false
  private startingDemo = false

  view(): View {
    const blocks: Block[] = []
    if (this.code) {
      const open = PAIR.open(this.linkLabel)
      const steps = textWidth(open) <= FRAME_W ? [open] : [PAIR.openLabel, `   ${this.linkLabel}`]
      steps.push(PAIR.code(spacedCode(this.code)))
      // The pitch line only when the host is short enough to leave room for it.
      if (steps.length === 2) blocks.push({ lines: [PAIR.pitch], color: COLOR.secondary })
      blocks.push({ lines: [PAIR.title] }, { lines: steps, frame: true, capture: true })
    } else {
      blocks.push({ lines: [PAIR.pitch], color: COLOR.secondary }, { lines: [PAIR.title], capture: true })
    }
    const note = this.startingDemo ? PAIR.startingDemo : this.note
    blocks.push({ lines: this.startingDemo ? [note] : [note, PAIR.orDemo], color: COLOR.secondary, rows: 2 })
    return { header: [MODE.app, MODE.setup], blocks, footer: PAIR.footer }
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
    if (i.type !== 'tap' || this.startingDemo) return
    // Feedback first (the demo session is a network round trip).
    this.startingDemo = true
    await this.app.render()
    await this.app.enterDemo()
    this.startingDemo = false
    if (this.app.top() === this) await this.app.render()
  }

  private async newCode(): Promise<void> {
    if (!this.active) return
    try {
      const r = await this.app.api.pairStart()
      this.code = r.code
      this.pairId = r.pairId
      this.linkLabel = r.linkLabel
      this.expiresAt = Date.parse(r.expiresAt)
      this.note = PAIR.waiting
    } catch (e) {
      this.note = e instanceof ApiFailure ? `${e.lens} Retrying...` : PAIR.offline
    }
    if (this.app.top() === this) await this.app.render()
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
        await this.app.linked(s.deviceToken)
        return
      }
      if (s.status === 'expired') return this.newCode()
    } catch {
      // keep polling; the code is still valid until expiresAt
    }
    this.schedule()
  }
}
