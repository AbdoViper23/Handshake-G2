import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findSecrets } from '../../scripts/secret-patterns.ts'

// Critical test 6 (docs/09): the shipped glasses bundle (and so the .ehpk) contains no credentials.
// pnpm e2e builds apps/glasses first, so dist is fresh here.
function files(dir: string): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? files(p) : [p]
  })
}

describe('token safety of apps/glasses/dist (critical test 6)', () => {
  it('no API key patterns and no server-only env names in the bundle', () => {
    const all = files('apps/glasses/dist')
    expect(all.length).toBeGreaterThan(0)
    for (const f of all) {
      const text = readFileSync(f, 'latin1')
      expect(findSecrets(text), f).toEqual([])
      for (const name of [
        'ANTHROPIC_API_KEY',
        'DEEPGRAM_API_KEY',
        'GOOGLE_CLIENT_SECRET',
        'TOKEN_ENC_KEY',
        'SESSION_SECRET',
        'NOTION_TOKEN',
        'sk-ant-',
        'GOCSPX-',
      ]) {
        expect(text.includes(name), `${name} in ${f}`).toBe(false)
      }
    }
  })
})
