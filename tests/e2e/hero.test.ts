import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CURSOR, INDENT } from '../../apps/glasses/src/ui/layout.ts'
import { speak, startStack, until } from './harness.ts'

// The definition of "the product works": flows A-E of docs/02 through the real glasses app (MockBridge),
// the real server in demo mode, FakeStt (scripted docs/13 conversation) and FakeClaude.
describe('hero flow (docs/02 flows A-E)', () => {
  let s: Awaited<ReturnType<typeof startStack>>
  beforeAll(async () => {
    s = await startStack()
    await s.app.start()
  })
  afterAll(async () => s.close())

  it('S0 PAIR -> tap -> demo Home with DEMO header and the meeting happening now', async () => {
    await until(() => s.bridge.text('body').includes('Enter code'), 'pair code')
    s.bridge.tap()
    await until(() => s.bridge.text('hdr') === 'DEMO | WELCOME | 1 of 3', 'first-run cards')
    s.bridge.double() // skip onboarding
    await until(() => s.bridge.text('hdr').startsWith('DEMO | HANDSHAKE'), 'demo home')
    await until(() => s.bridge.text('body').includes('Omar (Acme)'), 'next meeting on home')
    expect(s.bridge.text('body')).toContain('▶ Start listening')
  })

  it('Listen: REC header with Omar, mic on, transcript from the scripted conversation', async () => {
    s.bridge.tap()
    await until(() => s.bridge.text('hdr').includes('REC'), 'live screen')
    expect(s.bridge.text('hdr')).toContain('Omar (Acme)')
    expect(s.bridge.micOn).toBe(true)
    await speak(s.bridge, 1)
    await until(() => s.bridge.text('hdr').includes('CONFLICT'), 'conflict card')
  })

  it('Flow A: conflict card with free alternatives, cursor on Free 4:00 PM (D14)', async () => {
    expect(s.bridge.text('hdr')).toMatch(/^DEMO \| CONFLICT \| REC \d\d:\d\d$/)
    expect(s.bridge.text('body').split('\n')).toEqual([
      'Tue 3:00 PM clashes with Sara',
      'Sara - Acme sync 2:30-3:30',
      `${CURSOR}Book Omar at 4:00 PM`,
      `${INDENT}Book Omar at 5:00 PM`,
      `${INDENT}Book 3:00 anyway, note to Sara`,
      `${INDENT}Keep Sara, don't book`,
    ])
    await speak(s.bridge, 1) // "Tuesday at three works for me." -> 3:00 is busy ("book anyway"): never automatic
    expect(s.bridge.text('hdr')).toContain('CONFLICT')
  })

  it('Zero-touch (D48): "let\'s do four" alone waits; Omar\'s "Four works for me." books 4:00 with no gesture', async () => {
    const world = s.ctx.demo.world(userId(s))
    const ours = () => world.events.filter(e => e.summary === 'Omar / Karim - follow-up')
    await speak(s.bridge, 1) // Karim: "Actually four is better, let's do four." -> one-sided
    expect(s.bridge.text('hdr')).toContain('CONFLICT')
    expect(ours()).toEqual([])
    await speak(s.bridge, 1) // Omar: "Four works for me." -> mutual
    await until(() => s.bridge.text('body').includes('Heard: 4:00 PM agreed'), 'zero-touch toast')
    expect(s.bridge.text('hdr')).toMatch(/^DEMO \| BOOKED \| REC \d\d:\d\d$/)
    expect(s.bridge.text('body')).toContain('Booked Tue 4:00 PM with Omar. Invite goes out when you save.')
    expect(s.bridge.text('ftr')).toBe('Tap to undo | 2x keep')
    expect(ours().map(e => e.start.toISOString())).toEqual([new Date('2026-12-01T16:00:00+04:00').toISOString()])
    expect(world.invitesSent).toEqual([]) // sendUpdates none, like the tap path
  })

  it('a tap on the toast undoes it: the event is gone and the card is back', async () => {
    const world = s.ctx.demo.world(userId(s))
    s.bridge.tap()
    await until(() => s.bridge.text('hdr').includes('CONFLICT'), 'card back after undo')
    expect(world.events.filter(e => e.summary === 'Omar / Karim - follow-up')).toEqual([])
    expect(world.invitesSent).toEqual([])
    expect(s.bridge.text('body')).toContain(`${CURSOR}Book Omar at 4:00 PM`)
  })

  it('tap books 4:00 PM without invites, toast, then back to the live screen', async () => {
    const world = s.ctx.demo.world(userId(s))
    s.bridge.tap()
    await until(() => s.bridge.text('body').includes('Booked Tue 4:00 PM with Omar'), 'booked toast')
    expect(s.bridge.text('body')).toContain('Invite goes out when you save')
    expect(
      world.events.some(
        e =>
          e.summary === 'Omar / Karim - follow-up' &&
          e.start.toISOString() === new Date('2026-12-01T16:00:00+04:00').toISOString(),
      ),
    ).toBe(true)
    expect(world.invitesSent).toEqual([])
    await until(() => s.bridge.text('body').includes('1 meeting caught'), 'back to live', 6000)
    expect(s.bridge.text('hdr')).toMatch(/REC \d\d:\d\d \| Omar \(Acme\)/)
  })

  it('Flow B: promises both ways, End -> Review with 3 items', async () => {
    await speak(s.bridge, 2) // deck by Thursday, intro to Sara
    await new Promise(r => setTimeout(r, 2500)) // commitment detector debounce (2 s)
    s.bridge.tap() // Tap stop and review
    await until(() => s.bridge.text('hdr').includes('REVIEW'), 'review screen', 15_000)
    expect(s.bridge.text('hdr')).toBe('DEMO | REVIEW | Omar (Acme)')
    expect(s.bridge.box('body').split('\n')).toEqual([
      `${CURSOR}■ Meeting Tue 4:00 PM + invite`,
      `${INDENT}■ You owe: deck by Thu`,
      `${INDENT}■ Omar owes: intro to Sara`,
      `${INDENT}■ Send receipt to Omar`, // D49: on by default, Omar's email is known
    ])
    expect(s.bridge.text('body')).toContain('Save 3 of 3?')
    expect(s.bridge.micOn).toBe(false)
  })

  it('hold >= 600 ms saves: invite sent only now, reminder set, promises in the ledger, then Home', async () => {
    const world = s.ctx.demo.world(userId(s))
    expect(world.invitesSent).toEqual([])
    await new Promise(r => setTimeout(r, 700)) // not a menu gesture (no tap right before)
    s.bridge.holdStart()
    await new Promise(r => setTimeout(r, 700))
    s.bridge.holdEnd()
    await until(() => s.bridge.text('body').includes('Saved 3. Reminder set for Thu.'), 'saved toast')
    expect(world.invitesSent.map(i => i.emails)).toEqual([['omar@acme.example']])
    expect(world.events.some(e => e.summary === 'Handshake: deck to Omar')).toBe(true)
    await until(() => s.bridge.text('hdr').includes('HANDSHAKE'), 'home after save', 5000)
    await until(() => s.bridge.text('body').includes('You owe: deck - due Thu'), 'deck loop on home')
    expect(s.bridge.text('body')).toContain('Omar owes: intro to Sara')
  })

  it('Handshake Receipt (D49): Omar got one reply in the thread; he opens the link and confirms; Home says so', async () => {
    const world = s.ctx.demo.world(userId(s))
    const receipts = world.mail.filter(m => m.box === 'sent' && (m.body ?? '').includes('/r/'))
    expect(receipts).toHaveLength(1)
    expect(receipts[0]).toMatchObject({ to: ['omar@acme.example'], subject: 'Re: Coffee this week', inReplyTo: '<msg-coffee-omar@demo.handshake.local>' })
    const path = new URL(world.lastLink('/r/')!).pathname
    const page = await s.server.inject({ method: 'GET', url: path })
    expect(page.statusCode).toBe(200)
    expect(page.body).toContain('What you and Karim agreed')
    expect(page.body).toContain('Omar will make the intro to Sara')
    const confirm = await s.server.inject({ method: 'POST', url: `${path}/confirm`, payload: '', headers: { 'content-type': 'application/x-www-form-urlencoded' } })
    expect(confirm.statusCode).toBe(303)
    s.app.goHome()
    await until(() => s.bridge.text('body').includes('Omar confirmed the agreement'), 'receipt confirmed on home')
  })

  it('Flow C: two days later, Home shows the meeting with Omar and the late deck (D37)', async () => {
    await s.app.api.demoAdvance(2)
    s.app.goHome()
    await until(() => s.bridge.text('body').includes('You owe: deck - 1d late'), 'late deck on home')
    const body = s.bridge.text('body').split('\n')
    expect(body[0]).toMatch(/^Omar \(Acme\) in \d+ min$/)
    expect(body[1]).toBe(`${CURSOR}You owe: deck - 1d late`)
    expect(body[2]).toBe(`${INDENT}Omar owes: intro to Sara`)
  })

  it('Flow D: tap opens the real email, hold + 2 s countdown sends exactly one email', async () => {
    const world = s.ctx.demo.world(userId(s))
    s.bridge.tap()
    await until(() => s.bridge.text('body').includes('File: Acme_deck_v3'), 'close screen')
    expect(s.bridge.text('hdr')).toBe('DEMO | READY TO SEND | deck to Omar')
    expect(s.bridge.text('body')).toContain('To: omar@acme.example')
    expect(s.bridge.text('body')).toContain('Subject: Re: Coffee this week')
    const sentBefore = world.sentMail().length
    await new Promise(r => setTimeout(r, 700))
    s.bridge.holdStart()
    await new Promise(r => setTimeout(r, 700))
    s.bridge.holdEnd()
    await until(() => s.bridge.text('body').includes('Sending in 2'), 'undo countdown')
    expect(world.sentMail().length).toBe(sentBefore) // nothing sent during the undo window
    await until(() => s.bridge.text('body').includes('2 of 2 kept with Omar'), 'receipt', 6000)
    expect(s.bridge.text('body')).toContain('To: omar@acme.example')
    // The deck email (the receipt from Review is in the same thread, D49, and is counted separately above).
    const sent = world.mail.filter(m => m.box === 'sent' && m.subject === 'Re: Coffee this week' && !(m.body ?? '').includes('/r/'))
    expect(sent).toHaveLength(1)
    expect(sent[0]?.snippet).toContain('https://docs.google.com/presentation/d/demo-acme-deck-v3/view')
  })

  it("Flow E: Omar's intro email arrives, the verifier closes his promise and Home shows it", async () => {
    s.bridge.tap() // receipt -> home
    await until(() => s.bridge.text('hdr').startsWith('DEMO | HANDSHAKE'), 'home')
    await s.app.api.demoInjectEmail({
      from: 'omar@acme.example',
      subject: 'Intro: Karim <> Sara',
      snippet: 'Karim, meet Sara, who runs ops at Acme. Sara, Karim is the founder I mentioned...',
    })
    expect(await s.app.api.verifyRun()).toMatchObject({ closed: 1 })
    s.app.goHome()
    // D47: first the one-time Kept toast with the evidence, then Home with the kept line and its source.
    await until(() => s.bridge.text('hdr').includes('KEPT'), 'kept toast')
    expect(s.bridge.text('body')).toContain('Omar kept: intro to Sara')
    expect(s.bridge.text('body')).toContain("Found in Omar's email,")
    s.bridge.tap()
    await until(() => s.bridge.text('body').includes("Kept: intro to Sara | Omar's email,"), 'kept line on home')
    expect(s.bridge.text('body')).not.toContain('Omar owes: intro to Sara')
  })
})

function userId(st: Awaited<ReturnType<typeof startStack>>): string {
  return (
    [...(st.ctx.live as unknown as { sessions: Map<string, { user: { id: string } }> }).sessions.values()][0]
      ?.user.id ?? ''
  )
}
