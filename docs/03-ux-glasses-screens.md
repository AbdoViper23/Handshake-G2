# 03 - UX: Glasses Screens, Gestures, Voice

The lens is 576 x 288 px, monochrome green, single proportional firmware font, no background fill, no emoji. Design for a 2-second glance.

## Global layout (every screen)

Three text containers, stacked. Only the body captures input.

| Container | containerID | containerName | x | y | w | h | isEventCapture | Notes |
|---|---|---|---|---|---|---|---|---|
| header | 1 | `hdr` | 0 | 0 | 576 | 40 | 0 | One left-aligned status line: mode, counterpart, `REC`, `DEMO`, time |
| body | 2 | `body` | 0 | 40 | 576 | 204 | 1 | Main content, max about 6 lines |
| footer | 3 | `ftr` | 0 | 244 | 576 | 44 | 0 | Gesture hints, dimmer (`textColor: 2`) |

No image containers. The undo screen uses a text countdown (D24).

Rules:
- About 42 characters per line, measured. Verify with the `font-measurement` skill and on hardware. Truncate with `...` rather than wrap into a 7th body line.
- **No right alignment and no column alignment with spaces anywhere** (the font is proportional, D23). The header is one left-aligned line whose parts are joined with ` | `, for example `REC 02:14 | Omar (Acme)`. Body lines that pair a label with a status use ` - `, for example `You owe: deck - 1d late`.
- **Demo mode:** every header starts with `DEMO | ` (Hard rule 8), for example `DEMO | REC 02:14 | Omar (Acme)`. Truncate the end of the header, never the `DEMO` prefix.
- Keep body content short enough that it never overflows. If the capture container overflows, the firmware scrolls it and swipe events become scrolling.
- Brightness: `textColor` 4 for primary, 3 for secondary, 2 for hints. Avoid 0 and 1 (may be near invisible).
- Use `textContainerUpgrade` for live updates (counters, REC timer, transcript tail, undo countdown). Use `rebuildPageContainer` only when switching screens.
- Re-send `menuObject` on every rebuild, otherwise the contextual menu disappears.
- Selection cursor: prefix the active line with `> ` (or `▶ `). Inactive lines get two spaces.
- Reliable glyphs: `━ ─ █ ▲ ▼ ▶ ◀ ● ○ ■ □ ★ ☆ ╭ ╮ ╯ ╰ │`. Do not use emoji or uncommon symbols (unsupported glyphs are silently dropped).
- Times: `Tue 3:00 PM`. Lateness: `1d late`, `due today`, `due Thu`.
- `<host>` below means the host of `PUBLIC_BASE_URL` (we own no domain, D17). Keep it short enough that `1. Open  <host>/link` fits one line; if it does not, put `<host>/link` on its own line.

## Gesture map (consistent everywhere)

| Gesture | SDK event | Meaning |
|---|---|---|
| Tap (single press) | `textEvent.eventType` CLICK (0, sometimes `undefined`) | Primary action on the highlighted line. Never destructive, never sends email. |
| Double tap | DOUBLE_CLICK (3) | Back. On the root page (S1 HOME, or S0 PAIR when it is the startup page) it calls `shutDownPageContainer(1)`. |
| Swipe up / down | SCROLL_TOP (1) / SCROLL_BOTTOM (2) | Move highlight or cycle options. |
| Long press start / release | `sysEvent.eventType` LONG_PRESS_EVENT (9) / LONG_PRESS_RELEASE_EVENT (10) | Home and Person: push-to-talk (record while held), after the 400 ms debounce below. Review: confirm all. Close: hold to send (send fires on release after at least 600 ms). |
| Tap then long press | system | Opens the contextual menu (system gesture, we only receive `menuItemClickEvent`). |
| R1 ring | same events as touchpad | Must be fully usable with ring alone. Verify mapping on hardware. |

### Long press vs contextual menu (D16)

