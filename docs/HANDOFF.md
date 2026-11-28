# HANDOFF (2026-11-25)

Handshake was built in one long autonomous session, phase by phase, from `docs/PROGRESS.md`. Each phase was reviewed by an independent review agent and its confirmed findings were fixed (`chore: phase N review fixes` commits). This page is what the team needs to take it from here.

## What works (and how to see it)

All Must items (M1-M10) work end to end in demo mode, with an empty `.env`.

| See it | Command |
|---|---|
| Everything green (typecheck, lint, 266 unit/integration tests, 11 e2e including the Playwright guided demo) | `pnpm verify` |
| The product works: flows A-E through the real glasses app and server | `pnpm e2e` (see `tests/e2e/hero.test.ts`) |
| Landing page, then the browser preview (guided demo, free mode, gesture pad) | `pnpm --filter @handshake/glasses build && pnpm --filter @handshake/server start`, open <http://localhost:8787/> |
| Simulator (verified here with the real SDK: pair, demo, conflict card, booking, review; see `docs/screenshots/sim-*.png`) | `pnpm dev`, then `npx evenhub-simulator http://localhost:5173` (tap = demo mode) |
| Screenshots of every screen | `pnpm shots` writes `docs/screenshots/*.png` |
| Eval harness | `pnpm eval` (FakeClaude without a key; real Claude with `ANTHROPIC_API_KEY`) |
| Package for G2 | `pnpm run pack` writes `handshake.ehpk` (note: `pnpm pack` is pnpm's own command) |
| Which env vars are set (booleans only) | `pnpm check:env` |
| Secret scans | `pnpm secret-scan --staged`, `--history`, `--dir apps/glasses/dist` |

Should items done: S1 Ask (text and hold-to-ask audio), S2 keep rate (Home variant B and receipts), S3 browser preview (canvas, keys, demo controls, Playwright test), S4 Notion mirror (fixture-tested).

## UX changes (2026-11-25, second session)

Full review and before/after scores: [docs/UX-AUDIT.md](UX-AUDIT.md).

- **Lens layout engine** (`apps/glasses/src/ui/layout.ts`): a view is a dim header, stacked content blocks and a dimmer footer. Each block is its own text container, so brightness carries hierarchy (primary 4, context 3, hints 2) and decision blocks get a rounded frame (Conflict, Review, Close, Person, Who?). Geometry depends only on the block structure, so cursor moves, timers, counters and the undo bar are `textContainerUpgrade` calls; a rebuild happens only on a screen or structure change.
- **Copy system** (`ui/copy.ts`): every lens string, one footer grammar (`Tap choose | Swipe move | 2x later`, gestures always in the order Tap, Swipe, Hold, Release, 2x), header mode words, word-safe truncation that protects suffixes (`... - 12d late`), recipients and file names wrapped instead of cut. Cursor `▶`, checkboxes `■`/`□`, undo bar `━─` (glyphs checked in the simulator render lab).
- **New states:** 3-card onboarding after demo entry or pairing (persisted `hs.onboarded`, skippable), "Google account linked" toast, "Starting the demo..." and "Starting to listen..." at once, Live shows "Checking your calendar for Tue..." when a date is heard and "Caught: deck by Thu" for 5 s without taking focus, "Booking Omar..." in place on the card, "RELEASE TO SEND" while the hold is held, a draining undo bar, Quick Note "Thinking..." and the heard line on its Review, "Hold ask again" on Ask, named S12 headers (NOT DONE, NOT SAVED, NOT SENT, OFFLINE, WAITING).
- **Conflict card names who gets booked:** `Book Omar at 4:00 PM`, `Book 3:00 anyway, note to Sara`, `Keep Sara, don't book`; the toast says what did not change ("Sara's meeting stays as it is").
- **Server (additive only):** live message `checking` (sent when the pre-filter finds a date, cleared with `text: null`), optional `last` on `counts` (the caught label), optional `heard` on the Quick Note review response. Server strings were not changed; the lens rewords one result line in `copy.ts` (`CARD.resultLine`).
- **Browser preview** (`src/preview.ts`): lens at 2x with LVGL advance widths per text run, frames and firmware glyphs drawn as on the lens, glasses frame, gesture pad that works on a phone (press-and-hold button), contextual menu, guided demo (13 steps of the docs/13 conversation with captions and one "why it matters" line, highlighting the gesture to press), free mode, Reset demo.
- **Companion pages:** `/` landing page (pitch, hero GIF, Try the demo, privacy link), `/link` with numbered steps, large code input, success and error states and the recording notice, readable `/privacy`.
- **Assets:** `docs/media/hero.gif` (`tsx scripts/make-gif.ts`, simulator frames, nearest-neighbor 2x), `docs/media/architecture.svg`, README updated.

Tools for the next UX pass:

| What | Command |
|---|---|
| Every lens state from fixtures (dev only, never in the build) | `pnpm --filter @handshake/glasses dev`, then `npx evenhub-simulator "http://localhost:5173/?gallery"` (tap = next) |
| Screenshots of all 104 states, simulator and preview | `npx tsx scripts/lens-shots.ts docs/screenshots/after [sim\|preview\|both]` |
| Contact sheets | `npx tsx scripts/contact-sheet.ts docs/screenshots/after/sim docs/screenshots/after/sheets/sim` |
| Glyph and border lab | `?gallery=lab` |

Screenshots: before `docs/screenshots/before/{sim,preview,sheets}`, after `docs/screenshots/after/{sim,preview,sheets}`.

Tests that changed: copy assertions in `apps/glasses/test/{app,close,review}.test.ts` and `tests/e2e/hero.test.ts` were updated to the new lens copy (every behavioral assertion, such as what is booked, sent or saved, is unchanged); `textfit.test.ts` and `layout.test.ts` were rewritten for the block layout and now measure all 77 gallery states; `tests/e2e/preview.test.ts` now completes the guided demo; `apps/server/test/conflict-flow.test.ts` and `web.test.ts` gained assertions for `checking`, `last` and the landing page.

Observed once: the hero e2e timed out on its first run right after a build under load, then passed 3 runs in a row. If it recurs, look at machine load before the code.

## Live run on a real account (2026-11-26, D50-D54)

Setup: local server, `LLM_PROVIDER=openrouter` with `nvidia/nemotron-3.5-lightning:free`, `CONVERSATION_SOURCE=script` (docs/13 dialogue, DEMO on the lens), the owner's real Google account linked at /link, `pnpm seed:google` in the calendar's zone (Africa/Cairo), `Acme_deck_v3` shared by link. Driver: `npx tsx scripts/live-flows.ts`.

| Step | Result on real Google |
|---|---|
| Pairing at /link, Google sign-in (Testing mode, test users) | works after adding the account as a test user |
| `seed:google` (6 events, idempotent, no invitations) | created, then updated on every rerun; no duplicates |
| Home: "Now with Omar", DEMO in script mode | pass |
| Flow A: conflict card "Tue 3:00 PM clashes with Sara", cursor on 4:00 | pass (its latency was not captured in this run; the driver records it in `docs/live-flows.json` on a full run) |
| "Tuesday at three works for me" (the busy time) | not booked automatically: pass |
| One-sided "let's do four" | waits: pass |
| Zero-touch: Omar's "Four works for me." | booked Tue 4:00 PM in the real calendar with no gesture, no invite (Omar `needsAction`), 1.6 s: pass |
| Undo tap | real event deleted: pass |
| Tap 4:00 | exactly one real event: pass |
| Promises, End, Review, hold (invites, receipt), Omar confirms, close, verifier | **not reached today**: the free tier's daily cap (50 requests) ran out; resumes after 00:00 UTC |

Second session (2026-11-28, same setup): run 1 passed every step through the save: conflict card, no automatic booking of the busy 3:00, one-sided "let's do four" waits, **zero-touch booked Tue 4:00 PM in the real calendar with no gesture and no invite**, undo deleted the real event, the tap booked it again, save sent the invite and **the receipt email from the real Gmail account** ("What we agreed today", a new thread because the Omar inbox had not sent "Coffee this week"). It also showed two real bugs, both fixed and tested (D55): the free model's end-of-session extraction swapped who owes what (the driver saved it, so that receipt listed wrong lines), and the verifier then counted Handshake's own receipt as evidence. Runs 2-4 stopped early on free-model timeouts and dropped kept-alive connections (fixed: one retry for OpenRouter network errors, retries for Google reads only); the last attempt timed out on the model itself (over 15 s) and was not repeated, to keep the daily cap. Receipt confirm from the Omar inbox, the deck close and the verifier on real Gmail remain to be run; the test account was reset afterwards (`/v1/dev/cleanup {"ledger":true}`: no test events, no test promises).

Differences from the demo adapter found and fixed (D54): connection reuse (5.4 s TLS handshakes on this network made Home time out), a longer timeout for free-model calls, spoken day and time over the free model's dates, a time of day required for a meeting card ("deck by Thursday" had become a card), the seed in the calendar's own zone, discarding a session deletes its live bookings (a stray test event stayed in the calendar; cleaned up), skip reasons logged.

Not measured yet: Deepgram accuracy and end-to-end latency with speech (needs `CONVERSATION_SOURCE=mic` and someone speaking into the simulator microphone; no WAV recordings exist and none are synthesized).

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
3. Deploy to Render + Neon (`render.yaml`, D43; steps and the cron-job.org keep-alive in docs/HUMAN_TODO.md; the Render build was never run here), then set the OAuth redirect URI. For the video, the local server behind a Cloudflare quick tunnel also works (D45).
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
8. **Lens URL length.** The S0 line `1. Open <host>/link` needs a short Render service name (docs/12 Q9). The pair screen splits the line when it is too wide.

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
