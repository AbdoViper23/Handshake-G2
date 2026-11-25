import { CURSOR, INDENT } from '../src/ui/layout.ts'
import { describe, expect, it } from 'vitest'
import type { ReviewItem } from '@handshake/shared'
import { ReviewScreen } from '../src/screens/review.ts'
import { flush, makeApp } from './harness.ts'

const items: ReviewItem[] = [
  {
    kind: 'meeting',
    id: 'm1',
    title: 'Follow-up with Omar',
    startAt: '2026-12-01T16:00:00+04:00',
    durationMin: 30,
    startLabel: 'Tue 4:00 PM',
    calendarEventId: 'ev1',
    sendInvite: true,
    confidence: 0.9,
    quote: null,
    keep: true,
    uncertain: false,
  },
  {
    kind: 'promise',
    id: 'p1',
    direction: 'user_owes',
    action: 'send',
    object: 'deck',
    dueAt: null,
    dueLabel: 'Thu',
    confidence: 0.9,
    quote: 'x',
    keep: true,
    uncertain: false,
  },
  {
    kind: 'promise',
    id: 'p2',
    direction: 'counterpart_owes',
    action: 'introduce',
    object: 'intro to Sara',
    dueAt: null,
    dueLabel: null,
    confidence: 0.6,
    quote: 'y',
    keep: false,
    uncertain: true,
  },
]
const omar = { id: 'p-omar', displayName: 'Omar Said', email: 'omar@acme.example', company: 'Acme' }

describe('S5 REVIEW', () => {
  it('renders items, toggles, flips owner and saves with a hold >= 600 ms', async () => {
    let committed: unknown = null
    const h = await makeApp({
      token: 'tok',
      routes: {
        'POST /v1/sessions/:id/commit': body => {
          committed = body
          return {
            json: {
              saved: 3,
              invitesSent: 1,
              remindersSet: 1,
              draftsCreated: 0,
              failed: 0,
              toast: 'Saved 3. Reminder set for Thu.',
            },
          }
        },
      },
    })
    h.app.push(new ReviewScreen(h.app, 's1', omar, items))
    await flush()
    expect(h.bridge.text('hdr')).toBe('DEMO | REVIEW | Omar (Acme)')
    expect(h.bridge.box('body').split('\n')).toEqual([
      `${CURSOR}■ Meeting Tue 4:00 PM + invite`,
      `${INDENT}■ You owe: deck by Thu`,
      `${INDENT}□ Omar owes: intro to Sara (unsure)`,
    ])
    expect(h.bridge.text('body')).toContain('Save 2 of 3?')
    expect(h.bridge.menuIds()).toContain(6)
    h.bridge.down()
    h.bridge.down()
    h.bridge.tap()
    h.bridge.menu(6)
    await flush()
    expect(h.bridge.text('body')).toContain(`${CURSOR}■ You owe: intro to Sara (unsure)`)
    // short hold: nothing saved
    await h.env.advance(1000)
    h.bridge.holdStart()
    await h.env.advance(300)
    h.bridge.holdEnd()
    await flush()
    expect(committed).toBeNull()
    h.bridge.holdStart()
    await h.env.advance(700)
    h.bridge.holdEnd()
    await flush()
    expect(committed).toEqual({
      decisions: [
        { id: 'm1', keep: true },
        { id: 'p1', keep: true, direction: 'user_owes' },
        { id: 'p2', keep: true, direction: 'user_owes' },
      ],
    })
    expect(h.bridge.text('body')).toContain('Saved 3. Reminder set for Thu.')
    expect(h.bridge.text('body')).toContain('Invite sent to Omar')
    await h.env.advance(2500)
    expect(h.bridge.text('hdr')).toContain('HANDSHAKE')
  })
})

describe('P2 review regressions', () => {
  it('root double tap on PAIR also calls shutDownPageContainer(1)', async () => {
    const h = await makeApp({ routes: { 'POST /v1/pair/start': () => ({ status: 503, json: {} }) } })
    h.bridge.double()
    await flush()
    expect(h.bridge.calls.filter(c => c.op === 'shutdown')).toEqual([{ op: 'shutdown', arg: 1 }])
  })

  it('a late note result never replaces the screen the user moved to', async () => {
    const h = await makeApp({
      token: 'tok',
      routes: { 'POST /v1/notes': () => ({ json: { sessionId: 's', counterpart: null, items: [] } }) },
    })
    const { NoteScreen } = await import('../src/screens/note.ts')
    const note = new NoteScreen(h.app, { viaMenu: true })
    h.app.push(note)
    await flush()
    h.bridge.audio(new Uint8Array(32000))
    h.bridge.double() // cancel while recording: back to Home
    await flush()
    expect(h.app.depth).toBe(1)
    h.app.replace(note, h.app.top()!) // stale replace is ignored
    expect(h.app.depth).toBe(1)
  })

  it('two quick taps on Start listening start one session', async () => {
    let starts = 0
    const h = await makeApp({
      token: 'tok',
      routes: {
        'POST /v1/sessions': () => (
          starts++,
          { json: { sessionId: '00000000-0000-0000-0000-00000000000a', counterpart: null } }
        ),
      },
    })
    void h.app.startSession()
    void h.app.startSession()
    await flush()
    expect(starts).toBe(1)
    h.app.live?.stop()
  })
})