The system menu gesture (tap then long press) may also deliver LONG_PRESS (9) to us. On Home and Person, a long press starts Quick Note (or Ask) only after a 400 ms debounce. If a `menuItemClickEvent`, a FOREGROUND_ENTER (4), or a LONG_PRESS_RELEASE (10) arrives inside that window, cancel and do not start recording. Quick Note is also available as menu item 3. Check the real event sequence in the simulator on Day 1 and log it in docs/12.

### Contextual menu

itemName max 32 bytes, itemID non-zero. The menu is re-sent on every rebuild, so it can differ per screen.

| itemID | itemName | Shown on |
|---|---|---|
| 1 | Start session | all screens except while a session runs (S2, S3, S4 and their toasts) and S8 |
| 2 | End session | S2 LIVE, S3, S4 (D32) |
| 3 | Quick note | all screens except while a session runs, S8 and S9 |
| 4 | Demo mode on/off | all screens |
| 5 | Unlink account | all screens |
| 6 | Flip owner | S5 REVIEW only: flips `You owe` and `They owe` on the highlighted promise (D22) |

Do not add an exit item (the system provides "Close").

## Screens

Text below is the exact copy style. `<...>` = dynamic values. Example values match the demo seed in `docs/13-demo-seed.md`.

### S0 PAIR (first run, not linked)

```
hdr:  HANDSHAKE | SETUP
body: Link your Google account
      1. Open  <host>/link
      2. Enter code  482 913
      Waiting...
ftr:  Tap: demo mode | 2x: exit
```
- Poll `/pair/status` every 2 s while visible. Code expires in 10 min, then refresh.
- Tap switches to demo mode (seeded data, header starts with `DEMO | `).
- When S0 is the startup page it is the root: double tap calls `shutDownPageContainer(1)`.

### S1 HOME (root)

Variant A - next meeting soon:
```
hdr:  HANDSHAKE | 3:52 PM
body: NEXT 4:00 PM - Omar (Acme)
      > You owe: deck - 1d late
        Omar owes: intro to Sara
      3 open loops today
ftr:  Tap: open | Hold: note | 2x: exit
```
Variant B - nothing soon:
```
body: > Start listening
        Due today: 2 - Owed to you: 3
        Kept this week: 6/8
```
- Variant A lists the loops, then `Start listening`; a promise kept by the verifier shows as `Omar kept: intro to Sara`. Variant B footer: `Tap: listen | Hold: note | 2x: exit`.
- Tap on "Start listening" opens S2. Tap on a promise opens S7 (Close) for `You owe`, or S6 (Person) for `owes you`.
- Long press (after the 400 ms debounce): Quick Note (S9). Double tap: `shutDownPageContainer(1)` (system exit dialog).

### S2 LIVE (session running)

```
hdr:  REC 02:14 | Omar (Acme)
body: ...works for me, Tuesday at three
      Caught: 1 meeting - 2 promises
ftr:  Tap: end session
```
- Body line 1: the transcript tail (last 60 characters, then fitted to the line width). Update with `textContainerUpgrade` at most every 500 ms.
- Body line 2: counters.
- When the server pushes a card, switch to S3 or S4 (session keeps streaming in the background of our app).
- If the counterpart is unknown: header shows `REC 00:12 | Who?` and body offers a list of recent people (swipe, tap; footer `Tap: pick | Swipe: next | Menu: end`).

### S3 CONFLICT (pushed during session)

