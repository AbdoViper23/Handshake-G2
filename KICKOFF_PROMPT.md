# Kickoff prompts for Claude Code

Paste these into Claude Code in order, from the repository root. Wait for each to finish and review the result before the next. One prompt per role is also provided for parallel sessions.

---

## Prompt 0 - Setup (run once)

```
Read CLAUDE.md and every file in docs/ in numeric order. Do not write code yet.

Then:
1. Install the Even Hub Claude Code plugin if it is not installed: run /plugin marketplace add even-realities/everything-evenhub and /plugin install everything-evenhub, or tell me to run them if you cannot.
2. Summarize in 10 bullets: what we are building, the judging weights, the track rule, the hard rules, and the Day 1 goals from docs/08.
3. List anything in the docs that is contradictory or that you need verified, especially items marked VERIFY in docs/05.
4. Note: .env and SECRETS.local.md are intentionally blocked for you. Use .env.example for variable names. Never print or commit secrets.
```

## Prompt 1 - Day 1 foundation (role C, or single developer)

```
Implement the Day 1 tasks for role C from docs/08-build-plan.md:
- pnpm monorepo per the layout in CLAUDE.md (apps/glasses, apps/server, apps/web, packages/shared), strict TypeScript, eslint, prettier, vitest, root scripts (dev, test, eval, build).
- packages/shared: zod schemas and types for the REST API and live socket messages described in docs/04, and the Card and ReviewItem types used by docs/03.
- apps/server: Fastify with @fastify/cors (handle OPTIONS preflight, allow Authorization header), request ids, config.ts validating env with zod (fail fast naming the variable, but allow DEMO_ENABLED to run without Google, Anthropic or Deepgram keys), Drizzle schema exactly as docs/04 with the first migration, /healthz, pairing endpoints, device tokens (store only a hash), POST /v1/demo/session with the demo user seeded per docs/13-demo-seed.md. Database: Postgres dialect only, PGlite (drizzle-orm/pglite) when DATABASE_URL is empty.
- A DemoGoogleAdapter interface stub (implemented on Day 2).
- Unit tests for pairing code expiry and token hashing.
Commit in small steps with clear messages. At the end, print how to run it and what is left for Day 2.
```

## Prompt 2 - Day 1 glasses app (role A)

```
Implement the Day 1 tasks for role A from docs/08-build-plan.md.
- Scaffold apps/glasses from the official template: npx degit even-realities/evenhub-templates/asr apps/glasses. Record this in README under "What existed before Nov 23".
- Read node_modules/@evenrealities/even_hub_sdk type definitions and resolve every VERIFY item in docs/05 (event type field name in textEvent, speakerRole presence, list container fields, border radius spelling). Update docs/05 and docs/12 open questions with what you found.
- Write app.json per docs/05 (package_id app.hshk.handshake, edition 202601, name Handshake, version 0.1.0, min_sdk_version matching the installed SDK, entrypoint index.html, permissions network and g2-microphone only, supported_languages en). Generate the network whitelist with scripts/write-app-json.ts from VITE_API_BASE_URL (docs/12 D17).
- Build src/bridge (typed wrapper over the SDK plus a MockBridge with the same interface), src/router.ts, src/ui/layout.ts (3-container layout from docs/03), input normalizer (treat CLICK undefined as tap; long press on sysEvent), and screens S0 PAIR, S1 HOME (static data first), S2 LIVE.
- Root double tap calls shutDownPageContainer(1). Contextual menu items from docs/03, re-sent on every rebuild.
- Mic: audioControl(true, AudioInputSource.Glasses) on Listen, forward audioEvent.audioPcm to the live socket client as binary frames, stop on End.
- Persist deviceToken and current screen with bridge.setLocalStorage; rebuild on resume.
- Tests with MockBridge: root exit contract, input normalization.
Run it in evenhub-simulator and tell me exactly what to check.
```

## Prompt 3 - Day 1 voice pipeline (role B)

