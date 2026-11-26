import { describe, expect, it } from 'vitest'
import type { ConflictCard, LiveServerMsg } from '@handshake/shared'
import { App } from '../src/app.ts'
import { MockBridge } from '../src/bridge/mock.ts'
import { MENU } from '../src/ui/menu.ts'
import { fakeFetch, FakeEnv, flush, sampleHome } from './harness.ts'

// D48 on the lens: the zero-touch toast (tap = undo), the menu switch, and the setting sent to the server.

class FakeWs {
  static last: FakeWs | null = null
  readyState = 0
  binaryType = ''
  sent: unknown[] = []
  onopen: (() => void) | null = null
  onmessage: ((ev: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor(readonly url: string) {
    FakeWs.last = this
    queueMicrotask(() => {
      this.readyState = 1
      this.onopen?.()
    })
  }
  send(d: unknown): void {
    if (typeof d === 'string') this.sent.push(JSON.parse(d))
  }
  close(): void {
    this.readyState = 3
  }
  receive(m: LiveServerMsg): void {
    this.onmessage?.({ data: JSON.stringify(m) })
  }
  json(type: string): unknown[] {
    return this.sent.filter(m => (m as { type: string }).type === type)
  }
}

/** Flush, plus a beat for the lazy screen imports (card.ts) to resolve. */
async function settle(): Promise<void> {
  await flush()
  await new Promise(r => setTimeout(r, 120))
  await flush()
}

const card: ConflictCard = {
  type: 'conflict',
  cardId: 'c1',
  slotStart: '2026-12-01T15:00:00+04:00',
  slotLabel: 'Tue 3:00 PM',
  busyLine: 'Busy: Sara - Acme sync 2:30-3:30',
  options: [
    { id: 'o1', kind: 'book_free', label: 'Free: 4:00 PM', startAt: '2026-12-01T16:00:00+04:00' },
    { id: 'o4', kind: 'keep', label: 'Keep Sara, skip', startAt: null },
  ],
  defaultIndex: 0,
  timeoutMs: 20_000,
}
const auto: LiveServerMsg = { type: 'auto_resolved', cardId: 'c1', heard: '4:00 PM', text: 'Booked Tue 4:00 PM with Omar\nInvite goes out on review', undoMs: 6000 }

async function liveApp(zeroTouch?: '0') {
  const bridge = new MockBridge()
  const env = new FakeEnv()
  bridge.storage.set('hs.deviceToken', 'tok')
  bridge.storage.set('hs.demo', '1')
  if (zeroTouch) bridge.storage.set('hs.zeroTouch', zeroTouch)
  const fetch = fakeFetch({
    'GET /healthz': () => ({ json: { ok: true, demo: true, version: 't' } }),
    'GET /v1/home': () => ({ json: sampleHome() }),
    'POST /v1/sessions': () => ({ json: { sessionId: '00000000-0000-0000-0000-0000000000aa', counterpart: sampleHome().nextMeeting!.person } }),
  })
  const app = new App({ bridge, env, apiBase: 'http://api.test', wsUrl: 'ws://api.test/v1/live', fetchImpl: fetch.fn, WebSocketImpl: FakeWs as unknown as typeof WebSocket })
  await app.start()
  await flush()
  await app.startSession()
  await flush()
  const ws = FakeWs.last!
  ws.receive({ type: 'ready', sessionId: '00000000-0000-0000-0000-0000000000aa', counterpart: sampleHome().nextMeeting!.person })
  await flush()
  return { app, bridge, env, ws }
}

describe('zero-touch on the lens (D48)', () => {
  it('sends the setting after connect; the toast says what was heard and booked; tap sends undo', async () => {
    const { bridge, ws } = await liveApp()
    expect(ws.json('settings')).toEqual([{ type: 'settings', zeroTouch: true }])
    ws.receive({ type: 'card', card })
    await settle()
    expect(bridge.text('hdr')).toContain('CONFLICT')
    ws.receive(auto)
    await settle()
    expect(bridge.text('hdr')).toMatch(/^DEMO \| BOOKED \| REC/)
    expect(bridge.text('body')).toContain('Heard: 4:00 PM agreed')
    expect(bridge.text('body')).toContain('Booked Tue 4:00 PM with Omar. Invite goes out when you save.')
    expect(bridge.text('ftr')).toBe('Tap to undo | 2x keep')
    bridge.tap()
    await settle()
    expect(ws.json('undo_auto')).toEqual([{ type: 'undo_auto', cardId: 'c1' }])
    expect(bridge.text('body')).toContain('Undoing...')
    bridge.tap() // a second tap while undoing sends nothing more
    await settle()
    expect(ws.json('undo_auto')).toHaveLength(1)
    // The server re-sends the card on success: it replaces the toast.
    ws.receive({ type: 'card', card })
    ws.receive({ type: 'auto_undone', cardId: 'c1', ok: true, text: 'Undone. Nothing booked.' })
    await settle()
    expect(bridge.text('hdr')).toContain('CONFLICT')
  })

  it('without a tap the toast leaves after 6 s and the booking stays', async () => {
    const { bridge, env, ws } = await liveApp()
    ws.receive(auto)
    await settle()
    expect(bridge.text('body')).toContain('Heard: 4:00 PM agreed')
    await env.advance(6100)
    expect(bridge.text('hdr')).toMatch(/REC/)
    expect(bridge.text('hdr')).not.toContain('BOOKED')
    expect(ws.json('undo_auto')).toEqual([])
  })

  it('a failed undo says the booking is still there', async () => {
    const { bridge, ws } = await liveApp()
    ws.receive(auto)
    await settle()
    bridge.tap()
    await settle()
    ws.receive({ type: 'auto_undone', cardId: 'c1', ok: false, text: 'Could not reach calendar. Still booked.' })
    await settle()
    expect(bridge.text('hdr')).toMatch(/^DEMO \| NOT DONE/)
    expect(bridge.text('body')).toContain('Still booked.')
  })

  it('the menu switch persists, tells the running session, and says what it does now', async () => {
    const { app, bridge, ws } = await liveApp()
    bridge.menu(MENU.zeroTouch.id)
    await settle()
    expect(app.zeroTouch).toBe(false)
    expect(bridge.storage.get('hs.zeroTouch')).toBe('0')
    expect(ws.json('settings').at(-1)).toEqual({ type: 'settings', zeroTouch: false })
    expect(bridge.text('body')).toContain('Zero-touch off')
    expect(bridge.text('body')).toContain('Cards wait for your tap.')
  })

  it('a device with zero-touch off says so on connect', async () => {
    const { ws } = await liveApp('0')
    expect(ws.json('settings')).toEqual([{ type: 'settings', zeroTouch: false }])
  })
})
