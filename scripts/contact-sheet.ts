// Contact sheets of lens screenshots: tsx scripts/contact-sheet.ts <inDir> <outPrefix> [perSheet=8]
// Each 2x frame is downscaled to 1x, laid out 2 columns wide with a grey frame (for audits and docs).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'

const [dir, prefix, per = '8'] = process.argv.slice(2)
if (!dir || !prefix) throw new Error('usage: contact-sheet <inDir> <outPrefix> [perSheet]')
const files = readdirSync(dir)
  .filter(f => f.endsWith('.png'))
  .sort()
const W = 576,
  H = 288,
  G = 6,
  COLS = 2
const n = Number(per)
for (let s = 0; s * n < files.length; s++) {
  const batch = files.slice(s * n, s * n + n)
  const rows = Math.ceil(batch.length / COLS)
  const out = new PNG({ width: COLS * (W + G) + G, height: rows * (H + G) + G })
  out.data.fill(90)
  for (let i = 3; i < out.data.length; i += 4) out.data[i] = 255
  batch.forEach((f, k) => {
    const src = PNG.sync.read(readFileSync(`${dir}/${f}`))
    const sx = src.width / W,
      sy = src.height / H
    const ox = G + (k % COLS) * (W + G),
      oy = G + Math.floor(k / COLS) * (H + G)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const si = (Math.floor(y * sy) * src.width + Math.floor(x * sx)) << 2
        const di = ((oy + y) * out.width + ox + x) << 2
        out.data[di] = src.data[si]!
        out.data[di + 1] = src.data[si + 1]!
        out.data[di + 2] = src.data[si + 2]!
        out.data[di + 3] = 255
      }
  })
  const file = `${prefix}-${String(s + 1).padStart(2, '0')}.png`
  writeFileSync(file, PNG.sync.write(out))
  console.log(file, batch.join(' '))
}
