# 12 - Decisions and Risks

Record of decisions (ADR style). Add new entries at the bottom with date, decision, reason.

## Decisions

D1. Track 04 (AI Assistants & Work). Track 01 and the crypto tracks are crowded with near-identical apps. Track 04 had 4 builds on Nov 24 and none in our space. Track 04 apps fit the use case (Calendar, Gmail, Drive, Claude).

D2. Headline feature is the live conversation conflict check, not a meeting brief. The organizers' own example is "a short brief before your next meeting", so a brief is table stakes. Live conflict handling plus a two-way promise ledger with auto-verification is not offered by Conversate, Halliday, or any hackathon build we found.

D3. Claude as the LLM. Claude is a Track 04 app, so using it strengthens eligibility. Gemini is not in Track 04 and is excluded.

D4. Deepgram nova-3 for STT. The platform requires us to bring our own STT. Deepgram gives low-latency streaming, diarization and keyterm boosting. On-device options are not reachable from the WebView. We will ask organizers to confirm STT counts as infrastructure.

D5. No FHE. FHE adds value only when encrypted matching happens on a server against a shared database. Our design has no biometric database at all, so FHE would add complexity and demo risk with no privacy gain. Mention only as research direction if a judge asks.

D6. No voice recognition or face recognition. Identity comes from Calendar attendees (the meeting happening now), recent people, or the user saying a name. Biometrics add legal risk (UAE PDPL, GDPR, BIPA), contradict the Even Realities privacy brand, and are unreliable in noisy rooms.

D7. Pairing code plus companion page for Google sign-in. Google sign-in does not work in the WebView and there is no system-browser deep link.

D8. Text containers with a `>` cursor instead of list containers. Lists cannot update in place and have no styling; text gives full control and flicker-free updates.

D9. Invites only on Review. Creating events silently during the session (no invites) and sending invites on Review keeps the conversation flow fast and avoids surprising the other person.

D10. Drive links instead of attachments. Metadata scope is enough for search and links; downloading files needs a broader restricted scope.

D11. Postgres via Drizzle. Simple hosted options (Neon/Railway), works with one server instance.

D12 (2026-11-25). Demo seed lives in `docs/13-demo-seed.md` as the single source of truth. Reason: the seed was only in `SECRETS.local.md`, which agents cannot read. KICKOFF_PROMPT.md and docs/08 point to docs/13.

D13 (2026-11-25). Time zone. The demo user is Asia/Dubai (+04:00). A real user's tz always comes from the primary Google calendar; `DEFAULT_TZ=Asia/Dubai` is only a fallback. Eval cases keep their own `now` offsets.

D14 (2026-11-25). Conflict card (S3) order and default. Order: free alternative 1 (default highlight), free alternative 2, "Book <time> anyway + note to <attendee>", "Keep <existing>, skip". The cursor never starts on a double-booking (Hard rule 3: safe default). "Book anyway" creates the event with `sendUpdates: 'none'` and queues a minimal reschedule draft that appears in Review as its own item and is never sent automatically. M3 includes only that draft; C1 stays the fuller assistant. docs/03 is the source of truth for gestures (swipe moves, tap chooses, double tap dismisses). Detector dedupe also skips a slot already booked in the session.

D15 (2026-11-25). Resume detection. Never rebuild or re-arm the mic on FOREGROUND_ENTER (4) or FOREGROUND_EXIT (5); they also fire around the contextual menu. Resume is detected by `document.visibilitychange`, WebSocket close, and cold boot. The meaning of 4/5 gets verified in the `.d.ts` on Day 1 and recorded here.

D16 (2026-11-25). Long press vs menu gesture. On Home (and Person) a long press starts Quick Note (or Ask) only after a 400 ms debounce. A `menuItemClickEvent`, event 4, or a release inside the window cancels it. Quick Note is also menu item 3. Behavior gets verified in the simulator and logged here.

D17 (2026-11-25). No owned domain. `hshk.app` is removed. `PUBLIC_BASE_URL` (for example a Railway subdomain) is the single origin for API, WebSocket and web pages. The lens shows its host plus `/link`. `scripts/write-app-json.ts` writes the `app.json` network whitelist at build time from `VITE_API_BASE_URL`.

