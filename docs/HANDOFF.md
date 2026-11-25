# HANDOFF (2026-11-25)

Handshake was built in one long autonomous session, phase by phase, from `docs/PROGRESS.md`. Each phase was reviewed by an independent review agent and its confirmed findings were fixed (`chore: phase N review fixes` commits). This page is what the team needs to take it from here.

## What works (and how to see it)

All Must items (M1-M10) work end to end in demo mode, with an empty `.env`.

| See it | Command |
|---|---|
| Everything green (typecheck, lint, 184 unit/integration tests, 11 e2e) | `pnpm verify` |
| The product works: flows A-E through the real glasses app and server | `pnpm e2e` (see `tests/e2e/hero.test.ts`) |
| Browser preview with keyboard and demo buttons | `pnpm --filter @handshake/glasses build && pnpm --filter @handshake/server start`, open <http://localhost:8787/preview/> |
| Simulator (verified here with the real SDK: pair, demo, conflict card, booking, review; see `docs/screenshots/sim-*.png`) | `pnpm dev`, then `npx evenhub-simulator http://localhost:5173` (tap = demo mode) |
| Screenshots of every screen | `pnpm shots` writes `docs/screenshots/*.png` |
| Eval harness | `pnpm eval` (FakeClaude without a key; real Claude with `ANTHROPIC_API_KEY`) |
| Package for G2 | `pnpm run pack` writes `handshake.ehpk` (note: `pnpm pack` is pnpm's own command) |
| Which env vars are set (booleans only) | `pnpm check:env` |
| Secret scans | `pnpm secret-scan --staged`, `--history`, `--dir apps/glasses/dist` |

Should items done: S1 Ask (text and hold-to-ask audio), S2 keep rate (Home variant B and receipts), S3 browser preview (canvas, keys, demo controls, Playwright test), S4 Notion mirror (fixture-tested).

## What is mocked, and why

No API keys, hardware, Docker or Postgres were available while building. Everything external was built against the real API shape and tested with fixtures or fakes.

| Piece | In tests and demo mode | Real implementation (untested live) |
|---|---|---|
| Claude | FakeClaude (`apps/server/src/ai/fake.ts`), deterministic rules | `ai/claude.ts`: structured outputs (D33) |
| Speech-to-text | FakeStt plays the docs/13 script, paced by audio frames | `stt/deepgram.ts` (live) and `stt/prerecorded.ts` (notes), tested against a fake WebSocket server and a fake fetch |
| Google Calendar, Gmail, Drive | DemoWorld (`demo/world.ts`), in memory per demo user | `google/real.ts`, tested against a local fixture HTTP server; OAuth in `google/oauth.ts` |
| Notion | fake fetch | `integrations/notion.ts` |
| Postgres | PGlite (same dialect and migrations) | `DATABASE_URL`; one test runs only with `TEST_DATABASE_URL` |
| Glasses | MockBridge in tests and /preview | RealBridge over SDK 0.0.16, verified in the Even Hub simulator for S0 (`docs/screenshots/sim-pair.png`) |

Demo users always use FakeStt (D29). Claude is real for demo users too whenever a key is set.

## HUMAN_TODO

The full list with exact steps is in `docs/HUMAN_TODO.md`. In short:

1. Create `.env` from `.env.example`. Google Cloud setup per docs/06.
2. Live checks: Claude (`pnpm eval`, then put the table in the README), Deepgram (`scripts/stream-wav.ts`), Google (link the demo account, run flows A-E), Postgres (`TEST_DATABASE_URL`).
3. Deploy to Railway (Dockerfile and `railway.json` are ready; the Docker build was never run here), then set the OAuth redirect URI.
4. Hardware: ring-only use, events 4/5 and long press versus the menu on device (D15, D16), fit and brightness, phone locked.
5. Submission: README Team section, public GitHub repo, video, `.ehpk` release, DoraHacks form, relink the demo account within 7 days of judging.

## Known issues (highest risk first)

1. **Claude quality is unmeasured.** The prompts follow docs/07, but no real run happened. FakeClaude scores low (scheduling recall 0.41) because it is a rule-based stand-in, not because of the prompts. Run `pnpm eval` with a key before quoting any numbers, and iterate `ai/prompts.ts` on its failures list.
2. **Who-owes-whom without speaker identity.** Direction comes from wording ("our team", "I'll") and the SDK `speakerRole` hint (D22, D35). Real STT on a noisy table may flip directions. "Flip owner" on Review is the fix path.
3. **Device behaviors not seen on hardware.** Events 4/5, and the sequence of a long press around the contextual menu, are handled defensively (D15, D16) but were only verified in code and the simulator.
4. **The deployment path is untested.** The Docker build and real Postgres were never run.
5. **Single-instance assumptions.** Live sessions, demo worlds, rate limits and the verifier schedule are all in memory. A restart re-seeds demo worlds relative to the restart time.
6. **The preview font is an approximation.** The preview canvas uses a system font. The real fit is checked with `@evenrealities/pretext` (LVGL metrics) in `apps/glasses/test/textfit.test.ts`.
7. **Local dev database after a hard kill.** If the server is killed with SIGKILL, the local PGlite folder (`apps/server/.pglite`, dev data only) can fail to initialize ("PGlite failed to initialize properly"). Delete that folder and restart. Stop the server with Ctrl+C or SIGTERM.
8. **Lens URL length.** The S0 line `1. Open <host>/link` needs a short Railway host (docs/12 Q9). The pair screen splits the line when it is too wide.

## Decisions made during the build

All decisions are in `docs/12-decisions-and-risks.md`. The ones from this session:

- D28: isolated demo users.
- D29: FakeStt for demo users.
- D30: all-day events never conflict.
- D31: production config.
- D32: glasses shell details.
- D33: structured outputs instead of forced tools. Sonnet 5.5 rejects forced tool use, and these models reject temperature.
- D34: the S4 cursor stays on Book.
- D35: direction cues.
- D36: live scheduling details.
- D37: a Flow C seed meeting with Omar.
- D38: review save semantics and retries.
- D39: verifier cost and safety.
- D40: privacy promises enforced in code (retention job, unlink revokes Google, scope check).

## 15-minute review guide

**Role A (glasses):**
- `apps/glasses/src/app.ts`: router, render diffing, input dispatch, root exit.
- `src/input.ts`: normalizer, HoldTracker.
- `src/screens/close.ts`: hold, undo, send.
- `src/screens/review.ts`.
- `src/ui/layout.ts`.
- `src/ui/fit.ts`.
- Tests: `apps/glasses/test/{app,close,review,textfit}.test.ts`.
- Then run `pnpm shots` and look at `docs/screenshots/`.

**Role B (voice and AI):**
- `apps/server/src/live/pipeline.ts`: scheduling detector, cards, actions, commitments.
- `live/extraction.ts`.
- `ai/prompts.ts`.
- `ai/claude.ts`.
- `ai/fake.ts`.
- `stt/deepgram.ts`.
- Tests: `test/{scheduling,conflict-flow,review-p4,stt}.test.ts`.
- Then `eval/run.ts` and `eval/cases/`.

**Role C (backend and Google):**
- `apps/server/src/routes/*.ts`.
- `promises/{commit,close,verifier,ledger}.ts`.
- `google/real.ts`.
- `auth/pairing.ts`.
- `db/schema.ts`.
- `services.ts` (wiring).
- Tests: `test/{commit-notes,close,verifier,pairing,web,review-p56}.test.ts`.

**Role D (demo and docs):**
- `README.md`.
- `docs/13-demo-seed.md`.
- `docs/HUMAN_TODO.md`.
- `tests/e2e/hero.test.ts`, which reads like the demo script.
- Play the preview at `/preview/` with the demo buttons to rehearse the video.
