# 02 - Product Spec

## One line

Handshake is a quiet third party in your real conversations: it catches meeting conflicts the moment a time is agreed, remembers what each side promised, and lets you keep your word with one tap.

## Problem

1. People agree meeting times face to face ("Tuesday at 3 works") without checking their calendar. They discover the double booking later and have to cancel, which damages trust.
2. Spoken promises ("I'll send you the deck Thursday", "I'll intro you to Sara") are the easiest to forget, because only the other person is tracking them.
3. When you meet that person again, you walk in without remembering what you owe them or what they owe you.
4. Existing tools work on email, Slack and recorded video meetings, and report later on a laptop. Nothing works in the in-person moment, hands-free.

## Users

Primary: founders, sales and business development, consultants, recruiters, investors. People who live in Google Workspace and have many short in-person or phone conversations a day.

Demo persona: "Karim, a founder at a Dubai startup. He meets 6-10 people a day at events and coffees. He uses Gmail, Google Calendar and Drive."

## Core loop

```
TALK  ->  CATCH  ->  REMEMBER  ->  SURFACE  ->  CLOSE  ->  VERIFY
live      conflict    promises      before next    1 tap      Gmail
session   + promises  ledger        meeting        send       evidence
```

## Features and scope (MoSCoW)

### Must have (MVP, required for submission)

M1. **Pairing and sign-in**
- First launch shows a 6-digit code and a short URL. The user opens the companion page on phone or laptop, signs in with Google, enters the code. Glasses poll and receive a session token.
- Demo mode available without sign-in, clearly labeled `DEMO`, using seeded data.

M2. **Live Session ("Listen")**
- User starts a session from Home (tap) or the contextual menu. Header shows `REC` and the counterpart name.
- Counterpart is resolved automatically from the Calendar event happening now (its attendees). If none, the user picks from recent people or says the name.
- Audio streams from the glasses mic to the server, then to Deepgram live STT.
- Every final utterance runs through two detectors: scheduling and commitments.
- User ends the session with a tap on the session screen or with the contextual menu.

M3. **Live Conflict Check** (the headline feature)
- When the conversation agrees or proposes a meeting time, the server checks Google Calendar for that slot.
- If free: a small confirmation card "Book Omar Tue 3:00 PM? Tap to book." (no interruption beyond one card).
- If busy: a conflict card shows the existing event and a short option list. docs/03 S3 is the source of truth for layout and gestures: swipe moves the highlight, tap chooses the highlighted option, double tap dismisses (keep existing, do nothing). Fixed order:
  1. Free alternative 1. **Default highlight: the cursor never starts on a double-booking.**
  2. Free alternative 2.
  3. "Book <time> anyway + note to <conflicting attendee>": creates the new event (`sendUpdates: 'none'`) and queues a minimal reschedule draft for the conflicting attendee. The draft appears in Review as its own item and is never sent automatically.
  4. "Keep <existing>, skip".
- Free alternatives follow the canonical rule in docs/06: same day, working hours 09:00-19:00 in user tz, same duration, sorted by distance from the proposed time, max 2. The user can propose one aloud.
- M3 includes only this minimal queued draft. The fuller reschedule assistant with suggested slots stays C1.
- Booking creates the Calendar event (with the counterpart as attendee if their email is known). Invitations are sent only after the user confirms on the review screen (see M5). Default: event created without sending invites; invites go out on explicit confirm.
- Target latency from end of utterance to card: under 3 seconds.
- **Zero-touch agreement ("the conversation is the interface", D48).** While a conflict or free-slot card is showing, a mutual agreement in the next utterances settles it with no gesture: one speaker proposes and the other accepts ("how about 4?" / "4 works"), or a joint "let's do 4" that the other confirms. It books an offered free slot, or a new agreed time only if the calendar shows it free, exactly like the tap path (`sendUpdates: 'none'`, invites only on Review save). It never auto-resolves "Book anyway", keep/skip or anything that sends email; one-sided statements, hesitation ("maybe 4, let me check") and sarcasm wait for a tap. A 6-second toast `Heard: 4:00 PM agreed | Booked | Tap to undo`; a tap deletes the event with no other effect and shows the card again. `ZERO_TOUCH=on|off` (default on) on the server and a contextual-menu switch on the glasses.

