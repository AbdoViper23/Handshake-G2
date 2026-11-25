import type { AskRes } from '@handshake/shared'
import type { App } from '../app.ts'
import type { Input } from '../input.ts'
import { ApiFailure } from '../net/api.ts'
import { ASK, MODE } from '../ui/copy.ts'
import { wrap } from '../ui/fit.ts'
import { COLOR, TEXT_W, type View } from '../ui/layout.ts'
import { messageBlocks } from './status.ts'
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
    const header = [MODE.ask]
    if (this.state === 'listening')
      return { header, blocks: messageBlocks(ASK.listening, ASK.example), footer: ASK.listenFooter }
    if (this.state === 'thinking')
      return { header, blocks: messageBlocks(ASK.thinking, ASK.thinkingDetail), footer: ASK.thinkingFooter }
    if (this.error)
      return { header, blocks: messageBlocks(this.error, ASK.errorDetail), footer: ASK.errorFooter }
    const a = this.answer
    const lines = (a?.lines ?? []).flatMap(l => wrap(l, 2, TEXT_W)).slice(0, 4)
    return {
      header,
      blocks: [{ lines }, { lines: [ASK.source(a?.sourceLabel ?? '')], color: COLOR.secondary }],
      footer: ASK.answerFooter,
    }
  }

  /** After an answer or an error, holding again asks a new question. */
  override onHoldArmed(): void {
    if (this.state === 'answer') this.app.replace(this, new AskScreen(this.app, this.personId))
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
