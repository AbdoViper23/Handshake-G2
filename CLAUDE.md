# CLAUDE.md

Guidance for Claude Code (and any coding agent) working in this repository.

## What we are building

**Handshake** is an Even Realities G2 smart-glasses app (an Even Hub plugin) plus a backend. It sits in your real-world conversations as a quiet third party:

1. **Live conflict check.** While you talk with someone, it hears a meeting being agreed ("let's do Tuesday at 3"), checks your Google Calendar in real time, and if you are already booked it asks on the lens: "You have Sara at 3:00. Book Omar or keep Sara?" One tap resolves it.
2. **Promise ledger.** It captures commitments spoken in the conversation in both directions ("I will send you the deck Thursday", "He will intro me to Sara").
3. **Right-moment surfacing.** Before you meet the same person again (from Calendar), it shows only the open loops between you two.
4. **One-tap close.** It drafts the follow-up Gmail with the right Drive file linked; you hold to send, with a 2-second undo.
5. **Auto-verify.** It checks Gmail to see whether promises were actually kept, and closes them with evidence.

Hackathon: "Heads Up: Even Realities Hackathon by TVM Ventures & Daos Hub" (DoraHacks). Track 04 - AI Assistants & Work. Submission deadline: **2026-11-29 19:59 UTC** (21:59 Cairo, 23:59 Dubai). Read `docs/01-hackathon-brief.md` before making scope decisions.

## Read these first, in order

1. `docs/01-hackathon-brief.md` - rules, judging weights, track eligibility, competition.
2. `docs/02-product-spec.md` - features, MoSCoW scope, user flows.
3. `docs/04-technical-architecture.md` - components, data flow, data model, APIs.
4. `docs/05-even-hub-sdk-reference.md` - every SDK fact we verified. Do not guess SDK APIs.
5. `docs/03-ux-glasses-screens.md` - exact screen layouts and gesture map.
6. `docs/08-build-plan.md` - what to build today and the definition of done.

Other docs: `06-integrations.md` (Google, Deepgram, Claude, Notion), `07-ai-pipeline.md` (prompts, JSON schemas, conflict logic), `09-testing-and-eval.md`, `10-demo-and-submission.md`, `11-security-privacy.md`, `12-decisions-and-risks.md`, `13-demo-seed.md` (all demo data, single source of truth).

## Hard rules (never break)

1. **Track eligibility.** Track 04 qualifying apps are only: Claude, ChatGPT, OpenRouter, Notion, Google Workspace (Gmail, Calendar, Drive). Use Claude (Anthropic API) as the LLM. Do not use Gemini, Telegram, Slack, LinkedIn or any other app as a product integration. Deepgram is used only as speech-to-text infrastructure, which the platform requires us to bring.
2. **No secrets in the client or in git.** Never put API keys, OAuth client secrets or tokens in `apps/glasses` or in any committed file. The `.ehpk` can be unpacked by anyone. All third-party calls go through `apps/server`. Secrets live in `.env` (gitignored) and `SECRETS.local.md` (gitignored). Only `.env.example` with placeholder values is committed.
3. **Never send anything without an explicit user action.** No email, calendar invite or calendar change is created without a confirm gesture on the glasses. Sending email requires a long press (hold) plus a 2-second undo window. Defaults on confirm screens are the safe option. One exception (zero-touch, D48, approved by the owner): when both people in the conversation mutually agree on a free time while a card is open, the calendar event may be created with no gesture, with `sendUpdates: 'none'` (no invite), a 6-second tap-to-undo toast, and Review still confirming it. It never covers a double booking, an invite or an email, and `ZERO_TOUCH=off` disables it.
4. **No audio storage.** Audio is streamed to STT and discarded. We store only text we need (transcript snippets tied to a promise or meeting, max 30 days).
5. **No biometrics.** No face recognition, no voice prints, no phone camera use. Do not add these even as experiments.
6. **Build-week rule.** All product code must be written during Nov 23-29, 2026. Do not copy code from other hackathon submissions. Official templates and open-source libraries are allowed and must be listed in the README section "What existed before Nov 23".
7. **Root-page exit contract.** Double tap on the root page must call `bridge.shutDownPageContainer(1)`. Never exit silently, never use mode 0 on root, never build a custom exit dialog.
8. **Honest demo data.** If the app runs on seeded/demo data, the glasses header must say `DEMO`. Never fake a live result.

## Repository layout (target)

