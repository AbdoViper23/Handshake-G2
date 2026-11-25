import { describe, expect, it } from 'vitest'
import { buildAppJson, validateAppJson } from './app-json.ts'

describe('app.json (QG3)', () => {
  it('is valid and whitelists exactly the API origin', () => {
    const a = buildAppJson('https://handshake-api.up.railway.app/some/path')
    expect(validateAppJson(a)).toEqual([])
    expect(a.permissions.find(p => p.name === 'network')?.whitelist).toEqual([
      'https://handshake-api.up.railway.app',
    ])
    expect(a).toMatchObject({ edition: '202601', name: 'Handshake', version: '1.0.0' })
  })
  it('rejects bad values', () => {
    const a = buildAppJson('http://localhost:8787')
    expect(validateAppJson({ ...a, name: 'Even Handshake' })).not.toEqual([])
    expect(validateAppJson({ ...a, version: 'v1.0.0' })).not.toEqual([])
    expect(() => buildAppJson('ftp://x')).toThrow()
  })
})
