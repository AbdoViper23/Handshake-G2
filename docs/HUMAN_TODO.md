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
