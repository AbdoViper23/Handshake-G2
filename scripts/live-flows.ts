// Live flows A-E + zero-touch + receipt against the REAL local server, real Google Calendar/Gmail/Drive and the real
// LLM, with the docs/13 conversation scripted (server started with CONVERSATION_SOURCE=script, D52). It drives the real
// glasses app on a mock bridge, like the hero e2e test, and checks Calendar and Gmail through the localhost-only
// /v1/dev/inspect endpoint. Steps that need a person print "ACTION:" and wait by polling (no keyboard input).
// Usage: tsx scripts/live-flows.ts            (results: docs/live-flows.json)
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { App } from '../apps/glasses/src/app.ts'
import { MockBridge } from '../apps/glasses/src/bridge/mock.ts'
import type { Env } from '../apps/glasses/src/env.ts'
import { DEMO_SCRIPT } from '../apps/server/src/demo/constants.ts'

if (existsSync('.env')) process.loadEnvFile('.env')
const BASE = `http://127.0.0.1:${process.env.PORT ?? 8787}`
const TOKEN_FILE = '.live-device.json' // gitignored: the device token of the linked test account
const FRAME = 3200
const FRAMES_PER_LINE = 96_000 / FRAME // FakeStt: one scripted line per 3 s of audio
const env: Env = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: h => clearTimeout(h as ReturnType<typeof setTimeout>),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: h => clearInterval(h as ReturnType<typeof setInterval>),
  onVisible: () => () => {},
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const log = (s: string) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${s}`)
const results: Record<string, unknown> = { startedAt: new Date().toISOString(), base: BASE, checks: [] as unknown[] }
const checks = results.checks as { name: string; ok: boolean; detail?: string }[]
function check(name: string, ok: boolean, detail?: string): void {
  checks.push({ name, ok, ...(detail ? { detail } : {}) })
  log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`)
}

const bridge = new MockBridge()
if (existsSync(TOKEN_FILE)) {
  const saved = JSON.parse(readFileSync(TOKEN_FILE, 'utf8')) as { token: string }
  bridge.storage.set('hs.deviceToken', saved.token)
  bridge.storage.set('hs.onboarded', '1')
}
const app = new App({ bridge, env, apiBase: BASE, wsUrl: `${BASE.replace('http', 'ws')}/v1/live`, log: () => {} })
const body = () => bridge.text('body')
const hdr = () => bridge.text('hdr')
async function until(fn: () => boolean, what: string, ms = 20_000): Promise<number> {
  const t0 = Date.now()
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error(`timed out (${ms} ms) waiting for: ${what}\nhdr: ${hdr()}\nbody: ${body()}`)
    await sleep(50)
  }
  return Date.now() - t0
}
let lineNo = 0
/**
 * Sends audio until the server has transcribed the next scripted line (its final text is on the lens), so frames lost
 * while the socket connects cannot cut a line short. Returns when that happened: the end of the utterance.
 */
