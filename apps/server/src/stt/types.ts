/** One finished utterance. `speaker` is a diarization label (S0, S1...), never an identity (D22). */
export interface Utterance {
  text: string
  speaker: string
  /** SDK speakerRole hint for the frames of this utterance, when the glasses provided one. */
  roleHint?: 'self' | 'other'
}

export interface SttEvents {
  /** Running text for the lens (final so far + interim tail). */
  onTranscript(text: string, final: boolean): void
  onUtterance(u: Utterance): void
  onUtteranceEnd(): void
  onError(message: string): void
}

export interface SttStream {
  write(pcm: Buffer): void
  /** Flush and close (CloseStream). Resolves when the provider has sent its last results. */
  finish(): Promise<void>
  close(): void
}

export interface SttStartOptions {
  keyterms: string[]
  events: SttEvents
}

export type SttFactory = (opts: SttStartOptions) => SttStream
