import { withTimeout } from '../lib/errors.ts'

export const DEEPGRAM_LISTEN = 'https://api.deepgram.com/v1/listen'

/** Transcribes a short PCM note. The audio buffer is sent once and never stored (Hard rule 4). */
export type NoteTranscriber = (pcm: Buffer) => Promise<string>

/** Pre-recorded Deepgram request for Quick Note (docs/06), with mip_opt_out (D19). */
export function deepgramNoteUrl(model: string, base = DEEPGRAM_LISTEN): string {
  const p = new URLSearchParams({
    model,
    encoding: 'linear16',
    sample_rate: '16000',
    channels: '1',
    smart_format: 'true',
    mip_opt_out: 'true',
  })
  return `${base}?${p.toString()}`
}

export class SttFailed extends Error {}

export function deepgramNoteTranscriber(apiKey: string, model: string, fetchImpl: typeof fetch = fetch, base = DEEPGRAM_LISTEN): NoteTranscriber {
  return pcm =>
    withTimeout(
      15_000,
      async signal => {
        const res = await fetchImpl(deepgramNoteUrl(model, base), {
          method: 'POST',
          headers: { Authorization: `Token ${apiKey}`, 'Content-Type': 'application/octet-stream' },
          body: new Uint8Array(pcm),
          signal,
        })
        if (!res.ok) throw new SttFailed(`deepgram ${res.status}`)
        const json = (await res.json()) as { results?: { channels?: { alternatives?: { transcript?: string }[] }[] } }
        return (json.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? '').trim()
      },
      () => new SttFailed('deepgram timeout'),
    )
}

/** Demo notes (D29): the docs/02 M6 example, so a held Quick Note works with no microphone or key. */
export const DEMO_NOTE_TEXT = 'Met Omar from Acme, promised the deck Thursday, he will intro me to Sara.'

export const fakeNoteTranscriber: NoteTranscriber = async () => DEMO_NOTE_TEXT
