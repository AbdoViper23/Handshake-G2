import { DEMO_SCRIPT } from '../demo/constants.ts'
import type { SttFactory, SttStream, Utterance } from './types.ts'

/** Bytes of PCM per scripted line: 3 s of 16 kHz s16le audio. */
export const FAKE_BYTES_PER_LINE = 96_000

/**
 * FakeStt (demo mode, D29): emits the scripted docs/13 conversation. Incoming audio drives the pace, so the demo
 * moves only while the mic is streaming. Omar speaks first, so he is S0 (nothing may assume S0 is the user).
 */
export function fakeSttFactory(script: { speaker: string; text: string }[] = DEMO_SCRIPT, bytesPerLine = FAKE_BYTES_PER_LINE): SttFactory {
  return ({ events }) => {
    let bytes = 0
    let next = 0
    let closed = false
    const stream: SttStream = {
      write(pcm: Buffer) {
        if (closed || next >= script.length) return
        bytes += pcm.length
        const line = script[next]
        if (!line) return
        if (bytes >= bytesPerLine / 2 && bytes - pcm.length < bytesPerLine / 2) {
          const words = line.text.split(' ')
          events.onTranscript(words.slice(0, Math.ceil(words.length / 2)).join(' '), false)
        }
        if (bytes >= bytesPerLine) {
          bytes = 0
          next++
          const u: Utterance = { text: line.text, speaker: line.speaker }
          events.onTranscript(line.text, true)
          events.onUtterance(u)
          events.onUtteranceEnd()
        }
      },
      async finish() {
        closed = true
      },
      close() {
        closed = true
      },
    }
    return stream
  }
}
