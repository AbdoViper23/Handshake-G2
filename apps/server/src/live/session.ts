import type { WebSocket } from 'ws'
import type { LiveServerMsg, ReviewItem } from '@handshake/shared'
import type { PersonRow, User } from '../db/schema.ts'
import type { SttFactory, SttStream, Utterance } from '../stt/types.ts'

export const GRACE_MS = 120_000
const TRANSCRIPT_MIN_INTERVAL_MS = 500 // max 2 transcript messages per second (docs/04)

/** Detectors and actions plugged into a live session (scheduling, commitments, final extraction). */
export interface SessionPipeline {
  onUtterance(s: LiveSession, u: Utterance): Promise<void>
  onUtteranceEnd(s: LiveSession): Promise<void>
  onAction(s: LiveSession, cardId: string, optionId: string): Promise<{ ok: boolean; text: string }>
  onDismiss(s: LiveSession, cardId: string): void
  /** Tap on the zero-touch toast (D48): delete the event the agreement booked and show the card again. */
  onUndoAuto(s: LiveSession, cardId: string): Promise<{ ok: boolean; text: string }>
  onCounterpart(s: LiveSession, person: PersonRow): Promise<void>
  /** Final pass on End session: returns the Review items (persisted by the caller). */
  onEnd(s: LiveSession): Promise<ReviewItem[]>
}

export interface SessionLog {
  info(obj: object, msg: string): void
  warn(obj: object, msg: string): void
}

/**
 * One live conversation: audio in, transcripts and cards out. Audio is forwarded to STT and never stored
 * (Hard rule 4). The transcript lives only in memory for detection and review.
 */
export class LiveSession {
  readonly utterances: Utterance[] = []
  socket: WebSocket | null = null
  ended = false
  reviewItems: ReviewItem[] | null = null
  counts = { meetings: 0, promises: 0 }
  /** Device setting (D48): zero-touch agreement on/off, from the glasses menu. On until the device says otherwise. */
  zeroTouch = true
  /** Last time speakerRole said "self"/"other" for incoming frames (hint only, D22). */
  roleHint: 'self' | 'other' | undefined
  private stt: SttStream | null = null
  private graceTimer: NodeJS.Timeout | null = null
  private lastTranscriptAt = 0
  private pendingTranscript: { text: string; final: boolean } | null = null
  private transcriptTimer: NodeJS.Timeout | null = null
  private queue: Promise<void> = Promise.resolve()
  private endPromise: Promise<ReviewItem[]> | null = null
  private discarded = false

  constructor(
    readonly id: string,
    readonly user: User,
    public counterpart: PersonRow | null,
    private readonly sttFactory: SttFactory | null,
    readonly pipeline: SessionPipeline,
    private readonly log: SessionLog,
    private readonly onEnded: (s: LiveSession, items: ReviewItem[]) => Promise<void>,
    readonly startedAt: Date,
  ) {
    // A session that never gets a socket still auto-ends (P3 review).
    this.startGrace()
  }

  /** Socket (re)attached after hello. Cancels the grace timer. Returns false for a socket that already closed. */
  attach(socket: WebSocket): boolean {
    if (socket.readyState !== 1 || this.ended) return false
    if (this.graceTimer) clearTimeout(this.graceTimer)
    this.graceTimer = null
    if (this.socket && this.socket !== socket) this.socket.close()
    this.socket = socket
    if (!this.stt) this.startStt()
    return true
  }

  private startGrace(): void {
    if (this.graceTimer) clearTimeout(this.graceTimer)
    this.graceTimer = setTimeout(() => void this.end(), GRACE_MS)
    this.graceTimer.unref()
  }

  private startStt(): void {
    if (!this.sttFactory) {
      this.send({ type: 'status', level: 'error', text: 'Transcription not set up. Nothing recorded.' })
      return
    }
    const keyterms = [this.counterpart?.displayName, this.counterpart?.company].filter(
      (k): k is string => !!k,
    )
    this.stt = this.sttFactory({
      keyterms,
      events: {
        onTranscript: (text, final) => this.queueTranscript(text, final),
        onUtterance: u =>
          this.enqueue(async () => {
            const withHint: Utterance = this.roleHint ? { ...u, roleHint: this.roleHint } : u
            this.utterances.push(withHint)
            await this.pipeline.onUtterance(this, withHint)
          }),
        onUtteranceEnd: () => this.enqueue(() => this.pipeline.onUtteranceEnd(this)),
        onError: message => {
          this.log.warn({ sessionId: this.id, message }, 'stt error')
          this.send({ type: 'status', level: 'warn', text: 'Transcription paused' })
        },
      },
    })
  }

