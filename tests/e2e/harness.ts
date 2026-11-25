import type { AddressInfo } from 'node:net'
import { App } from '../../apps/glasses/src/app.ts'
import { MockBridge } from '../../apps/glasses/src/bridge/mock.ts'
import type { Env } from '../../apps/glasses/src/env.ts'
import { buildApp } from '../../apps/server/src/app.ts'
import { loadConfig } from '../../apps/server/src/config.ts'
import { openDb } from '../../apps/server/src/db/client.ts'
import { Clock } from '../../apps/server/src/lib/clock.ts'
import { zonedTime } from '../../apps/server/src/lib/time.ts'
import { makeContext, type ServiceOverrides } from '../../apps/server/src/services.ts'
import { fakeSttFactory } from '../../apps/server/src/stt/fake.ts'

/** Wednesday 2026-11-25 15:52 Asia/Dubai (docs/07 example NOW). The server clock is frozen there plus elapsed time. */
export const T0 = zonedTime(2026, 11, 25, 15, 52, 'Asia/Dubai')

export const BYTES_PER_LINE = 6400 // FakeStt: one scripted line per 2 frames of 100 ms

const realEnv: Env = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: h => clearTimeout(h as NodeJS.Timeout),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: h => clearInterval(h as NodeJS.Timeout),
  onVisible: () => () => {},
}

export async function startStack(services: ServiceOverrides = {}) {
  const config = loadConfig({ NODE_ENV: 'test' })
  const db = await openDb({})
  const started = Date.now()
  const clock = new Clock(() => new Date(T0.getTime() + (Date.now() - started)))
  const { app: server, ctx } = await buildApp(log =>
    makeContext(config, db.db, clock, log, {
      demoStt: fakeSttFactory(undefined, BYTES_PER_LINE),
      ...services,
    }),
  )
  await server.listen({ port: 0, host: '127.0.0.1' })
  const port = (server.server.address() as AddressInfo).port
  const bridge = new MockBridge()
  const app = new App({
    bridge,
    env: realEnv,
    apiBase: `http://127.0.0.1:${port}`,
    wsUrl: `ws://127.0.0.1:${port}/v1/live`,
  })
  return {
    server,
    ctx,
    bridge,
    app,
    async close() {
      app.live?.stop()
      await server.close()
      await db.close()
    },
  }
}

/** Polls until `fn` is truthy (the glasses and server run concurrently). */
export async function until<T>(fn: () => T | Promise<T>, what: string, ms = 10_000): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v) return v
    if (Date.now() > end) throw new Error(`timed out waiting for: ${what}`)
    await new Promise(r => setTimeout(r, 25))
  }
}

/** Streams `lines` scripted lines worth of 100 ms PCM frames through the glasses mic. */
export async function speak(bridge: MockBridge, lines: number): Promise<void> {
  for (let i = 0; i < (lines * BYTES_PER_LINE) / 3200; i++) {
    bridge.audio(new Uint8Array(3200))
    await new Promise(r => setTimeout(r, 15))
  }
}
