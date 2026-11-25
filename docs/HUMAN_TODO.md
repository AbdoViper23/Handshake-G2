# HUMAN TODO

Things the coding agent could not do or verify (no keys, no hardware, no accounts). Each item says why and how to check it.

## Keys and accounts
- [ ] Create `.env` from `.env.example` and fill in the real values (never commit it). `pnpm check:env` prints which are set (true/false only).
- [ ] Google Cloud project, OAuth consent screen (Testing), test users, Web OAuth client with redirect URIs (docs/06 "Google Cloud setup").

## Live checks that need keys
- [ ] Postgres migration path: run `TEST_DATABASE_URL=<disposable postgres url> pnpm --filter @handshake/server test`. The suite skips this test when the variable is unset. Only PGlite was tested locally (no Postgres or Docker in the build environment).
- [ ] Deepgram live smoke test: with `DEEPGRAM_API_KEY` set, link a real account (or temporarily mark a user non-demo), then run `pnpm tsx scripts/stream-wav.ts --file <16 kHz mono WAV of the docs/13 dialogue> --token <device token>`. You should see transcripts and `UtteranceEnd`-driven cards. Not run: no key and no recorded WAV (we do not synthesize or store audio).
- [ ] Claude live check: with `ANTHROPIC_API_KEY` set, run `pnpm --filter @handshake/server test` (all fakes) and then `pnpm eval` (real Claude). Also say the docs/13 dialogue in the simulator with a linked account and confirm the conflict card and its latency in the server log (`scheduling card` lines with `totalMs`). Not run: no key.
- [ ] Google live check: link the demo Google account at `<PUBLIC_BASE_URL>/link`, start a session during "Coffee with Omar", confirm the event is created without invites and invites go out only after Review save. The real adapter was tested only against recorded-shape fixtures.
- [ ] Live eval: with `ANTHROPIC_API_KEY` set, run `pnpm eval`, then copy the table into the README "Evaluation" section and commit `eval/results.json`. The committed results are from FakeClaude (harness check only, `liveClaude: false`) and must not be quoted as Claude numbers. Iterate `apps/server/src/ai/prompts.ts` against the failures list until the docs/09 targets are met, or document the gap.

## Deploy (Railway, docs/04)
- [ ] Create a Railway project from this repo (Dockerfile + `railway.json` are ready; health check `/healthz`; migrations run on start). Add a Postgres plugin.
- [ ] Set env: `NODE_ENV=production`, `DATABASE_URL` (from the plugin), `PUBLIC_BASE_URL=https://<service>.up.railway.app` (keep the host short so `1. Open <host>/link` fits the lens, docs/12 Q9), `SESSION_SECRET` and `TOKEN_ENC_KEY` (`openssl rand -hex 32` each), Google, Anthropic, Deepgram keys, optional `PRIVACY_CONTACT`, Notion.
- [ ] Build arg for the glasses bundle: `VITE_API_BASE_URL=https://<service>.up.railway.app`, `VITE_WS_URL=wss://<service>.up.railway.app/v1/live`. Locally: set both in `.env`, run `pnpm run pack`, check `apps/glasses/app.json` whitelists that origin.
- [ ] Add `https://<service>.up.railway.app/v1/oauth/google/callback` to the Google OAuth client redirect URIs.
- [ ] Docker build was not run in the build environment (no Docker); first deploy is the check.

## Hardware and simulator checks
- [ ] On G2: ring-only use of every flow, R1 event mapping, long press vs the contextual menu (D16), what events 4/5 do on the device (D15), line fit and brightness on the real display, phone locked for 2 minutes during a session.
- [ ] Simulator with a microphone (`npx evenhub-simulator --list-audio-input-devices`, then `--aid`): a live session with a linked account and Deepgram.

## Submission (docs/10)
- [ ] Fill the Team section in README.md and push the repo to a public GitHub (this repo is local only by rule).
- [ ] Record the demo video (script in docs/10; the preview buttons give the "two days later" and "Omar sends the intro" moments; headers show DEMO in demo mode, say so in the narration).
- [ ] Relink the demo Google account within 7 days before judging (Testing-mode refresh tokens expire).
- [ ] Attach `handshake.ehpk` (`pnpm run pack` with the production `VITE_API_BASE_URL`) to a GitHub release.
- [ ] DoraHacks form: repo, video, short description (docs/10), Track 04, the 5 feature requests from README. Submit by Nov 29 16:00 Cairo, then check the BUIDL page logged out.
