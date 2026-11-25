# 01 - Hackathon Brief

Everything the team and coding agents need to know about the competition. Scope decisions must be checked against this file.

## Event

- Name: Heads Up: Even Realities Hackathon by TVM Ventures & Daos Hub
- Platform: DoraHacks - https://dorahacks.io/hackathon/even-realities/detail
- Format: online build week, open worldwide
- Organizers:
  - Even Realities - makers of the G2 smart glasses and the Even Hub developer platform
  - TVM Ventures - Dubai venture fund (TON / Telegram / DeFi focus)
  - Daos Hub - Web3 community hub and venue in Dubai Internet City
- Judges: Even Realities, TVM Ventures, partner venture funds, sponsors, Daos Hub

## Timeline

| Event | Time |
|---|---|
| Registration opened | 2026-11-18 |
| Build week starts (online kickoff) | 2026-11-23 12:00 Dubai |
| **Submission deadline** | **2026-11-29 23:59 Dubai = 21:59 Cairo = 19:59 UTC** |
| Judging, finalists announced | 2026-11-30 to 2026-12-01 |
| Demo Day and awards | 2026-12-03 14:00-18:00 Dubai, Daos Hub (finalists can demo remotely) |

Internal target: submission complete by **2026-11-29 16:00 Cairo** (6 hours buffer).

## Prizes

- Pool: 10,000 USD in USDT plus up to 10 pairs of Even G2.
- Grand Prize: 2,000 USD + 2 pairs of G2.
- 1st place per track (4 tracks): 1,250 USD + 1-2 pairs of G2.
- 2nd place per track: 375 USD.
- Best Telegram integration: 1,000 USD (any track). We are not targeting it (Telegram is not a Track 04 app).
- Community Partner Award: up to 500 USD to a referring community.
- A project can win only one cash prize.
- Finalists: fast-track pitch to TVM Ventures and partner VCs, demo slot at Demo Day, merch.

Our targets, in order: Track 04 1st place, then Grand Prize.

## Tracks (only the apps listed in the chosen track qualify)

| Track | Apps |
|---|---|
| 01 Messaging & News | Telegram, Discord, Slack |
| 02 Crypto & DeFi | Gram Wallet, Polymarket, Hyperliquid, Trust Wallet |
| 03 Exchanges & Stocks | Binance, OKX, Bybit, Coinbase, Interactive Brokers |
| **04 AI Assistants & Work (ours)** | **Claude, ChatGPT, OpenRouter, Notion, Google Workspace (Gmail, Calendar, Drive)** |

Track 04 example prompts from the organizers: "Get a short brief before your next meeting", "Clear your inbox in 30 seconds or get an answer from your own notes", "Reply to an email, add a task or move a meeting by voice". The meeting brief is the organizers' own example, so it cannot be our differentiator. Our differentiators are the live conflict check, the two-way promise ledger, auto-verification and one-tap closing.

## Judging (this is the scoring rubric; plan every feature against it)

| Weight | Criterion | What it means for us |
|---|---|---|
| 30% | Usefulness on G2 | A real everyday moment (agreeing a meeting time face to face, walking into a meeting owing someone something), works at a glance and hands-free. |
| 25% | Read and write | Acting is fast: one tap, the ring, a short phrase, smart defaults, AI drafts instead of dictation. Every card must end in a one-gesture action. |
| 20% | Technical execution | Works end to end with live Google data, reliable, clean code, tests, an eval with numbers. |
| 15% | UX for display and voice | Clear on 576 x 288 monochrome green, short lines, consistent gestures, natural voice. |
| 10% | Business potential and safety | Real users (founders, sales, BD, consultants), clear pricing story, careful with data: no audio stored, no auto-send, no biometrics. |

## Submission requirements

- Public GitHub repository with a README that explains setup.
- Demo video, maximum 3 minutes, recorded in the simulator or on G2.
- Short description: the problem, who it is for, how it works, the track.
- Feature requests: up to 5 things the APIs we used were missing (passed to those teams).
- Optional: packaged `.ehpk` build (we will include one).
- Submit on the DoraHacks page before the deadline.

## Rules

- Teams of 1 to 4. One team per person.
- Build during the hackathon. Open-source libraries and existing APIs are allowed; the README must say what existed before Nov 23.
- Use only the apps listed in the chosen track.
- Money safety rules (not relevant to us beyond: no financial advice).
- Respect the terms of the services integrated and the privacy of people whose messages are shown.
- Organizers may disqualify projects that break rules or DoraHacks terms.

## Platform facts that shape the design (details in docs/05)

- G2 has no camera and no speaker. Input: microphone, temple touchpads, R1 ring.
- Display: 576 x 288 per eye, monochrome green, 16 grey levels.
- The app is a web app in a WebView inside the Even Realities phone app, talking to the glasses over BLE through the Even Hub SDK.
- One app on screen at a time. When the user switches away the app cannot show anything or push alerts.
- No access to other apps' notifications or to the phone calendar. We reach Google through our own backend.
- Bring your own speech-to-text. The SDK gives raw 16 kHz PCM.
- External calls must be whitelisted in `app.json` and pass CORS. Never ship API keys in the app.
- Google sign-in does not work inside the WebView. Use a separate login page plus a pairing code.

## Competition snapshot (read on 2026-11-24, 54 builds, 470 hackers)

- Track 01: more than 20 builds, almost all "Telegram inbox + AI draft + tap to send".
- Tracks 02 and 03: more than 20 builds: price tickers, Polymarket odds, paper trading, liquidation monitors (PerpWatch, WickSight, PulseHUD, Riskline, FUSE Session), an agentic shopping wallet (GlanceCart).
- Track 04 (ours): 4 builds:
  - FUSE Brief: pre-meeting brief from Calendar (.ics), Gmail (Takeout mbox export) and Notion; ranked lines, cited answers, one spoken command. No people memory, no promise tracking, not live OAuth.
  - Nod: Gmail triage with Claude, 3 reply drafts, Gmail draft in 3 taps; strong eval (precision/recall on a 50-email test inbox).
  - Aside: Notion tasks on the lens, voice capture to a task.
  - FixGuide AI: phone-repair guides.
- Nobody does live conversation scheduling conflict checks, two-way promise tracking, or promise auto-verification.

Outside the hackathon (be honest in the pitch, and differentiate):
- Conversate (built into G2) gives live transcripts, AI cues and a post-conversation summary with next steps. It has no Calendar or Gmail actions.
- Halliday G2 "Meeting Flow" gives live prompts and flags incomplete action items. No calendar conflict handling documented.
- Desktop tools track promises in email/Slack (Littlebird Promise Tracker, readywhen, Vortyx, Cunplo). They work on email and recorded meetings, report later, and are not on a heads-up display.

Our one-line positioning: "Calendars catch conflicts in email. Handshake catches them in the conversation, and keeps your word after it."

What the strong competitors ship (match or beat this bar): working simulator demos, unit tests, a measured eval with numbers in the README, a browser-playable preview for judges, a packaged `.ehpk`, a documented feature-requests file, honest DEMO labeling.

## Questions to ask organizers (post in "Ask Question" on DoraHacks)

1. Is a speech-to-text provider (Deepgram) treated as infrastructure rather than an app outside Track 04?
2. Is a demo Google account with seeded data acceptable for the judged video?
3. Can judges test with a demo mode that needs no Google sign-in?
