import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AskRes, PersonRes } from '@handshake/shared'
import { auth, demoToken, makeTestApp, type TestEnv } from './helpers.ts'

let t: TestEnv
beforeEach(async () => {
  t = await makeTestApp()
})
afterEach(async () => t.close())

async function personId(token: string, name: string): Promise<string> {
  const r = (await t.app.inject({ method: 'GET', url: '/v1/people/recent', headers: auth(token) })).json() as { people: { id: string; displayName: string }[] }
  return r.people.find(p => p.displayName === name)!.id
}

describe('person card (M7, S6)', () => {
  it('Lina: you owe the updated model due today, keep rate 0/1', async () => {
    const token = await demoToken(t)
    const p = (await t.app.inject({ method: 'GET', url: `/v1/people/${await personId(token, 'Lina Farouk')}`, headers: auth(token) })).json() as PersonRes
    expect(p.youOwe.map(x => `${x.object}:${x.dueLabel}`)).toEqual(['updated model:due today'])
    expect(p.theyOwe).toEqual([])
    expect({ kept: p.kept, total: p.total }).toEqual({ kept: 0, total: 1 })
  })
  it('Omar before the demo: keep rate 1/1 (docs/13)', async () => {
    const token = await demoToken(t)
    const p = (await t.app.inject({ method: 'GET', url: `/v1/people/${await personId(token, 'Omar Said')}`, headers: auth(token) })).json() as PersonRes
    expect({ kept: p.kept, total: p.total }).toEqual({ kept: 1, total: 1 })
  })
  it('unknown or foreign ids are 404', async () => {
    const token = await demoToken(t)
    expect((await t.app.inject({ method: 'GET', url: '/v1/people/not-a-uuid', headers: auth(token) })).statusCode).toBe(404)
    const other = await demoToken(t)
    expect((await t.app.inject({ method: 'GET', url: `/v1/people/${await personId(other, 'Omar Said')}`, headers: auth(token) })).statusCode).toBe(404)
  })
})

describe('ask (S1, S11)', () => {
  it('answers only from saved records', async () => {
    const token = await demoToken(t)
    const yes = (await t.app.inject({ method: 'POST', url: '/v1/ask', headers: auth(token), payload: { question: 'What do I owe Lina?' } })).json() as AskRes
    expect(yes.lines[0]).toContain('updated model')
    const no = (await t.app.inject({ method: 'POST', url: '/v1/ask', headers: auth(token), payload: { question: 'What did Zed promise?' } })).json() as AskRes
    expect(no).toEqual({ lines: ['No record of that.'], sourceLabel: 'none' })
  })
  it('hold-to-ask audio works in demo mode', async () => {
    const token = await demoToken(t)
    const r = await t.app.inject({ method: 'POST', url: '/v1/ask/audio', headers: { ...auth(token), 'content-type': 'application/octet-stream' }, payload: Buffer.alloc(32_000) })
    expect(r.statusCode).toBe(200)
    expect((r.json() as AskRes).lines.length).toBeGreaterThan(0)
  })
})
