// Screenshots of every lens state from the dev gallery (apps/glasses/src/dev/gallery.ts).
//   sim:     Even Hub simulator (real LVGL font and textColor), via its automation API
//   preview: the browser preview canvas (/preview look), via Playwright
// Usage: tsx scripts/lens-shots.ts <outDir> [sim|preview|both]   (starts its own vite dev server on :5174)
// The simulator frame is RGBA (alpha = brightness); it is flattened onto black and scaled 2x (nearest-neighbor).
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { PNG } from 'pngjs'
import { chromium } from 'playwright'

const OUT = process.argv[2] ?? 'docs/screenshots/after'
const MODE = process.argv[3] ?? 'both'
const PORT = 5174
const SIM_PORT = 9898
const URL_BASE = `http://localhost:${PORT}/`
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const kids: ChildProcess[] = []
/** Kills a child's whole process group (npx and pnpm spawn the real simulator and vite as grandchildren). */
function killTree(k: ChildProcess): void {
  try {
    if (k.pid) process.kill(-k.pid, 'SIGTERM')
  } catch {
    // already gone
  }
}
process.on('exit', () => kids.forEach(killTree))

async function waitHttp(url: string, ms = 30_000): Promise<void> {
  const end = Date.now() + ms
  for (;;) {
    try {
      const r = await fetch(url)
      if (r.ok) return
    } catch {
      // not up yet
    }
    if (Date.now() > end) throw new Error(`not reachable: ${url}`)
    await sleep(300)
  }
}

/** RGBA frame (alpha = lit) -> green on black, scaled 2x nearest-neighbor. */
export function flatten(buf: Buffer, scale = 2): Buffer {
  const src = PNG.sync.read(buf)
  const out = new PNG({ width: src.width * scale, height: src.height * scale })
  for (let y = 0; y < out.height; y++)
    for (let x = 0; x < out.width; x++) {
      const si = ((Math.floor(y / scale) * src.width + Math.floor(x / scale)) << 2) >>> 0
      const a = src.data[si + 3]! / 255
      const di = (y * out.width + x) << 2
      out.data[di] = Math.round(src.data[si]! * a)
      out.data[di + 1] = Math.round(src.data[si + 1]! * a)
      out.data[di + 2] = Math.round(src.data[si + 2]! * a)
      out.data[di + 3] = 255
    }
  return PNG.sync.write(out)
}

async function simShots(dir: string): Promise<string[]> {
  mkdirSync(dir, { recursive: true })
  const api = `http://127.0.0.1:${SIM_PORT}`
  const sim = spawn(
    'npx',
    [
      'evenhub-simulator',
      `${URL_BASE}?gallery=${process.env.GALLERY ?? ''}`,
      '--automation-port',
      String(SIM_PORT),
      '--no-glow',
    ],
    { stdio: 'ignore', detached: true },
  )
  kids.push(sim)
  await waitHttp(`${api}/api/ping`, 60_000)
  let lastId = -1
  const names: string[] = []
  const nextGallery = async (ms = 20_000): Promise<{ i: number; n: number; name: string }> => {
    const end = Date.now() + ms
    for (;;) {
      const q = lastId >= 0 ? `?since_id=${lastId}` : ''
      const r = (await (await fetch(`${api}/api/console${q}`)).json()) as {
        entries: { id: number; message: string; level: string }[]
      }
      for (const e of r.entries) {
        lastId = Math.max(lastId, e.id)
        if (e.level === 'error' || e.message.startsWith('[uncaught]'))
          console.warn(`sim console: ${e.message}`)
        const m = /GALLERY (\d+)\/(\d+) (\S+)/.exec(e.message)
        if (m) return { i: Number(m[1]), n: Number(m[2]), name: m[3]! }
      }
      if (Date.now() > end) throw new Error('simulator: gallery did not report')
      await sleep(150)
    }
  }
  let g = await nextGallery(60_000)
  for (;;) {
    await sleep(350)
    const png = Buffer.from(await (await fetch(`${api}/api/screenshot/glasses`)).arrayBuffer())
    const file = `${dir}/${String(g.i).padStart(2, '0')}-${g.name}.png`
    writeFileSync(file, flatten(png))
    names.push(g.name)
    if (g.i === g.n) break
    await fetch(`${api}/api/input`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'click' }),
    })
    g = await nextGallery()
  }
  killTree(sim)
  await sleep(500)
  return names
}

async function previewShots(dir: string): Promise<string[]> {
  mkdirSync(dir, { recursive: true })
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 })
  const errors: string[] = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text())
  })
  let last = ''
  const waitLog = async (): Promise<{ i: number; n: number; name: string }> =>
    new Promise(resolve => {
      const h = (m: { text(): string }) => {
        const r = /GALLERY (\d+)\/(\d+) (\S+)/.exec(m.text())
        if (r && r[0] !== last) {
          last = r[0]
          page.off('console', h)
          resolve({ i: Number(r[1]), n: Number(r[2]), name: r[3]! })
        }
      }
      page.on('console', h)
    })
  const first = waitLog()
  await page.goto(`${URL_BASE}?preview&gallery=${process.env.GALLERY ?? ''}`)
  let g = await first
  const names: string[] = []
  for (;;) {
    await sleep(120)
    await page.locator('#lens').screenshot({ path: `${dir}/${String(g.i).padStart(2, '0')}-${g.name}.png` })
    names.push(g.name)
    if (g.i === g.n) break
    const next = waitLog()
    await page.keyboard.press('Enter')
    g = await next
  }
  if (errors.length) console.warn(`preview console errors:\n${errors.join('\n')}`)
  await browser.close()
  return names
}

if (MODE !== 'preview') rmSync(`${OUT}/sim`, { recursive: true, force: true })
if (MODE !== 'sim') rmSync(`${OUT}/preview`, { recursive: true, force: true })
const vite = spawn(
  'pnpm',
  ['--filter', '@handshake/glasses', 'exec', 'vite', '--port', String(PORT), '--strictPort'],
  { stdio: 'ignore', detached: true },
)
kids.push(vite)
await waitHttp(URL_BASE)
if (MODE === 'sim' || MODE === 'both')
  console.log(`sim: ${(await simShots(`${OUT}/sim`)).length} states -> ${OUT}/sim`)
if (MODE === 'preview' || MODE === 'both')
  console.log(`preview: ${(await previewShots(`${OUT}/preview`)).length} states -> ${OUT}/preview`)
killTree(vite)
process.exit(0)
