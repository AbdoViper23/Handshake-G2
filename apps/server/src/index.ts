import { existsSync } from 'node:fs'
import { buildApp, loggerOptions } from './app.ts'
import { ConfigError, disabledIntegrations, loadConfig } from './config.ts'
import { openDb } from './db/client.ts'
import { Clock } from './lib/clock.ts'
import { makeContext } from './services.ts'
import { runRetention } from './promises/retention.ts'
import { keepConnectionsAlive, keepWarm } from './lib/net.ts'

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

const production = config.nodeEnv === 'production'
keepConnectionsAlive() // D54
keepWarm()
const dbHandle = await openDb({
  databaseUrl: config.databaseUrl,
  pglitePath: config.databaseUrl || production ? undefined : '.pglite',
  production,
})
const clock = new Clock()

const { app, ctx: ctxRef } = await buildApp(log => makeContext(config, dbHandle.db, clock, log), {
  logger: loggerOptions(config.nodeEnv === 'production' ? 'info' : 'debug'),
  trustProxyHops: config.trustProxyHops,
})

ctxRef.verifier.start()
// Retention promised on /privacy (docs/11): hourly, and once at start.
const retention = async () => {
  try {
    const r = await runRetention(dbHandle.db, clock.realNow())
    for (const id of r.demoUsers) ctxRef.demo.drop(id)
    if (r.sessions + r.quotes + r.demoUsers.length > 0) app.log.info({ sessions: r.sessions, quotes: r.quotes, demoUsers: r.demoUsers.length }, 'retention')
  } catch (err) {
    app.log.warn({ err: (err as Error).message }, 'retention failed')
  }
}
void retention()
setInterval(() => void retention(), 3_600_000).unref()
app.log.info({ db: dbHandle.kind, demo: config.demoEnabled, disabled: disabledIntegrations(config) }, 'starting')
await app.listen({ port: config.port, host: '0.0.0.0' })

const shutdown = async () => {
  await app.close()
  await dbHandle.close()
  process.exit(0)
}
process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
