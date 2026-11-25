# Eval

Labeled cases for the scheduling and commitment detectors. Format and metrics: see `docs/09-testing-and-eval.md`.

- `cases/scheduling/` target 30 cases (3 seeds included).
- `cases/commitments/` target 30 cases (3 seeds included).
- `run.ts` (to implement) runs both detectors on every case, compares with `expected`, writes `results.json` and prints a markdown table for the README.

Matching rules:
- Scheduling: status must match; start time must match to the minute when expected is not null.
- Commitments: match on direction plus fuzzy match of `dedupe_key` (token overlap >= 0.5); due date compared by calendar day.
