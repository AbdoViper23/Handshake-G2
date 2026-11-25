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
    await until(() => s.bridge.text('body').includes('Tuesday at three'), 'transcript on lens')
  })
})
