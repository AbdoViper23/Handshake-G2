import type { FastifyBaseLogger } from 'fastify'
import { PairingService } from './auth/pairing.ts'
import type { Config } from './config.ts'
import type { AppContext } from './context.ts'
import type { Db } from './db/client.ts'
import { DemoRegistry } from './demo/registry.ts'
import { GoogleProvider, type RealWorkspaceFactory } from './google/provider.ts'
import type { Clock } from './lib/clock.ts'
import { Pipeline } from './live/pipeline.ts'
import { LiveRegistry } from './live/registry.ts'
import { deepgramFactory } from './stt/deepgram.ts'
import { fakeSttFactory } from './stt/fake.ts'
import type { SttFactory } from './stt/types.ts'

export interface ServiceOverrides {
  realGoogle?: RealWorkspaceFactory
  demoStt?: SttFactory
  liveStt?: SttFactory | null
}

/** Wires the real services. Tests pass overrides (fakes) for anything external. */
export function makeContext(config: Config, db: Db, clock: Clock, log: FastifyBaseLogger, o: ServiceOverrides = {}): AppContext {
  const demo = new DemoRegistry(clock)
  const demoStt = o.demoStt ?? fakeSttFactory()
  const liveStt = o.liveStt !== undefined ? o.liveStt : config.deepgram ? deepgramFactory(config.deepgram.apiKey, config.deepgram.model) : null
  return {
    config,
    db,
    clock,
    demo,
    pairing: new PairingService(db, config.tokenEncKey, () => clock.realNow()),
    google: new GoogleProvider(demo, o.realGoogle),
    log,
    live: new LiveRegistry(),
    sttFor: user => (user.demo ? demoStt : liveStt),
    makePipeline: () => new Pipeline(),
    onAppOpen: () => {},
  }
}
