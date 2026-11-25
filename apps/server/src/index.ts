import { existsSync } from 'node:fs'
import { buildApp, loggerOptions } from './app.ts'
import { ConfigError, disabledIntegrations, loadConfig } from './config.ts'
import { openDb } from './db/client.ts'
import { Clock } from './lib/clock.ts'
import { makeContext } from './services.ts'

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

// Last line of defence: log and keep serving instead of exiting on a stray rejection (P3 review).
process.on('unhandledRejection', reason => {
  console.error(`[unhandledRejection] ${reason instanceof Error ? reason.message : String(reason)}`)
})

const dbHandle = await openDb({ databaseUrl: config.databaseUrl, pglitePath: config.databaseUrl ? undefined : '.pglite' })
const clock = new Clock()

const { app, ctx: ctxRef } = await buildApp(log => makeContext(config, dbHandle.db, clock, log), {
  logger: loggerOptions(config.nodeEnv === 'production' ? 'info' : 'debug'),
  trustProxyHops: config.trustProxyHops,
})

ctxRef.verifier.start()
app.log.info({ db: dbHandle.kind, demo: config.demoEnabled, disabled: disabledIntegrations(config) }, 'starting')
await app.listen({ port: config.port, host: '0.0.0.0' })

const shutdown = async () => {
  await app.close()
  await dbHandle.close()
  process.exit(0)
}
process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
