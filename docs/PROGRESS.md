# PROGRESS (master checklist)

Re-read this file and CLAUDE.md at the start of every phase and after any context compaction.
Format: `- [ ] ID title | acceptance | verify`. Log at the bottom: `time | id | commit | result`.

Global verify: `pnpm typecheck && pnpm lint && pnpm test` (all workspaces).

## P1 Foundation
- [x] P1.1 Monorepo | pnpm workspaces (apps/glasses, apps/server, apps/web, packages/shared), strict TS, eslint, prettier, vitest, root scripts dev/build/test/typecheck/lint/eval/check:env/e2e/pack | `pnpm typecheck && pnpm lint && pnpm test`
- [x] P1.2 check:env | scripts/check-env.ts prints only set/unset per .env.example name | `pnpm check:env`
- [x] P1.3 shared contracts | zod for every REST payload, LiveClientMsg, LiveServerMsg, Card union, ReviewItem | `pnpm --filter @handshake/shared test`
- [x] P1.4 Server core | Fastify, CORS+OPTIONS (Authorization), request ids, zod config fail-fast naming var, demo works with empty env, /healthz | `pnpm --filter @handshake/server test` (config + healthz tests)
- [x] P1.5 DB | Drizzle schema per docs/04, migrations run on PGlite (and Postgres via DATABASE_URL) | db test on PGlite
- [x] P1.6 Pairing (M1) | 6-digit code, 10 min expiry, single use, 5/min/IP rate limit on claim, hashed device tokens | pairing unit tests
- [x] P1.7 Demo | /v1/demo/session, seed loader per docs/13, /v1/demo/advance, inject-email, reset (demo user only, 403 otherwise) | demo route tests
- Done when: server boots with empty .env in demo mode; unit tests pass.

## P2 Glasses shell
- [x] P2.1 Scaffold | from official asr template (record in README), Vite+TS, SDK installed | `pnpm --filter @handshake/glasses build`
- [x] P2.2 VERIFY SDK | resolve docs/05 VERIFY items from .d.ts; update docs/05 + docs/12 Q3/Q4, D15 | docs diff
- [x] P2.3 app.json | scripts/write-app-json.ts from VITE_API_BASE_URL; edition 202601, name Handshake, network + g2-microphone | `pnpm write:app-json` + test
- [x] P2.4 Bridge | typed wrapper over SDK + MockBridge, identical interface | typecheck + tests
- [x] P2.5 Input normalizer | CLICK undefined => tap; long press via sysEvent; menu | unit test
- [x] P2.6 Router + layout | screen stack, 3 containers (hdr/body/ftr), header ` | ` join, DEMO prefix | unit tests
- [x] P2.7 Text fit | measurement helper per font-measurement skill; every string fits | unit test
- [x] P2.8 S0 PAIR | polls /pair/status 2 s, tap = demo mode | MockBridge test
- [x] P2.9 S1 HOME | from /v1/home, variants A/B | MockBridge test
- [x] P2.10 S2 LIVE | REC timer, transcript tail ≤500 ms updates, counters | MockBridge test
- [x] P2.11 Menu items 1-6 re-sent on every rebuild (M10) | test
- [x] P2.12 Root exit | double tap on root => shutDownPageContainer(1) | critical test #2
- [x] P2.13 Persistence + resume | setLocalStorage token/screen; resume on visibilitychange/socket close/cold boot, never 4/5 | unit test
- [x] P2.14 Long-press debounce 400 ms | cancel on menu/4/release | critical test #9
- [x] P2.15 Simulator screenshot of Home | `npx evenhub-simulator ... --automation-port 9898` | PNG in docs/screenshots or HUMAN_TODO

