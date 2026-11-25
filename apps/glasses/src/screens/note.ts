import type { App } from '../app.ts'
import type { Input } from '../input.ts'
import { ApiFailure } from '../net/api.ts'
import { MODE, NOTE, rec, STATUS } from '../ui/copy.ts'
import { COLOR, type View } from '../ui/layout.ts'
import { clock } from '../ui/format.ts'
import { Screen, type HoldResult } from './base.ts'
import { ReviewScreen } from './review.ts'

const MAX_BYTES = 30 * 32_000 // 30 s of 16 kHz s16le mono (docs/04: notes up to 30 s)
const MIN_BYTES = 16_000 // 0.5 s

/**
 * S9 QUICK NOTE. Records while held (push-to-talk), or from menu item 3 until tap.
 * Audio stays in memory only, is posted once to /v1/notes, then dropped (Hard rule 4).
 */
export class NoteScreen extends Screen {
  readonly name = 'note' as const
  private chunks: Uint8Array[] = []
  private bytes = 0
  private startedAt = 0
  private state: 'recording' | 'processing' = 'recording'
  private timer: unknown = null

  constructor(
    app: App,
    private readonly opts: { viaMenu: boolean },
  ) {
    super(app)
  }

  view(): View {
    if (this.state === 'processing') {
      return {
        header: [MODE.note],
        blocks: [{ lines: [NOTE.thinking] }, { lines: [NOTE.thinkingDetail], color: COLOR.secondary }],
        footer: NOTE.thinkingFooter,
      }
    }
    return {
      header: [MODE.note, rec(clock(this.app.env.now() - this.startedAt))],
      blocks: [
        { lines: [this.opts.viaMenu ? NOTE.listeningTap : NOTE.listeningHold] },
        { lines: [NOTE.prompt, NOTE.example], color: COLOR.secondary },
      ],
      footer: this.opts.viaMenu ? NOTE.tapFooter : NOTE.holdFooter,
    }
  }

  override async onEnter(): Promise<void> {
    if (this.startedAt !== 0) return
    this.startedAt = this.app.env.now()
    this.app.setAudioSink(pcm => this.onPcm(pcm))
    await this.app.bridge.audioControl(true)
    this.timer = this.app.env.setInterval(() => void this.app.render(), 1000)
  }

  override onExit(): void {
    this.stopMic()
  }

  private onPcm(pcm: Uint8Array): void {
    if (this.state !== 'recording') return
    if (this.bytes + pcm.length > MAX_BYTES) {
      void this.finish()
      return
    }
    this.chunks.push(pcm)
    this.bytes += pcm.length
  }

  private stopMic(): void {
    if (this.timer !== null) this.app.env.clearInterval(this.timer)
    this.timer = null
    this.app.setAudioSink(null)
    void this.app.bridge.audioControl(false)
  }

  override async onHoldEnd(_r: HoldResult): Promise<void> {
    if (!this.opts.viaMenu) await this.finish()
  }

  override async onInput(i: Input): Promise<void> {
    if (i.type === 'tap' && this.opts.viaMenu) await this.finish()
    else if (i.type === 'double' && this.state === 'recording') {
      this.chunks = []
      this.app.back()
    }
  }

  private async finish(): Promise<void> {
    if (this.state !== 'recording') return
    this.state = 'processing'
    this.stopMic()
    await this.app.render()
    const pcm = new Uint8Array(this.bytes)
    let off = 0
    for (const c of this.chunks) {
      pcm.set(c, off)
      off += c.length
    }
    this.chunks = []
    if (pcm.length < MIN_BYTES) {
      this.app.replace(
        this,
        new (await import('./status.ts')).StatusScreen(this.app, STATUS.tooShort, MODE.notSaved),
      )
      return
    }
    try {
      const r = await this.app.api.note(pcm)
      await this.app.store.setPendingReview(r.sessionId)
      this.app.replace(
        this,
        new ReviewScreen(this.app, r.sessionId, r.counterpart, r.items, null, r.heard ?? null),
      )
    } catch (e) {
      const { StatusScreen } = await import('./status.ts')
      this.app.replace(
        this,
        new StatusScreen(this.app, e instanceof ApiFailure ? e.lens : STATUS.noteFailed, MODE.notSaved),
      )
    }
  }
}
