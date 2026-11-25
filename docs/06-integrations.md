# 06 - Integrations

All integrations run on `apps/server`. The glasses app never calls these directly.

## Google (Calendar, Gmail, Drive) - Track 04 qualifying

Library: `googleapis` (npm). One `OAuth2Client` per user built from the stored refresh token.

### Google Cloud setup (manual, done once by a human; see SECRETS.local.md)

1. Create a Google Cloud project "Handshake".
2. Enable APIs: Google Calendar API, Gmail API, Google Drive API.
3. OAuth consent screen: External, publishing status **Testing**. Add every team member, the demo account, and judges (if they ask) as **test users** (max 100).
4. Create OAuth client: type "Web application". Authorized redirect URIs:
   - `http://localhost:8787/v1/oauth/google/callback`
   - `https://<PUBLIC_BASE_URL>/v1/oauth/google/callback`
5. Put client id and secret in `.env`.

Notes:
- In Testing mode, refresh tokens for external users expire after about 7 days. Acceptable for the hackathon; the app shows "Google link expired. Relink at <host>/link" on `invalid_grant` (`<host>` = host of `PUBLIC_BASE_URL`).
- Gmail and Drive metadata scopes are restricted; Testing mode avoids verification for test users.

### Scopes (request exactly these)

```
openid
email
profile
https://www.googleapis.com/auth/calendar.events        # read/write events on user calendars
https://www.googleapis.com/auth/calendar.readonly      # list calendars, read events for conflicts
https://www.googleapis.com/auth/gmail.readonly         # verifier: search sent/inbox
https://www.googleapis.com/auth/gmail.compose          # create and send drafts
https://www.googleapis.com/auth/drive.metadata.readonly  # find files by name, get webViewLink
```
Auth URL params: `access_type=offline`, `prompt=consent`, `include_granted_scopes=true`.

### Calendar

Conflict check for a proposed slot `[start, end)`: as built, one whole-day `events.list` (cached 60 s, fetched in parallel with Claude as soon as chrono finds the day) serves both the conflict check and the free slots. The slot query below is the equivalent single-slot form:
```ts
calendar.events.list({
  calendarId: 'primary',
  timeMin: addMinutes(start, -1).toISOString(),
  timeMax: addMinutes(end, 1).toISOString(),
  singleEvents: true,
  orderBy: 'startTime',
  maxResults: 10,
})
```
Treat as conflict any event that overlaps, is not `transparency: 'transparent'`, and where the user's `responseStatus` is not `declined`. Use `summary` and attendee names for the card. (We use `events.list` instead of `freebusy.query` because the card needs the conflicting event title.)

Free alternative slots (**canonical rule**; docs/03 and docs/02 defer to this, D20): one `events.list` for the whole day (timeMin start of day, timeMax end of day in user tz). Candidates: same day as the proposed slot, start on a whole hour, same duration as the proposed meeting, fully inside working hours 09:00-19:00 in user tz, no overlap with any conflicting event (same overlap rules as above), not the proposed slot itself, not in the past. Sort by distance from the proposed start; on a tie the later slot wins. Return max 2.

"Now" event for counterpart resolution: `events.list` with `timeMin = now - 15 min`, `timeMax = now + 15 min`; pick the event in progress; attendees excluding `self: true` and resources.

Next meeting for Home: `timeMin = now`, `timeMax = now + 60 min`.

Create event (no invites until the user confirms on Review):
```ts
calendar.events.insert({
  calendarId: 'primary',
  sendUpdates: 'none',
  requestBody: {
    summary: 'Omar / Karim - follow-up',
    start: { dateTime, timeZone }, end: { dateTime, timeZone },
    attendees: omarEmail ? [{ email: omarEmail }] : [],
    description: 'Booked with Handshake during your conversation.',
    extendedProperties: { private: { handshakeSessionId } },
  },
})
```
On Review commit with "send invite": `events.patch({ eventId, sendUpdates: 'all', requestBody: { attendees } })`.

Reminder for a `user_owes` promise with a due date: create a 15-minute event at 09:00 on the due date, title `Handshake: deck to Omar`, `sendUpdates: 'none'`.

Time zone: the real user's tz always comes from the primary calendar `timeZone` (`calendar.calendars.get({calendarId:'primary'})`), stored in `users.tz`. `DEFAULT_TZ` (Asia/Dubai) is only a fallback. The demo user is Asia/Dubai (docs/13). Eval cases keep their own `now` offsets (D13).

### Gmail

Draft (MIME, base64url):
```ts
const raw = base64url([
  `To: ${to}`,
  `Subject: ${subject}`,
  'Content-Type: text/plain; charset="UTF-8"',
  '',
  body,                       // includes the Drive webViewLink
].join('\r\n'))
const draft = await gmail.users.drafts.create({ userId: 'me', requestBody: { message: { raw } } })
// after undo window:
await gmail.users.drafts.send({ userId: 'me', requestBody: { id: draft.data.id } })
// on cancel:
await gmail.users.drafts.delete({ userId: 'me', id: draft.data.id })
```

Verifier searches (Gmail search syntax):
- `user_owes`: `in:sent to:${email} after:${epochSeconds(createdAt)}`
- `counterpart_owes`: `from:${email} after:${epochSeconds(createdAt)}`
Fetch up to 5 newest with `format: 'full'` and a field mask (headers, snippet, attachment file names; never bodies); send subject + snippet + attachment names (not full bodies) to Claude for the fulfillment judgement. Evidence URL: `https://mail.google.com/mail/u/0/#all/${messageId}`.

Counterpart email discovery when unknown: search `from:"${name}" OR to:"${name}"` newest 5 and pick the address whose display name matches. Ask the user to confirm on Review if more than one.

