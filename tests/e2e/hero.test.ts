import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { speak, startStack, until } from './harness.ts'

// The definition of "the product works": flows A-E of docs/02 through the real glasses app (MockBridge),
// the real server in demo mode, FakeStt (scripted docs/13 conversation) and FakeClaude.
describe('hero flow (docs/02 flows A-E)', () => {
  let s: Awaited<ReturnType<typeof startStack>>
  beforeAll(async () => {
    s = await startStack()
    await s.app.start()
  })
  afterAll(async () => s.close())

  it('S0 PAIR -> tap -> demo Home with DEMO header and the meeting happening now', async () => {
    await until(() => s.bridge.text('body').includes('Enter code'), 'pair code')
    s.bridge.tap()
    await until(() => s.bridge.text('hdr').startsWith('DEMO | HANDSHAKE'), 'demo home')
    await until(() => s.bridge.text('body').includes('Omar (Acme)'), 'next meeting on home')
    expect(s.bridge.text('body')).toContain('> Start listening')
  })

  it('Listen: REC header with Omar, mic on, transcript from the scripted conversation', async () => {
    s.bridge.tap()
    await until(() => s.bridge.text('hdr').includes('REC'), 'live screen')
    expect(s.bridge.text('hdr')).toContain('Omar (Acme)')
    expect(s.bridge.micOn).toBe(true)
    await speak(s.bridge, 1)
    await until(() => s.bridge.text('hdr').includes('CONFLICT'), 'conflict card')
  })

  it('Flow A: conflict card with free alternatives, cursor on Free 4:00 PM (D14)', async () => {
    expect(s.bridge.text('hdr')).toBe('DEMO | CONFLICT | Tue 3:00 PM')
    expect(s.bridge.text('body').split('\n')).toEqual([
      'Busy: Sara - Acme sync 2:30-3:30',
      '> Free: 4:00 PM',
      '  Free: 5:00 PM',
      '  Book 3:00 anyway + note to Sara',
      '  Keep Sara, skip',
    ])
    await speak(s.bridge, 1) // "Tuesday at three works for me." -> deduped, same card stays
    expect(s.bridge.text('hdr')).toContain('CONFLICT')
  })

  it('tap books 4:00 PM without invites, toast, then back to the live screen', async () => {
    const userId = [...(s.ctx.live as unknown as { sessions: Map<string, { user: { id: string } }> }).sessions.values()][0]?.user.id ?? ''
    const world = s.ctx.demo.world(userId)
    s.bridge.tap()
    await until(() => s.bridge.text('body').includes('Booked Tue 4:00 PM with Omar'), 'booked toast')
    expect(s.bridge.text('body')).toContain('Invite goes out on review')
    expect(world.events.some(e => e.summary === 'Omar / Karim - follow-up' && e.start.toISOString() === new Date('2026-12-01T16:00:00+04:00').toISOString())).toBe(true)
    expect(world.invitesSent).toEqual([])
    await until(() => s.bridge.text('hdr').includes('REC'), 'back to live', 5000)
    expect(s.bridge.text('body')).toContain('Caught: 1 meeting')
  })
})
