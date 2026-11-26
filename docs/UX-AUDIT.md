# UX audit of the lens and the browser preview

Date: 2026-11-25. Scope: every glasses screen in every state, plus the `/preview` browser experience.

## How the screenshots are made

- A dev-only **lens gallery** (`apps/glasses/src/dev/gallery.ts`, loaded only by the Vite dev server with `?gallery`) renders every screen in every state from fixtures (`src/dev/fixtures.ts`) through the real screen code: 62 states covering empty, loading, normal, long names and titles, error, offline and DEMO.
- `tsx scripts/lens-shots.ts <dir>` drives the **Even Hub simulator** (real LVGL font, real `textColor`) through the gallery with its automation API and saves `<dir>/sim/NN-<state>.png` (2x, nearest-neighbor, flattened on black). It also drives the **browser preview** through the same states into `<dir>/preview/`.
- `tsx scripts/contact-sheet.ts <dir> <prefix>` builds 8-up contact sheets.
- Before: `docs/screenshots/before/sim/`, `docs/screenshots/before/preview/`, sheets in `docs/screenshots/before/sheets/` (`index.txt` maps sheets to states).

## Rubric (1-5 per screen)

| # | Criterion |
|---|---|
| G | 2-second glance: the one thing that matters is obvious |
| A | One primary action that is clear |
| H | Hierarchy through brightness and position |
| F | Every line fits, no overflow, no truncation of key words |
| C | Consistent footer hints and gestures |
| L | Feedback within 300 ms for every input |
| R | Usable with ring-only input |
| W | Wording natural, short, human, no jargon |

## Before scores (own audit, simulator frames)

| Screen | G | A | H | F | C | L | R | W | Avg |
|---|---|---|---|---|---|---|---|---|---|
| S0 Pair | 4 | 3 | 2 | 4 | 3 | 3 | 5 | 3 | 3.4 |
| S1 Home | 3 | 4 | 2 | 2 | 3 | 3 | 4 | 3 | 3.0 |
| S2 Live | 3 | 3 | 2 | 3 | 3 | 2 | 4 | 3 | 2.9 |
| S3/S4 Conflict, Slot OK | 4 | 4 | 2 | 3 | 3 | 2 | 5 | 3 | 3.3 |
| S3b toasts | 4 | 3 | 3 | 4 | 2 | 4 | 4 | 3 | 3.4 |
| S5 Review | 3 | 3 | 2 | 3 | 3 | 3 | 4 | 3 | 3.0 |
| S6 Person | 3 | 3 | 3 | 2 | 3 | 2 | 4 | 3 | 2.9 |
| S7 Close | 4 | 4 | 2 | 2 | 3 | 3 | 4 | 3 | 3.1 |
| S8 Undo | 3 | 4 | 2 | 4 | 2 | 4 | 5 | 4 | 3.5 |
| S10 Receipt | 4 | 4 | 2 | 2 | 3 | 5 | 5 | 3 | 3.5 |
| S9 Quick Note | 4 | 4 | 3 | 4 | 3 | 3 | 4 | 3 | 3.5 |
| S11 Ask | 4 | 4 | 2 | 4 | 2 | 3 | 4 | 4 | 3.4 |
| S12 Status | 3 | 4 | 2 | 3 | 3 | 4 | 5 | 4 | 3.5 |
| Onboarding | - | - | - | - | - | - | - | - | missing (1) |
| /preview | 3 | 3 | 2 | 2 | 3 | 4 | - | 3 | 2.9 |

## Cross-cutting problems (before)

