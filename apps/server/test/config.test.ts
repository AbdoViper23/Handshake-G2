import { describe, expect, it } from 'vitest'
import { ConfigError, loadConfig } from '../src/config.ts'

describe('config', () => {
  it('runs demo mode with an empty env', () => {
    const c = loadConfig({})
    expect(c.demoEnabled).toBe(true)
    expect(c.google).toBeUndefined()
    expect(c.anthropic).toBeUndefined()
    expect(c.deepgram).toBeUndefined()
    expect(c.linkLabel).toBe('localhost:8787/link')
    expect(c.claudeModels).toEqual({ fast: 'claude-haiku-5-5', smart: 'claude-sonnet-5-5' })
  })
  it('fails fast naming the missing variable in production', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/DATABASE_URL/)
    expect(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL: 'postgres://x' })).toThrow(/SESSION_SECRET/)
  })
  it('names a malformed variable', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(ConfigError)
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(/PORT/)
    expect(() => loadConfig({ TOKEN_ENC_KEY: 'short' })).toThrow(/TOKEN_ENC_KEY/)
  })
  it('requires both halves of paired credentials', () => {
    expect(() => loadConfig({ GOOGLE_CLIENT_ID: 'id' })).toThrow(/GOOGLE_CLIENT_SECRET/)
    expect(() => loadConfig({ NOTION_TOKEN: 't' })).toThrow(/NOTION_DATABASE_ID/)
  })
  it('treats blank values as unset', () => {
    expect(loadConfig({ ANTHROPIC_API_KEY: '  ', DEMO_ENABLED: '' }).anthropic).toBeUndefined()
    expect(loadConfig({ DEMO_ENABLED: 'false' }).demoEnabled).toBe(false)
  })
})
