import type { FastifyBaseLogger } from 'fastify'
import type { PairingService } from './auth/pairing.ts'
import type { Config } from './config.ts'
import type { Db } from './db/client.ts'
import type { DemoRegistry } from './demo/registry.ts'
import type { GoogleProvider } from './google/provider.ts'
import type { Clock } from './lib/clock.ts'
import type { User } from './db/schema.ts'
import type { LiveRegistry } from './live/registry.ts'
import type { SessionPipeline } from './live/session.ts'
import type { SttFactory } from './stt/types.ts'

/** Everything a route or service needs. Built once in index.ts (or in tests with fakes). */
export interface AppContext {
  config: Config
  db: Db
  clock: Clock
  demo: DemoRegistry
  pairing: PairingService
  google: GoogleProvider
  log: FastifyBaseLogger
  live: LiveRegistry
  /** FakeStt for demo users (D29), Deepgram for linked users, null when not configured. */
  sttFor(user: User): SttFactory | null
  makePipeline(user: User): SessionPipeline
  /** Called on GET /v1/home: runs the verifier for this user in the background (docs/02 M9: on app open). */
  onAppOpen(user: User): void
}
