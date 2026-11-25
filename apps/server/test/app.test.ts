import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestApp, type TestEnv } from './helpers.ts'

let t: TestEnv
beforeEach(async () => {
  t = await makeTestApp()
})
afterEach(async () => t.close())

describe('app basics', () => {
  it('GET /healthz', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/healthz' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ ok: true, demo: true })
    expect(res.headers['x-request-id']).toBeTruthy()
  })
  it('answers CORS preflight with Authorization allowed', async () => {
    const res = await t.app.inject({
      method: 'OPTIONS',
      url: '/v1/home',
      headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization' },
    })
    expect(res.statusCode).toBe(204)
    expect(res.headers['access-control-allow-origin']).toBe('*')
    expect(String(res.headers['access-control-allow-headers'])).toMatch(/Authorization/i)
  })
  it('echoes a valid incoming request id', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/healthz', headers: { 'x-request-id': 'abc12345' } })
    expect(res.headers['x-request-id']).toBe('abc12345')
  })
})