M4. **Promise capture**
- Commitments are extracted in both directions: `user_owes` and `counterpart_owes`, with action, object, due date (resolved to ISO when possible), confidence and the source quote.
- Low-confidence items are kept as "suggested" until confirmed.
- Direction comes from the wording ("I'll" vs "you'll"/"he'll") and the SDK `speakerRole` hint if it exists. Diarization labels are not identities. The user fixes direction on Review with menu item "Flip owner".

M5. **Session Review**
- On session end, a review card lists detected promises and meetings (max 5, most confident first). Tap toggles keep/drop for the highlighted item, swipe moves, long press confirms all kept items.
- Confirmed promises go to the ledger. Due dates create a Calendar reminder event for the user (optional per item, default on for `user_owes` with a due date).

M6. **Quick Note** (works without a live session)
- Long press anywhere on Home (after a 400 ms debounce that cancels if the system menu opens), or menu item "Quick note": record while held. The user says one or two sentences after a conversation ("Met Omar from Acme, promised the deck Thursday, he will intro me to Sara"). Same extraction, same review card.

M7. **Person Card and right-moment surfacing**
- Home shows the next meeting within 60 minutes and the open loops with its attendees.
- Person card: name, company, "You owe" items with lateness, "They owe" items, keep rate (kept/total of your promises to them).

M8. **One-tap Close**
- From a `user_owes` item: the server finds the most relevant Drive file (by keywords from the promise, most recently modified, owned by user) and drafts a Gmail to the counterpart with the Drive link and a short AI-written body.
- The lens shows the actual recipient, subject, first line and file name (not an AI summary of them).
- Long press sends. A 2-second text countdown follows ("Sending in 2", "Sending in 1"); tap during it cancels. Then a receipt: "Sent to omar@acme.example - Acme_deck_v3 - promise kept - kept 2/2".

M9. **Auto-verify**
- A server job checks Gmail for evidence: `user_owes` items look in Sent to the counterpart after creation; `counterpart_owes` items look in Inbox from the counterpart. Claude judges whether the email fulfills the promise. Fulfilled items close with an evidence link.
- Runs every 5 minutes and when the app opens.

M10. **Root exit contract and settings menu**
- Double tap on Home calls `shutDownPageContainer(1)`.
- Contextual menu: Start session, End session, Quick note, Demo mode on/off, Unlink account, and Flip owner (Review only). See docs/03.

M11. **Handshake Receipt: a two-sided agreement (D49)**
- Review gets a last row "Send receipt to <name>", checked by default when the counterpart's email is known. On the same hold-to-save it sends one plain-text email to them, as a reply in the latest thread when there is one: the agreed meeting time, what the user will do (with due dates), what the counterpart will do, and a link to `<PUBLIC_BASE_URL>/r/<token>`. The email says it was created with Handshake from notes taken during the conversation and links to /privacy.
- `/r/<token>` needs no account: the same items with first names only, "Confirm all", and "Something's wrong" per item with a short fix (max 140 characters). Each item is answered once. The link is a random 192-bit token (only its hash is stored), expires after 30 days, is rate limited and `noindex`.
- The lens shows the answer on Home and Person: "Omar confirmed the agreement" or "Omar changed: intro next week". A fix to their own promise is applied to the ledger at once; a fix to one of the user's promises (or the meeting) waits on Home as its own row until the user taps to accept (2x keeps theirs).
- **Nudge**: on Person, a late promise they owe (past due, or undated and older than 2 days) shows "nudge?". Tap drafts a short polite reminder in the same thread; it is sent with the existing hold plus 2-second undo, and the promise stays open.
- Demo: the receipt goes to the demo Gmail adapter; the /preview guided demo shows Omar opening it and confirming (a simulated click).

### Should have (if Must is done by end of Day 3)

S1. **Ask**: hold and ask "What did I promise Omar?" or "Who owes me something?" Two-line answer with source.
S2. **Keep rate** trend per person and weekly ("You kept 6 of 8 this week").
S3. **Browser preview** for judges: the glasses screens rendered in a 576 x 288 canvas on a static web page using a mock bridge and demo data.
S4. **Notion sync**: confirmed promises mirrored into a Notion database (Track 04 app, adds breadth).

