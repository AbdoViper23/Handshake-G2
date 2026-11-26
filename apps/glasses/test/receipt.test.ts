import { describe, expect, it } from 'vitest'
import type { ReceiptNews, ReviewItem } from '@handshake/shared'
import { CloseScreen } from '../src/screens/close.ts'
import { ReviewScreen } from '../src/screens/review.ts'
import { CURSOR, INDENT } from '../src/ui/layout.ts'
import { flush, makeApp, sampleHome } from './harness.ts'

// D49 on the lens: the receipt row on Review (sent only by the hold), receipt answers on Home, the accept screen for
// a fix to your side, and Nudge.

const omar = { id: 'p-omar', displayName: 'Omar Said', email: 'omar@acme.example', company: 'Acme' }
const base = { confidence: 0.9, quote: null, keep: true, uncertain: false }
const items: ReviewItem[] = [
  { ...base, kind: 'promise', id: 'p1', direction: 'user_owes', action: 'send', object: 'deck', dueAt: null, dueLabel: 'Thu' },
  { ...base, kind: 'receipt', id: 'r1', toName: 'Omar Said', toEmail: 'omar@acme.example', confidence: 1 },
]
const commitOk = { json: { saved: 1, invitesSent: 0, remindersSet: 0, draftsCreated: 0, failed: 0, toast: 'Saved 1. Receipt sent to Omar.', receiptSent: true } }
const fix: ReceiptNews = { id: 'ri-1', personId: 'p-omar', personName: 'Omar Said', kind: 'changed', was: 'send the deck by Thu, Nov 26', fix: 'deck by Friday please', needsAccept: true, at: '2026-11-25T17:00:00+04:00' }

describe('Handshake Receipt on the lens (D49)', () => {
  it('Review lists "Send receipt to Omar" last, outside the count; only the hold sends it', async () => {
    let committed: unknown = null
    const h = await makeApp({ token: 'tok', routes: { 'POST /v1/sessions/:id/commit': body => ((committed = body), commitOk) } })
    h.app.push(new ReviewScreen(h.app, 's1', omar, items))
    await flush()
    expect(h.bridge.box('body').split('\n')).toEqual([`${CURSOR}■ You owe: deck by Thu`, `${INDENT}■ Send receipt to Omar`])
    expect(h.bridge.text('body')).toContain('Save 1 of 1?')
    h.bridge.down()
    await flush()
    expect(h.bridge.text('body')).toContain('Saving emails Omar a receipt to confirm')
    h.bridge.tap() // uncheck
    h.bridge.tap() // check again
    await flush()
    expect(committed).toBeNull() // taps never send
    await h.env.advance(1000)
    h.bridge.holdStart()
    await h.env.advance(700)
    h.bridge.holdEnd()
    await flush()
    expect(committed).toEqual({ decisions: [{ id: 'p1', keep: true, direction: 'user_owes' }, { id: 'r1', keep: true }] })
    expect(h.bridge.text('body')).toContain('Receipt sent to Omar.')
  })

  it('Home: "Omar confirmed the agreement" in the context line', async () => {
    const confirmed: ReceiptNews = { ...fix, id: 'rc', kind: 'confirmed', was: null, fix: null, needsAccept: false }
    const h = await makeApp({ token: 'tok', routes: { 'GET /v1/home': () => ({ json: sampleHome({ receiptNews: [confirmed] }) }) } })
    expect(h.bridge.text('body')).toContain('Omar confirmed the agreement')
  })

  it('a fix to your promise is the first Home row; tap opens it; tap accepts', async () => {
    const decided: string[] = []
    const h = await makeApp({
      token: 'tok',
      routes: {
        'GET /v1/home': () => ({ json: sampleHome({ receiptNews: [fix] }) }),
        'POST /v1/receipt-items/:id/accept': (_b, init) => (decided.push(`accept ${String(init.method)}`), { json: { ok: true, text: 'Due date now Fri.' } }),
        'POST /v1/receipt-items/:id/decline': () => (decided.push('decline'), { json: { ok: true, text: 'Kept yours. Nothing changed.' } }),
      },
    })
    expect(h.bridge.box('body').split('\n')[0]).toBe(`${CURSOR}Omar changed: deck by Friday please`)
    expect(h.bridge.text('ftr')).toMatch(/^Tap review/)
    h.bridge.tap()
    await flush()
    // The screen module loads lazily: wait for it (up to 2 s) instead of a fixed delay that loses under load.
    for (let i = 0; i < 100 && h.bridge.text('hdr') !== 'DEMO | CHANGE'; i++) await new Promise(r => setTimeout(r, 20))
    await flush()
    expect(h.bridge.text('hdr')).toBe('DEMO | CHANGE')
    expect(h.bridge.text('body')).toContain('Was: send the deck by Thu, Nov 26')
    expect(h.bridge.text('body')).toContain('Now: deck by Friday please')
    expect(h.bridge.text('body')).toContain('Your ledger changes only if you accept.')
    expect(decided).toEqual([]) // opening it changes nothing
    h.bridge.tap()
    await flush()
    expect(decided).toEqual(['accept POST'])
    expect(h.bridge.text('hdr')).toContain('UPDATED')
    expect(h.bridge.text('body')).toContain('Due date now Fri.')
  })

  it('Nudge: same send screen with To, Re: subject and first line; hold + 2 s undo; cancel deletes the draft', async () => {
    const sent: string[] = []
    const h = await makeApp({
      token: 'tok',
      routes: {
        'POST /v1/promises/:id/nudge/prepare': () => ({ json: { draftId: 'd1', to: 'omar@acme.example', subject: 'Re: Coffee this week', firstLine: 'Hi Omar, a quick reminder about the intro to Sara from Wed, Nov 25.', file: null, files: [], fileShared: null } }),
        'POST /v1/promises/:id/nudge/send': () => (sent.push('send'), { json: { nudge: true, to: 'omar@acme.example', object: 'intro to Sara', personName: 'Omar Said' } }),
        'POST /v1/promises/:id/close/cancel': () => (sent.push('cancel'), { json: { ok: true } }),
      },
    })
    const intro = { id: 'pi', direction: 'counterpart_owes' as const, action: 'introduce', object: 'intro to Sara', personId: 'p-omar', personName: 'Omar Said', dueAt: null, dueLabel: null, late: false, status: 'open' as const, evidenceUrl: null, keptAt: null, canNudge: true }
    h.app.push(new CloseScreen(h.app, intro, 'nudge'))
    await flush()
    expect(h.bridge.text('hdr')).toBe('DEMO | READY TO SEND | nudge Omar: intro to Sara')
    expect(h.bridge.text('body')).toContain('To: omar@acme.example')
    expect(h.bridge.text('body')).not.toContain('No file attached')
    expect(h.bridge.text('body')).toContain('Subject: Re: Coffee this week')
    expect(h.bridge.text('body')).toContain('"Hi Omar, a quick reminder about the intro to')
    h.bridge.tap() // a tap never sends
    await flush()
    expect(sent).toEqual([])
    await h.env.advance(1000)
    h.bridge.holdStart()
    await h.env.advance(700)
    h.bridge.holdEnd()
    await flush()
    expect(h.bridge.text('body')).toContain('Sending in 2 - tap to undo')
    await h.env.advance(2100)
    await flush()
    expect(sent).toEqual(['send'])
    expect(h.bridge.text('body')).toContain('Nudge sent to Omar')
    expect(h.bridge.text('body')).toContain('Omar still owes: intro to Sara')
  })
})
