# 04 - Technical Architecture

## Components

```
+---------------------+   BLE (Even app relays)   +------------------------------+
| Even G2 glasses     | <-----------------------> | Even Realities app (phone)   |
| renders containers  |                           |  WebView: apps/glasses       |
| emits input + PCM   |                           |  Vite + TS + Even Hub SDK    |
+---------------------+                           +---------------+--------------+
                                                                  | HTTPS (REST) + WSS (live)
                                                                  | origin whitelisted in app.json
                                                                  v
+------------------------------+     OAuth web flow     +--------------------------+
| apps/web (companion page)    | ---------------------> | apps/server (Fastify)    |
| /link: Google sign-in +      |                        |  auth, pairing, sessions |
| pairing code entry, privacy  |                        |  live orchestrator       |
| browser preview (Should)     |                        |  promise ledger, verifier|
+------------------------------+                        +-----+------+------+------+
                                                              |      |      |
                              Deepgram live WSS (nova-3) <----+      |      +----> Anthropic API (Claude)
                              Google APIs (Calendar, Gmail, Drive) <-+      +----> Notion API (Should)
                              Postgres (Neon/Railway) <---------------------------
```

Principles:
- The glasses app is a thin client: renders screens, captures input and PCM, persists UI state. All logic that touches Google, STT or Claude runs on the server.
- One server origin (for example `https://api.hshk.app`) is the only whitelisted network origin in `app.json`.
- The server is stateless except for Postgres and in-memory live sessions (one per connected device).

## Monorepo packages

| Package | Purpose |
|---|---|
| `apps/glasses` | Even Hub plugin. Screens, input, audio capture, API client. Builds to `dist/` and packs to `.ehpk`. |
| `apps/server` | Fastify API + WebSocket. Google, Deepgram, Claude, ledger, verifier. |
| `apps/web` | Static companion site served by the server (or Vercel): `/link`, `/privacy`, `/preview`. |
| `packages/shared` | zod schemas and TS types for API payloads and live socket messages. Imported by all apps. |

## Authentication and pairing

Google sign-in cannot run in the WebView, and there is no system-browser deep link yet. Flow:

1. Glasses: `POST /v1/pair/start` -> `{ pairId, code: "482913", expiresAt }`. Show code and `hshk.app/link`.
2. User opens `/link` on phone or laptop, clicks "Sign in with Google" (OAuth 2.0 web server flow, `access_type=offline`, `prompt=consent`), returns to `/link?step=code`, types the 6-digit code.
3. Server: `POST /v1/pair/claim { code }` (cookie session of the web user) binds `pairId` to the user and mints a device token (random 32 bytes, stored hashed).
4. Glasses poll `GET /v1/pair/status?pairId=...` every 2 s. On success they receive `{ deviceToken }` and store it with `bridge.setLocalStorage('hs.deviceToken', token)` (also mirrored in `localStorage`).
5. All glasses requests send `Authorization: Bearer <deviceToken>`. WebSocket passes it in the first message (`hello`), not in the URL.

Demo mode: `POST /v1/demo/session` returns a token bound to a seeded demo user with fake Google data served by a `DemoGoogleAdapter`. Header shows `DEMO`.

## Live session data flow