  /** Detector work runs strictly in order so cards follow the conversation. */
  enqueue(fn: () => Promise<void>): void {
    this.queue = this.queue
      .then(fn)
      .catch(err => this.log.warn({ sessionId: this.id, err: String(err) }, 'pipeline error'))
  }

  /** Waits for all queued detector work (used by tests and before the final extraction). */
  idle(): Promise<void> {
    return this.queue
  }

  /** Socket closed without End: keep the session 120 s, then auto-end and keep the review (docs/04). */
  detach(socket: WebSocket): void {
    if (this.socket !== socket) return
    this.socket = null
    if (this.ended) return
    this.startGrace()
  }

  pcm(buf: Buffer): void {
    if (!this.ended) this.stt?.write(buf)
  }

  send(msg: LiveServerMsg): void {
    if (this.socket && this.socket.readyState === 1) this.socket.send(JSON.stringify(msg))
  }

  /** `last`: short label of what was just caught, shown on the lens as "Caught: <last>". */
  sendCounts(last?: string): void {
    this.send({
      type: 'counts',
      meetings: this.counts.meetings,
      promises: this.counts.promises,
      ...(last ? { last: last.slice(0, 80) } : {}),
    })
  }

  private queueTranscript(text: string, final: boolean): void {
    this.pendingTranscript = { text: text.slice(-200), final }
    const wait = TRANSCRIPT_MIN_INTERVAL_MS - (Date.now() - this.lastTranscriptAt)
    if (wait <= 0) this.flushTranscript()
    else if (!this.transcriptTimer) {
      this.transcriptTimer = setTimeout(() => this.flushTranscript(), wait)
      this.transcriptTimer.unref()
    }
  }

  private flushTranscript(): void {
    this.transcriptTimer = null
    if (!this.pendingTranscript) return
    this.lastTranscriptAt = Date.now()
    this.send({ type: 'transcript', ...this.pendingTranscript })
    this.pendingTranscript = null
  }

  /** End session (tap, menu, or grace expiry). Idempotent. */
  end(): Promise<ReviewItem[]> {
    if (this.endPromise) return this.endPromise
    this.endPromise = (async () => {
      this.ended = true
      if (this.graceTimer) clearTimeout(this.graceTimer)
      if (this.transcriptTimer) clearTimeout(this.transcriptTimer)
      await this.stt?.finish()
      this.stt = null
      await this.idle()
      let items: ReviewItem[] = []
      try {
        items = await this.pipeline.onEnd(this)
      } catch (err) {
        this.log.warn({ sessionId: this.id, err: String(err) }, 'final extraction failed')
      }
      this.reviewItems = items
      try {
        await this.onEnded(this, items)
      } catch (err) {
        // Persisting failed: tell the lens what did not happen instead of crashing (P3 review).
        this.log.warn({ sessionId: this.id, err: String(err) }, 'saving review failed')
        this.send({ type: 'status', level: 'error', text: 'Could not save the review. Nothing saved.' })
        return items
      }
      if (this.discarded) return items
      this.send({
        type: 'review',
        sessionId: this.id,
        counterpart: this.counterpart
          ? {
              id: this.counterpart.id,
              displayName: this.counterpart.displayName,
              email: this.counterpart.email,
              company: this.counterpart.company,
            }
          : null,
        items,
      })
      return items
    })()
    return this.endPromise
  }

  /** POST /discard: stop everything; nothing is saved or replayed. */
  discard(): void {
    this.discarded = true
    this.ended = true
    this.dispose()
    this.socket?.close()
    this.socket = null
  }

  dispose(): void {
    if (this.graceTimer) clearTimeout(this.graceTimer)
    if (this.transcriptTimer) clearTimeout(this.transcriptTimer)
    this.stt?.close()
    this.stt = null
  }
}
