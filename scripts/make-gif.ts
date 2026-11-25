// Hero GIF for the README and landing page, from simulator frames (docs/screenshots/after/sim, 2x).
// Frames are sampled back to the native 576 x 288 (nearest-neighbor) and quantized to the lens greens.
// Run: tsx scripts/make-gif.ts [scale=1]   -> docs/media/hero.gif and apps/web/public/hero.gif
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import gifenc from 'gifenc'
import { PNG } from 'pngjs'

const { applyPalette, GIFEncoder, quantize } = gifenc
const DIR = 'docs/screenshots/after/sim'
const SCALE = Number(process.argv[2] ?? 1)
// The hero flow (docs/02 flows A-E) with how long each frame stays (ms).
const FLOW: [string, number][] = [
  ['home-now-omar', 1600],
  ['live-start', 1200],
  ['live-checking', 1300],
  ['conflict', 2600],
  ['conflict-working', 700],
  ['booked-toast', 2000],
  ['live-caught-ack', 1800],
  ['review', 2400],
  ['saved-toast', 1600],
  ['home-loops', 2200],
  ['close', 2400],
  ['close-holding', 900],
  ['undo-2', 1000],
  ['undo-1', 1000],
  ['receipt', 2000],
  ['home-kept', 2400],
]
const W = 576 * SCALE
const H = 288 * SCALE
const files = new Map<string, string>()
for (const f of (await import('node:fs')).readdirSync(DIR))
  files.set(f.replace(/^\d+-/, '').replace(/\.png$/, ''), f)

const gif = GIFEncoder()
for (const [name, ms] of FLOW) {
  const f = files.get(name)
  if (!f) throw new Error(`missing frame ${name}`)
  const src = PNG.sync.read(readFileSync(`${DIR}/${f}`))
  const rgba = new Uint8Array(W * H * 4)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const si = (Math.floor((y * src.height) / H) * src.width + Math.floor((x * src.width) / W)) * 4
      rgba.set(src.data.subarray(si, si + 4), (y * W + x) * 4)
    }
  const palette = quantize(rgba, 16)
  gif.writeFrame(applyPalette(rgba, palette), W, H, { palette, delay: ms })
}
gif.finish()
mkdirSync('docs/media', { recursive: true })
mkdirSync('apps/web/public', { recursive: true })
writeFileSync('docs/media/hero.gif', gif.bytes())
copyFileSync('docs/media/hero.gif', 'apps/web/public/hero.gif')
console.log(`docs/media/hero.gif ${FLOW.length} frames, ${(gif.bytes().length / 1024).toFixed(0)} KB`)
