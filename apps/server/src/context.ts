import type { FastifyBaseLogger } from 'fastify'
import type { PairingService } from './auth/pairing.ts'
import type { Config } from './config.ts'
import type { Db } from './db/client.ts'
import type { DemoRegistry } from './demo/registry.ts'
import type { GoogleProvider } from './google/provider.ts'
import type { Clock } from './lib/clock.ts'

/** Everything a route or service needs. Built once in index.ts (or in tests with fakes). */
export interface AppContext {
  config: Config
  db: Db
  clock: Clock
  demo: DemoRegistry
  pairing: PairingService
  google: GoogleProvider
  log: FastifyBaseLogger
}
