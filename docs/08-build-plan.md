# 08 - Build Plan (Nov 25 - Nov 29, 2026)

Deadline: 2026-11-29 19:59 UTC (21:59 Cairo). Internal freeze: Nov 29 12:00 Cairo. Submitted by: Nov 29 16:00 Cairo.

Plan principle: build thin vertical slices that work end to end in the simulator, then deepen. Demo mode (seeded data, no Google) must work from Day 2 so the demo never depends on live services.

## Roles (adapt to team size)

| Role | Owner | Scope |
|---|---|---|
| A - Glasses | web developer | `apps/glasses`: screens, router, input, mic capture, live socket client, MockBridge browser preview |
| B - Voice and AI | AI teammate | Deepgram proxy, detectors, prompts, extraction, verifier, eval set and runner |
| C - Backend and Google | backend teammate | Fastify, DB, pairing, OAuth, Calendar/Gmail/Drive services, ledger, deploy |
| D - Demo and docs | anyone (can be shared) | Demo Google account and seed data, README, video, feature requests, DoraHacks form |

With 2 people: A+D and B+C. With 1 person: follow the day order strictly and skip all Should items.

Contracts first: `packages/shared` (API payloads, live socket messages, card types) is written on Day 1 morning by C with A and B reviewing, then frozen. Changes need a message in the team chat.

## Day 1 - Wed Nov 25: skeleton and first slice

Goal: in the simulator, Home renders from the server, Listen streams mic audio to the server, the server logs live transcripts.

- [C] pnpm monorepo, TS config, eslint/prettier, vitest, `.env.example`, `.gitignore` (include `.env`, `SECRETS.local.md`).
- [C] `packages/shared`: zod schemas for REST payloads, `LiveClientMsg`, `LiveServerMsg`, `Card` union (`conflict`, `slot_ok`, `status`), `ReviewItem`.
- [C] Fastify server: `/healthz`, CORS + OPTIONS, request ids, config validation, Drizzle schema and first migration (Postgres dialect; PGlite when `DATABASE_URL` is empty), demo user seed from `docs/13-demo-seed.md`.
- [C] Pairing endpoints and device tokens; demo session endpoint.
- [A] Scaffold `apps/glasses` from the official `asr` template. Write `app.json` (`package_id: app.hshk.handshake`, `edition: 202601`, permissions: network + g2-microphone). `scripts/write-app-json.ts` writes the network whitelist from `VITE_API_BASE_URL`.
- [A] Bridge wrapper, input normalizer, router, 3-container layout helper, screens S0 PAIR, S1 HOME (static), S2 LIVE.
- [A] Root double tap calls `shutDownPageContainer(1)`. Contextual menu wired.
- [A] Verify in the `.d.ts` and simulator, then log in docs/12: meaning of events 4/5 (D15), long press vs menu event sequence (D16), `speakerRole` presence (D22).
- [B] Deepgram live proxy: WebSocket route `/v1/live`, `hello` auth, binary PCM forward, transcripts back to client (throttled).
- [B] Local script: stream a WAV file (16 kHz mono) to `/v1/live` for testing without the simulator.
- [D] Create the demo Google account and seed it exactly as `docs/13-demo-seed.md` (calendar, Drive files, people).

Done when: simulator shows Home; Listen shows `REC` and live transcript text from the laptop mic; double tap shows the exit dialog.

## Day 2 - Thu Nov 26: conflict check end to end (headline feature)

Goal: say "Tuesday at three works" in the simulator and get a correct CONFLICT card with free alternatives in under 3 s.

- [C] Google OAuth web flow and `/link` page (Sign in with Google, code entry). Encrypted refresh token storage.
- [C] Calendar service: now-event and counterpart resolution, slot check, day free-gap computation, create event (no invites), patch to send invites. `DemoGoogleAdapter` with the same interface, seeded from `docs/13-demo-seed.md`. Demo-only endpoints `/v1/demo/advance`, `/v1/demo/inject-email`, `/v1/demo/reset` (docs/13).
- [B] chrono-node pre-filter, scheduling detector prompt and tool, decision rule, dedupe, card builder, latency logging.
- [B] Start eval set: 20 scheduling transcripts (see docs/09).
- [A] Screens S3 CONFLICT, S3b toast, S4 SLOT OK; card handling from the socket; option selection sends `action`; toast results.
- [A] Persist device token and current screen; resume logic (re-open socket, re-arm mic).
- [All] Integration test in demo mode, then with the real demo Google account.