### Could have

C1. Reschedule assistant: draft a polite reschedule email to the conflicting attendee with 2 alternative slots.
C2. Daily digest card on first open of the day: due today, overdue, owed to you.
C3. Attach the Drive file bytes instead of a link (needs `drive.readonly`).

### Won't have (this hackathon) - see docs/12 for reasons

- Face recognition, voice prints, speaker identification by biometric, FHE.
- Telegram, LinkedIn, Slack, Gemini or any app outside Track 04.
- Automatic sending of email or invites without a gesture.
- Storing audio or full transcripts.
- Background listening when the app is not open (platform does not allow it).

## Key user flows

### Flow A - Conflict in conversation (demo hero)
1. Karim meets Omar for coffee. Calendar event "Coffee with Omar" is now; Omar is an attendee.
2. Karim opens Handshake, taps Listen. Header: `REC 00:05 | Omar (Acme)`.
3. Omar: "Can we follow up next week, Tuesday at three?" Karim: "Tuesday at three works for me." (Scripted dialogue: docs/13.)
4. Within 3 seconds the lens shows `CONFLICT | Tue 3:00 PM` / `Busy: Sara - Acme sync 2:30-3:30` and the options `Free: 4:00 PM` (highlighted), `Free: 5:00 PM`, `Book 3:00 anyway + note to Sara`, `Keep Sara, skip`.
5. Karim sees `Free: 4:00 PM` already highlighted and says to Omar "Actually four is better, let's do four." Omar: "Four works for me."
6. Zero-touch (D48): that mutual agreement books 4:00 PM with no gesture. The lens shows `Heard: 4:00 PM agreed | Booked | Tap to undo` for 6 s; no invite goes out until Review. (With zero-touch off, or before Omar agrees, Karim taps the highlighted option instead.)

### Flow B - Promise capture and review
1. During the same talk Karim says "I'll send you the deck by Thursday." Omar says "Great, and I'll introduce you to Sara from our ops team."
2. Karim taps End. Review card shows 3 items: meeting Tue 4:00, `You owe: deck by Thu`, `Omar owes: intro to Sara`.
3. Long press confirms. Invite to Omar is sent, promises saved, Thursday reminder created.

### Flow C - Right moment
1. Two days later, 10 minutes before "Acme follow-up" with Omar, Karim opens Handshake. (Timing of this scene is open: docs/12 Q8.)
2. Home: `NEXT 4:00 PM - Omar (Acme)` / `You owe: deck - 1d late` / `Omar owes: intro to Sara`.
3. Tap opens the Close flow.

### Flow D - Close
1. Lens: `To: omar@acme.example` / `Subj: Deck as promised` / `"Hi Omar, here is the deck we discussed..."` / `File: Acme_deck_v3`.
2. Long press: 2 s text countdown (`Sending in 2`, `Sending in 1`), then `Sent. Promise kept. 2/2 with Omar.`

### Flow E - Auto-verify
1. Omar emails Karim the intro. The verifier marks `Omar owes: intro to Sara` as kept with the email link.
2. Next time Karim opens Home it shows `Omar kept: intro to Sara`.

## Success metrics for the demo and README

- Conflict card latency p50 and p90 (target p50 under 2.5 s).
- Promise extraction precision and recall on the eval set (target both at or above 0.85).
- Direction accuracy (who owes whom) at or above 0.9.
- Scheduling detection precision at or above 0.9 (false conflict cards are worse than missed ones).
- Zero sends without an explicit hold gesture (tested).

## Business story (for the 10% criterion and the VC judges)

- Who pays: professionals whose income depends on follow-through (sales, BD, founders, consultants).
- Pricing reference points from the Even Hub ecosystem: reply apps around 5 to 10 USD per month, workspace assistants 20 to 40 USD per month. Handshake: free tier (10 promises/month, conflict check unlimited), Pro 9.99 USD per month, Team plan with shared ledgers later.
- Expansion: Outlook/Microsoft 365, CRM sync, team accountability, phone and laptop companions.
- Safety: no audio stored, no biometrics, no auto-send, user-controlled deletion, minimal Google scopes, data retention 30 days for transcript snippets.