```
handshake/
  CLAUDE.md
  README.md                 # public, judge-facing (see docs/10)
  .env.example              # placeholders only
  .gitignore                # includes .env, SECRETS.local.md, *.ehpk build dirs if needed
  package.json              # pnpm workspaces root
  pnpm-workspace.yaml
  apps/
    glasses/                # Even Hub plugin: Vite + TypeScript + @evenrealities/even_hub_sdk
      app.json
      index.html
      src/
        main.ts             # waitForEvenAppBridge, boot, router
        bridge/             # thin typed wrapper around the SDK + mock bridge for browser preview
        screens/            # one file per screen (home, live, conflict, review, person, close, receipt, pair, ask)
        state/              # store + localStorage persistence
        net/                # api client (fetch) + live socket client
        audio/              # mic control, PCM chunking
        ui/                 # layout helpers, text fitting, glyphs
    server/                 # Node 20+, TypeScript, Fastify + @fastify/websocket
      src/
        index.ts
        config.ts           # env parsing with zod
        db/                 # drizzle schema + migrations
        auth/               # pairing codes, Google OAuth, session tokens
        google/             # calendar.ts, gmail.ts, drive.ts
        stt/                # deepgram live proxy
        ai/                 # claude client, prompts, schemas
        live/               # live session orchestrator (utterances -> detectors -> cards)
        promises/           # ledger service + verifier job
        routes/             # REST + websocket routes
      test/
    web/                    # companion web page: /link (Google sign-in + pairing code), privacy page, browser preview
  packages/
    shared/                 # zod schemas + TS types shared by glasses and server
  scripts/
    write-app-json.ts       # writes apps/glasses/app.json network whitelist from VITE_API_BASE_URL
  eval/                     # extraction + conflict eval set and runner
  docs/
```

## Tech stack (decided, do not change without a reason in docs/12)

- Package manager: pnpm workspaces. Language: TypeScript everywhere, `strict: true`.
- Glasses app: Vite + TypeScript, no UI framework on the glasses side (the glasses render SDK containers, not DOM). The phone-side WebView DOM can show a minimal status page.
- Server: Node 20+, Fastify, `@fastify/websocket`, `@fastify/cors`, zod, Drizzle ORM, Postgres dialect only: Postgres (Neon, D43) in production, PGlite (`drizzle-orm/pglite`) for local dev and tests when `DATABASE_URL` is empty. No SQLite.
- Google: `googleapis` npm package, OAuth 2.0 web flow on the companion page.
- STT: Deepgram live streaming, model `nova-3`. The canonical URL parameters are in `docs/06-integrations.md` (Deepgram section). Do not list them anywhere else.
- LLM: Anthropic Claude via `@anthropic-ai/sdk`. Model IDs come from env (`CLAUDE_FAST_MODEL`, `CLAUDE_SMART_MODEL`). Defaults: `claude-haiku-5-5` (fast classification/extraction) and `claude-sonnet-5-5` (drafting). Use tool-use / JSON output validated with zod. Optional free-tier provider: OpenRouter behind the same `LlmClient` (`LLM_PROVIDER=openrouter`, D42); the default stays Claude.
- Date parsing: `chrono-node` as a fast deterministic pre-filter before any LLM call.
- Tests: vitest. Lint: eslint + prettier.

## Commands (create these scripts)

The Even Hub CLIs are root devDependencies (global install fails here, docs/12 D27), so call them with `npx`.

```
pnpm install
pnpm dev                    # runs server + glasses vite dev server concurrently
pnpm --filter glasses dev   # vite on :5173
pnpm --filter server dev    # fastify on :8787
npx evenhub-simulator http://localhost:5173
npx evenhub-simulator http://localhost:5173 --automation-port 9898
pnpm test
pnpm eval                   # runs eval/run.ts, writes eval/results.json
pnpm --filter glasses build && npx evenhub pack apps/glasses/app.json apps/glasses/dist -o handshake.ehpk
```

## Working conventions

- This repository is local only. Never add a git remote, never push, never use `gh`.
- Small, reviewable commits with clear messages. Commit after each working vertical slice.
- Every external call has a timeout, a typed error, and a user-facing fallback string for the lens.
- Keep lens text short. Max about 42 characters per line and about 9 lines per screen (verify with the `font-measurement` skill). Never rely on emoji; use the glyphs listed in `docs/05`.
- Log with a request id. Never log tokens, email bodies, or full transcripts at info level.
- When unsure about an SDK API, check `node_modules/@evenrealities/even_hub_sdk/*.d.ts` and `docs/05`, then use the `everything-evenhub` Claude Code plugin skills (`sdk-reference`, `glasses-ui`, `handle-input`, `device-features`, `test-with-simulator`, `simulator-automation`, `font-measurement`).
- If a decision changes scope or architecture, add a short entry to `docs/12-decisions-and-risks.md`.

## Secrets

- Variable names and placeholders: `.env.example`. Where each value comes from: `docs/06-integrations.md`.
- Real values live in `.env` and `SECRETS.local.md`. Both are gitignored and both are blocked for agents in `.claude/settings.json`. Do not try to read, print, or work around that block. If you need a value, ask the human to set it in `.env`.
- When you add a new env variable: add it to `.env.example` with a placeholder, to `apps/server/src/config.ts` (zod), and tell the human in your summary.
- If a required value is missing, fail fast at server start with a clear message naming the variable, and keep demo mode working without it.
- Before every commit, check that `git diff --cached` contains no keys or tokens.
