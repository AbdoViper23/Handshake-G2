import { describe, expect, it } from 'vitest'
import type { PromiseView } from '@handshake/shared'
import { CloseScreen } from '../src/screens/close.ts'
import { flush, makeApp } from './harness.ts'

const deck: PromiseView = {
  id: 'pr-1',
  direction: 'user_owes',
  action: 'send',
  object: 'deck',
  personId: 'p-omar',
  personName: 'Omar Said',
  dueAt: null,
  dueLabel: '1d late',
  late: true,
  status: 'open',
  evidenceUrl: null,
  keptAt: null,
}

function closeRoutes(log: string[], opts: { failPrepare?: () => boolean } = {}) {
  let n = 0
  return {
    'POST /v1/promises/:id/close/prepare': (body: unknown) => {
      if (opts.failPrepare?.())
        return {
          status: 504,
          json: { error: { code: 'timeout', message: 'x', lens: 'Server slow. Nothing changed.' } },
        }
      n++
      const fileId = (body as { fileId: string | null }).fileId
      log.push(`prepare:${fileId ?? 'auto'}`)
      return {
        json: {
          draftId: `d${n}`,
          to: 'omar@acme.example',
          subject: 'The deck, as promised',
          firstLine: 'Hi Omar, great talking today.',
          file: { id: fileId ?? 'f1', name: fileId === 'f2' ? 'Acme_pricing_2026' : 'Acme_deck_v3' },
          files: [
            { id: 'f1', name: 'Acme_deck_v3' },
            { id: 'f2', name: 'Acme_pricing_2026' },
          ],
          fileShared: true,
        },
      }
    },
    'POST /v1/promises/:id/close/send': (body: unknown) => {
      log.push(`send:${(body as { draftId: string }).draftId}`)
      return { json: { to: 'omar@acme.example', object: 'deck', personName: 'Omar Said', kept: 2, total: 2 } }
    },
    'POST /v1/promises/:id/close/cancel': (body: unknown) => {
      log.push(`cancel:${(body as { draftId: string }).draftId}`)
      return { json: { ok: true } }
    },
  }
}

async function openClose(log: string[], opts: { failPrepare?: () => boolean } = {}) {
  const h = await makeApp({ token: 'tok', routes: closeRoutes(log, opts) })
  h.app.push(new CloseScreen(h.app, deck))
  await flush()
  return h
}

describe('close: no send without hold plus 2 s undo (critical test 1)', () => {
  it('S7 shows the real To / Subject / first line / file', async () => {
    const { bridge } = await openClose([])
    const body = bridge.text('body')
    expect(body).toContain('To: omar@acme.example')
    expect(body).toContain('Subject: The deck, as promised')
    expect(body).toContain('"Hi Omar, great talking today."')
    expect(body).toContain('File: Acme_deck_v3')
  })

  it('a hold under 600 ms does not send; tap never sends', async () => {
    const log: string[] = []
    const { bridge, env } = await openClose(log)
    bridge.tap()
    await env.advance(1000)
    bridge.holdStart()
    await env.advance(500)
    bridge.holdEnd()
    await env.advance(5000)
    expect(log.filter(l => l.startsWith('send'))).toEqual([])
  })

  it('a long press right after a tap (system menu gesture) does not send', async () => {
    const log: string[] = []
    const { bridge, env } = await openClose(log)
    bridge.tap()
    await env.advance(200)
    bridge.holdStart()
    await env.advance(900)
    bridge.holdEnd()
    await env.advance(5000)
    expect(log.filter(l => l.startsWith('send'))).toEqual([])
  })

  it('a menu or FOREGROUND event during the press does not send', async () => {
    const log: string[] = []
    const { bridge, env } = await openClose(log)
    await env.advance(1000)
    bridge.holdStart()
    await env.advance(300)
    bridge.emit({ sysEvent: { eventType: 4 } })
    await env.advance(500)
    bridge.holdEnd()
    await env.advance(5000)
    expect(log.filter(l => l.startsWith('send'))).toEqual([])
  })

  it('hold >= 600 ms then 2 s countdown sends exactly once, not before 2 s', async () => {
    const log: string[] = []
    const { bridge, env } = await openClose(log)
    await env.advance(1000)
    bridge.holdStart()
    await env.advance(700)
    bridge.holdEnd()
    await flush()
    expect(bridge.text('body')).toContain('Sending in 2')
    await env.advance(1000)
    expect(bridge.text('body')).toContain('Sending in 1')
    expect(log.filter(l => l.startsWith('send'))).toEqual([])
    await env.advance(1000)
    expect(log.filter(l => l.startsWith('send'))).toEqual(['send:d1'])
    expect(bridge.text('body')).toContain('2 of 2 kept with Omar')
    await env.advance(5000)
    expect(log.filter(l => l.startsWith('send'))).toHaveLength(1)
  })

  it('a tap during undo calls cancel and never send', async () => {
    const log: string[] = []
    const { bridge, env } = await openClose(log)
    await env.advance(1000)
    bridge.holdStart()
    await env.advance(700)
    bridge.holdEnd()
    await env.advance(1000)
    bridge.tap()
    await env.advance(5000)
    expect(log).toContain('cancel:d1')
    expect(log.filter(l => l.startsWith('send'))).toEqual([])
  })

  it('leaving S8 through the menu counts as undo; coming back never resumes the countdown', async () => {
    const log: string[] = []
    const { app, bridge, env } = await openClose(log)
    await env.advance(1000)
    bridge.holdStart()
    await env.advance(700)
    bridge.holdEnd()
    await flush()
    app.showStatus('x')
    await flush()
    expect(log).toContain('cancel:d1')
    app.back()
    await env.advance(5000)
    expect(bridge.text('body')).toContain('Nothing was sent')
    expect(log.filter(l => l.startsWith('send'))).toEqual([])
  })

  it('a failed file swap drops the old draft so a hold cannot send an unseen email', async () => {
    const log: string[] = []
    let fail = false
    const { bridge, env } = await openClose(log, { failPrepare: () => fail })
    fail = true
    bridge.down()
    await flush()
    expect(bridge.text('body')).toContain('Server slow')
    await env.advance(1000)
    bridge.holdStart()
    await env.advance(800)
    bridge.holdEnd()
    await env.advance(5000)
    expect(log.filter(l => l.startsWith('send'))).toEqual([])
  })

  it('swipe cycles candidate files', async () => {
    const log: string[] = []
    const { bridge } = await openClose(log)
    bridge.down()
    await flush()
    expect(bridge.text('body')).toContain('File: Acme_pricing_2026')
    expect(log).toContain('prepare:f2')
  })
})
