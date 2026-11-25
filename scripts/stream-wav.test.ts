import { describe, expect, it } from 'vitest'
import { pcmFromWav } from './stream-wav.ts'

function wav(rate: number, channels: number, samples: number): Buffer {
  const data = Buffer.alloc(samples * 2 * channels)
  const h = Buffer.alloc(44)
  h.write('RIFF', 0)
  h.writeUInt32LE(36 + data.length, 4)
  h.write('WAVE', 8)
  h.write('fmt ', 12)
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20)
  h.writeUInt16LE(channels, 22)
  h.writeUInt32LE(rate, 24)
  h.writeUInt32LE(rate * 2 * channels, 28)
  h.writeUInt16LE(2 * channels, 32)
  h.writeUInt16LE(16, 34)
  h.write('data', 36)
  h.writeUInt32LE(data.length, 40)
  return Buffer.concat([h, data])
}

describe('stream-wav', () => {
  it('extracts PCM from a 16 kHz mono WAV', () => {
    expect(pcmFromWav(wav(16000, 1, 1600)).length).toBe(3200)
  })
  it('rejects other formats', () => {
    expect(() => pcmFromWav(wav(44100, 2, 10))).toThrow(/16 kHz mono/)
  })
})