1. **No hierarchy inside the body.** Header and body are both `textColor` 4; only the footer is dimmer. On every decision screen the context line (busy event, subject, quote) is as loud as the choice. One body container means one brightness for everything in it.
2. **Footer grammar is inconsistent.** `Tap: demo mode | 2x: exit`, `Tap: end session`, `Release to finish`, `Tap: back | 2x: back` (ask-answer), `Menu: end` (live-who), and empty footers on toasts, undo, processing and ending. Double tap is called exit, cancel, dismiss and back.
3. **Key words get truncated.** Long company names push the time or name off the header (home-long, live-long-name, review-long, person-long). The recipient address and file name are cut on close-long and receipt-long, which are exactly the words a user must verify before sending.
4. **No perceived-latency states.** Nothing shows between "a time was heard" and the conflict card arriving. Quick Note says `Processing...` and never shows what was heard. Choosing on a card appends `Working...` at the bottom.
5. **Live screen does not acknowledge catches.** Only counters (`Caught: 0 meetings - 0 promises` from second one, which reads as a failure). The transcript tail starts mid-word (`...t us circle back`, live-long-name).
6. **The `●` glyph renders as an oversized dot** in the simulator header of note-hold / note-menu (it does not match the text baseline).
7. **No onboarding.** The gestures (tap, swipe, hold, double tap, tap-then-hold for the menu) are never taught. A judge entering demo mode lands on Home without knowing hold = talk.
8. **Status screens are anonymous.** Header `HANDSHAKE` for every error; the body does not separate "what did not happen" from "what to do next".
9. **Header mode words vary:** `SEND?`, `DONE`, `NOT DONE`, `SENDING`, `NOT SENT`, `FREE`, `PERSON`. Some are questions, some states.
10. **Preview fidelity.** The preview uses a 21 px Helvetica that is much wider than the LVGL font, so long lines are squeezed by `fillText(maxWidth)` (visible on home-long). It has no frame, controls are keyboard-only (no phone use), no guided demo, and the page does not say which gesture to try next.

## Problems per screen (before)

### S0 Pair (pair-loading, pair-code, pair-long-host, pair-offline)
- The tap-for-demo path, which is what judges will use, appears only in the dim footer (`Tap: demo mode`).
- `Waiting...` does not say for what. pair-loading shows `Waiting...` before any code exists.
- pair-offline: `Offline. Retrying...` gives no next step and no way to the demo is mentioned in the body.
- Tapping gives no immediate feedback while the demo session is created (network round trip).

### S1 Home (home-*)
- home-now-omar: `NOW 3:42 PM - Omar (Acme)` reads like the current time is 3:42 while the header says 3:52. It means "the meeting with Omar started at 3:42".
- home-loading: a bare `> Start listening` with no time in the header and no sign that data is loading.
- home-empty: `Due today: 0 - Owed to you: 0` and `Kept this week: 0/0` are cold; nothing says "you are all clear".
- home-long: the next-meeting line and every loop are cut; the user cannot tell what is owed.
- `open loops` is jargon. `Hold: note` does not say it is voice.
- home-offline appends the offline line at the bottom of the list at full brightness.

### S2 Live (live-*)
- `Caught: 0 meetings - 0 promises` from the first second (live-start) reads like nothing is working.
- No acknowledgement when something is caught, no "Checking calendar" when a time is heard.
- live-who: footer `Menu: end` is jargon; the picker has no "Skip" or "Someone else".
- live-long-name: the timer survives but the company name eats the header; the tail is cut mid-word.
- live-ending: no footer, `Finishing...` + `Building your review.` is fine but could say how long.
- live-reconnecting: `Reconnecting...` at full brightness with no reassurance that audio is not lost.

### S3/S4 Conflict and Slot OK (conflict*, slot-ok)
- The busy line has the same brightness as the options; the question ("3:00 PM clashes with Sara") is never stated.
- Options are states (`Free: 4:00 PM`) rather than verbs (`Book 4:00 PM`). `Book 3:00 anyway + note to Sara` is long; `Keep Sara, skip` is awkward.
- conflict-long: the busy line is cut before the time range.
- conflict-working: `Working...` is appended under the options and the cursor stays; it does not say what is being done.
- The REC timer disappears while the card is up, so it is unclear that recording continues.
- slot-ok: `FREE | Tue 3:00 PM` header plus `Book Omar Tue 3:00 PM` repeats the time.

