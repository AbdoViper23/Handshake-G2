# 09 - Testing and Evaluation

Technical execution is 20% of the score. Competitors publish measured evals (for example precision and recall on a test inbox). We publish numbers for our detectors and latency.

## Test layers

| Layer | Tool | What |
|---|---|---|
| Unit | vitest | chrono pre-filter, slot overlap logic, free-gap computation, dedupe/merge of commitments, quote check, input normalizer, text fitting, MIME builder, pairing code expiry |
| Service | vitest + nock (or msw) | Calendar/Gmail/Drive services against recorded fixtures; Claude client with mocked tool outputs; Deepgram proxy with a fake WS server |
| Contract | vitest | zod schemas in `packages/shared` parse every fixture the server emits |
| Simulator | evenhub-simulator automation API | scripted flows: boot -> Home -> Listen -> inject audio -> card -> choose -> review -> save; screenshots saved to `docs/screenshots/` |
| Eval | `pnpm eval` | detector quality and latency on a labeled set |
| Manual | real G2 (if available) | ring-only input, brightness, glanceability, phone locked behavior |

## Critical tests (must exist)

1. No send without hold: unit test that the Close screen only calls `/close/send` after a hold of at least 600 ms and the 2 s undo window; a tap during undo calls `/close/cancel`.
2. Root exit: double tap on Home calls `shutDownPageContainer(1)` (MockBridge spy).
3. Conflict detection: overlapping, adjacent (end == start is not a conflict), all-day events, declined events, transparent events.
4. Time resolution: "Tuesday at three" on a Wednesday resolves to next Tuesday 15:00 in user tz; "tomorrow morning" resolves to 10:00 default.
5. Quote integrity: items whose quote is not a substring of the transcript are dropped.
6. Token safety: grep test that `apps/glasses/dist` contains no strings matching API key patterns (`sk-ant-`, `AIza`, Deepgram key prefix, `GOCSPX-`).
7. Safe default: the conflict card cursor starts on the first free alternative, or on "Keep, skip" when there is none. Never on "Book anyway" (D14).
8. Free slots: for the docs/13 seed, a 15:00 proposal next Tuesday returns exactly 16:00 and 17:00 (D20).
9. Long press debounce: a menu event or release within 400 ms of a long press on Home does not start recording (D16).
10. Scripted demo conversation (docs/13) end to end with FakeStt in demo mode, including `S0` = Omar.

## Simulator automation

```
evenhub-simulator http://localhost:5173 --automation-port 9898 &
sleep 5
curl -s http://127.0.0.1:9898/api/ping
curl -s -X POST http://127.0.0.1:9898/api/input -H 'Content-Type: application/json' -d '{"action":"click"}'
curl -s http://127.0.0.1:9898/api/screenshot/glasses -o docs/screenshots/home.png
curl -s "http://127.0.0.1:9898/api/console?since_id=0"
```
Audio in the simulator comes from a real input device (`--aid`). For repeatable runs, either play the scripted conversation through speakers into the laptop mic, or use a virtual audio device (BlackHole on macOS, VB-Cable on Windows, PulseAudio null sink on Linux) and play WAV files into it. Also keep the server-side WAV streaming script from Day 1 for deterministic backend tests.

## Eval set (`eval/`)

Files:
```
eval/
  cases/
    scheduling/*.json      # 30 cases
    commitments/*.json     # 30 cases
  run.ts                   # runs detectors, writes results.json, prints a markdown table
  results.json
```

Case format:
```json
{
  "id": "sched-007",
  "now": "2026-11-25T15:52:00+02:00",
  "user": "Karim",
  "counterpart": "Omar",
  "transcript": [
    { "speaker": "S1", "text": "Could we do a follow-up next week?" },
    { "speaker": "S0", "text": "Sure, Tuesday at three works for me." }
  ],
  "expected": {
    "scheduling": { "status": "agreed", "start_iso": "2026-12-01T15:00:00+02:00" },
    "commitments": []
  }
}
```

Coverage targets (write cases deliberately):
- Scheduling positives: explicit day and time, relative dates ("tomorrow at 10", "next Monday morning"), counter-proposal and acceptance, time changed mid-conversation (the last agreed one wins).
- Scheduling negatives (important for precision): past events ("we met Tuesday at 3"), other people's meetings, deadlines ("the report is due Friday"), vague ("let's catch up sometime").
- Commitments positives: user promises, counterpart promises, promises with and without due dates, promise confirmed by "yes I will" after a question.
- Commitments negatives: hypotheticals, past actions, pleasantries, third-party tasks.
- Noise: filler words, transcription errors ("tues day", "3 PM ish").
- Egyptian and Gulf English accents are a real use case for Demo Day in Dubai; include a few cases with non-native phrasing.

Metrics in `results.json` and README:
- Scheduling: precision, recall, start-time exact match rate.
- Commitments: precision, recall (match on direction + dedupe_key similarity), direction accuracy, due-date accuracy.
- Latency: p50 and p90 of (end of utterance -> card) from session logs, and Claude call latency.

Targets: scheduling precision >= 0.9, recall >= 0.8; commitments precision and recall >= 0.85; direction accuracy >= 0.9; conflict card p50 < 2.5 s.

Write the README section honestly, including failure cases and what we did about them.