Done when: the hero flow A in docs/02 works in the simulator in both demo mode and live Google mode.

## Day 3 - Fri Nov 27: promises, review, close

Goal: end a session and save promises; close a promise with a real Gmail send.

- [B] Commitment detector (live), final session extraction (smart model), Quick Note extraction, exact-quote check.
- [B] Eval set: 20 commitment transcripts; first eval run with numbers.
- [C] Session commit endpoint: write promises, meetings, send invites, reminder events. Home endpoint with next meeting and open loops. Person endpoint.
- [C] Close flow: Drive candidate search, `draft_email` call, Gmail draft create, send, delete.
- [A] Screens S5 REVIEW, S6 PERSON, S7 CLOSE, S8 UNDO (text countdown `Sending in 2` / `Sending in 1`, tap cancels), S10 RECEIPT, S9 QUICK NOTE (hold to talk, release to process).
- [D] Write README draft, privacy page text, 5 feature requests draft.

Done when: flows B, C and D in docs/02 work end to end with the live demo Google account. No email can be sent without a hold plus 2 s.

## Day 4 - Sat Nov 28: verify, polish, eval, preview

Goal: everything a judge sees is reliable and measured.

- [B] Verifier job (every 5 min and on app open), fulfillment judgement, evidence links. Flow E works.
- [B] Eval runner final: precision, recall, direction accuracy, scheduling precision, latency p50/p90 -> `eval/results.json` and a table in the README.
- [C] Deploy server (Railway/Render/Fly) + Postgres. Production `app.json` whitelist. Relink demo account on production. Error handling and the S12 messages.
- [A] UX polish: measure lines with `font-measurement`, brightness levels, hint copy, truncation. Test with ring-only input if hardware is available.
- [A] Should: browser preview `apps/web/preview` with MockBridge and demo data (judges can try without glasses).
- [C or B] Should: Ask (S11) if time allows. Notion mirror if time allows.
- [All] Bug bash: run the full demo script 3 times in a row without a failure.

Done when: demo script runs cleanly 3 times in a row on the deployed server; eval numbers are in the README.

## Day 5 - Sun Nov 29: ship

- 09:00-12:00 Cairo: last fixes only. Freeze at 12:00.
- [A] `pnpm --filter glasses build` and `evenhub pack ... -o handshake.ehpk`; attach to a GitHub release.
- [D] Record the video (simulator capture via automation screenshots or screen recording of the simulator window, plus a phone/laptop shot of the calendar and Gmail). Edit to under 3:00. Upload (YouTube unlisted + Drive mirror).
- [D] Final README, feature requests file, "What existed before Nov 23" section, demo-mode instructions.
- [D] DoraHacks submission form: repo link, video link, short description, track 04, feature requests. Submit by 16:00 Cairo.
- After submission: verify the BUIDL page renders, links work, repo is public.

## Daily routine

- 10:00 Cairo: 15-minute sync. Each person: done, next, blocked.
- 22:00 Cairo: merge to `main`, run `pnpm test`, run the demo script once, note the result in `docs/STATUS.md`.

## Definition of done (every feature)

- Works in the simulator in demo mode and with live Google.
- Has at least one unit test for its core logic.
- Handles timeouts and shows a clear S12 message.
- No secrets or PII in logs.
- Lens text fits (no overflow on body).

## Cut list (in this order if behind schedule)

1. Notion mirror.
2. Ask (S11).
3. Browser preview.
4. Alternative free slots in the conflict card (keep only "Book anyway + note" and "Keep existing", with the cursor on "Keep existing").
5. Verifier for `counterpart_owes` (keep `user_owes`).
Never cut: conflict card, review and save, close with hold and undo, demo mode, root exit contract, README eval numbers.
