<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/brand/svg/handshake-horizontal-dark.svg"><img src="docs/media/brand/svg/handshake-horizontal.svg" alt="Handshake" width="360"></picture></p>

# Handshake

**Others are assistants for you. Handshake is an agreement between two people: what you say out loud gets booked, tracked, confirmed by both sides, and verified.**

An Even Realities G2 app for face-to-face conversations, built on Google Calendar, Gmail and Drive. It acts while you talk, not after.

![The clash on the lens mid-conversation, then the time both people agree on booked with no touch](docs/media/hero.gif)

*The lens in the Even Hub simulator (real firmware font). Omar asks for Tuesday at three while Karim already has Sara: the clash shows up while they are still talking. Karim says "let's do four", Omar says "four works for me", and 4:00 PM is booked with no touch (no invite yet, 6 seconds to undo). Then the review with the receipt, Omar confirming it, and Gmail verifying his promise. Frames come from `scripts/make-gif.ts`.*

## Try it

- **Guided demo, no sign-in, hosted:** open <https://handshake-r9su.onrender.com/preview/>. It walks one conversation step by step with sample data, highlights the gesture to press, and every lens header says `DEMO`. The demo video walks the same flow. The server runs on Render's free tier: if it has been idle, the first load can take up to a minute while it wakes up.
- **On G2 or in the simulator:** `handshake.ehpk` (attached to the GitHub release) is built against the hosted server (`https://handshake-r9su.onrender.com`). Tap on the pair screen to try the demo without an account. To build it yourself: `VITE_API_BASE_URL=https://handshake-r9su.onrender.com VITE_WS_URL=wss://handshake-r9su.onrender.com/v1/live pnpm run pack`.
- **Your own Google account:** open <https://handshake-r9su.onrender.com/link>, sign in with Google, and enter the code shown on the lens. Any Google account can sign in. Google has not verified the app yet (it asks for Gmail scopes, which need Google's review), so Google first shows a "Google hasn't verified this app" screen: choose Advanced, then Go to Handshake.
- **Locally, no keys needed:** the three commands below, then <http://localhost:8787/preview/>.

```bash
pnpm install
pnpm --filter @handshake/glasses build     # also used by the browser preview
pnpm --filter @handshake/server start      # http://localhost:8787 (demo mode, local PGlite database)
```