D18 (2026-11-25). Drive search is name-only (`name contains`), no `fullText`, under `drive.metadata.readonly`.

D19 (2026-11-25). Deepgram parameters are canonical in docs/06: model=nova-3, encoding=linear16, sample_rate=16000, channels=1, interim_results=true, utterance_end_ms=1000, endpointing=300, smart_format=true, diarize=true, keyterm (counterpart name and company), mip_opt_out=true. CLAUDE.md refers to docs/06 instead of listing them.

D20 (2026-11-25). Free-slot rule is canonical in docs/06: same day, working hours 09:00-19:00 in user tz, same duration, sorted by distance from the proposed time, max 2. Added so the docs/13 seed gives exactly 16:00 and 17:00: candidates start on a whole hour, and a distance tie goes to the later slot.

D21 (2026-11-25). `report_scheduling_list` is defined in docs/07 as `{ meetings: ReportScheduling[] (maxItems 3) }`, reusing the `report_scheduling` item schema.

D22 (2026-11-25). Speaker attribution for MVP. No energy heuristic. Direction comes from (a) wording in the LLM prompt, (b) SDK `speakerRole` if it exists in the `.d.ts`, as a hint only, and (c) the user's fix on Review: contextual menu item 6 "Flip owner" flips the highlighted item's direction. Nowhere do we claim S0 is the user.

D23 (2026-11-25). Header layout. No right-aligned elements, because the font is proportional. The header is one left-aligned line with ` | ` as the separator, for example `REC 02:14 | Omar (Acme)`. The same rule applies to body lines: no column alignment with spaces; use ` - `. In demo mode the header starts with `DEMO | `.

D24 (2026-11-25). Undo is a text countdown only (`Sending in 2`, `Sending in 1`), no image ring. Image refresh is about 800 ms, too slow for a 2 s animation.

D25 (2026-11-25). Database is Postgres dialect only. Local dev and tests use PGlite (`drizzle-orm/pglite`) when `DATABASE_URL` is empty; production uses Postgres (Neon or Railway). No SQLite, so there is one schema and one migration set.

D26 (2026-11-25). Eval seeds: 3 scheduling and 3 commitment cases are included. Targets stay 30 each (docs/09).

D27 (2026-11-25). Even Hub CLIs. Global `npm install -g` failed with `EACCES` (system-owned npm prefix), so `@evenrealities/evenhub-cli` and `@evenrealities/evenhub-simulator` are root devDependencies, run with `npx evenhub ...` and `npx evenhub-simulator ...`.

D28 (2026-11-25). Isolated demo users. Every `POST /v1/demo/session` creates its own demo user (internal email `demo-<uuid>@demo.handshake.local`, display name Karim Hassan) seeded from docs/13, with its own in-memory DemoGoogleAdapter world. Reason: judges trying the demo at the same time must not see each other's bookings or sends. The demo Gmail "from" address stays `karim@demo.handshake.local`.

D29 (2026-11-25). Demo users always use FakeStt (the scripted docs/13 conversation, driven by incoming audio), even when `DEEPGRAM_API_KEY` is set. Linked users always use Deepgram. Claude is real whenever `ANTHROPIC_API_KEY` is set, for demo and linked users; FakeClaude (deterministic rules) only without a key. Reason: the demo must be reproducible without a microphone (browser preview, judges), and the header always says `DEMO`.

D30 (2026-11-25). All-day events never count as conflicts, even when opaque. Reason: precision first (docs/02 metrics: false conflict cards are worse than missed ones); all-day entries are mostly holidays, travel or reminders.

D31 (2026-11-25). Production config. `PUBLIC_BASE_URL` is required when `NODE_ENV=production` (with `DATABASE_URL`, `SESSION_SECRET`, `TOKEN_ENC_KEY`). Google, Anthropic and Deepgram keys stay optional even in production: without them the server runs demo-only and logs which integrations are disabled (CLAUDE.md: keep demo mode working). `TRUST_PROXY_HOPS` (default 1 in production, 0 otherwise) controls which `X-Forwarded-For` hops are trusted, so clients cannot spoof their IP past the rate limits. Request logs keep only the path, never query strings (pairId).