## P3 Live pipeline (M2)
- [x] P3.1 /v1/live WS | hello auth, binary PCM, JSON msgs, 15 s ping | integration test
- [x] P3.2 Deepgram proxy | canonical params docs/06, KeepAlive 5 s, CloseStream | unit test with fake WS server
- [x] P3.3 Utterance assembler | join is_final until speech_final/UtteranceEnd, speaker labels | unit test
- [x] P3.4 FakeStt | scripted docs/13 conversation, S0=Omar | unit test
- [x] P3.5 120 s grace + resume same sessionId | test
- [x] P3.6 scripts/stream-wav.ts | streams 16k mono WAV in 100 ms chunks | run against server (live smoke in HUMAN_TODO if no key)
- [x] P3.7 E2E skeleton tests/e2e/hero.test.ts | client receives transcript msgs | `pnpm e2e`

## P4 Conflict check (M3, headline)
- [x] P4.1 GoogleAdapter interface + DemoGoogleAdapter (calendar/gmail/drive) | seed per docs/13 | tests
- [x] P4.2 Real googleapis adapter | same interface, fixture tests | tests
- [x] P4.3 Conflict rules | overlap, adjacency not conflict, all-day, declined, transparent | critical test #3
- [x] P4.4 Free slots | canonical docs/06 rule; seed gives 16:00 & 17:00 | critical test #8
- [x] P4.5 Counterpart from now-event | test
- [x] P4.6 chrono pre-filter + time resolution | critical test #4 | unit
- [x] P4.7 Claude client + FakeClaude | forced tool, zod, 1 retry, timeouts | unit
- [x] P4.8 Scheduling detector | thresholds 0.75, dedupe (5 min, booked slot), parallel day fetch, 60 s cache, latency log | unit
- [x] P4.9 Card builder + actions | option order D14, cursor default, create event sendUpdates none | critical test #7
- [x] P4.10 S3 CONFLICT, S3b toast, S4 SLOT OK | MockBridge tests
- [x] P4.11 E2E: conflict card Free 4:00/5:00, choose 4:00, no invite, latency logged | `pnpm e2e`

## P5 Promises and Review (M4, M5, M6)
- [x] P5.1 Commitment detector live + merge by dedupe_key | unit
- [x] P5.2 Final extraction (smart, report_scheduling_list) | unit
- [x] P5.3 Quote integrity | critical test #5
- [x] P5.4 Quick Note POST /v1/notes (PCM, Deepgram prerecorded or FakeStt) + S9 | test
- [x] P5.5 S5 REVIEW toggle, Flip owner (menu 6), hold save | MockBridge test
- [x] P5.6 Session commit | promises, meetings, invites only for kept meetings, reminders, reschedule draft item | test
- [x] P5.7 E2E: save 1 meeting + You owe deck by Thu + Omar owes intro | `pnpm e2e`

## P6 Close (M8)
- [x] P6.1 No-send-without-hold test FIRST | critical test #1
- [x] P6.2 Drive name-only search top 3 | test
- [x] P6.3 draft_email tool + {{FILE_LINK}} | test
- [x] P6.4 Gmail drafts create/send/delete (real + demo) | test
- [x] P6.5 S7 CLOSE (real To/Subj/first line/file, swipe files), S8 countdown, S10 RECEIPT keep rate | MockBridge tests
- [x] P6.6 E2E: deck email sent once only after hold + countdown | `pnpm e2e`

## P7 Verifier (M9)
- [x] P7.1 Gmail searches per docs/06, judge_fulfillment, close at ≥0.8 with evidence, never reopen manual | unit
- [x] P7.2 Job every 5 min + on app open + /v1/verify/run | test
- [x] P7.3 E2E: inject-email closes Omar intro, Home shows it | `pnpm e2e`

## P8 Home, Person, Ask (M7, S1)
- [x] P8.1 /v1/home next meeting 60 min + open loops + counts | test
- [x] P8.2 /v1/people/:id, /v1/people/recent, S6 PERSON | test
- [x] P8.3 E2E: advance {days:2} shows deck late | `pnpm e2e`
- [x] P8.4 (Should S1) Ask /v1/ask + S11, answer only from data | test

