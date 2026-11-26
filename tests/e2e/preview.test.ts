import { existsSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser, type Page } from 'playwright'
import { startStack } from './harness.ts'

// The judge experience: the built glasses app at /preview/, driven only through the on-screen controls.
const built = existsSync('apps/glasses/dist/index.html')

describe.skipIf(!built)('/preview guided demo in a real browser', () => {
  let s: Awaited<ReturnType<typeof startStack>>
  let browser: Browser
  let page: Page
  const errors: string[] = []

  beforeAll(async () => {
    s = await startStack()
    browser = await chromium.launch()
    page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    page.on('pageerror', e => errors.push(String(e)))
    page.on('console', m => {
      if (m.type() === 'error') errors.push(m.text())
    })
    const addr = s.server.server.address() as { port: number }
    await page.goto(`http://127.0.0.1:${addr.port}/preview/`)
  })
  afterAll(async () => {
    await browser?.close()
    await s?.close()
  })

  it('completes every guided step by pressing the highlighted gesture, with no console errors', async () => {
    const lens = () => page.locator('#lens-text').textContent()
    await expect.poll(lens, { timeout: 15_000 }).toContain('Enter code')
    const steps = await page.locator('#steps li').count()
    expect(steps).toBeGreaterThanOrEqual(12)
    for (let guard = 0; guard < 60; guard++) {
      if ((await page.locator('#cap').getAttribute('data-done')) === '1') break
      const want = page.locator('button.want')
      if ((await want.count()) === 0) {
        await page.waitForTimeout(250) // an automatic step (conversation, demo clock) is running
        continue
      }
      const g = await want.first().getAttribute('data-g')
      const before = await page.locator('#steps li[data-status=passed]').count()
      if (g === 'hold') {
        await page.waitForTimeout(700) // not right after a tap (that is the system menu gesture)
        await want.first().hover()
        await page.mouse.down()
        await page.waitForTimeout(800)
        await page.mouse.up()
      } else await want.first().click()
      await expect
        .poll(() => page.locator('#steps li[data-status=passed]').count(), { timeout: 25_000 })
        .toBeGreaterThan(before)
    }
    expect(await page.locator('#cap').getAttribute('data-done')).toBe('1')
    expect(await page.locator('#steps li[data-status=passed]').count()).toBe(steps)
    expect(await lens()).toContain("Kept: intro to Sara | Omar's email,")
    await page.screenshot({ path: 'docs/screenshots/preview-guided-done.png' })
    expect(errors).toEqual([])
  })
})