D32 (2026-11-25). Glasses shell details. `package_id` stays `app.hshk.handshake` (an identifier, not a domain claim). `apps/glasses/app.json` is generated by `scripts/write-app-json.ts` and committed with the localhost default; builds regenerate it. Menu: "End session" also shows on the conflict and slot cards (they are part of the live session). Double tap on S2 LIVE is ignored, so a running recording is never hidden behind Home (REC must stay visible); tap or menu ends it. Ask (S11) starts only from a hold on Person; a hold on Home is always Quick Note. A long press that starts within 600 ms of a tap is treated as the system menu gesture and ignored, and a hold-to-confirm (Review save, Close send) also needs no menu event or FOREGROUND event during the press.

D33 (2026-11-25). Claude integration uses structured outputs, not forced tool calls. Claude Sonnet 5.5 returns 400 on `tool_choice` `tool`/`any`, and Haiku 5.5 / Sonnet 5.5 reject non-default `temperature`, so docs/06 "force the tool, temperature 0" was not possible. `client.messages.parse` + `zodOutputFormat` gives schema-valid JSON validated with zod; one retry on validation failure, then "no result". Fast tier runs `effort: low` with thinking disabled for the live latency budget.

D34 (2026-11-25). S4 SLOT OK keeps the cursor on "Book" as docs/03 shows. Booking is an explicit tap, creates the event with `sendUpdates: 'none'` (no one is notified until Review save) and is reversible; auto-dismiss still defaults to not booked.

D35 (2026-11-25). Who owes whom without speaker identity (D22). The commitment prompt tells Claude that a speaker who calls the counterpart's company "our" / "my team" is the counterpart, uses SDK `speakerRole` only as a hint, and lowers confidence when unsure (Review "Flip owner" fixes mistakes). FakeClaude applies the same cue deterministically. The scripted demo relies on it ("our ops team").

D36 (2026-11-25). Live scheduling details. The chrono pre-filter also triggers on spoken hours ("at three", "do four") because chrono does not parse number words, and it prefers an explicit weekday over "next week" for the calendar prefetch. Cards are deduped for a slot shown in the last 5 minutes or already booked in the session. A dismissed or timed-out card leaves the meeting in Review unchecked (confidence capped at 0.6).

D37 (2026-11-25). Flow C demo timing: the seed has "Acme follow-up with Omar" at now + 2 days + 10 min, so `advance {days: 2}` shows the right-moment Home (next meeting with Omar, deck 1d late, Omar owes intro). It does not affect the Tuesday conflict or its free slots.

D38 (2026-11-25). Review save semantics. A meeting booked live but unchecked on Review is deleted again (`sendUpdates: 'none'`; nobody was ever invited). Each item is marked kept as soon as its record exists, so a retry after a partial failure never duplicates promises, events or invites; a missing reminder is reported on the toast instead of failing the promise. When items fail, the session returns to review and the lens stays on S5 with only the remaining items. Reminders that would fall in the past (due today after 09:00) are set for the next quarter hour. A Gmail send that errors is checked against Sent before the draft becomes sendable again, so a timeout can never lead to a second email. Discard works only on live or review sessions.

D39 (2026-11-25). Verifier cost and safety. The app-open run is throttled to the same 5 minutes as the job, all triggers share one in-flight run per user, and a "not fulfilled" verdict is cached per newest candidate email, so Claude is asked again only when a new email arrives. The Gmail search starts at the conversation (session start), not the Review save. Candidate emails go to the judge as JSON data (subject, snippet, attachment names from the message parts, never bodies), so an email cannot fake prompt structure. Ask answers are accepted only when their source label is one of the records given.

D40 (2026-11-25). Privacy promises enforced in code. An hourly retention job deletes unsaved sessions (live, review, discarded) after 24 h, clears quotes after 30 days and deletes demo visitors after 24 h. Unlinking the last device revokes and drops the Google token. `DELETE /v1/me` also deletes audit rows. Google sign-in links nothing unless Calendar, Gmail and Drive scopes were all granted. Notion is a single shared database, so demo visitors are never mirrored. The pairing claim marks the code first, then mints the device (no orphan devices).

