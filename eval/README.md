# Eval

Labeled cases for the scheduling and commitment detectors. Format and metrics: see `docs/09-testing-and-eval.md`.

- `cases/scheduling/`: 30 cases (17 positives: explicit day and hour, relative dates, counter-proposals, a time changed mid-conversation, STT noise, Gulf and Egyptian English; 13 negatives: past events, deadlines, other people's meetings, vague plans, travel, a rejection).
- `cases/commitments/`: 30 cases (17 positives in both directions, with and without due dates, "yes I will" after a question, filler words, non-native phrasing; 13 negatives: opinions, past actions, third-party tasks, hypotheticals, pleasantries, refusals). Commitment metrics also run over the 30 scheduling cases, which expect no commitments.
- `run.ts` (`pnpm eval`) runs both detectors with the production prompts and schemas, writes `results.json` and prints a markdown table.

## Provider

- With `ANTHROPIC_API_KEY` (env or `.env`): real Claude (`CLAUDE_FAST_MODEL`, default `claude-haiku-5-5`). These are the only numbers that may go in the README.
- Without a key: FakeClaude, a deterministic rule-based stand-in. Its numbers only prove the harness runs. `results.json` says which provider produced it (`provider`, `liveClaude`).

## Matching rules

- Scheduling: a predicted card needs `proposed`/`agreed`, confidence >= 0.75 and a start time (docs/07 decision rule). Status must match; the start time must match to the minute when expected is not null. Precision and recall count `proposed`/`agreed` as positives.
- Commitments: items whose quote is not an exact substring of the transcript are dropped (as in production), items are merged by `dedupe_key`, and items below 0.5 confidence are ignored. Matching is direction plus a fuzzy `dedupe_key` match (token overlap >= 0.5). Due date compared by calendar day in the case's time zone.
- Latency: Claude call time per case (p50/p90). End-of-utterance-to-card latency comes from live session logs (`scheduling card` lines, `totalMs`).
