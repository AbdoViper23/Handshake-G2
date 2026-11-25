# HUMAN TODO

Things the coding agent could not do or verify (no keys, no hardware, no accounts). Each item says why and how to check it.

## Keys and accounts
- [ ] Create `.env` from `.env.example` and fill in the real values (never commit it). `pnpm check:env` prints which are set (true/false only).
- [ ] Google Cloud project, OAuth consent screen (Testing), test users, Web OAuth client with redirect URIs (docs/06 "Google Cloud setup").

## Live checks that need keys
- [ ] Postgres migration path: run `TEST_DATABASE_URL=<disposable postgres url> pnpm --filter @handshake/server test`. The suite skips this test when the variable is unset. Only PGlite was tested locally (no Postgres or Docker in the build environment).