```
Implement the Day 1 tasks for role B from docs/08-build-plan.md and docs/06 (Deepgram section):
- WebSocket route /v1/live on the server: first message {type:"hello", token, sessionId} authenticates; binary frames are PCM s16le 16 kHz mono forwarded to Deepgram live (nova-3, interim_results, utterance_end_ms=1000, endpointing=300, smart_format, diarize, keyterm for counterpart name and company). Use the ws package directly.
- Send throttled transcript messages to the client (max 2 per second). KeepAlive every 5 s when idle, CloseStream on end. Session grace of 120 s on disconnect.
- Utterance assembler: join is_final segments until speech_final or UtteranceEnd; emit utterances with speaker labels.
- scripts/stream-wav.ts: streams a 16 kHz mono WAV file to /v1/live in 100 ms chunks for testing without the simulator.
- In demo mode without DEEPGRAM_API_KEY, use a FakeStt that emits the scripted demo conversation from docs/13-demo-seed.md (and eval/cases transcripts) so the full pipeline can run offline.
- Unit tests for the utterance assembler.
```

## Prompt 4 - Day 2 conflict check (all roles, after Day 1 merges)

```
Implement Day 2 from docs/08-build-plan.md end to end: Google OAuth web flow and the /link page (apps/web), encrypted refresh tokens, the Calendar service from docs/06 (now-event counterpart resolution, slot conflict check, free-gap alternatives, create event with sendUpdates none, patch to send invites), the DemoGoogleAdapter seeded exactly per docs/13-demo-seed.md (plus the demo-only endpoints advance, inject-email, reset), the scheduling detector exactly as docs/07 (chrono-node pre-filter, Claude fast model forced tool call, zod validation, thresholds, dedupe, parallel day fetch, latency logging), and glasses screens S3 CONFLICT, S3b toast and S4 SLOT OK from docs/03 with option actions over the socket.
Add the 20 scheduling eval cases described in docs/09 and a first version of eval/run.ts.
Definition of done: saying "Tuesday at three works for me" in the simulator shows the conflict card with Free 4:00 PM and Free 5:00 PM (cursor on 4:00) in under 3 seconds in demo mode and with the real demo Google account. Report measured latency.
```

## Prompt 5 - Day 3 promises, review, close

```
Implement Day 3 from docs/08: commitment detector (live), final session extraction with the smart model, exact-quote check, Quick Note (POST /v1/notes with PCM, Deepgram pre-recorded), session commit (promises, meetings, invites, reminders), Home and Person endpoints, Close flow (Drive search, draft_email tool, Gmail draft create, send after undo window, cancel), and screens S5 REVIEW, S6 PERSON, S7 CLOSE, S8 UNDO, S9 QUICK NOTE, S10 RECEIPT from docs/03.
Critical: email is sent only after a long press of at least 600 ms on S7 followed by a 2 second undo window; a tap during undo cancels. Write the unit test for this first.
Add 20 commitment eval cases and extend eval/run.ts with precision, recall and direction accuracy.
```

## Prompt 6 - Day 4 verify, deploy, polish

```
Implement Day 4 from docs/08: the verifier job and judge_fulfillment tool (docs/07), evidence links, deployment config for Railway or Render with Postgres (Dockerfile or nixpacks, health check, migrations on start), production app.json whitelist, S12 error states, text-fit pass using the font-measurement skill on every screen, and simulator automation scripts that capture screenshots of every screen into docs/screenshots/.
If time remains: browser preview (apps/web/preview with MockBridge and demo data), then Ask (S11).
Run the full eval and write the README Evaluation section from eval/results.json. Then run the demo script from docs/10 three times and report any failure.
```

## Prompt 7 - Day 5 ship

```
Prepare the submission per docs/10: final README (all 13 sections), feature requests section, build disclosure, privacy page, version 1.0.0 in app.json, build and pack handshake.ehpk, verify no secrets in the repo history and in apps/glasses/dist (run the grep checks from docs/09), and produce a final checklist with every item from docs/10 marked done or not done.
```

---

## Parallel sessions (optional)

Run one Claude Code session per role in separate git worktrees or branches (`feat/glasses`, `feat/voice`, `feat/backend`). Each session starts with Prompt 0, then its role prompt. Merge to `main` at the 22:00 Cairo daily checkpoint. `packages/shared` is owned by role C; other roles request changes instead of editing it directly.
