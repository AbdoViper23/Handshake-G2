import WebSocket from 'ws'
import { UtteranceAssembler, type DgResults } from './assembler.ts'
import type { SttFactory, SttStartOptions, SttStream } from './types.ts'

export const DEEPGRAM_WS = 'wss://api.deepgram.com/v1/listen'
const KEEPALIVE_CHECK_MS = 1000
const KEEPALIVE_IDLE_MS = 3000 // Deepgram closes after 10 s without data
const MAX_RECONNECTS = 5
const MAX_BUFFERED_FRAMES = 100 // ~10 s (docs/04 backpressure)

/** Canonical live parameters (docs/06, D19). */
export function deepgramLiveUrl(model: string, keyterms: string[], base = DEEPGRAM_WS): string {
  const p = new URLSearchParams({
    model,
    encoding: 'linear16',
    sample_rate: '16000',
    channels: '1',
    interim_results: 'true',
    utterance_end_ms: '1000',
    endpointing: '300',
    smart_format: 'true',
    diarize: 'true',
    mip_opt_out: 'true',
  })
  for (const k of keyterms) if (k.trim()) p.append('keyterm', k.trim())
  return `${base}?${p.toString()}`
}

/** Streams PCM to Deepgram nova-3. Sends KeepAlive every 5 s without audio and CloseStream on finish. */
export function deepgramFactory(apiKey: string, model: string, base = DEEPGRAM_WS): SttFactory {
  return (opts: SttStartOptions): SttStream => new DeepgramLive(apiKey, deepgramLiveUrl(model, opts.keyterms, base), opts)
}

class DeepgramLive implements SttStream {
  private ws!: WebSocket
  private readonly assembler: UtteranceAssembler
  private pending: Buffer[] = []
  private lastAudioAt = Date.now()
  private readonly keepAlive: NodeJS.Timeout
  private closed = false
  private finishing = false
  private reconnects = 0
  private finishResolve: (() => void) | null = null

  constructor(
    private readonly apiKey: string,
    private readonly url: string,
    private readonly opts: SttStartOptions,
  ) {
    this.assembler = new UtteranceAssembler({
      transcript: (t, f) => opts.events.onTranscript(t, f),
      utterance: u => opts.events.onUtterance(u),
    })
    this.connect()
    this.keepAlive = setInterval(() => {
      if (this.ws.readyState === WebSocket.OPEN && Date.now() - this.lastAudioAt >= KEEPALIVE_IDLE_MS) {
        this.ws.send(JSON.stringify({ type: 'KeepAlive' }))
      }
    }, KEEPALIVE_CHECK_MS)
    this.keepAlive.unref()
  }

  private connect(): void {
    const ws = new WebSocket(this.url, { headers: { Authorization: `Token ${this.apiKey}` } })
    this.ws = ws
    ws.on('open', () => {
      this.reconnects = 0
      for (const b of this.pending) ws.send(b)
      this.pending = []
    })
    ws.on('message', (data, isBinary) => {
      if (isBinary) return
      let m: { type?: string }
      try {
        m = JSON.parse(String(data)) as { type?: string }
      } catch {
        return
      }
      if (m.type === 'Results') this.assembler.results(m as DgResults)
      else if (m.type === 'UtteranceEnd') {
        this.assembler.utteranceEnd()
        this.opts.events.onUtteranceEnd()
      }
    })
    ws.on('error', err => this.opts.events.onError(`deepgram: ${err.message}`))
    ws.on('close', () => {
      if (this.ws !== ws) return
      this.assembler.utteranceEnd()
      if (this.finishing || this.closed || this.reconnects >= MAX_RECONNECTS) {
        this.closed = true
        clearInterval(this.keepAlive)
        this.finishResolve?.()
        if (!this.finishing && this.reconnects >= MAX_RECONNECTS) this.opts.events.onError('deepgram: gave up reconnecting')
        return
      }
      // Unexpected drop: tell the lens, buffer up to ~10 s and reconnect with backoff (P3 review, docs/04).
      this.opts.events.onError('deepgram: connection dropped, reconnecting')
      const delay = 500 * 2 ** this.reconnects++
      setTimeout(() => {
        if (!this.closed && !this.finishing) this.connect()
      }, delay).unref()
    })
  }

  write(pcm: Buffer): void {
    if (this.closed || this.finishing) return
    this.lastAudioAt = Date.now()
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(pcm)
    else if (this.pending.length < MAX_BUFFERED_FRAMES) this.pending.push(pcm)
  }

  finish(): Promise<void> {
    if (this.closed) return Promise.resolve()
    this.finishing = true
    return new Promise(resolve => {
      this.finishResolve = resolve
      if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'CloseStream' }))
      else this.ws.close()
      // Never hang the review on the provider.
      setTimeout(() => {
        this.close()
        resolve()
      }, 4000).unref()
    })
  }

  close(): void {
    clearInterval(this.keepAlive)
    this.closed = true
    if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) this.ws.close()
  }
}
