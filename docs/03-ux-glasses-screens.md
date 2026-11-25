# 03 - UX: Glasses Screens, Gestures, Voice

The lens is 576 x 288 px, monochrome green, single firmware font, no background fill, no emoji. Design for a 2-second glance.

## Global layout (every screen)

Three text containers, stacked. Only the body captures input.

| Container | containerID | containerName | x | y | w | h | isEventCapture | Notes |
|---|---|---|---|---|---|---|---|---|
| header | 1 | `hdr` | 0 | 0 | 576 | 40 | 0 | Status line: mode, counterpart, `REC`, `DEMO`, time |
| body | 2 | `body` | 0 | 40 | 576 | 204 | 1 | Main content, max about 6 lines |
| footer | 3 | `ftr` | 0 | 244 | 576 | 44 | 0 | Gesture hints, dimmer (`textColor: 2`) |

Optional: one image container (max 288 x 144) for the undo countdown ring on the Undo screen only. Max 4 image + 8 other containers per page.

Rules:
- About 42 characters per line, measured. Verify with the `font-measurement` skill and on hardware. Truncate with `...` rather than wrap into a 7th body line.
- Keep body content short enough that it never overflows. If the capture container overflows, the firmware scrolls it and swipe events become scrolling.
- Brightness: `textColor` 4 for primary, 3 for secondary, 2 for hints. Avoid 0 and 1 (may be near invisible).
- Use `textContainerUpgrade` for live updates (counters, REC timer, transcript tail). Use `rebuildPageContainer` only when switching screens.
- Re-send `menuObject` on every rebuild, otherwise the contextual menu disappears.
- Selection cursor: prefix the active line with `> ` (or `▶ `). Inactive lines get two spaces.
- Reliable glyphs: `━ ─ █ ▲ ▼ ▶ ◀ ● ○ ■ □ ★ ☆ ╭ ╮ ╯ ╰ │`. Do not use emoji or uncommon symbols (unsupported glyphs are silently dropped).
- Times: `Tue 3:00 PM`. Lateness: `1d late`, `due today`, `due Thu`.

## Gesture map (consistent everywhere)

| Gesture | SDK event | Meaning |
|---|---|---|
| Tap (single press) | `textEvent.eventType` CLICK (0, sometimes `undefined`) | Primary action on the highlighted line. Never destructive, never sends email. |
| Double tap | DOUBLE_CLICK (3) | Back. On Home (root) it calls `shutDownPageContainer(1)`. |
| Swipe up / down | SCROLL_TOP (1) / SCROLL_BOTTOM (2) | Move highlight or cycle options. |
| Long press start / release | `sysEvent.eventType` LONG_PRESS_EVENT (9) / LONG_PRESS_RELEASE_EVENT (10) | Home and Person: push-to-talk (record while held). Review: confirm all. Close: hold to send (send fires on release after at least 600 ms). |
| Tap then long press | system | Opens the contextual menu (system gesture, we only receive `menuItemClickEvent`). |
| R1 ring | same events as touchpad | Must be fully usable with ring alone. Verify mapping on hardware. |

Contextual menu items (itemName max 32 bytes, itemID non-zero):

| itemID | itemName |
|---|---|
| 1 | Start session |
| 2 | End session |
| 3 | Quick note |
| 4 | Demo mode on/off |
| 5 | Unlink account |

Do not add an exit item (system provides "Close").

## Screens

Text below is the exact copy style. `<...>` = dynamic values.

### S0 PAIR (first run, not linked)

```
hdr:  HANDSHAKE                       SETUP
body: Link your Google account
      1. Open  hshk.app/link
      2. Enter code  482 913
      Waiting...
ftr:  Tap: demo mode   Double tap: exit
```
- Poll `/pair/status` every 2 s while visible. Code expires in 10 min, then refresh.
- Tap switches to demo mode (seeded data, header shows `DEMO`).

### S1 HOME (root)

Variant A - next meeting soon:
```
hdr:  HANDSHAKE                    3:52 PM
body: NEXT 4:00 PM  Omar (Acme)
      > You owe: deck            1d late
        Omar owes: intro to Sara
      3 open loops today
ftr:  Tap: open  Hold: note  2x: exit
```
Variant B - nothing soon:
```
body: > Start listening
        Due today: 2   Owed to you: 3
        Kept this week: 6/8
```
- Tap on "Start listening" opens S2. Tap on a promise opens S7 (Close) for `You owe`, or S6 (Person) for `owes you`.
- Long press: Quick Note (S9). Double tap: system exit dialog.

