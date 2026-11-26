# 07 - AI Pipeline: Detectors, Prompts, Schemas

All prompts live in `apps/server/src/ai/prompts.ts` as exported template functions. All outputs are structured outputs (`output_config.format`) validated with the zod schemas in `packages/shared/src/ai.ts` (D33: forced tool calls are rejected by Claude Sonnet 5.5). The tool names below are kept as schema names. Every field is required (nullable where unknown is valid) so the schemas work as strict JSON schemas.

## Inputs common to all prompts

```
NOW: 2026-11-25T15:52:00+04:00 (Wednesday)   // in user tz (demo user: Asia/Dubai)
USER: Karim Hassan <karim@demo.handshake.local>
COUNTERPART: Omar Said <omar@acme.example>, Acme   // may be "unknown"
SPEAKER_HINT: S1 is likely the USER (from SDK speakerRole; omit this line when unavailable)
TRANSCRIPT (latest last; S0/S1 are diarization labels, not identities):
[S1] Can we follow up next week?
[S0] Sure, Tuesday at three works for me.
```

## 1. Scheduling detector (live, fast model)

Trigger: a final utterance where chrono-node finds a date or hour, or the scheduling keyword regex matches. Context: last 8 utterances.

Tool `report_scheduling`:
```json
{
  "type": "object",
  "properties": {
    "has_meeting_intent": { "type": "boolean" },
    "status": { "type": "string", "enum": ["proposed", "agreed", "rejected", "none"] },
    "start_iso": { "type": ["string", "null"], "description": "ISO 8601 with offset, resolved against NOW" },
    "duration_min": { "type": "integer", "default": 30 },
    "title": { "type": "string", "description": "max 40 chars, e.g. 'Follow-up with Omar'" },
    "with_counterpart": { "type": "boolean" },
    "confidence": { "type": "number", "minimum": 0, "maximum": 1 },
    "quote": { "type": "string", "description": "shortest exact span from the transcript, max 120 chars" }
  },
  "required": ["has_meeting_intent", "status", "confidence", "quote"]
}
```

System prompt (summary, write it fully in code):
- You detect whether two people in a live conversation are setting a future meeting between them.
- Only report `proposed` or `agreed` when a specific day and time (or day plus "morning/afternoon") is on the table for a meeting between USER and COUNTERPART. Mentions of past events, other people's meetings, deadlines, or vague "sometime next week" are `none`.
- Resolve relative dates against NOW in the user's time zone. "Tuesday" means the next Tuesday after NOW. "three" in a business context means 15:00.
- Prefer precision over recall. If unsure, set confidence below 0.6.
- Never invent a time that was not said.

Decision rule (server):
- `status in [proposed, agreed]` and `confidence >= 0.75` and `start_iso` present -> run Calendar check.
- Dedupe: ignore if a card for the same slot (same start within 15 min) was shown in this session in the last 5 minutes, or if a meeting at that slot was already booked in this session.
- Conflict card options and default highlight: docs/03 S3 (cursor starts on the first free alternative, D14). Free alternatives: canonical rule in docs/06 (D20).
- Conflict -> ConflictCard. Free -> SlotOkCard (only for `agreed`; for `proposed` free slots stay silent and go to Review).

### 1b. Zero-touch agreement (D48)

While an S3/S4 card is open, the live call uses `report_scheduling_live` = `report_scheduling` plus two required fields, and the prompt lists the OPEN CARD options (`id`, `kind`, `label`, `start`). A card being open also lets a line with an agreement cue ("works", "fine", "yes", a bare number) reach the model even when chrono-node finds no date ("Four works for me.").
```json
{
  "resolves_card_option_id": { "type": ["string", "null"], "description": "id of the OPEN CARD option both people agreed on; null when none or no card is open" },
  "agreement_type": { "type": "string", "enum": ["mutual", "one_sided", "none"] }
}
```
Prompt rules (`SCHEDULING_LIVE_SYSTEM`): `mutual` only when one speaker proposes and the OTHER accepts, or a joint "let's do X" the other confirms; the same speaker agreeing with themselves is `one_sided`; hesitation ("maybe four, let me check"), sarcasm, rejection or a later change of mind is `none`. Never pick `book_anyway`, `keep` or `skip` for a time agreement; a time the card does not offer stays null with the time in `start_iso`.

Decision rule (server, `agreedOption()` in `live/pipeline.ts`, also used by `eval/run.ts`): `agreement_type == "mutual"`, `confidence >= 0.8`, the quote is in the transcript, zero-touch on (server `ZERO_TOUCH` and the device setting), and the card has not been undone before. Then: an offered `book_free`/`book` option (by id or by time) is booked; a new time is booked only if the calendar shows it free; the card's own busy time, `book_anyway`, `keep` and `skip` never resolve automatically. Booking is the tap path (`sendUpdates: 'none'`, invites on Review save). The server sends `auto_resolved` (`heard`, `text`, `undoMs: 6000`); `undo_auto` within 6 s (+10 s network grace) deletes the event, drops the meeting and re-sends the card.

Eval: `eval/cases/agreement/` (10 cases: mutual positives, a new free time, one-sided, same-speaker, hesitation, sarcasm, changed mind, the busy time). `pnpm eval` reports auto-resolve precision (target >= 0.95: a wrong booking without a gesture is the costly error) and recall (>= 0.70). Real numbers are pending a live model run; FakeClaude numbers only check the harness.

## 2. Commitment detector (live, fast model)

Trigger: on `UtteranceEnd` or every 3 final utterances, debounced 2 s. Context: last 12 utterances plus already-captured items (to avoid duplicates).

