import WebSocket from 'ws'
import { UtteranceAssembler, type DgResults } from './assembler.ts'
import type { SttFactory, SttStartOptions, SttStream } from './types.ts'

export const DEEPGRAM_WS = 'wss://api.deepgram.com/v1/listen'
const KEEPALIVE_MS = 5000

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
  private readonly ws: WebSocket
  private readonly assembler: UtteranceAssembler
  private pending: Buffer[] = []
  private lastAudioAt = Date.now()
  private readonly keepAlive: NodeJS.Timeout
  private closed = false
  private finishResolve: (() => void) | null = null

  constructor(apiKey: string, url: string, opts: SttStartOptions) {
    this.assembler = new UtteranceAssembler({
      transcript: (t, f) => opts.events.onTranscript(t, f),
      utterance: u => opts.events.onUtterance(u),
    })
    this.ws = new WebSocket(url, { headers: { Authorization: `Token ${apiKey}` } })
    this.ws.on('open', () => {
      for (const b of this.pending) this.ws.send(b)
      this.pending = []
    })
    this.ws.on('message', (data, isBinary) => {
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
        opts.events.onUtteranceEnd()
      }
    })
    this.ws.on('error', err => opts.events.onError(`deepgram: ${err.message}`))
    this.ws.on('close', () => {
      this.closed = true
      clearInterval(this.keepAlive)
      this.assembler.utteranceEnd()
      this.finishResolve?.()
    })
    this.keepAlive = setInterval(() => {
      if (this.ws.readyState === WebSocket.OPEN && Date.now() - this.lastAudioAt >= KEEPALIVE_MS) {
        this.ws.send(JSON.stringify({ type: 'KeepAlive' }))
      }
    }, KEEPALIVE_MS)
  }

  write(pcm: Buffer): void {
    if (this.closed) return
    this.lastAudioAt = Date.now()
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(pcm)
    else if (this.ws.readyState === WebSocket.CONNECTING && this.pending.length < 100) this.pending.push(pcm) // ~10 s buffer
  }

  finish(): Promise<void> {
    if (this.closed) return Promise.resolve()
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
    if (!this.closed) this.ws.close()
    this.closed = true
  }
}