D41 (2026-11-25). Lens UX redesign (docs/UX-AUDIT.md). docs/03's three fixed containers become a header, up to six stacked content blocks and a footer, so brightness can carry hierarchy and decision blocks can be framed; still text containers only (D8), still no images (D24). The lens copy moves to `apps/glasses/src/ui/copy.ts` and supersedes the example copy in docs/03 where they differ. Additive live protocol for perceived latency: `checking` and `counts.last`; `ReviewRes.heard` for Quick Note. First-run onboarding (3 cards, persisted). No server copy or behavior changed beyond these messages.

D42 (2026-11-26). Free-tier LLM option: `LLM_PROVIDER=anthropic|openrouter` (default `anthropic`, so the hard-rule default stays Claude). Every AI call goes through the one `LlmClient` interface with zod-validated JSON; `OpenRouterClient` uses chat completions with `response_format: json_schema` plus the schema in the system prompt, and the same contract as `ClaudeClient` (one deadline, one retry on invalid output, null after). `OPENROUTER_MODEL` pins a model; when empty the server picks a current `:free` model with JSON output from `GET /api/v1/models` at first use (no hardcoded model id that may disappear; Google models skipped for the Track 04 rule). A 429 (status or an error inside a 200 body) is never retried: the client cools down until `Retry-After`/`X-RateLimit-Reset` (5 s to 24 h, default 60 s) and fails every call at once with `LlmRateLimited` meanwhile, because failed requests count toward the free daily cap. The lens shows S12 lines (`AI limit reached. No answer. Try later.` on Ask, `... Not checked. Try later.` once per cool-down in a live session). OpenRouter is a Track 04 app; its free models are not Claude, so a demo on OpenRouter must name the model. `pnpm eval` stays Claude/FakeClaude.

D43 (2026-11-26). Deployment: Render free web service plus Neon free Postgres replaces Railway (`render.yaml` replaces `railway.json`). Native Node runtime, build installs dev dependencies (`NODE_ENV=development` for the install only) and builds the glasses bundle for `/preview`; start runs `tsx src/index.ts`, which migrates before listening. Env vars are listed by name only (`sync: false`). Production never touches the local filesystem for state: `openDb` refuses a PGlite fallback when `NODE_ENV=production`, and Neon's pooled host gets `prepare: false`. Keep-alive during judging: cron-job.org hits `/healthz` every 10 minutes (docs/HUMAN_TODO.md).

D44 (2026-11-26). Cold start on the lens. Render free spins down after 15 minutes idle and takes about a minute to wake. At boot the app probes `/healthz`; no answer within 3 s shows `WAKING UP` / `Waking up the server...` and retries with backoff (2, 4, 8, then 15 s pauses; one probe waits up to 15 s because a waking server holds the request open) for up to 90 s, then the root screen shows its normal offline state. Double tap skips the wait. Only at boot: later requests keep their own timeouts and S12 lines.

D45 (2026-11-26). Demo-video alternative: run the server locally and expose it with a free Cloudflare quick tunnel (`cloudflared tunnel --url http://localhost:8787`), with `PUBLIC_BASE_URL`, `VITE_API_BASE_URL`, `VITE_WS_URL` and `TRUST_PROXY_HOPS=1` set to the tunnel and `app.json` regenerated. No cold starts while recording; the URL changes on every run, so the Google redirect URI must be added each time.

D46 (2026-11-26). Thread replies. Every email we draft (Close now; receipts and nudges later; also the reschedule draft) goes as a reply in the latest Gmail thread with that person when one exists: `GmailPort.lastThreadWith(email)` finds the newest message to or from them (drafts excluded), and `threaded()` sets the draft's `threadId`, `In-Reply-To` (its Message-ID), `References` (its References plus its Message-ID) and `Re: <thread subject>`. No thread, no usable Message-ID, or a failed lookup falls back to a new email; a lookup failure never blocks a draft. The lens still shows the real To, Subject (now the `Re:` one) and first line. The demo adapter stores Message-IDs and threads, and the seed adds Omar's "Coffee this week" (docs/13), so the demo deck email is `Re: Coffee this week`; existing tests that pinned the old subject were updated to the reply subject.

