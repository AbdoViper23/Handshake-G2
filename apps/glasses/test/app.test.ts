import { describe, expect, it } from 'vitest'
import { flush, makeApp, sampleHome } from './harness.ts'

describe('app shell', () => {
  it('first run without a token shows S0 PAIR with the code and link', async () => {
    const { bridge } = await makeApp({
      routes: {
        'POST /v1/pair/start': () => ({
          json: {
            pairId: '00000000-0000-0000-0000-000000000001',
            code: '482913',
            expiresAt: new Date(Date.now() + 600_000).toISOString(),
            linkLabel: 'localhost:8787/link',
          },
        }),
        'GET /v1/pair/status': () => ({ json: { status: 'pending' } }),
      },
    })
    expect(bridge.calls[0]?.op).toBe('create')
    expect(bridge.text('hdr')).toBe('HANDSHAKE | SETUP')
    expect(bridge.text('body')).toContain('1. Open localhost:8787/link')
    expect(bridge.text('body')).toContain('2. Enter code 482 913')
  })

  it('pairing: polls every 2 s and goes Home when claimed, persisting the token', async () => {
    let claimed = false
    const { bridge, env } = await makeApp({
      routes: {
        'POST /v1/pair/start': () => ({
          json: {
            pairId: '00000000-0000-0000-0000-000000000001',
            code: '482913',
            expiresAt: new Date(Date.now() + 600_000).toISOString(),
            linkLabel: 'x/link',
          },
        }),
        'GET /v1/pair/status': () => ({
          json: claimed ? { status: 'claimed', deviceToken: 'tok-1' } : { status: 'pending' },
        }),
        'GET /v1/home': () => ({ json: sampleHome({ demo: false }) }),
      },
    })
    await env.advance(2000)
    expect(bridge.text('hdr')).toContain('SETUP')
    claimed = true
    await env.advance(2000)
    expect(bridge.storage.get('hs.deviceToken')).toBe('tok-1')
    expect(bridge.text('hdr')).toBe('LINKED')
    await env.advance(2000) // linked toast, then the first-run cards
    expect(bridge.text('hdr')).toBe('WELCOME | 1 of 3')
    bridge.double() // skip
    await flush()
    expect(bridge.text('hdr')).toBe('HANDSHAKE | 3:52 PM')
    expect(bridge.storage.get('hs.onboarded')).toBe('1')
  })

  it('tap on PAIR enters demo mode and the header says DEMO (Hard rule 8)', async () => {
    const { bridge } = await makeApp({
      routes: {
        'POST /v1/pair/start': () => ({
          json: {
            pairId: '00000000-0000-0000-0000-000000000001',
            code: '482913',
            expiresAt: new Date(Date.now() + 600_000).toISOString(),
            linkLabel: 'x/link',
          },
        }),
        'GET /v1/pair/status': () => ({ json: { status: 'pending' } }),
        'POST /v1/demo/session': () => ({ json: { deviceToken: 'demo-tok', demo: true } }),
      },
    })
    bridge.tap()
    await flush()
    expect(bridge.text('hdr')).toBe('DEMO | WELCOME | 1 of 3')
    bridge.double() // skip onboarding
    await flush()
    expect(bridge.text('hdr')).toBe('DEMO | HANDSHAKE | 3:52 PM')
    expect(bridge.text('body')).toContain('Now with Omar (Acme)')
    expect(bridge.text('body')).toContain('▶ Start listening')
  })

  it('root exit contract: double tap on Home calls shutDownPageContainer(1) (critical test 2)', async () => {
    const { bridge } = await makeApp({ token: 'tok' })
    bridge.double()
    await flush()
    expect(bridge.calls.filter(c => c.op === 'shutdown')).toEqual([{ op: 'shutdown', arg: 1 }])
  })

  it('double tap on a pushed screen goes back instead of exiting', async () => {
    const { app, bridge } = await makeApp({ token: 'tok' })
    app.showStatus('Could not reach calendar. Not booked.')
    await flush()
    expect(bridge.text('body')).toContain('Not booked')
    bridge.double()
    await flush()
    expect(bridge.calls.some(c => c.op === 'shutdown')).toBe(false)
    expect(bridge.text('hdr')).toContain('3:52 PM')
  })

  it('menu is re-sent on every rebuild (M10)', async () => {
    const { app, bridge } = await makeApp({ token: 'tok' })
    app.showStatus('x')
    await flush()
    const rebuilds = bridge.calls.filter(c => c.op === 'rebuild' || c.op === 'create')
    expect(rebuilds.length).toBeGreaterThanOrEqual(2)
    for (const r of rebuilds) expect((r.arg as { menu: unknown[] }).menu.length).toBeGreaterThan(0)
  })

  it('same-screen updates use textContainerUpgrade, not a rebuild', async () => {
    const { bridge, env } = await makeApp({
      token: 'tok',
      routes: { 'GET /v1/home': () => ({ json: sampleHome({ nowLabel: `${Math.random()}` }) }) },
    })
    const before = bridge.calls.filter(c => c.op === 'rebuild').length
    await env.advance(60_000)
    expect(bridge.calls.filter(c => c.op === 'rebuild').length).toBe(before)
    expect(bridge.calls.some(c => c.op === 'upgrade')).toBe(true)
  })

  it('offline: renders cached Home and says so', async () => {
    const { bridge } = await makeApp({
      token: 'tok',
      routes: { 'GET /v1/home': () => ({ status: 503, json: {} }) },
    })
    expect(bridge.text('body')).toContain('Offline. Showing saved data.')
  })

  it('events 4/5 never rebuild or re-arm the mic (D15); visibilitychange does resume', async () => {
    const { bridge, env } = await makeApp({ token: 'tok' })
    const n = bridge.calls.length
    bridge.emit({ sysEvent: { eventType: 4 } })
    bridge.emit({ sysEvent: { eventType: 5 } })
    await flush()
    expect(bridge.calls.length).toBe(n)
    env.becomeVisible()
    await flush()
    expect(bridge.calls.slice(n).some(c => c.op === 'rebuild')).toBe(true)
  })

  it('long press on Home starts Quick Note only after the debounce; a menu tap cancels it', async () => {
    const { bridge, env } = await makeApp({ token: 'tok' })
    bridge.holdStart()
    await env.advance(200)
    bridge.menu(4 + 100) // unknown item id still counts as a menu event and cancels
    await env.advance(400)
    expect(bridge.text('hdr')).not.toContain('NOTE')
    expect(bridge.micOn).toBe(false)
    bridge.holdEnd()
    bridge.holdStart()
    await env.advance(400)
    expect(bridge.text('hdr')).toContain('NOTE')
    expect(bridge.micOn).toBe(true)
  })
})
