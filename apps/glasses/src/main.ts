import { waitForEvenAppBridge } from '@evenrealities/even_hub_sdk'
import { App } from './app.ts'
import { MockBridge } from './bridge/mock.ts'
import { RealBridge } from './bridge/real.ts'
import type { Bridge } from './bridge/types.ts'
import { browserEnv } from './env.ts'

// Served by our server under /preview/: talk to the same origin. Otherwise the build-time values.
const SAME_ORIGIN = location.pathname.startsWith('/preview')
const API_BASE = SAME_ORIGIN
  ? location.origin
  : ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://localhost:8787')
const WS_URL = SAME_ORIGIN
  ? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/v1/live`
  : ((import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:8787/v1/live')
const BRIDGE_WAIT_MS = 2500

/** Inside the Even Realities app the SDK bridge appears; in a plain browser we fall back to the preview mock. */
async function pickBridge(): Promise<{ bridge: Bridge; preview: MockBridge | null }> {
  const forcePreview = SAME_ORIGIN || new URLSearchParams(location.search).has('preview')
  if (!forcePreview) {
    const sdk = await Promise.race([
      waitForEvenAppBridge(),
      new Promise<null>(resolve => setTimeout(() => resolve(null), BRIDGE_WAIT_MS)),
    ])
    if (sdk) return { bridge: new RealBridge(sdk), preview: null }
  }
  const mock = new MockBridge()
  return { bridge: mock, preview: mock }
}

function statusPage(text: string): void {
  const el = document.querySelector<HTMLDivElement>('#app')
  if (el) el.textContent = text
}

const { bridge, preview } = await pickBridge()
const gallery = import.meta.env.DEV ? new URLSearchParams(location.search).get('gallery') : null
const app = new App({
  bridge,
  env: browserEnv,
  apiBase: API_BASE,
  wsUrl: WS_URL,
  log: m => console.info(`[handshake] ${m}`),
})
if (preview) {
  const { mountPreview } = await import('./preview.ts')
  mountPreview(preview, () => app)
} else {
  statusPage('Handshake is running on your glasses.')
}
if (gallery !== null) {
  // Dev-only lens gallery (src/dev/gallery.ts): every screen state from fixtures, for screenshots.
  if (gallery === 'lab') await (await import('./dev/lab.ts')).runLab(bridge)
  else await (await import('./dev/gallery.ts')).runGallery(bridge, gallery)
} else await app.start()