More ways to run it (simulator, G2, free-tier LLM, hosting): [Run it yourself](#run-it-yourself).

## 1. During the conversation: the clash, then a booking you both agreed on

When a time is proposed, Handshake checks Google Calendar while you are still talking (`Checking your calendar for Tue...`) and shows the clash with the nearest free slots first; the cursor never starts on a double booking. If you then both agree on a free time out loud, one proposing and the other accepting, it books it with no touch: `Heard: 4:00 PM agreed | Booked | Tap to undo`. The event is created without notifying anyone, a tap within 6 seconds removes it, and invites go out only when you save the review. It never books a double booking or sends anything on its own, and a one-sided "let's do four", a "maybe four, let me check" or sarcasm waits for a tap. `ZERO_TOUCH=off` (or the menu switch) turns it off.

| | |
|---|---|
| ![Checking the calendar](docs/screenshots/after/sim/25-live-checking.png) | ![Conflict card](docs/screenshots/after/sim/32-conflict.png) |
| ![Booked on a spoken agreement](docs/screenshots/after/sim/39-auto-booked.png) | ![Promises caught live](docs/screenshots/after/sim/26-live-caught-ack.png) |

## 2. Both sides confirm: the Handshake Receipt

Review lists what was caught, plus `Send receipt to Omar` (on when his email is known). The same hold that saves also emails Omar one plain-text receipt, as a reply in your latest thread: the meeting, who will do what by when, and a link. He opens it on his phone with no app and no account, sees only the agreed items and first names, and taps **Confirm all**, or fixes one item in a few words. The lens shows `Omar confirmed the agreement`; a fix to your side waits for your tap before your ledger changes.

| | |
|---|---|
| ![Review with the receipt](docs/screenshots/after/sim/49-review-receipt.png) | ![Saved, receipt sent](docs/screenshots/after/sim/59-saved-toast.png) |
| ![Omar confirmed](docs/screenshots/after/sim/15-home-receipt-confirmed.png) | ![A fix waits for your tap](docs/screenshots/after/sim/65-fix-accept.png) |

## 3. Verified from Gmail

Gmail is checked every 5 minutes and when the app opens. When Omar's intro email arrives, his promise closes by itself with the source, and the next time you open the app the lens says so once: `Omar kept: intro to Sara`, `Found in Omar's email, Nov 27`. Home and Person keep `Kept: intro to Sara | Omar's email, Nov 27`.

| | |
|---|---|
| ![Kept, with the source](docs/screenshots/after/sim/70-verified-toast.png) | ![Home shows the evidence](docs/screenshots/after/sim/14-home-kept.png) |

## Everything else

- **Right moment:** before you meet that person again, Home shows only the open loops between you two (`You owe: deck - 1d late`).
- **One hold to close:** the lens shows the real To, Subject, first line and Drive file; hold to send, 2-second undo; it goes as a reply in your thread.
- **Nudge:** a late promise they owe gets a short, polite reminder in the same thread, sent the same way.

| | | |
|---|---|---|
| ![Two days later](docs/screenshots/after/sim/12-home-loops.png) | ![Close](docs/screenshots/after/sim/77-close.png) | ![Undo](docs/screenshots/after/sim/87-undo-1.png) |

## Track

**Track 04: AI Assistants & Work.** Apps used: **Google Calendar, Gmail, Google Drive, OpenRouter** (the free MVP's LLM; **Claude** through the Anthropic API is supported and is the code default), and **Notion** (optional promise mirror). Speech-to-text: Deepgram (infrastructure the platform requires us to bring; no other apps).

## The problem

- People agree meeting times face to face ("Tuesday at three works") without checking the calendar, then cancel later and lose trust.
- Spoken promises ("I'll send you the deck Thursday") are the easiest to forget: only the other person is tracking them.
- When you meet that person again, you walk in not knowing what you owe them or what they owe you.

Nothing works in the in-person moment, hands-free: email and meeting tools report later, on a laptop. Handshake is for founders, sales, BD, consultants, recruiters and investors who live in Google Workspace and have many short conversations a day.

## How it works

```
TALK  ->  CATCH  ->  AGREE  ->  CONFIRM  ->  SURFACE  ->  CLOSE  ->  VERIFY
live      conflict    spoken     receipt      before next   hold to    Gmail
session   + promises  booking    both sides   meeting       send       evidence
```

1. **Live conflict check.** Tap Listen. The counterpart comes from the calendar event happening now. When a time is proposed or agreed, the server checks Calendar. If you are busy, the conflict card offers the nearest free slots first; one tap books (no invites yet), or a mutual spoken agreement on a free time books it with no touch (6-second undo).
2. **Promise ledger and receipt.** Commitments in both directions are extracted ("You owe: deck by Thu", "Omar owes: intro to Sara"). Review them at the end; hold to save. Invites, a reminder and the receipt to the other person go out only then; they confirm or fix it on a page with no account.
3. **Right moment.** Home shows the next meeting within 60 minutes and only the open loops with that person.
4. **One-tap close.** The lens shows the real To, Subject, first line and Drive file. Hold to send, 2-second undo, receipt with your keep rate.
5. **Auto-verify.** Gmail is checked every 5 minutes and on app open; kept promises close with an evidence link.

| Gesture | Meaning |
|---|---|
| Tap | Primary action on the highlighted line (never sends) |
| Swipe up / down | Move the highlight or cycle options |
| Double tap | Back; on Home it opens the system exit dialog |
| Long press | Home: hold to record a quick note. Review: hold to save. Close: hold to send |
| Tap then long press | Contextual menu: Start/End session, Quick note, Zero-touch on/off, Demo mode, Unlink, Flip owner (Review) |

Every screen in every state (104 states: empty, loading, long names, errors, offline, DEMO, zero-touch, receipt and nudge) is rendered in the simulator in [docs/screenshots/after/sim](docs/screenshots/after/sim) and in the browser preview in [docs/screenshots/after/preview](docs/screenshots/after/preview), with contact sheets in [docs/screenshots/after/sheets](docs/screenshots/after/sheets). The design review and scores are in [docs/UX-AUDIT.md](docs/UX-AUDIT.md).

## Run it yourself

Requirements: Node 20+, pnpm 10+. No keys are needed for demo mode (commands under [Try it](#try-it)).

**a) Browser preview (no glasses):** open <http://localhost:8787/> and press "Try the demo", or go straight to <http://localhost:8787/preview/>. The lens is drawn at 2x with the firmware's glyph widths. **Guided demo** walks the docs/13 conversation step by step: it highlights the gesture to press, shows the line being said, and says why the moment matters. **Free mode** gives the same gesture pad (works on a phone), the contextual menu, and buttons to move the demo clock two days ahead and deliver Omar's intro email. Keys: Enter = tap, Backspace = double tap, arrows = swipe, hold Space = long press, 1-6 = menu. "Reset demo" starts over.

**b) Even Hub simulator, demo mode:**

```bash
pnpm dev                                        # server :8787 + glasses dev server :5173
npx evenhub-simulator http://localhost:5173     # tap = demo mode
```

**c) On G2:** `pnpm run pack` builds `handshake.ehpk` (sideload), or `npx evenhub qr --url http://<lan-ip>:5173` with Developer Mode. Set `VITE_API_BASE_URL` to a server the phone can reach; the `app.json` network whitelist is generated from it.

**d) With your own Google account:** copy `.env.example` to `.env`, fill in the Google OAuth client, `ANTHROPIC_API_KEY` and `DEEPGRAM_API_KEY` (`pnpm check:env` shows which are set, never the values), restart, open `http://localhost:8787/link`, sign in, and enter the code shown on the lens. With your own OAuth client in Testing mode, add your account as a test user (or publish the app to Production).

