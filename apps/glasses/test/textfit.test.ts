import { describe, expect, it } from 'vitest'
import type { ConflictCard, PromiseView, ReviewItem } from '@handshake/shared'
import type { App } from '../src/app.ts'
import type { Screen } from '../src/screens/base.ts'
import { CardScreen } from '../src/screens/card.ts'
import { CloseScreen, ReceiptScreen } from '../src/screens/close.ts'
import { LiveScreen } from '../src/screens/live.ts'
import { NoteScreen } from '../src/screens/note.ts'
import { PairScreen } from '../src/screens/pair.ts'
import { ReviewScreen } from '../src/screens/review.ts'
import { StatusScreen, ToastScreen } from '../src/screens/status.ts'
import { HomeScreen } from '../src/screens/home.ts'
import { fits, textWidth, INNER_W } from '../src/ui/fit.ts'
import { BODY, BODY_MAX_LINES, FTR, HDR, renderTexts } from '../src/ui/layout.ts'
import { makeApp, sampleHome } from './harness.ts'

// QG5: every lens string fits its container (font-measurement), for every screen and state, demo header included.

const omar = { id: 'p', displayName: 'Omar Said', email: 'omar@acme.example', company: 'Acme' }
const longPerson = { id: 'q', displayName: 'Maximilian Alexander-Fitzgerald', email: 'maximilian.alexander@some-very-long-company-name.example', company: 'Some Very Long Company Name Holdings' }
const deck: PromiseView = { id: 'x', direction: 'user_owes', action: 'send', object: 'deck', personId: 'p', personName: 'Omar Said', dueAt: null, dueLabel: '1d late', late: true, status: 'open', evidenceUrl: null, keptAt: null }
const longPromise: PromiseView = { ...deck, object: 'the complete updated financial model with all appendices', personName: longPerson.displayName }
const conflict: ConflictCard = {
  type: 'conflict', cardId: 'c', slotStart: '2026-12-01T15:00:00+04:00', slotLabel: 'Tue 3:00 PM', busyLine: 'Busy: Sara - Acme sync 2:30-3:30',
  options: [
    { id: '1', kind: 'book_free', label: 'Free: 4:00 PM', startAt: null },
    { id: '2', kind: 'book_free', label: 'Free: 5:00 PM', startAt: null },
    { id: '3', kind: 'book_anyway', label: 'Book 3:00 anyway + note to Sara', startAt: null },
    { id: '4', kind: 'keep', label: 'Keep Sara, skip', startAt: null },
  ],
  defaultIndex: 0, timeoutMs: 20000,
}
const review: ReviewItem[] = [
  { kind: 'meeting', id: 'm', title: 't', startAt: '', durationMin: 30, startLabel: 'Tue 4:00 PM', calendarEventId: 'e', sendInvite: true, confidence: 0.9, quote: null, keep: true, uncertain: false },
  { kind: 'reschedule_draft', id: 'r', toName: 'Sara Ali', toEmail: 'sara@acme.example', eventTitle: 'Acme sync with Sara', confidence: 0.9, quote: null, keep: true, uncertain: false },
  { kind: 'promise', id: 'a', direction: 'user_owes', action: 'send', object: 'deck', dueAt: null, dueLabel: 'Thu', confidence: 0.9, quote: null, keep: true, uncertain: false },
  { kind: 'promise', id: 'b', direction: 'counterpart_owes', action: 'introduce', object: 'intro to Sara', dueAt: null, dueLabel: null, confidence: 0.6, quote: null, keep: false, uncertain: true },
  { kind: 'promise', id: 'c', direction: 'user_owes', action: 'share', object: 'the pricing numbers for the enterprise tier', dueAt: null, dueLabel: 'Dec 15', confidence: 0.6, quote: null, keep: false, uncertain: true },
]

function assertFits(app: App, s: Screen, label: string): string[] {
  const t = renderTexts(s.view(), true)
  expect(fits(t.hdr, HDR.w, HDR.h), `${label} header: ${t.hdr}`).toBe(true)
  expect(fits(t.body, BODY.w, BODY.h), `${label} body`).toBe(true)
  expect(fits(t.ftr, FTR.w, FTR.h), `${label} footer: ${t.ftr}`).toBe(true)
  expect(t.body.split('\n').length).toBeLessThanOrEqual(BODY_MAX_LINES)
  void app
  return [t.hdr, ...t.body.split('\n'), t.ftr]
}

describe('text fit on every screen (QG5)', () => {
  it('docs/03 example copy renders without truncation', async () => {
    const { app } = await makeApp({ token: 'tok' })
    const lines: string[] = []
    app.lastHome = sampleHome({ loops: [deck, { ...deck, id: 'y', direction: 'counterpart_owes', object: 'intro to Sara', dueLabel: null }] })
    lines.push(...assertFits(app, new HomeScreen(app), 'home A'))
    app.lastHome = sampleHome({ nextMeeting: null, loops: [deck] })
    lines.push(...assertFits(app, new HomeScreen(app), 'home B'))
    lines.push(...assertFits(app, new CardScreen(app, conflict), 'conflict'))
    lines.push(...assertFits(app, new ReviewScreen(app, 's', omar, review), 'review'))
    lines.push(...assertFits(app, new ReceiptScreen(app, { to: 'omar@acme.example', object: 'deck', personName: 'Omar Said', kept: 7, total: 8 }), 'receipt'))
    lines.push(...assertFits(app, new StatusScreen(app, 'Google link expired. Relink at handshake-api.up.railway.app/link'), 'status'))
    lines.push(...assertFits(app, new ToastScreen(app, ['DONE'], ['Booked Tue 4:00 PM with Omar', 'Invite goes out on review'], () => {}), 'toast'))
    // Only the deliberately long review line may be cut; everything from docs/03 must be whole.
    const cut = lines.filter(l => l.endsWith('...') && !l.includes('pricing numbers'))
    expect(cut).toEqual([])
  })

  it('worst-case data is truncated, never wrapped or overflowing', async () => {
    const { app } = await makeApp({ token: 'tok' })
    app.lastHome = sampleHome({ nowLabel: '12:59 PM', nextMeeting: { ...sampleHome().nextMeeting!, person: longPerson }, loops: [longPromise, longPromise, longPromise], recentlyKept: [longPromise], counts: { openLoopsToday: 99, dueToday: 99, owedToYou: 99, keptThisWeek: 99, totalThisWeek: 99 } })
    assertFits(app, new HomeScreen(app), 'home worst')
    assertFits(app, new ReviewScreen(app, 's', longPerson, review), 'review worst')
    assertFits(app, new CardScreen(app, { ...conflict, busyLine: 'Busy: Maximilian - Quarterly strategy offsite with the whole leadership team 10:30-12:30' }), 'conflict worst')
    const close = new CloseScreen(app, longPromise)
    assertFits(app, close, 'close preparing')
    assertFits(app, new PairScreen(app), 'pair')
    assertFits(app, new NoteScreen(app, { viaMenu: true }), 'note')
    assertFits(app, new LiveScreen(app), 'live without session')
    assertFits(app, new ReceiptScreen(app, { to: longPerson.email, object: longPromise.object, personName: longPerson.displayName, kept: 120, total: 125 }), 'receipt worst')
  })

  it('the widest menu-free header still leaves the DEMO prefix', () => {
    expect(textWidth('DEMO | REVIEW | Omar (Acme) | 3 items')).toBeLessThanOrEqual(INNER_W)
  })
})
