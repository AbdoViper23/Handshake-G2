# Handshake

**Calendars catch conflicts in email. Handshake catches them in the conversation, and keeps your word after it.**

An Even Realities G2 app that sits quietly in your real conversations. When a meeting time is agreed, it checks Google Calendar and catches the clash on the lens before you commit. It remembers what each side promised, shows what you owe right before you meet that person again, sends the follow-up Gmail with the right Drive file (hold to send, 2-second undo) and checks Gmail to mark promises kept.

![The hero flow on the lens](docs/media/hero.gif)

*The lens in the Even Hub simulator (real firmware font): Omar asks for Tuesday at three while you already have Sara, one tap books 4:00 PM, promises are caught both ways, a hold saves them, and two days later one hold sends the deck with a 2-second undo. Frames come from `scripts/make-gif.ts`.*

## Track

**Track 04: AI Assistants & Work.** Apps used: **Google Calendar, Gmail, Google Drive, Claude** (Anthropic API), and **Notion** (optional promise mirror). Speech-to-text: Deepgram (infrastructure the platform requires us to bring; no other apps).

## The problem

- People agree meeting times face to face ("Tuesday at three works") without checking the calendar, then cancel later and lose trust.
- Spoken promises ("I'll send you the deck Thursday") are the easiest to forget: only the other person is tracking them.
- When you meet that person again, you walk in not knowing what you owe them or what they owe you.

Nothing works in the in-person moment, hands-free: email and meeting tools report later, on a laptop. Handshake is for founders, sales, BD, consultants, recruiters and investors who live in Google Workspace and have many short conversations a day.

## How it works

```
TALK  ->  CATCH  ->  REMEMBER  ->  SURFACE  ->  CLOSE  ->  VERIFY
live      conflict    promise       before next    hold to   Gmail
session   + promises  ledger        meeting        send      evidence
```

1. **Live conflict check.** Tap Listen. The counterpart comes from the calendar event happening now. When a time is proposed or agreed, the server checks Calendar. If you are busy, the conflict card offers the nearest free slots first; one tap books (no invites yet).
2. **Promise ledger.** Commitments in both directions are extracted ("You owe: deck by Thu", "Omar owes: intro to Sara"). Review them at the end; hold to save. Invites and a reminder go out only then.
3. **Right moment.** Home shows the next meeting within 60 minutes and only the open loops with that person.
4. **One-tap close.** The lens shows the real To, Subject, first line and Drive file. Hold to send, 2-second undo, receipt with your keep rate.
5. **Auto-verify.** Gmail is checked every 5 minutes and on app open; kept promises close with an evidence link.

| Gesture | Meaning |
|---|---|
| Tap | Primary action on the highlighted line (never sends) |
| Swipe up / down | Move the highlight or cycle options |
| Double tap | Back; on Home it opens the system exit dialog |
| Long press | Home: hold to record a quick note. Review: hold to save. Close: hold to send |
| Tap then long press | Contextual menu: Start/End session, Quick note, Demo mode, Unlink, Flip owner (Review) |

Every screen in every state (77 states: empty, loading, long names, errors, offline, DEMO) is rendered in the simulator in [docs/screenshots/after/sim](docs/screenshots/after/sim), with contact sheets in [docs/screenshots/after/sheets](docs/screenshots/after/sheets). The design review and scores are in [docs/UX-AUDIT.md](docs/UX-AUDIT.md).

| | | |
|---|---|---|
| ![Conflict](docs/screenshots/after/sim/29-conflict.png) | ![Review](docs/screenshots/after/sim/38-review.png) | ![Two days later](docs/screenshots/after/sim/12-home-loops.png) |
| ![Close](docs/screenshots/after/sim/55-close.png) | ![Undo](docs/screenshots/after/sim/62-undo-1.png) | ![Live](docs/screenshots/after/sim/23-live-caught-ack.png) |

## Try it

Requirements: Node 20+, pnpm 10+. No keys are needed for demo mode.

```bash
pnpm install
pnpm --filter @handshake/glasses build     # also used by the browser preview
pnpm --filter @handshake/server start      # http://localhost:8787 (demo mode, local PGlite database)
```

**a) Browser preview (no glasses):** open <http://localhost:8787/> and press "Try the demo", or go straight to <http://localhost:8787/preview/>. The lens is drawn at 2x with the firmware's glyph widths. **Guided demo** walks the docs/13 conversation step by step: it highlights the gesture to press, shows the line being said, and says why the moment matters. **Free mode** gives the same gesture pad (works on a phone), the contextual menu, and buttons to move the demo clock two days ahead and deliver Omar's intro email. Keys: Enter = tap, Backspace = double tap, arrows = swipe, hold Space = long press, 1-6 = menu. "Reset demo" starts over.

**b) Even Hub simulator, demo mode:**