```
Glasses                          Server                                   External
-------                          ------                                   --------
tap Listen
POST /v1/sessions {counterpartHint?} -> create session, resolve counterpart from
                                        Calendar "now" event attendees
<- {sessionId, counterpart}
open WSS /v1/live
send {type:"hello", token, sessionId}
audioControl(true, Glasses)
onEvenHubEvent audioEvent (100 ms, 3200 bytes)
send binary PCM frames  ------------> forward to Deepgram live socket ------> Deepgram nova-3
                                     <- Results (interim/final), UtteranceEnd
<- {type:"transcript", text, final}  (throttled 2/s)
                                     on final utterance:
                                       1. append to rolling window (last 8 utterances)
                                       2. SchedulingDetector:
                                          chrono-node parse -> if date/time found
                                          -> Claude fast: classify intent (JSON)
                                          -> if proposed/agreed with confidence >= 0.75:
                                             Calendar events.list for slot +/- buffer
                                             -> conflict? compute free alternatives
                                       3. CommitmentDetector (debounced, every 3 finals
                                          or on UtteranceEnd): Claude fast -> candidate
                                          promises, merged into session buffer
<- {type:"card", card: ConflictCard | SlotOkCard}
user taps option
send {type:"action", cardId, optionId} -> execute (create event w/o invite, queue drafts)
<- {type:"card_result", ok, text}
tap End
send {type:"end"}                    -> stop Deepgram, final extraction pass over
                                        session text (Claude smart), build Review
<- {type:"review", items: ReviewItem[]}
audioControl(false)
hold to save
POST /v1/sessions/:id/commit {keep:[...]} -> write promises, send invites, create
                                             reminders; discard transcript except
                                             quotes attached to kept items
```

Socket rules:
- Glasses to server: binary frames are raw PCM s16le 16 kHz mono. Text frames are JSON messages from `packages/shared/live.ts`.
- Server to glasses: JSON only.
- Heartbeat: server pings every 15 s. If the WebView is suspended, the socket dies. On resume the client re-opens with the same `sessionId`; the server keeps the session for 120 s after disconnect, then auto-ends it and saves a review for next open.
- Backpressure: if Deepgram is down, the server sends `{type:"status", level:"warn", text:"Transcription paused"}` and buffers up to 10 s of audio.

## REST API (v1)

All JSON. Auth: `Authorization: Bearer <deviceToken>` unless noted. CORS: allow origin `*` is acceptable because auth is bearer-token based (no cookies on API routes); handle `OPTIONS` preflight.

| Method | Path | Purpose |
|---|---|---|
| POST | `/v1/pair/start` | no auth. Create pairing code. |
| GET | `/v1/pair/status?pairId=` | no auth. Poll for device token. |
| POST | `/v1/pair/claim` | web cookie auth. Bind code to signed-in user. |
| GET | `/v1/oauth/google/start` | web. Redirect to Google consent. |
| GET | `/v1/oauth/google/callback` | web. Exchange code, store refresh token (encrypted). |
| POST | `/v1/demo/session` | no auth. Demo device token. |
| GET | `/v1/home` | Next meeting (60 min window), its attendees' open loops, counts. |
| GET | `/v1/people/:id` | Person card. |
| GET | `/v1/people/recent` | Recent counterparts for session picker. |
| POST | `/v1/sessions` | Start live session `{counterpartHint?}`. |
| POST | `/v1/sessions/:id/commit` | Save reviewed items. |
| POST | `/v1/notes` | Quick note: body is PCM (`application/octet-stream`) up to 30 s; returns review items. |
| POST | `/v1/promises/:id/close/prepare` | Build draft: recipient, subject, body, file candidates. |
| POST | `/v1/promises/:id/close/send` | Send prepared draft (after undo window). |
| POST | `/v1/promises/:id/close/cancel` | Discard prepared draft. |
| POST | `/v1/ask` | PCM or text question; returns 2-line answer with source. (Should) |
| POST | `/v1/verify/run` | Trigger verifier for this user now. |
| DELETE | `/v1/me` | Delete all user data and revoke Google token. |
| GET | `/healthz` | no auth. |

## Data model (Drizzle, Postgres)

