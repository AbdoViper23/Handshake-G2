import http from 'node:http'
import https from 'node:https'
import { Agent, setGlobalDispatcher } from 'undici'

/**
 * D54: keep outbound connections open. Measured on the build machine's network, a new TLS handshake to Google,
 * OpenRouter or Deepgram took about 5.4 s (DNS and TCP 0.05 s), while Node closes idle connections after 4-5 s, so
 * almost every call paid the handshake again (Home took 5-18 s). Reused connections skip it. Called once at start.
 */
export function keepConnectionsAlive(idleMs = 120_000): void {
  // googleapis (gaxios -> node-fetch) uses the core agents.
  https.globalAgent = new https.Agent({ keepAlive: true, timeout: idleMs, maxSockets: 64 })
  http.globalAgent = new http.Agent({ keepAlive: true, timeout: idleMs, maxSockets: 64 })
  // Native fetch (OpenRouter, Anthropic SDK, Notion) uses undici.
  setGlobalDispatcher(new Agent({ keepAliveTimeout: idleMs, keepAliveMaxTimeout: 10 * idleMs, connections: 64 }))
}

/** Hosts the live path calls; unauthenticated GETs that cost no quota and keep a warm connection to each origin. */
export const WARM_URLS = ['https://www.googleapis.com/discovery/v1/apis?name=calendar', 'https://oauth2.googleapis.com/', 'https://gmail.googleapis.com/', 'https://openrouter.ai/api/v1/key']

/** D54: open the connections at start and touch them before they idle out, so the first live call skips the handshake. */
export function keepWarm(urls = WARM_URLS, everyMs = 90_000): () => void {
  const ping = () => {
    for (const u of urls) void fetch(u, { method: 'GET', signal: AbortSignal.timeout(15_000) }).then(r => r.body?.cancel()).catch(() => {})
    // googleapis goes through the core https agent: warm that pool too.
    for (const u of urls.slice(0, 3)) {
      const req = https.get(u, res => res.resume())
      req.on('error', () => {})
      req.setTimeout(15_000, () => req.destroy())
    }
  }
  ping()
  const t = setInterval(ping, everyMs)
  t.unref()
  return () => clearInterval(t)
}
