// Builds apps/glasses/app.json. The network whitelist comes from VITE_API_BASE_URL so it never drifts (D17).

export const APP_VERSION = '1.0.0'
export const SDK_VERSION = '0.0.16'

export interface AppJson {
  package_id: string
  edition: '202601'
  name: string
  version: string
  min_sdk_version: string
  entrypoint: string
  permissions: { name: string; desc: string; whitelist?: string[] }[]
  supported_languages: string[]
}

export function apiOrigin(apiBase: string): string {
  const u = new URL(apiBase)
  if (u.protocol !== 'https:' && u.protocol !== 'http:')
    throw new Error(`VITE_API_BASE_URL must be http(s): ${apiBase}`)
  return u.origin
}

export function buildAppJson(apiBase: string): AppJson {
  return {
    package_id: 'app.hshk.handshake',
    edition: '202601',
    name: 'Handshake',
    version: APP_VERSION,
    min_sdk_version: SDK_VERSION,
    entrypoint: 'index.html',
    permissions: [
      {
        name: 'network',
        desc: 'Connects to the Handshake server for calendar, email and transcription.',
        whitelist: [apiOrigin(apiBase)],
      },
      { name: 'g2-microphone', desc: 'Listens only while you start a session or hold to record a note.' },
    ],
    supported_languages: ['en'],
  }
}

/** Store rules from docs/05 (QA rejection reasons). Returns a list of problems, empty when valid. */
export function validateAppJson(a: AppJson): string[] {
  const errs: string[] = []
  if (!/^[a-z0-9]+(\.[a-z0-9]+)+$/.test(a.package_id))
    errs.push('package_id must be reverse-domain, lowercase letters and digits only')
  if (a.edition !== '202601') errs.push('edition must be 202601')
  if (a.name.length > 20 || /even/i.test(a.name)) errs.push('name: max 20 chars, must not contain "Even"')
  if (!/^\d+\.\d+\.\d+$/.test(a.version)) errs.push('version must be x.y.z without a v prefix')
  const names = a.permissions.map(p => p.name).sort()
  if (names.join(',') !== 'g2-microphone,network')
    errs.push('permissions must be exactly network and g2-microphone')
  const net = a.permissions.find(p => p.name === 'network')
  if (!net?.whitelist?.length || net.whitelist.some(w => w.includes('*')))
    errs.push('network whitelist must list full origins, no wildcards')
  return errs
}
