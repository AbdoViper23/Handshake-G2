import { describe, expect, it } from 'vitest'
import { Ev } from '../src/bridge/types.ts'
import { HoldTracker, normalize } from '../src/input.ts'
import { FakeEnv } from './harness.ts'

describe('input normalization', () => {
  it('CLICK arriving as undefined is a tap, on text, list or sys envelopes', () => {
    expect(normalize({ textEvent: {} })).toEqual({ type: 'tap' })
    expect(normalize({ listEvent: {} })).toEqual({ type: 'tap' })
    expect(normalize({ sysEvent: {} })).toEqual({ type: 'tap' })
    expect(normalize({ textEvent: { eventType: Ev.CLICK } })).toEqual({ type: 'tap' })
  })
  it('maps swipes, double tap, long press, lifecycle and menu', () => {
    expect(normalize({ textEvent: { eventType: 1 } })).toEqual({ type: 'up' })
    expect(normalize({ textEvent: { eventType: 2 } })).toEqual({ type: 'down' })
    expect(normalize({ sysEvent: { eventType: 3 } })).toEqual({ type: 'double' })
    expect(normalize({ sysEvent: { eventType: 9 } })).toEqual({ type: 'holdStart' })
    expect(normalize({ sysEvent: { eventType: 10 } })).toEqual({ type: 'holdEnd' })
    expect(normalize({ sysEvent: { eventType: 4 } })).toEqual({ type: 'fgEnter' })
    expect(normalize({ sysEvent: { eventType: 7 } })).toEqual({ type: 'exit' })
    expect(normalize({ menuItemClickEvent: { itemID: 3 } })).toEqual({ type: 'menu', itemId: 3 })
  })
  it('audio frames and IMU are not inputs (no phantom taps)', () => {
    expect(normalize({ audioEvent: { audioPcm: new Uint8Array(4) } })).toBeNull()
    expect(normalize({ sysEvent: { eventType: Ev.IMU_DATA } })).toBeNull()
    expect(normalize({ menuItemClickEvent: { itemID: 0 } })).toBeNull()
  })
})

describe('long-press debounce (critical test 9, D16)', () => {
  it('arms after 400 ms', async () => {
    const env = new FakeEnv()
    const h = new HoldTracker(env)
    let armed = 0
    h.start(() => armed++)
    await env.advance(399)
    expect(armed).toBe(0)
    await env.advance(1)
    expect(armed).toBe(1)
  })
  it('a menu event or FOREGROUND_ENTER inside the window cancels', async () => {
    const env = new FakeEnv()
    const h = new HoldTracker(env)
    let armed = 0
    h.start(() => armed++)
    await env.advance(200)
    h.cancel()
    await env.advance(500)
    expect(armed).toBe(0)
    expect(h.release()?.cancelled).toBe(true)
  })
  it('a release inside the window cancels', async () => {
    const env = new FakeEnv()
    const h = new HoldTracker(env)
    let armed = 0
    h.start(() => armed++)
    await env.advance(300)
    const r = h.release()
    await env.advance(500)
    expect(armed).toBe(0)
    expect(r?.wasArmed).toBe(false)
  })
  it('a long press right after a tap is the system menu gesture and never arms', async () => {
    const env = new FakeEnv()
    const h = new HoldTracker(env)
    let armed = 0
    h.tap()
    await env.advance(150)
    h.start(() => armed++)
    await env.advance(1000)
    expect(armed).toBe(0)
    expect(h.release()).toMatchObject({ cancelled: true })
  })
})
