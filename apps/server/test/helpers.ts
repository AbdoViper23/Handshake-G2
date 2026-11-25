import { buildApp } from '../src/app.ts'
import { PairingService } from '../src/auth/pairing.ts'
import { loadConfig } from '../src/config.ts'
import type { AppContext } from '../src/context.ts'
import { openDb } from '../src/db/client.ts'
import { DemoRegistry } from '../src/demo/registry.ts'
import { GoogleProvider } from '../src/google/provider.ts'
import { Clock } from '../src/lib/clock.ts'
import { zonedTime } from '../src/lib/time.ts'

/** Wednesday 2026-11-25 15:52 Asia/Dubai, the docs/07 example NOW. */
export const T0 = zonedTime(2026, 11, 25, 15, 52, 'Asia/Dubai')

export interface TestEnv {
  ctx: AppContext
  app: Awaited<ReturnType<typeof buildApp>>['app']
  time: { now: Date }
  close(): Promise<void>
}

export async function makeTestApp(env: Record<string, string> = {}, overrides: Partial<AppContext> = {}): Promise<TestEnv> {
  const config = loadConfig({ NODE_ENV: 'test', ...env })
  const handle = await openDb({})
  const time = { now: new Date(T0) }
  const clock = new Clock(() => time.now)
  const demo = new DemoRegistry(clock)
  const { app, ctx } = await buildApp(log => ({
    config,
    db: handle.db,
    clock,
    demo,
    pairing: new PairingService(handle.db, config.tokenEncKey, () => clock.realNow()),
    google: new GoogleProvider(demo, undefined),
    log,
    ...overrides,
  }))
  await app.ready()
  return {
    ctx,
    app,
    time,
    close: async () => {
      await app.close()
      await handle.close()
    },
  }
}

export async function demoToken(t: TestEnv): Promise<string> {
  const res = await t.app.inject({ method: 'POST', url: '/v1/demo/session' })
  return (res.json() as { deviceToken: string }).deviceToken
}

export const auth = (token: string) => ({ authorization: `Bearer ${token}` })
