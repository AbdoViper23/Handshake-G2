import { z } from 'zod'

const optionalString = z
  .string()
  .optional()
  .transform(v => (v && v.trim().length > 0 ? v.trim() : undefined))

const boolString = z
  .string()
  .optional()
  .transform(v => (v === undefined || v.trim() === '' ? undefined : ['1', 'true', 'yes'].includes(v.toLowerCase())))

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).optional().default('development'),
  PORT: z.coerce.number().int().positive().optional().default(8787),
  PUBLIC_BASE_URL: optionalString.pipe(z.string().url().optional()),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).optional(),
  DATABASE_URL: optionalString,
  SESSION_SECRET: optionalString,
  TOKEN_ENC_KEY: optionalString,
  DEMO_ENABLED: boolString,
  DEFAULT_TZ: z.string().optional().default('Asia/Dubai'),
  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  GOOGLE_REDIRECT_URI: optionalString,
  LLM_PROVIDER: z
    .string()
    .optional()
    .transform(v => (v && v.trim() ? v.trim().toLowerCase() : 'anthropic'))
    .pipe(z.enum(['anthropic', 'openrouter'])),
  ANTHROPIC_API_KEY: optionalString,
  CLAUDE_FAST_MODEL: z.string().optional().default('claude-haiku-5-5'),
  CLAUDE_SMART_MODEL: z.string().optional().default('claude-sonnet-5-5'),
  OPENROUTER_API_KEY: optionalString,
  OPENROUTER_MODEL: optionalString,
  OPENROUTER_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).optional().default(15_000),
  DEEPGRAM_API_KEY: optionalString,
  DEEPGRAM_MODEL: z.string().optional().default('nova-3'),
  NOTION_TOKEN: optionalString,
  NOTION_DATABASE_ID: optionalString,
  PRIVACY_CONTACT: optionalString,
  DEMO_LLM: z
    .string()
    .optional()
    .transform(v => (v && v.trim() ? v.trim().toLowerCase() : undefined))
    .pipe(z.enum(['rules', 'model']).optional()),
  SEED_GOOGLE_ALLOWLIST: optionalString,
  DEMO_OMAR_EMAIL: optionalString.pipe(z.string().email().optional()),
  DEMO_SARA_EMAIL: optionalString.pipe(z.string().email().optional()),
  CONVERSATION_SOURCE: z
    .string()
    .optional()
    .transform(v => (v && v.trim() ? v.trim().toLowerCase() : 'mic'))
    .pipe(z.enum(['mic', 'script'])),
  ZERO_TOUCH: z
    .string()
    .optional()
    .transform(v => (v && v.trim() ? v.trim().toLowerCase() : 'on'))
    .pipe(z.enum(['on', 'off'])),
})

export interface Config {
  nodeEnv: 'development' | 'production' | 'test'
  port: number
  /** X-Forwarded-For hops to trust. Default 1 in production (Railway/Render), 0 otherwise. */
  trustProxyHops: number
  publicBaseUrl: string
  /** Host plus /link for the lens, e.g. "localhost:8787/link". */
  linkLabel: string
  databaseUrl: string | undefined
  sessionSecret: string
  tokenEncKey: Buffer
  demoEnabled: boolean
  defaultTz: string
  google: { clientId: string; clientSecret: string; redirectUri: string } | undefined
  /** LLM_PROVIDER (D42). Default anthropic. */
  llmProvider: 'anthropic' | 'openrouter'
  anthropic: { apiKey: string; fastModel: string; smartModel: string } | undefined
  /** OpenRouter key and optional pinned model; model unset means "pick a :free model from the live list". */
  openrouter: { apiKey: string; model: string | undefined; timeoutMs: number } | undefined
  claudeModels: { fast: string; smart: string }
  deepgram: { apiKey: string; model: string } | undefined
  deepgramModel: string
  notion: { token: string; databaseId: string } | undefined
  /** Contact line on /privacy (docs/11: the privacy page must name a contact). */
  privacyContact: string | undefined
  /**
   * DEMO_LLM (D50): "rules" runs scripted demo sessions on the deterministic rules (FakeClaude) so /preview visitors
   * never spend a free-tier model's daily requests; "model" uses the configured LLM. Default: rules on openrouter.
   */
  demoLlm: 'rules' | 'model'
  /** pnpm seed:google (D51): linked accounts allowed to receive the docs/13 calendar, and its attendees. */
  seedGoogle: { allowlist: string[]; omarEmail: string | undefined; saraEmail: string | undefined }
  /**
   * CONVERSATION_SOURCE (D52) for linked accounts: "mic" (default) streams the glasses mic to Deepgram; "script" plays
   * the docs/13 conversation instead (testing live Calendar/Gmail/Drive without speaking), and the lens then shows
   * DEMO. Seeded demo users (/preview) are always scripted.
   */
  conversationSource: 'mic' | 'script'
  /** ZERO_TOUCH (D48): a mutually agreed free slot on an open card books itself (with a 6 s undo). Default on. */
  zeroTouch: boolean
}

export class ConfigError extends Error {}

/** Development-only fallback secrets. Production must set real values (fail fast). */
const DEV_SESSION_SECRET = 'dev-only-session-secret-not-for-production'
const DEV_TOKEN_KEY_HEX = '00'.repeat(32)