### S3b toasts and S5 saved toast (booked-toast, not-booked-toast, saved-toast)
- No footer: the user does not know a tap returns early.
- booked-toast does not say what did not happen (Sara's meeting is unchanged, no invite yet).
- `NOT DONE` is a poor header for a failure.

### S5 Review (review-*)
- Header carries the count but no question; the user must infer that hold saves.
- `Hold: save all` while it saves only the checked items.
- review-no-person: `They owes: intro to Sara` (grammar bug).
- review-saving and review-error append the status below the list at full brightness.
- review-empty: `Nothing caught in this session.` with `Tap: home` is fine but cold.
- Flip owner exists only in the contextual menu and is not hinted.

### S6 Person (person-*)
- `kept 1/2` in the header is unexplained; `Tap: act` is vague.
- person-loading shows only `Loading...` with `PERSON` header and no name.
- person-long cuts every promise and the due label.
- person-empty: `nothing open` twice; could be one friendly line.

### S7 Close (close-*)
- To, Subj, quote and File are equally bright; the recipient and file (what must be verified) do not stand out.
- close-long: recipient and file name truncated (the opposite of "never a paraphrase").
- close-private-file: `(not shared)` does not say the consequence (the link will not open for Omar).
- close-no-file: nothing says "No file attached".
- `Subj:` abbreviation.

### S8 Undo (undo-*)
- `Sending in 2` and `Tap to undo` are separate lines with the same weight as `To:`; the countdown is not unmistakable.
- No progress bar; empty footer.
- undo-cancelled: `NOT SENT` + `Not sent. Draft deleted.` repeats itself.

### S10 Receipt (receipt, receipt-long)
- `deck - promise kept` and `Kept with Omar: 2/2` are jargon-ish; the recipient is truncated in receipt-long.

### S9 Quick Note (note-*)
- The `●` glyph renders oversized.
- note-processing says `Processing...` and never shows what was heard before the review.

### S11 Ask (ask-*)
- ask-answer footer `Tap: back | 2x: back` is redundant.
- The answer, the source and the question share one brightness.

### S12 Status (status-*)
- Header `HANDSHAKE` for every error; no `NOT DONE` or similar signal.
- status-google-expired: the URL takes a full line and the next step is buried.
- status-pending: `Pending. Gmail is checked every 5 min.` is technical.

## Independent judge (before)

A separate agent acting as a strict Even Realities design judge scored the same simulator frames with docs/03, the docs/01 rubric and the Even Hub design guidelines. It did not see the audit above.

| Screen | G | A | H | F | C | L | R | W | Avg |
|---|---|---|---|---|---|---|---|---|---|
| S0 Pair | 4 | 4 | 2 | 4 | 4 | 3 | 4 | 3 | 3.5 |
| S1 Home | 3 | 2 | 2 | 2 | 4 | 2 | 4 | 3 | 2.8 |
| S2 Live | 4 | 4 | 2 | 3 | 3 | 2 | 3 | 4 | 3.1 |
| S3/S4 Conflict, Slot OK, toasts | 3 | 4 | 2 | 3 | 3 | 4 | 4 | 3 | 3.3 |
| S5 Review | 3 | 3 | 2 | 2 | 3 | 4 | 3 | 2 | 2.8 |
| S6 Person | 4 | 3 | 2 | 2 | 3 | 4 | 4 | 3 | 3.1 |
| S7 Close | 4 | 5 | 2 | 2 | 4 | 3 | 4 | 4 | 3.5 |
| S8 Undo | 4 | 4 | 2 | 5 | 2 | 5 | 5 | 3 | 3.8 |
| S10 Receipt | 4 | 4 | 2 | 3 | 4 | 5 | 5 | 4 | 3.9 |
| S9 Quick Note | 4 | 4 | 3 | 5 | 4 | 3 | 4 | 4 | 3.9 |
| S11 Ask | 4 | 3 | 2 | 5 | 2 | 4 | 4 | 3 | 3.4 |
| S12 Status | 3 | 2 | 2 | 4 | 2 | 4 | 4 | 3 | 3.0 |

Findings the judge added (beyond the list above), all accepted unless noted:

- **The conflict card never names Omar** (conflict). The pitch is "Book Omar or keep Sara?", so the options must name him, and the clash must be stated in one line. Busy times need AM/PM (`2:30-3:30 PM`).
- conflict-no-free does not say why there are no alternatives (`No free time near 3:00`). slot-ok has two options but no `Swipe` hint and no "you're free" line.
- **live-ending still shows `REC 02:14` after the mic is off.** Misleading and a privacy problem; the header must change to a non-recording state.
- Live: transcript and counters share one brightness; the counter or the catch should lead and the transcript should be dim.
- live-who: add `Skip, someone else`; make every live screen end the same way.
- Review: `[x]`/`[ ]` differ in width in the proportional font (use `■`/`□`); the trailing `?` is unexplained (use a word); `Hold: save all` should say only checked items are saved; the saved toast should mention the invite that went out (an outbound write the user should see).
- Person: section labels as bright as the items; `kept 1/2` should read `kept 1 of 2`; person-empty still offers `Tap: act`; person-error says `Nothing changed` for a read.
- Close: the recipient must never be truncated on the send screen (wrap it); show a file counter for swipe (`1/2`); show progress while the hold is held (`Keep holding...`); close-no-file needs `No file attached`; close-error should say how to relink.
- Undo: put `Tap undo` in the footer like every other screen; a bar reads faster than a number.
- Ask: `Source: session` is jargon; offer `Hold ask again` after an answer or an error.
- Status: headers should name the state (`OFFLINE`, `NOT SAVED`), and back is `Tap` on some screens and `2x` on others; pick one rule.
- Counts appear as `kept 1/2`, `Kept with Omar: 2/2`, `Kept this week: 6/8`: use one style.
- Truncation should protect suffixes (due labels, counts) and cut the company name first in headers.
- Home: the cursor starts on a promise in variant A and on `Start listening` in variant B, so a tap does different things. *Partly accepted:* docs/03 puts loops first before a meeting on purpose (right-moment surfacing), so the order stays, but the footer now names exactly what tap will do for the highlighted row.
- home-long showing `NEXT 12:30 PM` at 12:59 was a fixture error (an `inProgress: false` meeting in the past), not an app bug; the fixture is fixed.
- Preview verdict: copy and truncation match the simulator because they are computed with LVGL metrics, but the wide system font makes lines look more crowded than on the lens; use a narrow font, LVGL advance widths, and a caption that says it is a 2x lens preview.

### Judge's top 10 (by rubric impact)
1. Name Omar and state the clash on the conflict card.
2. Never truncate names, recipients, due dates or status.
3. Home: predictable tap, a NOW state with loops, a real empty state.
4. "Heard Tue 3:00 PM, checking calendar" state; no REC once recording stops.
5. Brightness hierarchy through split containers.
6. Review fixes (grammar, `■`/`□`, unsure marker, save wording).
7. Close safety: no-file and private-file warnings, file counter, hold progress.
8. One footer grammar everywhere, including toasts, undo and status.
9. Errors that say what failed and the next gesture.
10. Onboarding and a linked/first-run tip.

## Render lab (simulator)

`?gallery=lab` (`src/dev/lab.ts`) renders glyph and border candidates. Results:

| Candidate | Result | Decision |
|---|---|---|
| `▶` | bold filled triangle, same height as caps | cursor (replaces `>`) |
| `►`, `✓`, `✔`, `◉` | not in the font (blank) | never use |
| `■` `□` | crisp filled and outlined squares | review checkboxes (replace `[x]`/`[ ]`) |
| `━` `─` | thick and thin full-width rules | undo progress bar |
| `█▇▆...`, `▓▒░` | heavy blocks, hatched stripes | avoid |
| `●` | large dot above the baseline | avoid in headers |
| `· • — – … ’ “ ”` | render | allowed, sparingly |
| `textColor` 4/3/2 | three distinct levels; 1 and 0 too dim for text | primary 4, context 3, hints 2 |
| Border width 2, color 8, radius 6 | clean rounded frame | decision block on Conflict, Review, Close, Undo |

## After: what changed

See docs/HANDOFF.md "UX changes" for the full list. In short: a block layout with brightness hierarchy and framed decision blocks, all copy in `ui/copy.ts`, one footer grammar, word-safe truncation with wrapped recipients, onboarding, perceived-latency states (Checking calendar, Caught, Booking, Release to send/save, Thinking), a named conflict card, a draining undo bar, named error headers. After screenshots: `docs/screenshots/after/{sim,preview,sheets}` (77 states at the time of this audit; 104 since the zero-touch, receipt and verification screens, D47-D49, all re-captured).

## After scores

The same independent judge re-scored the after frames (it did not see this audit's own scores). Its findings below 4 were then fixed where cheap, and the frames were re-captured.

| Screen | G | A | H | F | C | L | R | W | Judge avg | After fixes (own) |
|---|---|---|---|---|---|---|---|---|---|---|
| S0 Pair + linked toast | 4 | 5 | 4 | 5 | 3 | 5 | 5 | 4 | 4.4 | 4.6 (toast footer now `Tap continue`) |
| Onboarding | 3 | 5 | 4 | 5 | 4 | 4 | 5 | 4 | 4.3 | 4.5 (card 1 cut to two short sentences) |
| S1 Home | 4 | 4 | 4 | 3 | 3 | 5 | 5 | 4 | 4.0 | 4.4 (`Tap follow up` instead of `Tap send it`, no swipe hint with one row, word-safe context) |
| S2 Live | 5 | 5 | 4 | 5 | 4 | 5 | 5 | 5 | 4.8 | 4.8 |
| S3/S4 Conflict, Slot OK, toasts | 4 | 5 | 5 | 4 | 3 | 4 | 5 | 3 | 4.1 | 4.5 (`One moment` footer while booking, shorter toast, `NO CHANGE` header for keep) |
| S5 Review | 4 | 5 | 4 | 5 | 3 | 3 | 4 | 4 | 4.0 | 4.4 (`Release to save` while held, `One moment` while saving, full hints on retry) |
| S6 Person | 4 | 3 | 3 | 5 | 2 | 4 | 5 | 4 | 3.75 | 4.1 (one name format, no frame on the empty state, `Tap follow up`, no `Hold ask` when offline) |
| S7 Close | 4 | 5 | 3 | 2 | 5 | 4 | 5 | 5 | 4.1 | 4.3 (bright `Release to send now` line while held) |
| S8 Undo | 5 | 5 | 5 | 5 | 4 | 5 | 5 | 5 | 4.9 | 4.9 |
| S10 Receipt | 5 | 5 | 4 | 3 | 5 | 5 | 5 | 5 | 4.6 | 4.8 (recipient on one line) |
| S9 Quick Note | 4 | 4 | 4 | 5 | 3 | 5 | 4 | 3 | 4.0 | 4.3 (`Release to finish`) |
| S11 Ask | 4 | 3 | 4 | 5 | 2 | 5 | 5 | 3 | 3.9 | 4.1 (`Hold ask again \| 2x back` on answer and error) |
| S12 Status | 4 | 2 | 4 | 5 | 4 | 4 | 5 | 2 | 3.75 | 3.9 (see open items) |
| /preview | | | | | | | | | 3.5 (text clipped on long lines) | 4.4 (kerned LVGL widths: lines now end where the lens ends them; subtitle says the font is approximated) |

Every group except S12 Status is at 4 or above (own score after fixes; the judge's numbers are before these fixes).

### Open items (judge, not done)

- S12: name the failure in the header (`GOOGLE LINK`, `MIC`) and give a retry action (`Tap retry`); this needs a retry callback per error source.
- Person: `Tap nudge Omar` on a pending promise (drafts a reminder through Close) and `Tap retry` on the error state.
- Review with no counterpart (`review-no-person`): a `Pick who` row that opens the Who? list.
- Close-long: the judge prefers one-line middle ellipsis for very long emails and file names; we keep the 2-line wrap on purpose so the send screen never hides part of the recipient.
- Flip owner is only in the contextual menu; check on R1 hardware that tap-then-hold works with the ring.
- Optional logo image on Pair and onboarding: skipped (image containers add a BLE transfer at startup; text alone passes the glance test).
