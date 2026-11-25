import { existsSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser, type Page } from 'playwright'
import { startStack } from './harness.ts'

// S3 browser preview: the built glasses app served at /preview/ by the server, driven with the keyboard in Chromium.
const built = existsSync('apps/glasses/dist/index.html')

describe.skipIf(!built)('/preview in a real browser (S3)', () => {
  let s: Awaited<ReturnType<typeof startStack>>
  let browser: Browser
  let page: Page
  const lens = () => page.locator('#lens-text').textContent()

  beforeAll(async () => {
    s = await startStack()
    browser = await chromium.launch()
    page = await browser.newPage()
    const addr = s.server.server.address() as { port: number }
    await page.goto(`http://127.0.0.1:${addr.port}/preview/`)
  })
  afterAll(async () => {
    await browser?.close()
    await s?.close()
  })

  it('shows S0 PAIR, Enter enters demo mode, Enter starts listening, silent frames reach the conflict card', async () => {
    await expect.poll(lens, { timeout: 15_000 }).toContain('Enter code')
    await page.keyboard.press('Enter')
    await expect.poll(lens, { timeout: 10_000 }).toContain('DEMO | WELCOME')
    await page.keyboard.press('Backspace') // skip onboarding
    await expect.poll(lens, { timeout: 10_000 }).toContain('DEMO | HANDSHAKE')
    await expect.poll(lens, { timeout: 10_000 }).toContain('Start listening')
    await page.keyboard.press('Enter')
    await expect.poll(lens, { timeout: 10_000 }).toContain('REC')
    await expect.poll(lens, { timeout: 20_000 }).toContain('Tue 3:00 PM clashes with Sara')
    expect(await lens()).toContain('▶ Book Omar at 4:00 PM')
    await page.screenshot({ path: 'docs/screenshots/preview-conflict.png' })
  })
})
