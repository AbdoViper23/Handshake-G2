import { existsSync } from 'node:fs'
import { buildApp, loggerOptions } from './app.ts'
import { PairingService } from './auth/pairing.ts'
import { ConfigError, disabledIntegrations, loadConfig } from './config.ts'
import { openDb } from './db/client.ts'
import { DemoRegistry } from './demo/registry.ts'
import { GoogleProvider } from './google/provider.ts'
import { Clock } from './lib/clock.ts'

// .env is loaded by Node itself; values are never printed.
for (const candidate of ['.env', '../../.env']) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate)
    break
  }
}

let config
try {
  config = loadConfig(process.env)
} catch (e) {
  if (e instanceof ConfigError) {
    console.error(`[config] ${e.message}`)
    process.exit(1)
  }
  throw e
}

const dbHandle = await openDb({ databaseUrl: config.databaseUrl, pglitePath: config.databaseUrl ? undefined : '.pglite' })
const clock = new Clock()
const demo = new DemoRegistry(clock)

const { app } = await buildApp(
  log => ({
    config,
    db: dbHandle.db,
    clock,
    demo,
    pairing: new PairingService(dbHandle.db, config.tokenEncKey, () => clock.realNow()),
    google: new GoogleProvider(demo, undefined),
    log,
  }),
  { logger: loggerOptions(config.nodeEnv === 'production' ? 'info' : 'debug'), trustProxyHops: config.trustProxyHops },
)

app.log.info({ db: dbHandle.kind, demo: config.demoEnabled, disabled: disabledIntegrations(config) }, 'starting')
await app.listen({ port: config.port, host: '0.0.0.0' })

const shutdown = async () => {
  await app.close()
  await dbHandle.close()
  process.exit(0)
}
process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