D47 (2026-11-26). Verification visible on the lens. `PromiseView.evidenceLabel` names the proof and its date: `Omar's email, Nov 27` (their mail closed it), `your email, Nov 18` (your mail, sent from Close or found by the verifier), `marked kept, <date>` without a link. Home's context line is `Kept: <object> | <evidence>`; Person shows the latest kept item (`PersonRes.keptItems`, newest first) above the keep rate. The first time the app opens or resumes after the verifier closed a promise, a 2.5 s `KEPT` toast says it once per promise per device (ids persisted in `hs.seenKept`). The /preview guided demo shows the toast and then the Home line. All new strings are in the text-fit gallery (`person-kept`, `verified-toast*`, worst-case long values).

D48 (2026-11-26). Zero-touch agreement: "the conversation is the interface". While a conflict or free-slot card is open, a mutual agreement in the following utterances (one speaker proposes, the other accepts; or a joint "let's do X" the other confirms) settles it with no gesture. `report_scheduling_live` adds `resolves_card_option_id` and `agreement_type` (mutual / one_sided / none); only mutual with confidence >= 0.8 resolves (docs/07 1b). It books an offered free slot, or a new agreed time only when the calendar shows it free, through the same code as the tap (`sendUpdates: 'none'`, invites only on Review save). Never "Book anyway" (a double booking), keep/skip, or anything that sends email. A 6 s toast `Heard: 4:00 PM agreed | Booked | Tap to undo`; the undo deletes the event, drops the meeting and shows the same card again, which then never books itself. `ZERO_TOUCH=on|off` (default on) on the server plus a persisted contextual-menu switch on the glasses (sent as a `settings` message after every connect). **Hard rule 3 amended with the owner's approval**: a calendar event may be created without a gesture only in this case (mutually agreed free slot, no invite, 6 s undo, Review still confirms); email and invites still need a hold/confirm. The docs/13 script gains Omar's "Four works for me." (line 4), FakeStt/FakeClaude produce the mutual agreement for it, and the server/e2e/hero tests now book 4:00 with no gesture, undo it, then book it by tap. Risk R12: a false "mutual" books a slot the user did not want; mitigations are the 0.8 threshold, precision-first eval target (>= 0.95), the visible toast with undo, the Review step (dropping the item deletes the event), and the off switch.

