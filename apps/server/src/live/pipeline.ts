import type { ReviewItem } from '@handshake/shared'
import type { PersonRow } from '../db/schema.ts'
import type { Utterance } from '../stt/types.ts'
import type { LiveSession, SessionPipeline } from './session.ts'

/**
 * Per-session pipeline. Phase 3: transcripts only; scheduling (P4) and commitment (P5) detectors plug in here.
 */
export class Pipeline implements SessionPipeline {
  async onUtterance(_s: LiveSession, _u: Utterance): Promise<void> {}
  async onUtteranceEnd(_s: LiveSession): Promise<void> {}
  async onAction(_s: LiveSession, _cardId: string, _optionId: string): Promise<{ ok: boolean; text: string }> {
    return { ok: false, text: 'Card expired. Nothing booked.' }
  }
  onDismiss(_s: LiveSession, _cardId: string): void {}
  async onCounterpart(_s: LiveSession, _p: PersonRow): Promise<void> {}
  async onEnd(_s: LiveSession): Promise<ReviewItem[]> {
    return []
  }
}
