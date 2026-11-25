import type { Utterance } from './types.ts'

/** Subset of a Deepgram live "Results" message. */
export interface DgResults {
  type: 'Results'
  is_final?: boolean
  speech_final?: boolean
  channel?: {
    alternatives?: { transcript?: string; words?: { word?: string; punctuated_word?: string; speaker?: number }[] }[]
  }
}

/**
 * Joins `is_final` segments until `speech_final` or `UtteranceEnd` (docs/06) and labels the utterance
 * with the majority diarization speaker.
 */
export class UtteranceAssembler {
  private parts: string[] = []
  private speakerVotes = new Map<number, number>()
  private interim = ''

  constructor(
    private readonly emit: {
      transcript(text: string, final: boolean): void
      utterance(u: Utterance): void
    },
  ) {}

  results(m: DgResults): void {
    const alt = m.channel?.alternatives?.[0]
    const text = (alt?.transcript ?? '').trim()
    if (m.is_final) {
      if (text) {
        this.parts.push(text)
        for (const w of alt?.words ?? []) {
          if (typeof w.speaker === 'number') this.speakerVotes.set(w.speaker, (this.speakerVotes.get(w.speaker) ?? 0) + 1)
        }
      }
      this.interim = ''
      this.emit.transcript(this.current(), true)
      if (m.speech_final) this.flush()
    } else {
      this.interim = text
      if (text) this.emit.transcript(this.current(), false)
    }
  }

  utteranceEnd(): void {
    this.flush()
  }

  private current(): string {
    return [...this.parts, this.interim].filter(Boolean).join(' ')
  }

  private flush(): void {
    if (this.parts.length === 0) return
    let best = 0
    let bestVotes = -1
    for (const [spk, votes] of this.speakerVotes) {
      if (votes > bestVotes) {
        best = spk
        bestVotes = votes
      }
    }
    const u: Utterance = { text: this.parts.join(' '), speaker: `S${best}` }
    this.parts = []
    this.speakerVotes.clear()
    this.interim = ''
    this.emit.utterance(u)
  }
}