### Drive

Find candidate files for a promise ("deck", "proposal", "pricing"):
```ts
drive.files.list({
  q: `trashed = false and (name contains '${kw1}' or name contains '${kw2}')`,  // name only, no fullText (D18)
  orderBy: 'modifiedTime desc',
  pageSize: 3,
  fields: 'files(id,name,mimeType,modifiedTime,webViewLink,owners(me))',
})
```
Name-only search: `fullText` is not used under `drive.metadata.readonly`. Escape single quotes in keywords. Keywords come from the promise `object` field plus counterpart company. MVP sends the `webViewLink` in the email body and tells the user on the card if the file is not shared (we cannot change sharing with metadata scope). For the demo, pre-share the demo file as "anyone with the link can view".

## Deepgram (speech-to-text infrastructure)

Live streaming over WebSocket from the server. **This is the canonical parameter list** (D19); CLAUDE.md and other docs refer here. `model` comes from `DEEPGRAM_MODEL` (default `nova-3`).
```
wss://api.deepgram.com/v1/listen?model=nova-3&encoding=linear16&sample_rate=16000&channels=1
  &interim_results=true&utterance_end_ms=1000&endpointing=300&smart_format=true&diarize=true
  &keyterm=<counterpart name>&keyterm=<company>&mip_opt_out=true
Header: Authorization: Token <DEEPGRAM_API_KEY>
```
- Send raw PCM bytes from the glasses unchanged (already s16le 16 kHz mono).
- Messages: `type: "Results"` with `channel.alternatives[0].transcript`, `is_final`, `speech_final`, `words[].speaker` (when diarize); `type: "UtteranceEnd"`.
- Send `{"type":"KeepAlive"}` every 5 s when no audio flows (for example when the app pauses), and `{"type":"CloseStream"}` on session end.
- Treat `is_final: true` segments as utterances; join until `speech_final` or `UtteranceEnd`.
- Quick Note (pre-recorded, up to 30 s): `POST https://api.deepgram.com/v1/listen?model=nova-3&encoding=linear16&sample_rate=16000&channels=1&smart_format=true&mip_opt_out=true` with the PCM body.
- The SDK `@deepgram/sdk` is optional; a plain `ws` client is fine and easier to control.

Speaker attribution (MVP, D22): Deepgram diarization gives speaker indices, not identities. `S0` is only the first speaker heard; never treat it as the user. No energy heuristic. Direction comes from (a) the wording in the LLM prompt ("I'll" vs "you'll"/"he'll"), (b) the SDK `speakerRole` hint if it exists in the `.d.ts`, passed to the LLM as a hint only, and (c) the user's fix on Review (menu item 6 "Flip owner"). Never claim certainty.

## Anthropic Claude (Track 04 qualifying)

Library: `@anthropic-ai/sdk`. Models from env:
- `CLAUDE_FAST_MODEL` default `claude-haiku-5-5`: scheduling classification, commitment extraction during the session, verifier judgement.
- `CLAUDE_SMART_MODEL` default `claude-sonnet-5-5`: final session extraction, email drafting, Ask answers.

Structured output (D33): every task uses structured outputs (`client.messages.parse` with `output_config.format` from `zodOutputFormat(schema)`), validated with the zod schemas in `packages/shared/src/ai.ts`. On a validation failure retry once with the error message, then fall back to "no result". Timeouts: fast 6 s, smart 15 s. Forced `tool_choice` is not used: Claude Sonnet 5.5 rejects it with a 400. No `temperature`: non-default sampling values are rejected on Haiku 5.5 and Sonnet 5.5. Fast tier: `effort: low`, `thinking: {type: 'disabled'}` (live latency). Smart tier: `effort: low`, adaptive thinking. Refusals and API errors become `LlmUnavailable`: detectors skip (no card is better than a wrong one), routes show the lens fallback. Without `ANTHROPIC_API_KEY` the server uses FakeClaude, a deterministic rule-based stand-in (`apps/server/src/ai/fake.ts`), never reported as Claude results.

See `docs/07-ai-pipeline.md` for prompts and schemas.

OpenRouter (also Track 04) can be a fallback provider behind the same interface if Anthropic rate limits; not required.

## Notion (Should have, Track 04 qualifying)

If `NOTION_TOKEN` and `NOTION_DATABASE_ID` are set, mirror confirmed promises:
```
POST https://api.notion.com/v1/pages
Headers: Authorization: Bearer <NOTION_TOKEN>, Notion-Version: <current version, check docs>, Content-Type: application/json
Body: { parent: { database_id }, properties: { Name: { title: [{ text: { content: 'Deck to Omar' } }] },
        Direction: { select: { name: 'You owe' } }, Due: { date: { start: '2026-11-27' } },
        Status: { select: { name: 'Open' } }, Person: { rich_text: [{ text: { content: 'Omar (Acme)' } }] } } }
```
Update status on keep (close or verifier): the page is found by the `Handshake ID` rich-text property, so the database needs these properties: Name (title), Direction (select), Due (date), Status (select), Person (rich text), Handshake ID (rich text). Notion failures never block a save (`apps/server/src/integrations/notion.ts`).

## chrono-node (date pre-filter)

```ts
import * as chrono from 'chrono-node'
const results = chrono.parse(utterance, referenceDateInUserTz, { forwardDate: true })
// results[].start.get('hour'), isCertain('hour'), date()
```
Run on every final utterance (cheap). Only call Claude for scheduling when a result has a certain weekday/date or hour, or the text matches /meet|call|catch up|follow up|sync|coffee|lunch|works for me|let's do/i.