## P9 Eval
- [x] P9.1 30 scheduling + 30 commitment cases (negatives, non-native) | count check
- [x] P9.2 eval/run.ts metrics, latency, results.json, markdown table | `pnpm eval`
- [x] P9.3 Live run with Claude if key set, else "pending live run" in HUMAN_TODO | results.json

## P10 Web companion
- [x] P10.1 /link (Google start, code entry, success, one-time recording notice) | test
- [x] P10.2 /privacy per docs/11 | test
- [x] P10.3 (Should S3) /preview 576x288 canvas, MockBridge, keyboard | Playwright smoke

## P11 Hardening
- [x] P11.1 S12 errors for every external failure; timeouts on all calls | tests
- [x] P11.2 Structured logs no PII; rate limits; DELETE /v1/me | tests
- [x] P11.3 Text-fit pass on every screen/state | test enumerating screens
- [x] P11.4 Screenshots scripts/sim-shots.ts (simulator) or /preview via Playwright → docs/screenshots | PNGs
- [x] P11.5 (Should S2) keep-rate weekly line on Home B | test
- [x] P11.6 (Should S4) Notion mirror when NOTION_* set | fixture test

## P12 Packaging and docs
- [x] P12.1 Production build + `pnpm pack` → handshake.ehpk | file exists
- [x] P12.2 Dockerfile + railway.json, migrations on start, health check | docker build (if available)
- [x] P12.3 README 13 sections (docs/10), numbers only from real runs | review
- [x] P12.4 Feature requests, build disclosure, privacy page | review

## P13 Final QA
- [x] P13.1 Clean clone in /tmp: install, build, test, typecheck, lint, e2e, eval, pack | all green
- [x] P13.2 Secret scan of history + apps/glasses/dist | critical test #6
- [x] P13.3 Walk docs/10 demo script against /preview + e2e | notes
- [x] P13.4 HANDOFF.md + final commit "docs: handoff"

## Critical tests (docs/09)
- [x] CT1 No send without hold ≥600 ms + 2 s undo; tap during undo => cancel
- [x] CT2 Root exit => shutDownPageContainer(1)
- [x] CT3 Conflict detection: overlap, adjacent, all-day, declined, transparent
- [x] CT4 Time resolution: "Tuesday at three" on Wed => next Tue 15:00; "tomorrow morning" => 10:00
- [x] CT5 Quote integrity drops non-substring quotes
- [x] CT6 Token safety grep on apps/glasses/dist
- [x] CT7 Conflict cursor default on first free alt (or Keep)
- [x] CT8 Seed free slots = 16:00, 17:00
- [x] CT9 Long-press debounce
- [x] CT10 Scripted demo end to end with FakeStt, S0 = Omar

## docs/10 submission checklist
- [x] SC1 Repo README complete, license file (repo publishing = HUMAN_TODO: local only)
- [x] SC2 No secrets in history
- [x] SC3 .ehpk built; app.json valid (edition 202601, no "Even" in name, version 1.0.0, only used permissions)
- [ ] SC4 Demo video (HUMAN_TODO)
- [x] SC5 Demo mode works without any account
- [ ] SC6 Production server up, /healthz, demo account relinked (HUMAN_TODO)
- [x] SC7 README eval numbers match eval/results.json
- [x] SC8 Feature requests in README
- [ ] SC9 DoraHacks form (HUMAN_TODO)
- [ ] SC10 BUIDL page check (HUMAN_TODO)

## Quality gates
- [x] QG1 typecheck, lint, unit, e2e, eval harness green from clean clone
- [x] QG2 Zero secrets in git history and apps/glasses/dist
- [x] QG3 app.json valid, whitelist generated from config
- [x] QG4 Root exit test + no-send-without-hold test pass
- [x] QG5 Every lens string fits per font helper
- [x] QG6 Demo mode works with empty .env
- [x] QG7 Docs match code

