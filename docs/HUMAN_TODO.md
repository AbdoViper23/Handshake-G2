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

## Free-tier LLM: OpenRouter (optional, D42)
- [ ] Create a key at <https://openrouter.ai/keys>. Set `LLM_PROVIDER=openrouter` and `OPENROUTER_API_KEY` (in `.env` locally, in the Render dashboard in production). Default stays `anthropic`.
- [ ] Pick the model from the live list, not from memory (free models come and go):
  ```bash
  curl -s https://openrouter.ai/api/v1/models \
    | jq -r '.data[] | select(.id | endswith(":free")) | select(.supported_parameters | index("response_format")) | .id'
  ```
  Prefer one that also lists `structured_outputs`, and skip `google/*` models (Track 04: no Gemini). Set it as `OPENROUTER_MODEL` to pin it for the demo. If `OPENROUTER_MODEL` is empty, the server picks a free model with JSON output from that same list at first use and logs which one.
- [ ] Free models have per-minute and daily request caps (see OpenRouter's limits page), and failed requests count toward them. On a 429 the server pauses AI calls until the reset time and the lens shows `AI limit reached. ... Try later.` (S12). Live cards and Review then fall back to what was already caught; nothing is sent.
- [ ] Track note: OpenRouter is a Track 04 app, but its free models are not Claude. Say which model was used in the video or README if the demo runs on OpenRouter. `pnpm eval` still uses Claude (or FakeClaude) only.

## Deploy on Render + Neon (free, D43)
Render's free web service spins down after 15 minutes idle; the first request then takes about a minute (cold start). The lens shows `Waking up the server...` and retries for up to 90 s (D44). Render's disk is not persistent, so production always uses Neon Postgres (the server refuses to start with `NODE_ENV=production` and no `DATABASE_URL`).

Neon:
- [ ] Create a free project at <https://neon.tech> in a region close to the Render region (`render.yaml` uses Frankfurt, so pick AWS eu-central-1).
- [ ] Copy the connection string (Dashboard > Connect). Either the direct or the pooled (`-pooler`) host works (the server turns off prepared statements on the pooled one). Keep `?sslmode=require`. This is `DATABASE_URL`.
- [ ] Neon free compute suspends when idle and resumes in about a second; nothing to do.

Render:
- [ ] Push the repo to GitHub (see Submission), then in Render: New > Blueprint, pick the repo. It reads `render.yaml` (one free Node web service, health check `/healthz`, migrations run on start).
- [ ] Fill the env vars Render asks for (`render.yaml` lists names only): `DATABASE_URL` (Neon), `PUBLIC_BASE_URL=https://<service>.onrender.com` (keep the service name short so `1. Open <host>/link` fits the lens, docs/12 Q9), `SESSION_SECRET` and `TOKEN_ENC_KEY` (`openssl rand -hex 32` each), the LLM keys (`LLM_PROVIDER` plus `ANTHROPIC_API_KEY` or `OPENROUTER_API_KEY`/`OPENROUTER_MODEL`), Google, Deepgram, optional `PRIVACY_CONTACT` and Notion. Leave unused ones empty.
- [ ] Add `https://<service>.onrender.com/v1/oauth/google/callback` to the Google OAuth client redirect URIs.
- [ ] Build the glasses package against it locally: set `VITE_API_BASE_URL=https://<service>.onrender.com` and `VITE_WS_URL=wss://<service>.onrender.com/v1/live` in `.env`, run `pnpm run pack`, and check that `apps/glasses/app.json` whitelists that origin.
- [ ] Check: `curl https://<service>.onrender.com/healthz` returns `{"ok":true,...}`, and `/`, `/link`, `/privacy` and `/preview/` load. The Render build was not run from the build environment (no account); the first deploy is the check.

Keep-alive during judging:
- [ ] At <https://cron-job.org> (free), create a job: URL `https://<service>.onrender.com/healthz`, every 10 minutes, method GET. Turn it on for the judging window (from submission, Nov 29, until results), off afterwards. One always-on free service uses about 720 of Render's 750 free instance hours a month.

The `Dockerfile` still builds the same server in one container for any Docker host; Render uses the native Node runtime from `render.yaml`.

## Demo video alternative: local server + Cloudflare Tunnel (free, D45)
Use this to record the video without any cloud deploy (no cold starts). The quick-tunnel URL changes every time `cloudflared` starts, so do the steps in order in one sitting.
- [ ] Install `cloudflared` (<https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/>). No Cloudflare account is needed for a quick tunnel.
- [ ] Start the server: `pnpm --filter @handshake/glasses build && pnpm --filter @handshake/server start` (local PGlite in `apps/server/.pglite` is fine here).
- [ ] In a second terminal: `cloudflared tunnel --url http://localhost:8787`. It prints `https://<random>.trycloudflare.com`.
- [ ] In `.env` set `PUBLIC_BASE_URL=https://<random>.trycloudflare.com`, `VITE_API_BASE_URL=https://<random>.trycloudflare.com`, `VITE_WS_URL=wss://<random>.trycloudflare.com/v1/live` and `TRUST_PROXY_HOPS=1` (cloudflared forwards the client IP, so per-IP rate limits keep working).
- [ ] Regenerate `app.json` with the tunnel URL: `pnpm write:app-json` (the glasses build and `pnpm run pack` also run it). Check that `apps/glasses/app.json` whitelists `https://<random>.trycloudflare.com`.
- [ ] Restart the server so it reads the new `PUBLIC_BASE_URL` (the lens Pair screen and `/link` show the tunnel host).
- [ ] For a real Google account: add `https://<random>.trycloudflare.com/v1/oauth/google/callback` to the OAuth client redirect URIs (a new URL each run).
- [ ] Load the glasses app: `pnpm run pack` and sideload `handshake.ehpk`, or `npx evenhub qr --url http://<lan-ip>:5173` with `pnpm dev` running (the dev bundle reads the same `.env`).

## Live run on the real demo account (D51, D52)
- [ ] `.env` (you set these; the agent never reads the file): `LLM_PROVIDER=openrouter`, `OPENROUTER_MODEL=nvidia/nemotron-3.5-lightning:free` (or another `:free` model from the live list), `SEED_GOOGLE_ALLOWLIST=<demo account email>`, `DEMO_OMAR_EMAIL=<team inbox playing Omar>`, `DEMO_SARA_EMAIL=<team inbox playing Sara>`. Optional: `DEMO_LLM=rules` (default on openrouter), `ZERO_TOUCH=on` (default).
- [ ] Google Cloud OAuth client: redirect URI `http://localhost:8787/v1/oauth/google/callback`; the demo account, Omar and Sara added as test users (Testing mode shows "Google hasn't verified this app"; choose Continue).
- [ ] In the demo account: Google Slides file `Acme_deck_v3` shared "Anyone with the link: Viewer" (Drive is read-only for us; `pnpm seed:google` prints what is missing). From the Omar inbox, email the demo account "Coffee this week" once, so the receipt and the deck go out as replies in that thread.
- [ ] `pnpm seed:google` refreshes the docs/13 calendar relative to now (run it again before each take: "Coffee with Omar" is now -10 to +50 minutes).
- [ ] Scripted check of every flow on the real account: start the server with `CONVERSATION_SOURCE=script`, run `npx tsx scripts/live-flows.ts`, follow its ACTION lines (enter the pairing code at /link, confirm the receipt from the Omar inbox, send the intro email from it). Results: `docs/live-flows.json`.
- [ ] Free-tier budget: OpenRouter `:free` models allow 50 requests a day on this key (about 10 per full conversation, 1 per eval case). The eval resumes from its cache: `LLM_PROVIDER=openrouter EVAL_SETS=scheduling EVAL_MAX_CALLS=40 pnpm eval`, then `EVAL_SETS=commitments` on the next days.

- [ ] **Resume tomorrow (after 00:00 UTC, when the free cap resets):** start the server with `CONVERSATION_SOURCE=script pnpm --filter @handshake/server start`, wait 10 s, then `npx tsx scripts/live-flows.ts` (the device token is saved in `.live-device.json`, so no new code). It cleans up, reseeds, and runs every flow; confirm the receipt from the Omar inbox and send the intro email when it prints ACTION. About 12 model requests.
- [ ] **Finish the eval from its cache:** `EVAL_SETS=scheduling,agreement EVAL_MAX_CALLS=15 pnpm eval` (10 scheduling cases left; agreement is cached), then `EVAL_SETS=commitments EVAL_MAX_CALLS=45 pnpm eval` on the next day(s). Copy the table into the README only from `eval/results.json`.

## Video mode: the simulator microphone (D52)
- [ ] `npx evenhub-simulator --list-audio-input-devices` lists the inputs (on Linux expect `alsa:pipewire`, `alsa:pulse`, `alsa:default` and the sound card; JACK and OSS warnings before the list are harmless).
- [ ] Run `pnpm --filter @handshake/glasses dev` and the server with `CONVERSATION_SOURCE=mic` (the default), then `npx evenhub-simulator http://localhost:5173 --aid <ID>` with the microphone's ID. `--no-aid` goes back to the default device.
- [ ] Linked accounts with `mic` show real data and no `DEMO` header; `/preview` stays scripted with `DEMO`. Use a close microphone, say the docs/13 lines (docs/10 script), pause about a second after each, and check the server log for `scheduling card` `totalMs` (end of utterance to card, including Deepgram) for the README.

## Hardware and simulator checks
- [ ] On G2: ring-only use of every flow, R1 event mapping, long press vs the contextual menu (D16), what events 4/5 do on the device (D15), line fit and brightness on the real display, phone locked for 2 minutes during a session.
- [ ] Simulator with a microphone (`npx evenhub-simulator --list-audio-input-devices`, then `--aid`): a live session with a linked account and Deepgram.

## Submission (docs/10)
- [ ] Fill the Team section in README.md and push the repo to a public GitHub (this repo is local only by rule).
- [ ] Record the demo video (script in docs/10; the preview buttons give the "two days later" and "Omar sends the intro" moments; headers show DEMO in demo mode, say so in the narration).
- [ ] Relink the demo Google account within 7 days before judging (Testing-mode refresh tokens expire).
- [ ] Attach `handshake.ehpk` (`pnpm run pack` with the production `VITE_API_BASE_URL`) to a GitHub release.
- [ ] DoraHacks form: repo, video, short description (docs/10), Track 04, the 5 feature requests from README. Submit by Nov 29 16:00 Cairo, then check the BUIDL page logged out.
