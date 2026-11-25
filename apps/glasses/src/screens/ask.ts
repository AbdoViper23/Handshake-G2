import type { AskRes } from '@handshake/shared'
import type { App } from '../app.ts'
import type { Input } from '../input.ts'
import { ApiFailure } from '../net/api.ts'
import type { View } from '../ui/layout.ts'
import { Screen, type HoldResult } from './base.ts'

const MAX_BYTES = 15 * 32_000

/** S11 ASK (Should): hold on Person, ask, release. Two-line answer with its source, only from saved data. */
export class AskScreen extends Screen {
  readonly name = 'ask' as const
  private chunks: Uint8Array[] = []
  private bytes = 0
  private state: 'listening' | 'thinking' | 'answer' = 'listening'
  private answer: AskRes | null = null
  private error: string | null = null

  constructor(
    app: App,
    private readonly personId: string | undefined,
  ) {
    super(app)
  }

  view(): View {
    if (this.state === 'listening') return { header: ['ASK'], body: ['Listening...', 'e.g. "What did I promise Omar?"'], footer: 'Release to ask' }
    if (this.state === 'thinking') return { header: ['ASK'], body: ['Thinking...'], footer: '' }
    if (this.error) return { header: ['ASK'], body: [this.error], footer: '2x: back' }
    const a = this.answer
    return { header: ['ASK'], body: [...(a?.lines ?? []), `Source: ${a?.sourceLabel ?? ''}`], footer: 'Tap: back | 2x: back' }
  }

  override async onEnter(): Promise<void> {
    if (this.state !== 'listening' || this.bytes > 0) return
    this.app.setAudioSink(pcm => {
      if (this.state === 'listening' && this.bytes + pcm.length <= MAX_BYTES) {
        this.chunks.push(pcm)
        this.bytes += pcm.length
      }
    })
    await this.app.bridge.audioControl(true)
  }

  override onExit(): void {
    this.app.setAudioSink(null)
    void this.app.bridge.audioControl(false)
  }

  override async onHoldEnd(_r: HoldResult): Promise<void> {
    if (this.state !== 'listening') return
    this.state = 'thinking'
    this.onExit()
    await this.app.render()
    const pcm = new Uint8Array(this.bytes)
    let off = 0
    for (const c of this.chunks) {
      pcm.set(c, off)
      off += c.length
    }
    this.chunks = []
    try {
      this.answer = await this.app.api.askAudio(pcm, this.personId)
    } catch (e) {
      this.error = e instanceof ApiFailure ? e.lens : 'Could not answer. Try again.'
    }
    this.state = 'answer'
    if (this.app.top() === this) await this.app.render()
  }

  override onInput(i: Input): void {
    if (this.state === 'answer' && (i.type === 'tap' || i.type === 'double')) this.app.back()
  }
}
