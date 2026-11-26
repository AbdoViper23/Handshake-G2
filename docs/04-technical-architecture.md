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
                              Postgres (Neon)         <---------------------------
```

Principles:
- The glasses app is a thin client: renders screens, captures input and PCM, persists UI state. All logic that touches Google, STT or Claude runs on the server.
- `PUBLIC_BASE_URL` (for example a Railway subdomain; we own no domain) is the single origin for the REST API, the WebSocket and the companion web pages. It is the only whitelisted network origin in `app.json`. `scripts/write-app-json.ts` writes that whitelist at build time from `VITE_API_BASE_URL`, so it never drifts.
- The server is stateless except for Postgres and in-memory live sessions (one per connected device).

## Monorepo packages

| Package | Purpose |
|---|---|
| `apps/glasses` | Even Hub plugin. Screens, input, audio capture, API client. Builds to `dist/` and packs to `.ehpk`. |
| `apps/server` | Fastify API + WebSocket. Google, Deepgram, Claude, ledger, verifier. |
| `apps/web` | Companion page templates (`apps/web/pages/*.html`) rendered by the server: `/link`, `/privacy`. The server also serves the glasses build at `/preview/`. |
| `packages/shared` | zod schemas and TS types for API payloads and live socket messages. Imported by all apps. |

## Authentication and pairing

Google sign-in cannot run in the WebView, and there is no system-browser deep link yet. Flow:

1. Glasses: `POST /v1/pair/start` -> `{ pairId, code: "482913", expiresAt }`. Show code and `<host of PUBLIC_BASE_URL>/link`.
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
| POST | `/v1/demo/advance` | demo user only. `{days}` shifts the demo clock (docs/13). |
| POST | `/v1/demo/inject-email` | demo user only. `{from, subject, snippet}` adds a demo inbox message (docs/13). |
| POST | `/v1/demo/reset` | demo user only. Restores the seed (docs/13). |
| GET | `/v1/home` | Next meeting (60 min window), its attendees' open loops, counts. |
| GET | `/v1/people/:id` | Person card. |
| GET | `/v1/people/recent` | Recent counterparts for session picker. |
| POST | `/v1/sessions` | Start live session `{counterpartHint?}`. |
| POST | `/v1/sessions/:id/commit` | Save reviewed items. |
| POST | `/v1/notes` | Quick note: body is PCM (`application/octet-stream`) up to 30 s; returns review items. |
| POST | `/v1/promises/:id/close/prepare` | Build draft: recipient, subject, body, file candidates. |
| POST | `/v1/promises/:id/close/send` | Send prepared draft (after undo window). |
| POST | `/v1/promises/:id/close/cancel` | Discard prepared draft. |
| POST | `/v1/ask` | Text question; returns up to 3 lines with the source, only from saved records. (Should) |
| POST | `/v1/ask/audio?personId=` | PCM question (hold-to-ask on S6), same answer. (Should) |
| GET | `/v1/sessions/:id/review` | Pending review items (resume after reconnect or restart). |
| POST | `/v1/sessions/:id/discard` | Drop an unsaved session (live or review only). |
| POST | `/v1/unlink` | Remove this device; the last device also revokes the Google token. |
| GET | `/link`, POST `/link/claim` | web. Companion sign-in and code entry (server-rendered). |
| GET | `/privacy` | web. Privacy page (docs/11). |
| GET | `/preview/*` | web. Browser preview (glasses build on a mock bridge). |
| POST | `/v1/verify/run` | Trigger verifier for this user now. |
| DELETE | `/v1/me` | Delete all user data and revoke Google token. |
| GET | `/healthz` | no auth. |
| GET | `/r/:token` | web, no account (D49). Receipt page: the agreed items with first names only, "Confirm all", a fix per item. `noindex`, `no-referrer`, `no-store`, 30 GET / 10 POST per IP per minute. 404 when the token is unknown, malformed or older than 30 days. |
| POST | `/r/:token/confirm` | web, no account. Confirms every item not yet answered (303 back to the page). |
| POST | `/r/:token/fix` | web, no account. Form `{item, text}` (1-140 chars). Once per item: their own promise is applied at once; yours and the meeting wait for your tap. |
| POST | `/v1/receipt-items/:id/accept` | Accept a counterpart's fix to your promise (note plus a new due date when the fix names one) or the meeting (noted, calendar unchanged). Once. |
| POST | `/v1/receipt-items/:id/decline` | Keep yours; the ledger does not change. Once. |
| POST | `/v1/promises/:id/nudge/prepare` | Draft a polite reminder for a late promise they owe, as a reply in the latest thread (D49). |
| POST | `/v1/promises/:id/nudge/send` | Send it (after hold + 2 s undo on the lens); the promise stays open. Cancel uses `/close/cancel`. |
| GET | `/v1/demo/receipt-link` | demo user only. The receipt link "emailed" to Omar, for the /preview guided demo (D49). |

## Data model (Drizzle, Postgres)

Postgres dialect only. Production: Neon Postgres. Local dev and tests: PGlite (`drizzle-orm/pglite`) when `DATABASE_URL` is empty (D25).

```
users            id uuid pk, email text unique, name text, tz text (from the primary Google calendar; fallback DEFAULT_TZ=Asia/Dubai),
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

Additions made during the build (2026-11-25):
- `session_items.kind` also allows `reschedule_draft` (the queued "note to Sara" item, D14).
- `pairings.pending_token_enc`: the device token, AES-GCM encrypted, held only until the glasses poll `/pair/status` once, then cleared.
- `promises.closed_by` (`user` | `verifier`): the verifier never reopens or changes a promise the user closed (docs/07 §4).
- `drafts.user_id` added and `drafts.promise_id` made nullable, so reschedule drafts (not tied to a promise) use the same table.

Additions for zero-touch and Handshake Receipt (2026-11-26, migration `0001_receipts`, D48/D49):
- `session_items.kind` also allows `receipt` (the "Send receipt to <name>" Review row).
- `promises.note text null`: the counterpart's fix, once applied (theirs) or accepted (yours). Cleared after 30 days like quotes.
```
receipts         id uuid pk, user_id fk, person_id fk, session_id fk null, token_hash char(64) unique (SHA-256 of a
                 192-bit random token; the token itself is never stored), gmail_message_id text null,
                 created_at, expires_at (created_at + 30 days; retention deletes the row and its items)
receipt_items    id uuid pk, receipt_id fk cascade, kind enum('meeting','user_owes','counterpart_owes'),
                 label text (as shown to the counterpart, first names only), promise_id fk null, meeting_id fk null,
                 status enum('pending','confirmed','fixed'), fix_text text null (max 140), responded_at null,
                 acceptance enum('none','pending','accepted','declined','applied'), decided_at null
```

Encryption: `google_refresh_token_enc` with AES-256-GCM using `TOKEN_ENC_KEY` from env.

Retention: `session_items.quote` and `promises.quote` max 200 chars. Discarded/uncommitted sessions deleted after 24 h. Quotes purged after 30 days.

## Glasses app internals

```
src/main.ts          boot: waitForEvenAppBridge (or MockBridge + preview when no Even app) -> App.start()
src/app.ts           router: screen stack, render diffing (rebuild on screen change, textContainerUpgrade
                     otherwise), input dispatch, root exit, demo/link actions
src/bridge/          Bridge interface; RealBridge (SDK 0.0.16); MockBridge (tests and /preview)
src/screens/         one class per screen: { view(): View; onInput(i); onHoldArmed(); onHoldEnd(r); onLive(m) }
src/live-controller.ts  live session on the glasses: socket, mic, transcript tail, cards, reconnect
src/ui/layout.ts     builds the 3-container PageSpec; fit(text, maxChars); header(parts) joins
                     left-aligned parts with ' | ' (no right alignment: proportional font, D23)
src/net/api.ts       fetch wrapper with timeout 8 s, bearer token, typed responses (zod)
src/net/live.ts      WebSocket client: hello, binary PCM, JSON messages, reconnect with backoff
                     (mic: bridge.audioControl + App.setAudioSink; Quick Note caps audio at 30 s)
src/state/store.ts   app state; persist keys via bridge.setLocalStorage: deviceToken, demo,
                     lastHome, pendingReview
```

Input normalization: map SDK events to `{type:'tap'|'double'|'up'|'down'|'holdStart'|'holdEnd'|'menu', itemId?}`. Treat CLICK value `undefined` as tap. Long press arrives on `sysEvent`, the rest on `textEvent` of the body container. On Home and Person, `holdStart` is emitted only after a 400 ms debounce; a `menuItemClickEvent`, a FOREGROUND_ENTER (4) or a release inside that window cancels it (D16).

Resume: never rebuild or re-arm the mic on FOREGROUND_ENTER (4) or FOREGROUND_EXIT (5), because they also fire around the contextual menu (D15). Detect resume with `document.visibilitychange` (becoming visible), the live WebSocket closing, and cold boot. On resume: rebuild the current screen from persisted state, re-open the live socket if a session was live, re-arm the mic with the same source.

## Deployment

- Server: Render free web service (`render.yaml`, native Node 22 runtime, health check `/healthz`, migrations on start; D43). One instance, `PORT` from env, HTTPS by platform. Free instances spin down after 15 min idle; the lens covers the cold start (D44). The `Dockerfile` builds the same server for any Docker host.
- DB: Neon Postgres (free tier). Production never uses PGlite or the local disk (Render's disk is ephemeral).
- Demo-video alternative: the local server behind a Cloudflare quick tunnel (D45, docs/HUMAN_TODO.md).
- Companion web: HTML templates rendered by the server (`/link`, `/privacy`), so the OAuth redirect URI is on the same origin.
- Domain: we own no domain. Use the platform's HTTPS subdomain (for example `<service>.onrender.com`) as `PUBLIC_BASE_URL`. Set `VITE_API_BASE_URL` and `VITE_WS_URL` to the same origin and rebuild, so `scripts/write-app-json.ts` updates the whitelist. Add `${PUBLIC_BASE_URL}/v1/oauth/google/callback` to the Google OAuth redirect URIs and set `GOOGLE_REDIRECT_URI` to it.
- For local device testing, glasses dev server runs on the laptop LAN IP (`evenhub qr --url http://<lan-ip>:5173`) and the server can be on localhost via the LAN IP (add `http://<lan-ip>:8787` to the dev whitelist only).

## Configuration (env)

See `.env.example`. Required in production (server fails fast naming the variable): `DATABASE_URL`, `PUBLIC_BASE_URL`, `SESSION_SECRET`, `TOKEN_ENC_KEY`. Integration keys stay optional (D31): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `ANTHROPIC_API_KEY`, `DEEPGRAM_API_KEY`; without them the server runs demo-only and logs what is disabled. Other optional: `NODE_ENV`, `PORT` (8787), `TRUST_PROXY_HOPS`, `DEFAULT_TZ` (Asia/Dubai), `DEMO_ENABLED`, `CLAUDE_FAST_MODEL`, `CLAUDE_SMART_MODEL`, `DEEPGRAM_MODEL` (nova-3), `NOTION_TOKEN`, `NOTION_DATABASE_ID`, `PRIVACY_CONTACT`. An empty `DATABASE_URL` means local PGlite. Glasses build (public values, baked into the client): `VITE_API_BASE_URL`, `VITE_WS_URL`.