**e) Free tier, no paid keys:** set `LLM_PROVIDER=openrouter` and `OPENROUTER_API_KEY` to run every AI call on an OpenRouter `:free` model instead of Claude. Pin one with `OPENROUTER_MODEL` (pick it from the live list, see [docs/HUMAN_TODO.md](docs/HUMAN_TODO.md)), or leave it empty and the server picks one at first use. The default is `LLM_PROVIDER=anthropic`. Free models have request caps: on a 429 the server pauses AI calls until the reset time instead of retrying, and the lens says `AI limit reached`.

**f) Hosted:** `render.yaml` deploys the server to a free Render web service, with a free Neon Postgres database (steps in [docs/HUMAN_TODO.md](docs/HUMAN_TODO.md)). A free instance sleeps after 15 minutes idle. When the glasses app starts against a sleeping server, the lens shows `Waking up the server...` and retries for up to 90 seconds. To record or demo without cold starts, run the server locally and expose it with `cloudflared tunnel --url http://localhost:8787` (same doc).

**g) Video mode (real speech):** link the demo Google account at `/link`, run the server with `CONVERSATION_SOURCE=mic` (the default for linked accounts), and give the simulator a microphone: `npx evenhub-simulator --list-audio-input-devices`, then `npx evenhub-simulator http://localhost:5173 --aid <ID>` (for example `alsa:pipewire`). The lens then shows real data with no `DEMO` header, and speech goes through Deepgram. `/preview` always stays scripted, with `DEMO`. `CONVERSATION_SOURCE=script` plays the docs/13 conversation on the linked account instead, for tests, and the lens shows `DEMO`.

Demo mode is labeled `DEMO` on every header. It uses a seeded calendar, Drive and ledger ([docs/13-demo-seed.md](docs/13-demo-seed.md)), a scripted conversation instead of the microphone, and a deterministic rules engine for detection on the free OpenRouter setup (`DEMO_LLM=rules`, the default there), so visitors never use up the model's 50 requests a day; with `DEMO_LLM=model`, or with Claude, demo sessions use the configured model. Live (linked) accounts always use the model.

## Architecture

![Architecture](docs/media/architecture.svg)

```
G2 glasses ──BLE── Even app WebView (apps/glasses: Vite + TS + Even Hub SDK, thin client)
                          │ HTTPS + WSS (one whitelisted origin)
                          ▼
                    apps/server (Fastify) ── Deepgram nova-3 live (audio streamed, never stored)
                     │  pairing, sessions, ── Claude: Haiku 5.5 (live detection), Sonnet 5.5 (extraction, drafts)
                     │  ledger, verifier   ── Google Calendar / Gmail / Drive (googleapis, OAuth on /link)
                     │                     ── Notion (optional mirror)
                     └─ Postgres (PGlite locally) · /link, /privacy, /preview
```

- Live flow: glasses mic PCM (16 kHz) -> `/v1/live` WebSocket -> Deepgram -> utterances -> chrono-node pre-filter -> Claude (structured outputs, zod-validated) -> Calendar check (day fetch in parallel, 60 s cache) -> conflict card -> one tap books with `sendUpdates: 'none'`.
- Everything that touches Google, Deepgram or Claude runs on the server; the `.ehpk` holds no keys (a test scans the bundle).
- Details: [docs/04-technical-architecture.md](docs/04-technical-architecture.md), decisions in [docs/12](docs/12-decisions-and-risks.md).

