// Walks every glasses screen in the browser preview (/preview) with the scripted demo and saves the lens as PNGs
// to docs/screenshots/. Uses the same in-process server stack as the e2e tests (demo mode, FakeStt, FakeClaude).
// Run: pnpm --filter @handshake/glasses build && tsx scripts/preview-shots.ts
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { startStack } from '../tests/e2e/harness.ts'

const OUT = 'docs/screenshots'
mkdirSync(OUT, { recursive: true })

const s = await startStack()
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1300, height: 760 }, deviceScaleFactor: 1 })
const port = (s.server.server.address() as { port: number }).port
await page.goto(`http://127.0.0.1:${port}/preview/`)

const lens = async () => (await page.locator('#lens-text').textContent()) ?? ''
async function until(text: string, ms = 20_000): Promise<void> {
  const end = Date.now() + ms
  while (!(await lens()).includes(text)) {
    if (Date.now() > end) throw new Error(`timed out waiting for "${text}". Lens:\n${await lens()}`)
    await page.waitForTimeout(50)
  }
}
let n = 0
async function shot(name: string): Promise<void> {
  n++
  const file = `${OUT}/${String(n).padStart(2, '0')}-${name}.png`
  await page.locator('#lens').screenshot({ path: file })
  console.log(file)
}
const key = (k: string) => page.keyboard.press(k)
async function hold(ms = 750): Promise<void> {
  await page.waitForTimeout(700) // not right after a tap (that is the system menu gesture)
  await page.keyboard.down(' ')
  await page.waitForTimeout(ms)
  await page.keyboard.up(' ')
}

await page.click('#m-free') // free mode: the guided demo would drive the flow itself
await until('Enter code')
await shot('pair')
await key('Enter')
await until('WELCOME')
await key('Backspace') // skip the first-run cards
await until('Start listening')
await shot('home-now-coffee-with-omar')
await key('Enter')
await until('REC')
await shot('live')
await until('CONFLICT')
await shot('conflict-card')
await key('Enter')
await until('Booked Tue 4:00 PM')
await shot('booked-toast')
await until('1 meeting', 10_000)
await page.waitForTimeout(9000) // the rest of the scripted conversation plays (silent frames)
await shot('live-caught')
await key('Enter')
await until('REVIEW')
await shot('review')
await hold()
await until('Saved')
await shot('saved-toast')
await until('You owe: deck')
await shot('home-loops')
// Flow C: two days later (demo clock), 10 minutes before the follow-up with Omar.
await page.click('button[data-act=later]')
await until('1d late')
await shot('home-two-days-later')
await key('Enter')
await until('File: Acme_deck_v3')
await shot('close-real-email')
await hold()
await until('Sending in')
await shot('undo-countdown')
await until('kept with Omar')
await shot('receipt')
await key('Enter')
await until('HANDSHAKE')
// Flow E: Omar keeps his promise.
await page.click('button[data-act=intro]')
await until('Omar kept: intro to Sara')
await shot('home-omar-kept')
// Person card and an S12 status.
await page.keyboard.press('ArrowDown')
await page.waitForTimeout(200)
await shot('home-cursor')
await page.keyboard.press('3') // menu: Quick note
await until('NOTE')
await shot('quick-note')
await page.waitForTimeout(1200)
await key('Enter')
await until('REVIEW')
await shot('note-review')
await key('Backspace')
await until('HANDSHAKE')
await browser.close()
await s.close()
console.log(`${n} screenshots`)