D49 (2026-11-26). Handshake Receipt, a two-sided agreement. Review gets a last row "Send receipt to <name>" (default on when the counterpart's email is known, not counted in "Save k of n?"). On the existing hold-to-save, after every other item is saved, one plain-text email goes to the counterpart as a reply in the latest thread (D46): the meeting, what the user will do with due dates, what the counterpart will do, the link `<PUBLIC_BASE_URL>/r/<token>`, the "created with Handshake from notes taken during the conversation" line and /privacy. It is built from what the session actually saved (`promises.source_session_id`, `meetings.created_from_session_id`), so a retry after a partial failure still lists everything. Nothing is stored if the send fails. `/r/:token` is served by the server's web routes (apps/web templates): 192-bit token, SHA-256 only in `receipts`, 30-day expiry (retention deletes the receipt and its answers), per-IP limits (30 GET, 10 POST a minute), `noindex` + `no-referrer` + `no-store`, first names only, "Confirm all" and one 140-character fix per item, each item answered once. A fix to their own promise is applied at once (`promises.note`, plus the due date chrono-node finds in it); a fix to the user's promise or the meeting waits as `acceptance: pending` until the user taps accept on S13 (a meeting fix never moves the calendar). Home and Person show "Omar confirmed the agreement" / "Omar changed: ...". Nudge: a late counterpart promise (past due, or undated and older than 2 days) gets a polite template reminder in the same thread through S7/S8 (hold + 2 s undo), and stays open. Demo: the receipt goes to the demo adapter (which keeps sent bodies in memory), and /preview adds "Omar opens his receipt and confirms" (a simulated POST to `/r/<token>/confirm`). docs/11 and /privacy describe the counterpart's side; /privacy now also names OpenRouter (D42). Risk R13: a receipt annoys or confuses the counterpart; mitigations: off with one tap on Review, plain text, one email per save, nothing without the hold, clear sender line.

## Risks

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | STT errors on names and times in noisy settings | Medium | High | Deepgram keyterms with counterpart name and company; chrono-node; confidence thresholds; Review step |
| R2 | False conflict cards annoy users | Medium | High | Precision-first prompt, threshold 0.75, dedupe, eval negatives |
| R3 | Latency above 3 s | Medium | Medium | Parallel Calendar fetch, day cache, fast model, keep-alive clients |
| R4 | Google OAuth Testing-mode token expiry (7 days) during judging | High | Medium | Relink demo account on Nov 29; demo mode always available; clear relink message |
| R5 | Android WebView suspension kills socket and mic | Medium | Medium | Resume logic, 120 s server session grace, demo on simulator/iOS |
| R6 | Speaker attribution wrong (who owes whom) | Medium | Medium | Wording-based direction in prompt + SDK speakerRole hint if present; user flips direction on Review with menu item "Flip owner" (D22). No energy heuristic. |
| R7 | Organizers consider Deepgram outside the track | Low | High | Ask early; fallback: phone-mic plus a Track 04 provider (OpenAI/ChatGPT transcription) behind the same STT interface |
| R8 | Simulator differs from hardware (fonts, gestures) | Medium | Low | Keep text short, test on hardware if any team member has G2 |
| R9 | Scope creep | High | High | Cut list in docs/08; Must items only until Day 3 end |
| R10 | Secret leaked to GitHub | Low | High | `.gitignore`, grep test, rotate keys immediately if leaked |
| R11 | Another team ships a similar idea late | Medium | Medium | Ship the measured eval, polished demo, and live Google integration that late entrants will lack |
| R12 | Zero-touch books a slot from a false "mutual" agreement (D48) | Low | Medium | Confidence >= 0.8, precision-first eval, free slots only (never book anyway or email), 6 s undo toast, Review drop deletes the event, ZERO_TOUCH off switch |
| R13 | A receipt email confuses or annoys the counterpart (D49) | Low | Low | One tap unchecks it on Review, one plain-text email per save, says who sent it and why, no account, 30-day expiry |

## Open questions (track answers here)

- Q1. STT provider as infrastructure in Track 04? Answer: (pending)
- Q2. Demo Google account acceptable for the video? Answer: (pending)
- Q3. Exact `speakerRole` availability in SDK 0.0.16 `.d.ts`? Answer: present on `AudioEvent` (`self`/`other`/`unknown`) plus `direction`; algorithm-based, hint only (docs/05).
- Q4. Exact field name for event type inside `textEvent`? Answer: `eventType`; CLICK arrives as `undefined`, and in the simulator taps arrive on `sysEvent` (docs/05).
- Q5. `package_id` is `app.hshk.handshake`, the reverse of a domain we do not own (D17). Keep it as a plain identifier or rename? Answer: kept as a plain identifier (D32).
- Q6. Does the `app.json` whitelist need a separate entry for the WebSocket origin (`ws://` / `wss://`), or does the `http(s)://` origin cover it? D17 whitelists only the origin of `VITE_API_BASE_URL`. Answer: (check in simulator on Day 1)
- Q7. S4 SLOT OK puts the cursor on "Book" (tap books without invite). Hard rule 3 says defaults on confirm screens are the safe option. Move the cursor to "Skip"? Answer: keep the cursor on "Book" (D34).
- Q8. Flow C "two days later, 10 minutes before the follow-up with Omar": the booked follow-up is next Tuesday (6 days after a Wednesday start), and the deck is due Thursday. `advance {days: 2}` gives `1d late` but no Omar meeting within 60 minutes. Pick: advance to Tuesday (deck `5d late`), seed an extra Omar meeting, or let `/v1/demo/advance` accept a target time. Answer: seed an Omar meeting at now + 2 days + 10 min (D37).
- Q9. S0 PAIR line `1. Open  <host>/link` must fit about 42 characters. Platform subdomains can be long. Pick a short service name, or show the URL on its own line. Answer: (decide at deploy; with Render, a short service name gives `<name>.onrender.com/link`)