## Evaluation

70 labeled cases in [eval/cases](eval/cases): 10 zero-touch agreement cases (mutual positives, a new free time, one-sided, the same speaker agreeing with themselves, hesitation, sarcasm, a changed mind, the busy time itself), 30 scheduling (17 positives including counter-proposals, a time changed mid-conversation, STT noise, Gulf and Egyptian English; 13 negatives such as past meetings, deadlines and other people's meetings) and 30 commitments (both directions, with and without due dates, "yes I will" after a question; 13 negatives). `pnpm eval` runs the production prompts, schemas, thresholds and quote check, and writes [eval/results.json](eval/results.json).

**Model:** the MVP runs fully free on **OpenRouter** (`LLM_PROVIDER=openrouter`) with `nvidia/nemotron-3.5-lightning:free`, picked on 2026-11-26 from the live list of free models with JSON output (two others timed out, spent all tokens on mandatory reasoning, or were throttled upstream). Claude remains supported and is the code default, but these numbers are **not** Claude numbers.

| Metric | Measured (OpenRouter, nemotron-3.5-lightning:free, 2026-11-26 to 28) | Target |
|---|---|---|
| Zero-touch auto-resolve precision | **1.00** (3 bookings, 0 wrong) | >= 0.95 |
| Zero-touch auto-resolve recall | **0.75** (3 of 4 agreements) | >= 0.70 |
| Agreement call latency p50 / p90 | **3.1 s / 6.0 s** (first, uncached run; 2 of 10 calls hit the 6 s timeout, since raised to 15 s; later runs answer from the cache and record no latency) | - |
| Scheduling precision / recall (30 cases) | **0.94 / 0.94** | >= 0.90 / >= 0.80 |
| Start time exact match | **0.87** | - |
| Scheduling call latency p50 / p90 | **3.0 s / 3.6 s** | - |
| Commitment precision / recall, direction | pending: free-tier cap | >= 0.85 / >= 0.85 / >= 0.90 |

How to read these: the agreement set has only 10 cases, and the deterministic check (below) was written while looking at them, so this is not a held-out score. The model alone scored precision 0.33 and recall 0.25 on the same 10 cases: it called one-sided and busy-slot lines "mutual" at 0.95, placed "Tuesday" a day late and read "six" as 6 AM. Zero-touch therefore needs two keys (D50): the model's "mutual" verdict, and a deterministic check that the latest line is a plain acceptance by the other speaker of a time that speaker put on the table. The time comes from the transcript and the day from the card, and a different day named out loud waits for a tap. With that check, zero-touch stays on by default.

Scheduling uses the same two-key idea (D54): the model says whether a meeting is being set, and the conversation decides the rest. The day and time come from what was said (the free model put "next Tuesday" in the past or a day late and read "three" as 3 AM), the card needs a time of day spoken now (so "the deck by Thursday" is not a meeting), and the model's confidence bar drops from 0.75 to 0.60 only when a day and a time were both spoken. The eval scores exactly the production rule.

The free tier allows 50 model requests a day; a full eval needs about 100. `pnpm eval` caches every answer (`eval/.cache/`), paces calls under 20 a minute, stops cleanly at `EVAL_MAX_CALLS` or a daily cap, and resumes the next day, so the pending rows fill in without paying for any answer twice: `LLM_PROVIDER=openrouter OPENROUTER_MODEL=nvidia/nemotron-3.5-lightning:free EVAL_SETS=scheduling EVAL_MAX_CALLS=40 pnpm eval`. With a paid key, `LLM_PROVIDER=anthropic pnpm eval` runs everything at once on Claude.

What is measured today, with tests: 367 unit and integration tests plus 14 end-to-end tests (`pnpm verify`). The e2e test drives the real glasses app (on a mock bridge) against the real server through flows A-E. The steps are: the conflict card with Free 4:00/5:00, "let's do four" waiting, Omar's "four works for me" booking 4:00 with no touch and no invite, a tap undoing it, a tap booking it, review with the receipt row, hold to save (invites and the receipt only now, as a thread reply), Omar confirming the receipt, the late deck two days later, close with hold and countdown sending exactly one email, and the verifier closing Omar's promise with its source. A Playwright test walks the same flow in the browser preview, including Omar's confirm.

Known failure modes we designed for: speaker labels are not identities (who-owes-whom comes from wording and is fixable on Review with "Flip owner"); spoken hours without am/pm are read as business hours; a card is dropped rather than guessed when Claude or Calendar is unavailable.

## Safety and privacy

- **Listens only on purpose:** sessions start with a tap and show REC plus a timer; notes record only while held. No background listening.
- **No audio stored:** PCM is streamed to Deepgram (`mip_opt_out=true`) and dropped. Only quotes (max 200 chars) attached to saved items are kept, and an hourly job clears them after 30 days; unsaved sessions and demo visitors are deleted after 24 hours.
- **Nothing leaves without you:** emails (the follow-up, a nudge, the receipt) need a hold: 600 ms or more plus a 2-second undo, or the hold that saves the review; invites go out only when you hold to save the review; events booked live notify nobody. The one thing that happens without a touch is a booking both people agreed on out loud, on a free time only, with no invite and a 6-second undo (`ZERO_TOUCH=off` disables it). The safe option is the default on every card.
- **Both sides see what was captured:** the receipt shows the other person exactly what was saved about them; they can fix it, and a fix to your side changes your ledger only if you accept. Their page needs no account, shows first names only, is not indexed and expires after 30 days with their answers.
- **No biometrics:** no face recognition, voice prints or speaker identification; identity comes from the calendar.
- **Minimal scopes**, encrypted refresh tokens (AES-256-GCM), device tokens stored as hashes, `DELETE /v1/me` deletes the account with all its data (ledger, sessions, devices, audit rows) and revokes Google; Notion mirror pages, if enabled, stay in the team's Notion. Emails are treated as data, never instructions.
- Privacy page: `/privacy` ([apps/web/pages/privacy.html](apps/web/pages/privacy.html)).

## Business

- **Who pays:** people whose income depends on follow-through: sales, BD, founders, consultants, recruiters, investors.
- **Pricing:** free tier (conflict check unlimited, 10 promises a month), Pro 9.99 USD/month (unlimited ledger, auto-verify, Notion), Team plan with shared ledgers later. Reference points in the Even Hub ecosystem: reply apps 5-10 USD/month, workspace assistants 20-40 USD/month.
- **Expansion:** Outlook/Microsoft 365, CRM sync, team accountability, phone and laptop companions.

## Feature requests

1. **Even Hub SDK:** a system-browser or OAuth helper (open a URL in the system browser and return to the plugin) so Google sign-in does not need a separate page and pairing code.
2. **Even Hub SDK:** a background-capable "glance card" API, so a plugin can surface a time-critical card (a meeting conflict, a due promise) when it is not in the foreground, rate-limited and user-approved.
3. **Even Hub SDK:** a documented, stable firmware-level speaker role (wearer vs other) with a confidence score on `audioEvent`, to attribute who said what without biometrics.
4. **Even Hub SDK:** a native hold-to-confirm primitive with a system undo window for irreversible actions (send, pay, book), consistent across apps and the R1 ring.
5. **Google Calendar API:** a conflict-check endpoint that returns overlapping event summaries for a proposed slot in one call (free/busy returns busy blocks without titles, so apps need extra `events.list` calls and broader scopes).

## Build disclosure

Built during Nov 23-29, 2026. What existed before Nov 23:

- The official Even Hub `asr` template ([even-realities/evenhub-templates](https://github.com/even-realities/evenhub-templates)), imported unchanged in commit `b9873dc` and then rewritten.
- Official SDKs and tools: `@evenrealities/even_hub_sdk`, `@evenrealities/pretext`, `@evenrealities/evenhub-cli`, `@evenrealities/evenhub-simulator`, `@anthropic-ai/sdk`, `googleapis`.
- Open-source libraries: Fastify (`@fastify/cors`, `@fastify/websocket`, `@fastify/static`, `@fastify/cookie`), zod, Drizzle ORM, PGlite, postgres.js, chrono-node, ws, Vite, TypeScript, Vitest, ESLint, Prettier, tsx, Playwright, pngjs and gifenc (screenshot and GIF scripts only).
- The Inter typeface (SIL Open Font License, `apps/web/public/fonts/`), self-hosted for the web pages.

Nothing else: all product code, docs, prompts and eval cases were written during the build week.

## Team

See the DoraHacks BUIDL page.

## License

[MIT](LICENSE)
