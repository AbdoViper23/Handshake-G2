// Streams a 16 kHz mono 16-bit WAV (or silence) to /v1/live in 100 ms chunks and prints what the server sends.
// Usage:
//   tsx scripts/stream-wav.ts --file talk.wav [--base http://localhost:8787] [--token <device token>]
//   tsx scripts/stream-wav.ts --silence 20        # demo mode: silence drives the scripted FakeStt conversation
// Without --token it creates a demo session. Audio is read from disk and streamed; nothing is stored.
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import WebSocket from 'ws'

export function pcmFromWav(buf: Buffer): Buffer {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE')
    throw new Error('not a WAV file')
  let off = 12
  let fmtOk = false
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4)
    const size = buf.readUInt32LE(off + 4)
    if (id === 'fmt ') {
      const format = buf.readUInt16LE(off + 8)
      const channels = buf.readUInt16LE(off + 10)
      const rate = buf.readUInt32LE(off + 12)
      const bits = buf.readUInt16LE(off + 22)
      if (format !== 1 || channels !== 1 || rate !== 16000 || bits !== 16) {
        throw new Error(
          `need PCM 16 kHz mono 16-bit, got format=${format} channels=${channels} rate=${rate} bits=${bits}`,
        )
      }
      fmtOk = true
    } else if (id === 'data') {
      if (!fmtOk) throw new Error('WAV data chunk before fmt chunk')
      return buf.subarray(off + 8, off + 8 + size)
    }
    off += 8 + size + (size % 2)
  }
  throw new Error('WAV has no data chunk')
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      file: { type: 'string' },
      silence: { type: 'string' },
      base: { type: 'string', default: process.env.VITE_API_BASE_URL ?? 'http://localhost:8787' },
      token: { type: 'string' },
      'no-end': { type: 'boolean', default: false },
    },
  })
  const base = values.base ?? 'http://localhost:8787'
  const pcm = values.file
    ? pcmFromWav(readFileSync(values.file))
    : Buffer.alloc(Math.round(Number(values.silence ?? '20') * 32000))
  let token = values.token
  if (!token) {
    const r = await fetch(`${base}/v1/demo/session`, { method: 'POST' })
    token = ((await r.json()) as { deviceToken: string }).deviceToken
    console.log('demo session created')
  }
  const s = await fetch(`${base}/v1/sessions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: '{}',
  })
  const { sessionId, counterpart } = (await s.json()) as {
    sessionId: string
    counterpart: { displayName: string } | null
  }
  console.log(`session ${sessionId} with ${counterpart?.displayName ?? 'unknown'}`)
  const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/v1/live`)
  await new Promise<void>((res, rej) => {
    ws.on('open', () => res())
    ws.on('error', rej)
  })
  const started = Date.now()
  ws.on('message', d => console.log(`[${((Date.now() - started) / 1000).toFixed(1)}s] ${String(d)}`))
  ws.send(JSON.stringify({ type: 'hello', token, sessionId }))
  for (let off = 0; off < pcm.length; off += 3200) {
    ws.send(pcm.subarray(off, off + 3200))
    await new Promise(r => setTimeout(r, 100))
  }
  if (!values['no-end']) ws.send(JSON.stringify({ type: 'end' }))
  await new Promise(r => setTimeout(r, 5000))
  ws.close()
}

if (process.argv[1]?.endsWith('stream-wav.ts')) await main()
