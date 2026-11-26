import type { FastifyBaseLogger } from 'fastify'
import { PairingService } from './auth/pairing.ts'
import type { Config } from './config.ts'
import type { AppContext } from './context.ts'
import type { Db } from './db/client.ts'
import type { User } from './db/schema.ts'
import { DemoRegistry } from './demo/registry.ts'
import { GoogleProvider, type RealWorkspaceFactory } from './google/provider.ts'
import { oauthClient, realWorkspaceFactory } from './google/real.ts'
import { realGoogleOAuth } from './google/oauth.ts'
import { decrypt } from './lib/crypto.ts'
import { NotionMirror } from './integrations/notion.ts'
import type { Clock } from './lib/clock.ts'
import { Pipeline } from './live/pipeline.ts'
import { ClaudeClient } from './ai/claude.ts'
import { FakeClaude } from './ai/fake.ts'
import { OpenRouterClient } from './ai/openrouter.ts'
import type { LlmClient } from './ai/llm.ts'
import { LiveRegistry } from './live/registry.ts'
import { VerifyScheduler } from './promises/verify-job.ts'
import { deepgramFactory } from './stt/deepgram.ts'
import { fakeSttFactory } from './stt/fake.ts'
import type { SttFactory } from './stt/types.ts'
import { deepgramNoteTranscriber, fakeNoteTranscriber, type NoteTranscriber } from './stt/prerecorded.ts'

export interface ServiceOverrides {
  realGoogle?: RealWorkspaceFactory
  demoStt?: SttFactory
  liveStt?: SttFactory | null
  llm?: LlmClient
  liveNoteStt?: NoteTranscriber | null
  commitDebounceMs?: number
  googleOAuth?: import('./google/oauth.ts').GoogleOAuth
  notion?: NotionMirror | null
}

/** Wires the real services. Tests pass overrides (fakes) for anything external. */
export function makeContext(config: Config, db: Db, clock: Clock, log: FastifyBaseLogger, o: ServiceOverrides = {}): AppContext {
  const demo = new DemoRegistry(clock)
  const demoStt = o.demoStt ?? fakeSttFactory()
  const liveStt = o.liveStt !== undefined ? o.liveStt : config.deepgram ? deepgramFactory(config.deepgram.apiKey, config.deepgram.model) : null
  const llm = o.llm ?? makeLlm(config, log)
  const rules = new FakeClaude()
  /** D52: a scripted conversation (seeded demo users always; linked users when CONVERSATION_SOURCE=script). */
  const scripted = (user: User): boolean => user.demo || config.conversationSource === 'script'
  const llmFor = (user: User): LlmClient => (user.demo && config.demoLlm === 'rules' ? rules : llm)
  const real = o.realGoogle ?? (config.google ? realWorkspaceFactory(config.google, config.tokenEncKey) : undefined)
  const google = new GoogleProvider(demo, real)
  const notion = o.notion !== undefined ? o.notion : config.notion ? new NotionMirror(config.notion.token, config.notion.databaseId) : null
  // The scheduler reads the context lazily (only after makeContext returned).
  const verifier = new VerifyScheduler(() => ctx)
  const ctx: AppContext = {
    config,
    db,
    clock,
    demo,
    pairing: new PairingService(db, config.tokenEncKey, () => clock.realNow()),
    google,
    llm,
    llmFor,
    log,
    live: new LiveRegistry(),
    sttFor: user => (scripted(user) ? demoStt : liveStt),
    makePipeline: user =>
      new Pipeline({ user, llm: llmFor(user), google: google.forUser(user), now: () => clock.nowFor(user.id), log, commitDebounceMs: o.commitDebounceMs, zeroTouch: config.zeroTouch }),
    noteSttFor: user =>
      scripted(user)
        ? fakeNoteTranscriber
        : o.liveNoteStt !== undefined
          ? o.liveNoteStt
          : config.deepgram
            ? deepgramNoteTranscriber(config.deepgram.apiKey, config.deepgram.model)
            : null,
    onAppOpen: user => verifier.onAppOpen(user),
    verifier,
    // Notion is one shared database (single-tenant): demo visitors are never mirrored.
    mirrorPromise: async (user, p) => (user.demo ? undefined : notion?.created(p)),
    mirrorKept: async (user, promiseId) => (user.demo ? undefined : notion?.kept(promiseId)),
    googleOAuth: o.googleOAuth ?? (config.google ? realGoogleOAuth(config.google) : undefined),
    revokeGoogle: config.google
      ? async user => {
          if (!user.googleRefreshTokenEnc || !config.google) return
          await oauthClient(config.google).revokeToken(decrypt(user.googleRefreshTokenEnc, config.tokenEncKey))
        }
      : undefined,
  }
  return ctx
}

/** One LlmClient for every AI call (D42): LLM_PROVIDER picks Claude or OpenRouter; no key means FakeClaude (D29). */
export function makeLlm(config: Config, log: FastifyBaseLogger): LlmClient {
  if (config.llmProvider === 'openrouter') {
    return config.openrouter
      ? new OpenRouterClient({ apiKey: config.openrouter.apiKey, model: config.openrouter.model, referer: config.publicBaseUrl, log, minTimeoutMs: config.openrouter.timeoutMs })
      : new FakeClaude()
  }
  return config.anthropic ? new ClaudeClient(config.anthropic.apiKey, config.claudeModels, log) : new FakeClaude()
}
