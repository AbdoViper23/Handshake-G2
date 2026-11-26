import { describe, expect, it } from 'vitest'
import type { PromiseView } from '@handshake/shared'
import { App } from '../src/app.ts'
import { flush, makeApp, sampleHome } from './harness.ts'

// D47: Home shows kept items with their evidence; the first open after the verifier closes one shows a Kept toast.

const kept: PromiseView = {
  id: 'p-intro',
  direction: 'counterpart_owes',
  action: 'introduce',
  object: 'intro to Sara',
  personId: 'p-omar',
  personName: 'Omar Said',
  dueAt: null,
  dueLabel: null,
  late: false,
  status: 'kept',
  evidenceUrl: 'https://mail.google.com/mail/u/0/#all/m1',
  keptAt: '2026-11-27T10:00:00+04:00',
  evidenceLabel: "Omar's email, Nov 27",
}
const routes = { 'GET /v1/home': () => ({ json: sampleHome({ recentlyKept: [kept] }) }) }

describe('Kept toast (D47)', () => {
  it('first open after the verifier closed a promise: KEPT toast with the evidence, then Home with the kept line', async () => {
    const { bridge, env } = await makeApp({ token: 'tok', routes })
    expect(bridge.text('hdr')).toContain('KEPT')
    expect(bridge.text('body')).toContain('Omar kept: intro to Sara')
    expect(bridge.text('body')).toContain("Found in Omar's email, Nov 27.")
    await env.advance(2600)
    expect(bridge.text('hdr')).not.toContain('KEPT')
    expect(bridge.text('body')).toContain("Kept: intro to Sara | Omar's email, Nov 27")
    expect(JSON.parse(bridge.storage.get('hs.seenKept') ?? '[]')).toEqual(['p-intro'])
  })

  it('is shown once per promise: the next open (or resume) goes straight to Home', async () => {
    const first = await makeApp({ token: 'tok', routes })
    await first.env.advance(2600)
    const app = new App({ ...first.app.deps })
    await app.start()
    await flush()
    expect(first.bridge.text('hdr')).not.toContain('KEPT')
    first.env.becomeVisible()
    await flush()
    expect(first.bridge.text('hdr')).not.toContain('KEPT')
  })

  it('tap dismisses it at once', async () => {
    const { bridge } = await makeApp({ token: 'tok', routes })
    expect(bridge.text('hdr')).toContain('KEPT')
    bridge.tap()
    await flush()
    expect(bridge.text('hdr')).not.toContain('KEPT')
  })
})