/**
 * Parses env. Fails fast naming the variable. Demo mode works with every integration key missing:
 * a missing Google/Anthropic/Deepgram key only disables that live integration.
 */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = EnvSchema.safeParse(env)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const name = issue?.path.join('.') ?? 'unknown'
    throw new ConfigError(`Invalid environment variable ${name}: ${issue?.message ?? 'invalid'}`)
  }
  const e = parsed.data
  const prod = e.NODE_ENV === 'production'

  const requireInProd = (name: keyof typeof e, value: unknown): void => {
    if (prod && (value === undefined || value === '')) {
      throw new ConfigError(`Missing required environment variable ${String(name)} (required when NODE_ENV=production)`)
    }
  }
  requireInProd('DATABASE_URL', e.DATABASE_URL)
  requireInProd('SESSION_SECRET', e.SESSION_SECRET)
  requireInProd('TOKEN_ENC_KEY', e.TOKEN_ENC_KEY)
  requireInProd('PUBLIC_BASE_URL', e.PUBLIC_BASE_URL)
  if (e.LLM_PROVIDER === 'openrouter') requireInProd('OPENROUTER_API_KEY', e.OPENROUTER_API_KEY)

  const keyHex = e.TOKEN_ENC_KEY ?? DEV_TOKEN_KEY_HEX
  if (!/^[0-9a-fA-F]{64}$/.test(keyHex)) {
    throw new ConfigError('Invalid environment variable TOKEN_ENC_KEY: must be 32 bytes as 64 hex characters')
  }

  const googleParts = [e.GOOGLE_CLIENT_ID, e.GOOGLE_CLIENT_SECRET]
  if (googleParts.some(Boolean) && !googleParts.every(Boolean)) {
    throw new ConfigError(
      `Missing environment variable ${e.GOOGLE_CLIENT_ID ? 'GOOGLE_CLIENT_SECRET' : 'GOOGLE_CLIENT_ID'} (both Google values are needed)`,
    )
  }
  const notionParts = [e.NOTION_TOKEN, e.NOTION_DATABASE_ID]
  if (notionParts.some(Boolean) && !notionParts.every(Boolean)) {
    throw new ConfigError(
      `Missing environment variable ${e.NOTION_TOKEN ? 'NOTION_DATABASE_ID' : 'NOTION_TOKEN'} (both Notion values are needed)`,
    )
  }

  const base = (e.PUBLIC_BASE_URL ?? 'http://localhost:8787').replace(/\/+$/, '')
  const url = new URL(base)
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    trustProxyHops: e.TRUST_PROXY_HOPS ?? (prod ? 1 : 0),
    publicBaseUrl: base,
    linkLabel: `${url.host}/link`,
    databaseUrl: e.DATABASE_URL,
    sessionSecret: e.SESSION_SECRET ?? DEV_SESSION_SECRET,
    tokenEncKey: Buffer.from(keyHex, 'hex'),
    demoEnabled: e.DEMO_ENABLED ?? true,
    defaultTz: e.DEFAULT_TZ,
    google:
      e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET
        ? {
            clientId: e.GOOGLE_CLIENT_ID,
            clientSecret: e.GOOGLE_CLIENT_SECRET,
            redirectUri: e.GOOGLE_REDIRECT_URI ?? `${base}/v1/oauth/google/callback`,
          }
        : undefined,
    llmProvider: e.LLM_PROVIDER,
    openrouter: e.OPENROUTER_API_KEY ? { apiKey: e.OPENROUTER_API_KEY, model: e.OPENROUTER_MODEL, timeoutMs: e.OPENROUTER_TIMEOUT_MS } : undefined,
    anthropic: e.ANTHROPIC_API_KEY
      ? { apiKey: e.ANTHROPIC_API_KEY, fastModel: e.CLAUDE_FAST_MODEL, smartModel: e.CLAUDE_SMART_MODEL }
      : undefined,
    claudeModels: { fast: e.CLAUDE_FAST_MODEL, smart: e.CLAUDE_SMART_MODEL },
    deepgram: e.DEEPGRAM_API_KEY ? { apiKey: e.DEEPGRAM_API_KEY, model: e.DEEPGRAM_MODEL } : undefined,
    deepgramModel: e.DEEPGRAM_MODEL,
    notion: e.NOTION_TOKEN && e.NOTION_DATABASE_ID ? { token: e.NOTION_TOKEN, databaseId: e.NOTION_DATABASE_ID } : undefined,
    privacyContact: e.PRIVACY_CONTACT,
    zeroTouch: e.ZERO_TOUCH === 'on',
    conversationSource: e.CONVERSATION_SOURCE,
    seedGoogle: {
      allowlist: (e.SEED_GOOGLE_ALLOWLIST ?? '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean),
      omarEmail: e.DEMO_OMAR_EMAIL,
      saraEmail: e.DEMO_SARA_EMAIL,
    },
    demoLlm: e.DEMO_LLM ?? (e.LLM_PROVIDER === 'openrouter' ? 'rules' : 'model'),
  }
}

/** Names of live integrations that are disabled, for the startup log (names only, never values). */
export function disabledIntegrations(c: Config): string[] {
  const out: string[] = []
  if (!c.google) out.push('google (GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET)')
  if (c.llmProvider === 'anthropic' && !c.anthropic) out.push('claude (ANTHROPIC_API_KEY): FakeClaude in demo')
  if (c.llmProvider === 'openrouter' && !c.openrouter) out.push('openrouter (OPENROUTER_API_KEY): FakeClaude in demo')
  if (!c.deepgram) out.push('deepgram (DEEPGRAM_API_KEY): FakeStt in demo')
  if (!c.notion) out.push('notion (NOTION_TOKEN/NOTION_DATABASE_ID)')
  return out
}