```bash
pnpm dev                                        # server :8787 + glasses dev server :5173
npx evenhub-simulator http://localhost:5173     # tap = demo mode
```

**c) On G2:** `pnpm run pack` builds `handshake.ehpk` (sideload), or `npx evenhub qr --url http://<lan-ip>:5173` with Developer Mode. Set `VITE_API_BASE_URL` to a server the phone can reach; the `app.json` network whitelist is generated from it.

**d) With your own Google account:** copy `.env.example` to `.env`, fill in the Google OAuth client, `ANTHROPIC_API_KEY` and `DEEPGRAM_API_KEY` (`pnpm check:env` shows which are set, never the values), restart, open `http://localhost:8787/link`, sign in, and enter the code shown on the lens. The Google OAuth app is in Testing mode, so your account must be added as a test user.

**e) Free tier, no paid keys:** set `LLM_PROVIDER=openrouter` and `OPENROUTER_API_KEY` to run every AI call on an OpenRouter `:free` model instead of Claude. Pin one with `OPENROUTER_MODEL` (pick it from the live list, see [docs/HUMAN_TODO.md](docs/HUMAN_TODO.md)), or leave it empty and the server picks one at first use. The default is `LLM_PROVIDER=anthropic`. Free models have request caps: on a 429 the server pauses AI calls until the reset time instead of retrying, and the lens says `AI limit reached`.

**f) Hosted:** `render.yaml` deploys the server to a free Render web service, with a free Neon Postgres database (steps in [docs/HUMAN_TODO.md](docs/HUMAN_TODO.md)). A free instance sleeps after 15 minutes idle. When the glasses app starts against a sleeping server, the lens shows `Waking up the server...` and retries for up to 90 seconds. To record or demo without cold starts, run the server locally and expose it with `cloudflared tunnel --url http://localhost:8787` (same doc).

Demo mode is labeled `DEMO` on every header. It uses a seeded calendar, Drive and ledger ([docs/13-demo-seed.md](docs/13-demo-seed.md)), a scripted conversation instead of the microphone, and the configured LLM when its key is set: Claude with `ANTHROPIC_API_KEY`, or the OpenRouter model with `LLM_PROVIDER=openrouter`. Without a key it uses a deterministic stand-in.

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

60 labeled cases in [eval/cases](eval/cases): 30 scheduling (17 positives including counter-proposals, a time changed mid-conversation, STT noise, Gulf and Egyptian English; 13 negatives such as past meetings, deadlines and other people's meetings) and 30 commitments (both directions, with and without due dates, "yes I will" after a question; 13 negatives). `pnpm eval` runs the production prompts, schemas, thresholds and quote check, and writes [eval/results.json](eval/results.json).

| Metric | Claude result | Target |
|---|---|---|
| Scheduling precision / recall | pending live run | >= 0.90 / >= 0.80 |
| Start time exact match | pending live run | - |
| Commitment precision / recall | pending live run | >= 0.85 / >= 0.85 |
| Direction accuracy | pending live run | >= 0.90 |
| Conflict card latency p50 / p90 (end of utterance -> card) | pending live run | p50 < 2.5 s |

Why pending: no Anthropic key was available while building, and we do not report numbers we did not measure. The committed `results.json` comes from the deterministic stand-in and only proves the harness runs (`"liveClaude": false`). Run `pnpm eval` with a key to fill this table.

What is measured today, with tests: 184 unit and integration tests plus 11 end-to-end tests (`pnpm verify`). The e2e test drives the real glasses app (on a mock bridge) against the real server through flows A-E. The steps are: conflict card with Free 4:00/5:00, booking without invites, review, hold to save, invites only after save, the late deck two days later, close with hold and countdown sending exactly one email, and the verifier closing Omar's promise. A Playwright test walks the same flow in the browser preview.

Known failure modes we designed for: speaker labels are not identities (who-owes-whom comes from wording and is fixable on Review with "Flip owner"); spoken hours without am/pm are read as business hours; a card is dropped rather than guessed when Claude or Calendar is unavailable.

## Safety and privacy

- **Listens only on purpose:** sessions start with a tap and show REC plus a timer; notes record only while held. No background listening.
- **No audio stored:** PCM is streamed to Deepgram (`mip_opt_out=true`) and dropped. Only quotes (max 200 chars) attached to saved items are kept, and an hourly job clears them after 30 days; unsaved sessions and demo visitors are deleted after 24 hours.
- **Nothing leaves without you:** emails need a hold of 600 ms or more plus a 2-second undo; invites go out only when you hold to save the review; events booked live notify nobody. The safe option is the default on every card.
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

Nothing else: all product code, docs, prompts and eval cases were written during the build week.

## Team

See the DoraHacks BUIDL page.

## License

[MIT](LICENSE)
