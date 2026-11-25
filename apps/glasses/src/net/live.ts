import { LiveServerMsg, type LiveClientMsg } from '@handshake/shared'

export interface LiveHandlers {
  onMessage(msg: LiveServerMsg): void
  /** Socket closed without close() being called (network drop, WebView suspension). */
  onDrop(): void
}

/** /v1/live client: JSON hello first (token never in the URL), then binary PCM frames and JSON messages. */
export class LiveClient {
  private ws: WebSocket | null = null
  private closedByUs = false
  private queue: string[] = []

  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly sessionId: string,
    private readonly handlers: LiveHandlers,
    private readonly WS: typeof WebSocket = globalThis.WebSocket,
  ) {}

  connect(): void {
    this.closedByUs = false
    const ws = new this.WS(this.url)
    ws.binaryType = 'arraybuffer'
    this.ws = ws
    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'hello',
          token: this.token,
          sessionId: this.sessionId,
        } satisfies LiveClientMsg),
      )
      for (const m of this.queue) ws.send(m)
      this.queue = []
    }
    ws.onmessage = ev => {
      if (typeof ev.data !== 'string') return
      let raw: unknown
      try {
        raw = JSON.parse(ev.data)
      } catch {
        return
      }
      const parsed = LiveServerMsg.safeParse(raw)
      if (parsed.success) this.handlers.onMessage(parsed.data)
    }
    ws.onclose = () => {
      this.ws = null
      if (!this.closedByUs) this.handlers.onDrop()
    }
    ws.onerror = () => {
      // onclose follows; nothing to do here
    }
  }

  get open(): boolean {
    return this.ws?.readyState === 1
  }

  sendPcm(pcm: Uint8Array): void {
    // Copy into a plain ArrayBuffer-backed view (the SDK may hand us a view over a larger buffer).
    if (this.ws?.readyState === 1) this.ws.send(new Uint8Array(pcm))
  }

  send(msg: LiveClientMsg): void {
    const s = JSON.stringify(msg)
    if (this.ws?.readyState === 1) this.ws.send(s)
    else this.queue.push(s)
  }

  close(): void {
    this.closedByUs = true
    this.ws?.close()
    this.ws = null
  }
}