async function speakLine(): Promise<number> {
  const words = DEMO_SCRIPT[lineNo++]!.text.split(' ')
  const tail = words.slice(-3).join(' ')
  const t0 = Date.now()
  for (let i = 0; Date.now() - t0 < 30_000; i++) {
    bridge.audio(new Uint8Array(FRAME))
    await sleep(20)
    // The live controller keeps the latest transcript even while a card covers the live screen.
    if (i >= FRAMES_PER_LINE - 1 && (app.live?.tail ?? '').includes(tail)) return Date.now()
  }
  throw new Error(`line ${lineNo} was never transcribed: ${tail}`)
}
async function inspect(): Promise<{ events: { summary: string; start: string; attendees: string[] }[]; sent: { subject: string; threadId: string | null; to: string[]; snippet: string; date: string }[] }> {
  const r = await fetch(`${BASE}/v1/dev/inspect`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  if (!r.ok) throw new Error(`inspect: HTTP ${r.status} ${await r.text()}`)
  return r.json() as never
}
const ourEvents = async () => (await inspect()).events.filter(e => / \/ .* - follow-up$|follow-up/i.test(e.summary) && !/Acme follow-up/i.test(e.summary))

// ---------- pairing ----------
await app.start()
await sleep(1500)
if (body().includes('Enter code') || hdr().includes('LINK')) {
  const code = /\b\d{3}\s?\d{3}\b/.exec(body())?.[0]
  log(`ACTION: open http://localhost:8787/link, sign in with the demo Google account, and enter the code ${code}`)
  // Linked only when the glasses got a device token (the pair screen's header also says HANDSHAKE).
  await until(() => Boolean(bridge.storage.get('hs.deviceToken')), 'pairing claimed at /link', 15 * 60_000)
  writeFileSync(TOKEN_FILE, JSON.stringify({ token: bridge.storage.get('hs.deviceToken') }))
  await sleep(3000)
  if (hdr().includes('WELCOME')) bridge.double()
}
// ---------- hygiene: no session left open by an earlier run (its live bookings are deleted) ----------
// A fresh ledger too, so the flows start from the docs/13 state (allowlisted test account only).
await fetch(`${BASE}/v1/dev/cleanup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"ledger":true}' })
let seedTz = 'UTC'
// ---------- seed:google (D51) and the Drive file the close flow needs ----------
for (let i = 0; ; i++) {
  const r = await fetch(`${BASE}/v1/dev/seed-google`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  const seed = (await r.json()) as { tz?: string; events?: { action: string; summary: string }[]; drive?: { name: string; found: boolean; shared: boolean | null }[]; error?: { message: string } }
  if (!r.ok) throw new Error(`seed:google: ${seed.error?.message ?? r.status}`)
  seedTz = seed.tz ?? seedTz
  if (i === 0) log(`seeded in ${seed.tz}: ${seed.events!.map(e => `${e.action} ${e.summary}`).join('; ')}`)
  const deck = seed.drive!.find(f => f.name === 'Acme_deck_v3')
  if (deck?.found && deck.shared) break
  if (i === 0) log('ACTION: in the demo account\'s Google Drive, create a Slides file named Acme_deck_v3 and share it: General access > Anyone with the link > Viewer')
  if (i > 90) throw new Error('Acme_deck_v3 not found or not shared after 15 minutes')
  await sleep(10_000)
}
app.goHome()
await sleep(3000)
await until(() => hdr().includes('HANDSHAKE'), 'home', 30_000)
check('home on the linked account shows DEMO (scripted conversation, hard rule 8)', hdr().startsWith('DEMO |'), hdr())
check('home: the seeded meeting with Omar is now', /Now with Omar/.test(body()), body().split('\n')[0])

// ---------- flow A: conflict mid-conversation ----------
const lat: Record<string, number> = {}
bridge.tap() // Start listening
await until(() => hdr().includes('REC'), 'live screen')
await sleep(2500) // the live socket connects and says hello before the first words
let end = await speakLine() // Omar: "Can we follow up next week, Tuesday at three?"
await until(() => hdr().includes('CONFLICT'), 'conflict card', 30_000)
lat.conflictCardMs = Date.now() - end
check('flow A: conflict card for Tue 3:00 PM with Sara', /clashes with Sara/.test(body()), body().split('\n')[0])
check('flow A: cursor on the first free slot', /▶ Book Omar at 4:00 PM/.test(body()))
await speakLine() // Karim: "Tuesday at three works for me." (busy time: never automatic)
await sleep(8000)
check('3:00 agreed out loud is not booked automatically (book anyway needs a tap)', hdr().includes('CONFLICT'))

// ---------- zero-touch ----------
await speakLine() // Karim: "Actually four is better, let's do four." (one-sided)
await sleep(8000)
check('one-sided "let\'s do four" waits', hdr().includes('CONFLICT') && (await ourEvents()).length === 0)
end = await speakLine() // Omar: "Four works for me."
try {
  await until(() => body().includes('Heard: 4:00 PM agreed'), 'zero-touch toast', 30_000)
  lat.zeroTouchMs = Date.now() - end
  const ev = await ourEvents()
  const hourThere = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: seedTz }).format(new Date(ev[0]?.start ?? 0)))
  check('zero-touch booked Tue 4:00 PM in the real calendar, no gesture', ev.length === 1 && hourThere === 16, JSON.stringify(ev))
  check('zero-touch: no invite yet (attendee still needsAction)', ev.every(e => e.attendees.every(a => a.endsWith('needsAction'))), JSON.stringify(ev[0]?.attendees))
  bridge.tap() // undo
  await until(() => hdr().includes('CONFLICT'), 'card back after undo', 20_000)
  await sleep(2000)
  check('undo removed the real event', (await ourEvents()).length === 0)
} catch (e) {
  check('zero-touch booked on the mutual agreement', false, (e as Error).message.split('\n')[0])
}
// Book by tap (the card is back, or still there if zero-touch did not fire).
if (hdr().includes('CONFLICT')) {
  bridge.tap()
  await until(() => body().includes('Booked Tue 4:00 PM'), 'booked toast', 30_000)
}
check('tap path: exactly one real event at Tue 4:00 PM', (await ourEvents()).length === 1, JSON.stringify(await ourEvents()))

// ---------- flow B: promises, review, hold (invites + receipt) ----------
await until(() => hdr().includes('REC') && !hdr().includes('BOOKED'), 'back to live', 15_000)
await speakLine() // "I'll send you the deck by Thursday."
await speakLine() // "Great, and I'll introduce you to Sara from our ops team."
await sleep(6000)
// Stop only from the live screen: a card on top would take the tap (a stray card is a failed check).
if (!/^DEMO \| REC/.test(hdr()) || /CONFLICT|FREE/.test(hdr())) {
  check('no unexpected card after the promises', false, hdr())
  bridge.double()
  await sleep(1500)
}
bridge.tap() // stop and review
await until(() => hdr().includes('REVIEW'), 'review', 90_000)
const rows = bridge.box('body').split('\n')
results.reviewRows = rows
const reviewOk = rows.length === 4 && rows.some(r => /Meeting Tue 4:00 PM/.test(r)) && rows.some(r => /You owe: deck/.test(r)) && rows.some(r => /Omar owes: intro to Sara/.test(r)) && rows.some(r => /Send receipt to Omar/.test(r))
check('review: exactly the meeting, "You owe: deck", "Omar owes: intro to Sara" and the receipt row', reviewOk, rows.join(' / '))
if (!reviewOk) {
  // Never save (or email a receipt) from a wrong review: leave it for later and stop.
  bridge.double()
  writeFileSync('docs/live-flows.json', `${JSON.stringify({ ...results, stoppedAt: 'review' }, null, 2)}\n`)
  log('stopped before saving: the review is not what was said')
  process.exit(1)
}
await sleep(800)
bridge.holdStart()
await sleep(800)
bridge.holdEnd()
await until(() => hdr().includes('SAVED') || hdr().includes('NOT'), 'saved toast', 90_000)
check('save: toast', hdr().includes('SAVED'), body().replace(/\n/g, ' '))
check('save: the receipt went out', /Receipt sent to Omar/.test(body()))
await sleep(5000)
const afterSave = await inspect()
const receiptMail = afterSave.sent.find(m => /\/r\//.test(m.snippet) || /What we agreed|Coffee this week/.test(m.subject))
results.sentAfterSave = afterSave.sent.slice(0, 5)
check('receipt email in Gmail Sent (subject shows whether it went as a thread reply)', Boolean(receiptMail), receiptMail ? `${receiptMail.subject} thread ${receiptMail.threadId}` : 'not found')
check('invite: Omar is still invited on the real event', (await ourEvents()).some(e => e.attendees.some(a => a.startsWith(process.env.DEMO_OMAR_EMAIL ?? '?'))), JSON.stringify((await ourEvents())[0]?.attendees))

// ---------- receipt confirmed by Omar ----------
log('ACTION: in the Omar account, open the email "Re: Coffee this week" (or "What we agreed today"), open the link and tap Confirm all')
await until(() => {
  void app.top()
  return body().includes('Omar confirmed the agreement')
}, 'Omar confirmed the agreement on Home', 1).catch(() => 0)
for (let i = 0; i < 90 && !body().includes('Omar confirmed the agreement'); i++) {
  app.goHome()
  await sleep(10_000)
}
check('receipt: Home shows "Omar confirmed the agreement"', body().includes('Omar confirmed the agreement'), body().replace(/\n/g, ' / '))

// ---------- flow D: close with the real Drive file, as a thread reply ----------
app.goHome()
await until(() => /You owe: deck/.test(body()), 'deck on home', 30_000)
const lines = bridge.box('body').split('\n')
const deckIdx = lines.findIndex(l => /You owe: deck/.test(l))
for (let i = 0; i < deckIdx; i++) bridge.down()
bridge.tap()
await until(() => /File: /.test(body()) || hdr().includes('NOT SENT'), 'close screen', 60_000)
results.closeScreen = body().split('\n')
check('close: real To, Subject, first line and the Drive file', /To: /.test(body()) && /File: Acme_deck_v3/.test(body()), body().replace(/\n/g, ' / '))
await sleep(800)
bridge.holdStart()
await sleep(800)
bridge.holdEnd()
await until(() => hdr().includes('SENT') && !hdr().includes('SENDING'), 'sent', 30_000)
await sleep(4000)
const afterClose = await inspect()
const deckMail = afterClose.sent.find(m => /docs\.google\.com/.test(m.snippet))
check('close: one email with the Drive link in Gmail Sent, same thread as the receipt', Boolean(deckMail) && (!receiptMail || deckMail!.threadId === receiptMail.threadId), deckMail ? `${deckMail.subject} thread ${deckMail.threadId}` : 'not found')

// ---------- flow E: Omar keeps his promise ----------
log('ACTION: from the Omar account, email the demo account with the subject "Intro: Karim <> Sara" introducing Sara')
let kept = false
for (let i = 0; i < 60 && !kept; i++) {
  const token = bridge.storage.get('hs.deviceToken')
  await fetch(`${BASE}/v1/verify/run`, { method: 'POST', headers: { authorization: `Bearer ${token}` } }).catch(() => null)
  app.goHome()
  await sleep(10_000)
  kept = hdr().includes('KEPT') || /Kept: intro to Sara/.test(body())
}
check('flow E: the verifier closed Omar\'s intro with the source', kept, body().replace(/\n/g, ' / '))

results.latencyMs = lat
results.finishedAt = new Date().toISOString()
writeFileSync('docs/live-flows.json', `${JSON.stringify(results, null, 2)}\n`)
log(`done: ${checks.filter(c => c.ok).length}/${checks.length} checks passed; latency ${JSON.stringify(lat)} -> docs/live-flows.json`)
app.live?.stop()
process.exit(0)