Tool `report_commitments`:
```json
{
  "type": "object",
  "properties": {
    "items": {
      "type": "array",
      "maxItems": 5,
      "items": {
        "type": "object",
        "properties": {
          "direction": { "type": "string", "enum": ["user_owes", "counterpart_owes"] },
          "action": { "type": "string", "description": "verb phrase, max 30 chars, e.g. 'send'" },
          "object": { "type": "string", "description": "noun phrase, max 30 chars, e.g. 'the pitch deck'" },
          "due_text": { "type": ["string", "null"] },
          "due_iso": { "type": ["string", "null"] },
          "confidence": { "type": "number" },
          "quote": { "type": "string", "description": "exact span, max 120 chars" },
          "dedupe_key": { "type": "string", "description": "lowercase action+object, e.g. 'send pitch deck'" }
        },
        "required": ["direction", "action", "object", "confidence", "quote", "dedupe_key"]
      }
    }
  },
  "required": ["items"]
}
```

Prompt rules:
- A commitment is a first-person promise to do something for the other person or a clear agreement that one side will deliver something ("I'll send", "I will intro you", "let me get back to you by Friday", "you'll share the numbers?" "yes I will").
- Not commitments: opinions, hypotheticals ("we could"), past actions, tasks for third parties, pleasantries ("let's keep in touch").
- Direction: who must act. Decide from the wording ("I'll" / "I will" / "let me" from the user -> user_owes; "you'll" / "he'll" / "she'll" about the counterpart, or a promise the counterpart makes -> counterpart_owes). Speaker labels are diarization indices, not identities: never assume S0 is the user. Use SPEAKER_HINT only as a hint. When unsure, lower confidence; the user fixes direction on Review with "Flip owner" (D22).
- Keep `object` concrete enough to search Drive or Gmail (prefer "pitch deck" over "it").

Merge: items with the same `dedupe_key` and direction are merged, keeping the highest confidence and the latest due date mentioned.

## 3. Final session extraction (smart model)

On End session, run once over the full session transcript (max about 15 minutes of text) as one structured output `ReportSession` `{ meetings: ReportScheduling[] (max 3), items: CommitmentItem[] (max 5) }` (D33), with the live-detected items as hints.

Tool `report_scheduling_list` (D21) reuses the `report_scheduling` object above as its item schema:
```json
{
  "type": "object",
  "properties": {
    "meetings": {
      "type": "array",
      "maxItems": 3,
      "items": { "$ref": "#/definitions/report_scheduling" }
    }
  },
  "required": ["meetings"]
}
```
In code, build it from the same zod schema as `report_scheduling` (`z.object({ meetings: z.array(ReportScheduling).max(3) })`); `$ref` above is notation only. Meetings already booked live keep their calendar event id. A queued reschedule draft from S3 ("Book anyway + note") is added to Review as its own item. Output becomes the Review list (max 5 items, meetings first, then `user_owes`, then `counterpart_owes`, each sorted by confidence). Items below 0.5 are dropped. Items 0.5-0.7 are shown unchecked with `?`.

Quick Note uses the same extraction, with the note text framed as "USER dictating a summary of a conversation that already happened".

## 4. Fulfillment verifier (fast model)

Input: one promise (direction, action, object, due, counterpart) and up to 5 candidate emails (subject, date, snippet, attachment names, link names).

Tool `judge_fulfillment`:
```json
{
  "type": "object",
  "properties": {
    "fulfilled": { "type": "boolean" },
    "message_index": { "type": ["integer", "null"] },
    "confidence": { "type": "number" },
    "reason": { "type": "string", "description": "max 80 chars" }
  },
  "required": ["fulfilled", "confidence", "reason"]
}
```
Close the promise only when `fulfilled` and `confidence >= 0.8`. Otherwise leave open. Never reopen a promise the user closed manually.

## 5. Close drafter (smart model)

Input: promise, counterpart, user name, chosen Drive file name and link, tone hint "brief, warm, professional".

Tool `draft_email`:
```json
{
  "type": "object",
  "properties": {
    "subject": { "type": "string", "description": "max 50 chars" },
    "body": { "type": "string", "description": "max 600 chars, plain text, include {{FILE_LINK}} placeholder once, sign with user first name" }
  },
  "required": ["subject", "body"]
}
```
Server replaces `{{FILE_LINK}}` with the real `webViewLink`. If no file is needed (for example "intro to Sara"), the body has no placeholder. The lens shows To, Subject, the first 40 characters of the body and the file name.

## 6. Ask (Should, smart model)

Input: question text plus a compact JSON of the user's open and recently kept promises and meetings with this person or matching names (server filters to at most 30 items). Output tool `answer`: `{ lines: string[] (max 3, 42 chars each), source_label: string }`. Must only use given data; if nothing matches, answer "No record of that." and do not guess.

## Latency budget for the conflict card

| Step | Target |
|---|---|
| Deepgram final after speech end | 300-700 ms |
| chrono pre-filter | under 5 ms |
| Claude fast classification | 600-1200 ms |
| Calendar events.list (2 calls in parallel: slot + day) | 200-400 ms |
| Card push and render | 100-300 ms |
| **Total** | **about 1.5-2.6 s** |

Optimizations: start the day `events.list` in parallel with the Claude call as soon as chrono finds a date; cache the user's day events for 60 s; keep one Anthropic client with keep-alive.

## Safety rules inside prompts

- Never output content that would be sent without user review.
- Never include personal data that was not in the input.
- Quotes must be exact substrings of the transcript (server checks `transcript.includes(quote)` and drops the item if not).