```
users            id uuid pk, email text unique, name text, tz text default 'Africa/Cairo',
                 google_refresh_token_enc text, google_scopes text[], created_at, demo bool
devices          id uuid pk, user_id fk, token_hash text unique, created_at, last_seen_at
pairings         id uuid pk, code char(6) unique, user_id fk null, device_id fk null,
                 expires_at, claimed_at
people           id uuid pk, user_id fk, display_name text, email text null, company text null,
                 source enum('calendar','gmail','manual'), last_seen_at
                 unique(user_id, email)
sessions         id uuid pk, user_id fk, person_id fk null, started_at, ended_at,
                 calendar_event_id text null, status enum('live','review','committed','discarded')
session_items    id uuid pk, session_id fk, kind enum('meeting','promise'), payload jsonb,
                 confidence real, quote text, decision enum('pending','kept','dropped')
promises         id uuid pk, user_id fk, person_id fk, direction enum('user_owes','counterpart_owes'),
                 action text, object text, due_at timestamptz null, status enum('open','kept','dropped'),
                 source enum('session','note','manual'), source_session_id fk null, quote text,
                 evidence_url text null, kept_at null, reminder_event_id text null, created_at
meetings         id uuid pk, user_id fk, person_id fk, calendar_event_id text, start_at, end_at,
                 created_from_session_id fk null, invite_sent bool
drafts           id uuid pk, promise_id fk, gmail_draft_id text, to_email, subject, first_line,
                 drive_file_id null, drive_file_name null, status enum('prepared','sent','cancelled'),
                 created_at
audit_log        id bigserial, user_id, action text, target text, created_at  (no content bodies)
```

Encryption: `google_refresh_token_enc` with AES-256-GCM using `TOKEN_ENC_KEY` from env.

Retention: `session_items.quote` and `promises.quote` max 200 chars. Discarded/uncommitted sessions deleted after 24 h. Quotes purged after 30 days.

## Glasses app internals

```
src/main.ts          boot: waitForEvenAppBridge -> createStartUpPageContainer (PAIR or HOME)
                     -> subscribe onEvenHubEvent -> router.dispatch(event)
src/bridge/          EvenBridge interface; RealBridge (SDK); MockBridge (browser preview, keyboard input)
src/router.ts        screen stack; each screen implements { render(): PageSpec; onInput(e); onCard(c) }
src/ui/layout.ts     builds the 3-container PageSpec; fit(text, maxChars); padRight for header times
src/net/api.ts       fetch wrapper with timeout 8 s, bearer token, typed responses (zod)
src/net/live.ts      WebSocket client: hello, binary PCM, JSON messages, reconnect with backoff
src/audio/mic.ts     start(source), stop(), onChunk(cb); enforces max note length 30 s
src/state/store.ts   app state; persist keys via bridge.setLocalStorage: deviceToken, demo,
                     lastHome, pendingReview
```

Input normalization: map SDK events to `{type:'tap'|'double'|'up'|'down'|'holdStart'|'holdEnd'|'menu', itemId?}`. Treat CLICK value `undefined` as tap. Long press arrives on `sysEvent`, the rest on `textEvent` of the body container.

Resume: on any `FOREGROUND_ENTER_EVENT` (4) or app relaunch, rebuild the current screen from persisted state, re-open the live socket if a session was live, re-arm the mic with the same source.

## Deployment

- Server: Railway, Render or Fly. One instance, Node 20, `PORT` from env, HTTPS by platform.
- DB: Neon Postgres (free tier) or Railway Postgres.
- Companion web: served by the server under `/` (static build), so OAuth redirect URI is on the same origin.
- Domain: any HTTPS domain; set `PUBLIC_BASE_URL` and add it to `app.json` whitelist and Google OAuth redirect URIs.
- For local device testing, glasses dev server runs on the laptop LAN IP (`evenhub qr --url http://<lan-ip>:5173`) and the server can be on localhost via the LAN IP (add `http://<lan-ip>:8787` to the dev whitelist only).

## Configuration (env)

See `.env.example`. Required in production: `DATABASE_URL`, `PUBLIC_BASE_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ANTHROPIC_API_KEY`, `DEEPGRAM_API_KEY`, `TOKEN_ENC_KEY`, `SESSION_SECRET`. Optional: `NOTION_TOKEN`, `NOTION_DATABASE_ID`, `CLAUDE_FAST_MODEL`, `CLAUDE_SMART_MODEL`, `DEMO_ENABLED`.