```
hdr:  CONFLICT | Tue 3:00 PM
body: Busy: Sara - Acme sync 2:30-3:30
      > Free: 4:00 PM
        Free: 5:00 PM
        Book 3:00 anyway + note to Sara
        Keep Sara, skip
ftr:  Tap: choose | Swipe: next | 2x: dismiss
```
- This screen is the source of truth for conflict-card gestures: swipe moves the highlight, tap chooses the highlighted option, double tap dismisses (keep existing, do nothing).
- Option order is fixed: free alternatives first, then "Book anyway", then "Keep, skip". **The cursor starts on the first free alternative, never on a double-booking (D14).** If there are no free alternatives, the cursor starts on "Keep Sara, skip".
- Free alternatives are computed server-side by the canonical rule in docs/06 (same day, working hours 09:00-19:00 in user tz, same duration, sorted by distance from the proposed time, max 2).
- Tap on "Free: 4:00 PM": creates the Omar event at 4:00 PM (`sendUpdates: 'none'`, invite goes out on Review).
- Tap on "Book 3:00 anyway + note to Sara": creates the Omar event at 3:00 PM (`sendUpdates: 'none'`) and queues a minimal reschedule draft for Sara. The draft appears in Review as its own item. It is never sent automatically.
- After a choice: S3b toast for 2 s, then back to S2.
```
body: Booked Tue 4:00 PM with Omar
      Invite goes out on review
```
- Auto-dismiss without action after 20 s returns to S2 and keeps the item in review as "unresolved".

### S3c ZERO-TOUCH BOOKED (D48, pushed instead of a choice)

When the conversation settles an open S3/S4 card by mutual agreement on a free time, the card is replaced by:
```
hdr:  BOOKED | REC 02:14
body: Heard: 4:00 PM agreed
      Booked Tue 4:00 PM with Omar. Invite goes out when you save.
ftr:  Tap to undo | 2x keep
```
- Stays 6 s, then back to S2 with the booking kept (it is still a Review item; dropping it there deletes the event).
- Tap: `Undoing...`, the event is deleted with no other change, and the same card comes back (it will not book itself again). A failed undo shows `NOT DONE` / `Could not reach calendar. Still booked.`
- 2x: keep and go back to S2 at once.
- Never shown for "Book anyway", keep or skip, and never for anything that sends email.
- Contextual menu `Zero-touch on/off` (every screen except S8 Undo) switches it; a 2.5 s `SETTINGS` toast says `Zero-touch off` / `Cards wait for your tap.` (or `Zero-touch on` / `Agreed free times book themselves.`).

### S4 SLOT OK (pushed, no conflict)

```
hdr:  FREE | Tue 3:00 PM
body: > Book Omar Tue 3:00 PM
        Skip
ftr:  Tap: choose | 2x: dismiss
```
Auto-dismiss after 10 s (default: not booked, item remains in review).

### S5 REVIEW (after End session or Quick Note)

```
hdr:  REVIEW | Omar (Acme) | 3 items
body: > [x] Meet Tue 4:00 PM (send invite)
        [x] You owe: deck by Thu
        [x] Omar owes: intro to Sara
ftr:  Tap: toggle | Hold: save all | 2x: back
```
- `[x]` keep, `[ ]` drop. Defaults: keep if confidence >= 0.7, else `[ ]` with `?` suffix.
- Menu item 6 "Flip owner" flips the direction of the highlighted promise (`You owe` <-> `Omar owes`). Speaker labels are not identities, so this is the user's fix for direction (D22).
- A reschedule draft queued from S3 ("Book anyway + note") is its own item, for example `[x] Note to Sara: reschedule`. Saving it creates a Gmail draft to Sara in the user's Drafts. It is never sent from Review.
- Hold (long press, at least 600 ms): saves kept items, sends invites for kept meetings, creates reminder events for `You owe` with due dates.
- Then a 2 s toast: `Saved 3. Reminder set for Thu.` and go Home.

Kept items show their evidence (D47): `Kept: intro to Sara | Omar's email, Nov 27` on Home (context line) and on S6 (latest kept, above the keep rate). The first time the app opens after the verifier closed a promise, a 2.5 s toast says it once: header `KEPT`, `Omar kept: intro to Sara`, `Found in Omar's email, Nov 27. Closed for you.`, tap to dismiss.

Receipt answers (D49) on S1: the context line shows `Omar confirmed the agreement` or `Omar changed: intro next week`. A fix to one of your promises (or the meeting) becomes the first list row, `> Omar changed: deck by Friday please`, footer `Tap review | ...`; tap opens S13.