### S2 LIVE (session running)

```
hdr:  REC 02:14   Omar (Acme)
body: ...works for me, Tuesday at three
      Caught: 1 meeting  2 promises
ftr:  Tap: end session
```
- Body line 1: last final transcript fragment (max 42 chars, tail-truncated), dim (`textColor 3`). Update with `textContainerUpgrade` at most every 500 ms.
- Body line 2: counters.
- When the server pushes a card, switch to S3 or S4 (session keeps streaming in the background of our app).
- If the counterpart is unknown: header shows `REC 00:12  Who?` and body offers a list of recent people (swipe, tap) or "Say a name" (hold).

### S3 CONFLICT (pushed during session)

```
hdr:  CONFLICT          Tue 3:00 PM
body: Busy: Sara - Acme sync 2:30-3:30
      > Book Omar 3:00, move Sara
        Free: 4:00 PM
        Free: 5:00 PM
        Keep Sara, skip
ftr:  Tap: choose  Swipe: next  2x: dismiss
```
- Options are generated server-side. Free slots come from free/busy within plus or minus 3 hours on the same day, same duration (default 30 min).
- Tap on "Book Omar 3:00, move Sara": creates the Omar event (no invite yet) and queues a reschedule draft for Sara (review later, never auto-sent).
- Tap on "Free: 4:00 PM": creates Omar event at 4:00 (no invite yet).
- After a choice: S3b toast for 2 s, then back to S2.
```
body: Booked Tue 4:00 PM with Omar
      Invite goes out on review
```
- Auto-dismiss without action after 20 s returns to S2 and keeps the item in review as "unresolved".

### S4 SLOT OK (pushed, no conflict)

```
hdr:  FREE              Tue 3:00 PM
body: > Book Omar Tue 3:00 PM
        Skip
ftr:  Tap: choose  2x: dismiss
```
Auto-dismiss after 10 s (default: not booked, item remains in review).

### S5 REVIEW (after End session or Quick Note)

```
hdr:  REVIEW  Omar (Acme)        3 items
body: > [x] Meet Tue 4:00 PM  (send invite)
        [x] You owe: deck by Thu
        [x] Omar owes: intro to Sara
ftr:  Tap: toggle  Hold: save all  2x: back
```
- `[x]` keep, `[ ]` drop. Defaults: keep if confidence >= 0.7, else `[ ]` with `?` suffix.
- Hold (long press, at least 600 ms): saves kept items, sends invites for kept meetings, creates reminder events for `You owe` with due dates.
- Then a 2 s toast: `Saved 3. Reminder set for Thu.` and go Home.

### S6 PERSON

```
hdr:  OMAR  Acme              kept 6/8
body: YOU OWE
      > deck                     1d late
      THEY OWE
        intro to Sara            pending
ftr:  Tap: act  Hold: ask  2x: back
```

### S7 CLOSE (draft preview, shows the real email)

```
hdr:  SEND?                    deck to Omar
body: To: omar@acme.com
      Subj: The deck, as promised
      "Hi Omar, great talking today. Here..."
      File: Acme_deck_v3
ftr:  Hold: send   Swipe: other file  2x: cancel
```
- Content shown is the actual To, Subject, first body line and Drive file name that will be sent. Never a paraphrase.
- Swipe cycles up to 3 candidate files.
- Hold for at least 600 ms then release: go to S8.

### S8 UNDO (2 s)

```
hdr:  SENDING                         2s
body: Sending to omar@acme.com
      Tap to undo
ftr:
```
- Countdown with `textContainerUpgrade` (2s, 1s) or an image ring. Tap cancels with zero side effects. After 2 s the server sends the draft.

### S9 QUICK NOTE (hold to talk)

```
hdr:  NOTE                        ● 00:04
body: Listening...
      "met Omar, promised the deck Thursday"
ftr:  Release to finish
```
On release: process, then S5 REVIEW.

### S10 RECEIPT

```
hdr:  DONE
body: Sent to omar@acme.com
      deck - promise kept
      Kept with Omar: 7/8
ftr:  Tap: home
```

### S11 ASK (Should have)

Hold on Person or Home, ask a question, release.
```
hdr:  ASK
body: You promised Omar:
      deck by Thu (1d late)
      Source: session Nov 25, 4:10 PM
ftr:  Tap: open   2x: back
```

### S12 STATUS / ERRORS

```
body: Offline. Showing saved data.
body: Google link expired. Relink at hshk.app/link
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
