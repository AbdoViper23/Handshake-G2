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
import type { LlmClient } from './ai/llm.ts'
import type { NoteTranscriber } from './stt/prerecorded.ts'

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
  /** LLM_PROVIDER (D42): ClaudeClient or OpenRouterClient when its key is set, else FakeClaude (D29). */
  llm: LlmClient
  /** The client for this user's calls: scripted demo users may run on rules (DEMO_LLM, D50). Always use this. */
  llmFor(user: User): LlmClient
  /** FakeStt for demo users (D29), Deepgram for linked users, null when not configured. */
  sttFor(user: User): SttFactory | null
  makePipeline(user: User): SessionPipeline
  /** Quick Note transcription: scripted for demo users, Deepgram pre-recorded for linked users. */
  noteSttFor(user: User): NoteTranscriber | null
  /** Called on GET /v1/home: runs the verifier for this user in the background (docs/02 M9: on app open). */
  onAppOpen(user: User): void
  verifier: import('./promises/verify-job.ts').VerifyScheduler
  /** Notion mirror of a confirmed promise (S4); no-op when Notion is not configured. */
  /** Google OAuth web flow; undefined when Google is not configured. */
  googleOAuth: import('./google/oauth.ts').GoogleOAuth | undefined
  /** Revoke a linked user's Google token (DELETE /v1/me). */
  revokeGoogle: ((user: User) => Promise<void>) | undefined
  mirrorPromise(user: User, p: { id: string; direction: string; object: string; dueAt: Date | null; personLabel: string }): Promise<void>
  /** Notion mirror: mark a promise kept (close or verifier). No-op without Notion. */
  mirrorKept(user: User, promiseId: string): Promise<void>
}