## Log
- 11-25 02:53 | P1 | 1feb0b4 | foundation done: 33 unit tests green, server boots with empty .env in demo mode (healthz ok), migrations on PGlite. Postgres path untested locally (no Postgres here) -> HUMAN_TODO
- 11-25 03:05 | P1-review | b079b78 | 5 review findings fixed (XFF spoof, prod PUBLIC_BASE_URL, log query strip, token expiry, standup ids) + gap tests
- P2 | 68c62ad | glasses shell: 22 tests (root exit, normalizer, debounce, menu per rebuild, upgrade-vs-rebuild, D15); simulator runs here, docs/screenshots/sim-pair.png captured via real SDK bridge
- 11-25 03:14 | P2-review | b5e5369 | 9 findings fixed (stale replace, failed-swap send, S8 resume-send, double start, menu while live...) + 13 tests
- P3 | 532827d | live pipeline: WS hello/PCM/resume, Deepgram client vs fake WS server, FakeStt, grace, stream-wav verified live against local server; e2e skeleton green. /v1/home + people built early (P8.1/8.2 server side). Live Deepgram smoke -> HUMAN_TODO (no key)
- 11-25 06:32 | P3-review | 2d9cd39 | 9 findings fixed incl. CRITICAL crash on malformed sessionId, hello-close leak, Deepgram reconnect, discard; 9 regression tests
- 11-25 06:39 | P4 | b715bb6 | conflict check e2e green: card Free 4:00/5:00 cursor 0, book 4:00 no invite, dedupe; server pipeline latency logged (<3 s in test, FakeClaude). Structured outputs instead of forced tools (D33). Live commitment detector + final extraction also done (P5.1-5.3)
- 11-25 06:44 | P5 | 62f7253 | commit (invites only on save, reminders, drafts never sent, flip), quick note (demo + Deepgram prerecorded), e2e through review/save/home green
- 11-25 06:50 | P4-review | 1da973d | 9 findings fixed (offset-less ISO, superseded meeting double invite, latency budget, action expiry...) + 9 tests
- P6 | 3d953f9 (+e58d0dc test typing) | close: prepare/send/cancel, atomic single send, e2e flows C+D green (late deck, hold, countdown, one email, receipt 2/2). Q8 resolved (D37). Added pnpm verify gate.
- 11-25 06:53 | P7 | cd51883 | verifier + job + on-open + run endpoint; e2e flows A-E all green (9 e2e tests). Demo works with empty .env end to end.
- 11-25 06:54 | P8 | 457692d | ask (Should S1) + person tests; advance flow covered by e2e flow C
- 11-25 06:57 | P5/6-review | 9c05a5d | 8 findings fixed (retry duplicates, real retry on lens, past reminders, Gmail timeout double send, draft leaks, regex, stuck notes) + D38; 7 regression tests
- 11-25 07:00 | P9 | 2c32711 | eval harness green on FakeClaude (harness-only numbers, liveClaude:false); live Claude run pending key -> HUMAN_TODO
- 11-25 07:07 | P10 | 6bcbcef+ae3f4f9 | /link OAuth + code form + notice, /privacy, unlink, DELETE /v1/me, /preview canvas with keyboard + Playwright e2e (docs/screenshots/preview-conflict.png)
- 11-25 07:14 | P11 | 90bfaac+b6dbcb2 | text-fit pass all screens, API rate limit, Notion mirror, preview demo controls, 17 screenshots via pnpm shots
- 11-25 07:18 | P12 | bf131f1 | README 13 sections, LICENSE, Dockerfile+railway.json (docker build untested: no docker), handshake.ehpk packed (114 KB), dist secret test
- 11-25 07:21 | P13 | clean clone in scratchpad: install --frozen-lockfile, build, typecheck, lint, test (181), e2e (11), eval, pack all green; secret scan history + dist clean
- 11-25 11:33 | P10-12-review | 5ce841a | retention job, unlink revoke, scope check, D40; docs aligned with code (QG7). README claims no eval numbers; results.json labeled FakeClaude (SC7). Simulator verified end to end on the real SDK.
- HANDOFF | final | docs/HANDOFF.md written; open items are HUMAN_TODO only (SC4, SC6, SC9, SC10: video, deploy, DoraHacks, BUIDL check)