Receipt row (D49): when the counterpart's email is known, the last row is `■ Send receipt to Omar` (checked by default; tap unchecks). It is not counted in `Save k of n?`. With the cursor on it, the hint says `Saving emails Omar a receipt to confirm`. The email goes out only with the hold-to-save. With five items plus the receipt row the hint line is dropped so the list fits.

### S13 CHANGE (D49, a counterpart's fix to your side)
```
hdr:  CHANGE
body: Omar changed your agreement
      Was: send the deck by Thu, Nov 26
      [Now: deck by Friday please]          (framed)
      Your ledger changes only if you accept.
ftr:  Tap accept | 2x keep yours
```
Tap: `Updating...`, then a 2.5 s toast `UPDATED` / `Due date now Fri.` (or `Note added.`; a meeting fix says `Noted. Calendar unchanged.`). 2x: `NO CHANGE` / `Kept yours. Nothing changed.` Both return Home.

### S6 PERSON

```
hdr:  OMAR | Acme | kept 1/2
body: YOU OWE
      > deck - 1d late
      THEY OWE
        intro to Sara - pending
ftr:  Tap: act | Hold: ask | 2x: back
```


Receipt and Nudge on S6 (D49): the line above the keep rate shows the latest receipt answer (`Omar confirmed the agreement`) before the latest kept item. A late promise they owe ends in ` - nudge?` and the footer says `Tap nudge`: tap opens S7 in nudge mode (header `READY TO SEND | nudge Omar: intro to Sara`, To, `Subject: Re: ...`, the reminder's first line on two rows, no file), the same hold plus S8 2-second undo, then S10 `Nudge sent to Omar` / `Omar still owes: intro to Sara`.

### S7 CLOSE (draft preview, shows the real email)

```
hdr:  SEND? | deck to Omar
body: To: omar@acme.example
      Subj: The deck, as promised
      "Hi Omar, great talking today. Here..."
      File: Acme_deck_v3
ftr:  Hold: send | Swipe: other file | 2x: cancel
```
- Content shown is the actual To, Subject, first body line and Drive file name that will be sent. Never a paraphrase.
- Swipe cycles up to 3 candidate files.
- Hold for at least 600 ms then release: go to S8.

### S8 UNDO (2 s, text countdown only)

```
hdr:  SENDING
body: Sending in 2
      To: omar@acme.example
      Tap to undo
ftr:
```
- Body line 1 counts down with `textContainerUpgrade`: `Sending in 2`, then `Sending in 1`. No image ring (D24).
- Tap cancels with zero side effects. After 2 s the client calls `/close/send`.

### S9 QUICK NOTE (hold to talk)

```
hdr:  NOTE | ● 00:04
body: Listening...
      "met Omar, promised the deck Thursday"
ftr:  Release to finish
```
On release: process, then S5 REVIEW.

### S10 RECEIPT

```
hdr:  DONE
body: Sent to omar@acme.example
      deck - promise kept
      Kept with Omar: 2/2
ftr:  Tap: home
```

### S11 ASK (Should have)

Hold on Person (after the 400 ms debounce), ask a question, release. A hold on Home is always Quick Note (D32).
```
hdr:  ASK
body: You promised Omar:
      deck by Thu (1d late)
      Source: session Nov 25, 4:10 PM
ftr:  Tap: back | 2x: back
```

### S12 STATUS / ERRORS

```
body: Offline. Showing saved data.
body: Google link expired. Relink at <host>/link
body: Could not reach calendar. Not booked.
```
Every error tells the user what did not happen.

## Voice design

- Push-to-talk only (hold). Live Session is an explicit mode with `REC` always visible.
- Short intents supported in Quick Note and Ask: "remind me...", "I promised...", "what do I owe Omar", "who owes me".
- The app never speaks (no speaker). Feedback is always one short text card.

## Timing and feedback budget

| Interaction | Target |
|---|---|
| Tap to screen change | under 300 ms (local) |
| End of utterance to conflict card | under 3 s |
| Release to review card (Quick Note) | under 4 s |
| Hold to send to receipt | 2 s undo + under 2 s send |
