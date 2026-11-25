import { describe, expect, it } from 'vitest'
import { NotionMirror, NOTION_VERSION } from '../src/integrations/notion.ts'

describe('Notion mirror (S4, recorded API shape)', () => {
  it('creates a page with the docs/06 properties and marks it kept by Handshake ID', async () => {
    const calls: { url: string; method: string; headers: Headers; body: Record<string, unknown> }[] = []
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, method: String(init.method), headers: new Headers(init.headers), body: JSON.parse(String(init.body)) as Record<string, unknown> })
      if (url.endsWith('/query')) return new Response(JSON.stringify({ results: [{ id: 'page-1' }] }))
      return new Response('{}')
    }) as unknown as typeof fetch
    const n = new NotionMirror('secret', 'db-1', fake)
    await n.created({ id: 'p1', direction: 'user_owes', object: 'deck', dueAt: new Date('2026-11-26T14:00:00Z'), personLabel: 'Omar Said (Acme)' })
    await n.kept('p1')
    expect(calls[0]?.url).toBe('https://api.notion.com/v1/pages')
    expect(calls[0]?.headers.get('notion-version')).toBe(NOTION_VERSION)
    const props = calls[0]?.body.properties as Record<string, unknown>
    expect(Object.keys(props).sort()).toEqual(['Direction', 'Due', 'Handshake ID', 'Name', 'Person', 'Status'])
    expect(JSON.stringify(props.Name)).toContain('deck to Omar')
    expect(calls[2]).toMatchObject({ url: 'https://api.notion.com/v1/pages/page-1', method: 'PATCH' })
  })
  it('errors are thrown to the caller, which ignores them (ledger is the source of truth)', async () => {
    const failing = (async () => new Response('no', { status: 500 })) as unknown as typeof fetch
    await expect(new NotionMirror('s', 'd', failing).created({ id: 'x', direction: 'counterpart_owes', object: 'intro', dueAt: null, personLabel: 'Omar' })).rejects.toThrow('notion 500')
  })
})
