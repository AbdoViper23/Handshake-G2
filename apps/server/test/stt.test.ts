import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocketServer } from 'ws'
import { UtteranceAssembler } from '../src/stt/assembler.ts'
import { deepgramFactory, deepgramLiveUrl } from '../src/stt/deepgram.ts'
import { fakeSttFactory } from '../src/stt/fake.ts'
import type { Utterance } from '../src/stt/types.ts'

const res = (t: string, isFinal: boolean, speechFinal = false, speaker = 0) => ({
  type: 'Results' as const,
  is_final: isFinal,
  speech_final: speechFinal,
  channel: { alternatives: [{ transcript: t, words: t.split(' ').map(w => ({ word: w, speaker })) }] },
})

describe('utterance assembler (docs/06)', () => {
  it('joins is_final segments until speech_final and labels the majority speaker', () => {
    const out: Utterance[] = []
    const transcripts: string[] = []
    const a = new UtteranceAssembler({ transcript: t => transcripts.push(t), utterance: u => out.push(u) })
    a.results(res('Tuesday at', false, false, 1))
    a.results(res('Tuesday at three', true, false, 1))
    a.results(res('works for me', true, true, 1))
    expect(out).toEqual([{ text: 'Tuesday at three works for me', speaker: 'S1' }])
    expect(transcripts.at(-1)).toBe('Tuesday at three works for me')
  })
  it('UtteranceEnd flushes a pending utterance; empty finals are ignored', () => {
    const out: Utterance[] = []
    const a = new UtteranceAssembler({ transcript: () => {}, utterance: u => out.push(u) })
    a.results(res('', true))
    a.utteranceEnd()
    expect(out).toEqual([])
    a.results(res('I will send the deck', true))
    a.utteranceEnd()
    expect(out).toEqual([{ text: 'I will send the deck', speaker: 'S0' }])
  })
})

describe('deepgram live client', () => {
  let wss: WebSocketServer | null = null
  afterEach(() => wss?.close())

  it('uses the canonical URL params (D19)', () => {
    const u = new URL(deepgramLiveUrl('nova-3', ['Omar Said', 'Acme']))
    const p = Object.fromEntries(u.searchParams)
    expect(p).toMatchObject({
      model: 'nova-3', encoding: 'linear16', sample_rate: '16000', channels: '1', interim_results: 'true',
      utterance_end_ms: '1000', endpointing: '300', smart_format: 'true', diarize: 'true', mip_opt_out: 'true',
    })
    expect(u.searchParams.getAll('keyterm')).toEqual(['Omar Said', 'Acme'])
  })

  it('authenticates with a header, forwards PCM, assembles results and sends CloseStream', async () => {
    wss = new WebSocketServer({ port: 0 })
    await once(wss, 'listening')
    const port = (wss.address() as AddressInfo).port
    const received: { binary: number; texts: string[]; auth?: string; url?: string } = { binary: 0, texts: [] }
    wss.on('connection', (ws, req) => {
      received.auth = req.headers.authorization
      received.url = req.url
      ws.on('message', (d, isBinary) => {
        if (isBinary) {
          received.binary += (d as Buffer).length
          ws.send(JSON.stringify(res('Tuesday at three works for me', true, true, 1)))
        } else {
          received.texts.push(String(d))
          if (String(d).includes('CloseStream')) ws.close()
        }
      })
    })
    const utterances: Utterance[] = []
    const stream = deepgramFactory('test-key', 'nova-3', `ws://127.0.0.1:${port}/v1/listen`)({
      keyterms: ['Omar'],
      events: { onTranscript: () => {}, onUtterance: u => utterances.push(u), onUtteranceEnd: () => {}, onError: () => {} },
    })
    stream.write(Buffer.alloc(3200))
    await new Promise(r => setTimeout(r, 300))
    await stream.finish()
    expect(received.auth).toBe('Token test-key')
    expect(received.url).toContain('keyterm=Omar')
    expect(received.binary).toBe(3200)
    expect(received.texts.some(t => t.includes('CloseStream'))).toBe(true)
    expect(utterances).toEqual([{ text: 'Tuesday at three works for me', speaker: 'S1' }])
  })
})

describe('FakeStt', () => {
  it('emits the docs/13 script, paced by audio, with Omar as S0', () => {
    const out: Utterance[] = []
    const s = fakeSttFactory(undefined, 6400)({
      keyterms: [],
      events: { onTranscript: () => {}, onUtterance: u => out.push(u), onUtteranceEnd: () => {}, onError: () => {} },
    })
    for (let i = 0; i < 2; i++) s.write(Buffer.alloc(3200))
    expect(out).toEqual([{ text: 'Can we follow up next week, Tuesday at three?', speaker: 'S0' }])
    for (let i = 0; i < 20; i++) s.write(Buffer.alloc(3200))
    expect(out).toHaveLength(6) // docs/13: Omar's "Four works for me." is line 4 (D48)
    expect(out[4]).toEqual({ text: "I'll send you the deck by Thursday.", speaker: 'S1' })
  })
})
