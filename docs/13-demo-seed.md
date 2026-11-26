# 13 - Demo Seed (single source of truth)

This file defines every piece of demo data. The `DemoGoogleAdapter`, the demo user seed, `FakeStt`, the e2e test and the real demo Google account all follow it. Do not define demo data anywhere else (D12).

## Time rules

- All times are relative to "now" in **Asia/Dubai (+04:00)** at the moment of seeding (`POST /v1/demo/reset` or server start).
- "Next Tuesday" and "next Thursday" mean that weekday in the **next calendar week** (weeks start Monday). This always matches the spoken "next week, Tuesday", whatever day the demo runs.
- "Today", "yesterday" and "N days ago" are calendar days in Asia/Dubai.
- The demo clock can be shifted with `POST /v1/demo/advance` (see below). Every server computation for the demo user (Home, lateness, verifier, detectors' NOW) uses the shifted clock.

## Demo user

| Field | Value |
|---|---|
| Name | Karim Hassan |
| Email | karim@demo.handshake.local as the calendar "self" and Gmail sender. In the database each demo visitor gets its own `demo-<uuid>@demo.handshake.local` user (D28). |
| Role | Founder |
| Time zone | Asia/Dubai |
| `users.demo` | true |

## People

| Name | Email | Company |
|---|---|---|
| Omar Said | omar@acme.example | Acme |
| Sara Ali | sara@acme.example | Acme |
| Lina Farouk | lina@northwind.example | Northwind Capital |
| Youssef Adel | youssef@gridline.example | Gridline |

## Calendar (primary calendar of the demo user)

| Title | When | Attendees | Notes |
|---|---|---|---|
| Coffee with Omar | now - 10 min to now + 50 min | Omar | Resolves the counterpart when Listen starts |
| Acme sync with Sara | next Tuesday 14:30-15:30 | Sara | The conflict for a 15:00 proposal |
| Prep: Acme sync | next Tuesday 14:00-14:30 | none | Blocks 14:00 so the alternatives are exactly 16:00 and 17:00 (see below) |
| Acme follow-up with Omar | now + 2 days + 10 min, 30 min | Omar | Flow C: after `advance {days: 2}` it starts in 10 minutes (D37) |
| Team standup | every weekday 09:30-09:45 | none | Recurring |
| Investor call - Lina | next Thursday 11:00-11:45 | Lina | |

All events are opaque (`transparency` not set) and accepted.

**Expected free alternatives for a 30-minute proposal at next Tuesday 15:00**, using the canonical rule in docs/06 (whole-hour candidates, 09:00-19:00, sorted by distance, ties to the later slot, max 2): `16:00` and `17:00`. Without "Prep: Acme sync", 14:00 would tie with 16:00 and appear second.

## Gmail

| Box | From / To | Subject | When | Thread | Notes |
|---|---|---|---|---|---|
| sent | Karim to Omar | Acme pricing | 7 days ago | `thread-acme-pricing` | Evidence for the kept pricing promise |
| inbox | Omar to Karim | Coffee this week | 1 day ago | `thread-omar-coffee` | "Hi Karim, still on for coffee? Happy to meet near your office." The latest thread with Omar, so the deck email goes as `Re: Coffee this week` (D46) |

Every seeded message has an RFC 2822 Message-ID (`<id@demo.handshake.local>`). Sent drafts keep their thread, In-Reply-To and References; Sara and Lina have no thread, so their emails start new ones.

## Drive files

| Name | Modified | Sharing |
|---|---|---|
| Acme_deck_v3 | yesterday | anyone with the link can view |
| Acme_pricing_2026 | 8 days ago | private |
| Northwind_model_v2 | 2 days ago | private |

A name search for the deck promise (`deck` or `Acme`) returns `Acme_deck_v3` first, then `Acme_pricing_2026` (swipe on S7).

## Pre-existing ledger

| Direction | Person | Action / object | Due | Status | Created | Notes |
|---|---|---|---|---|---|---|
| user_owes | Lina | send / updated model | today | open | 6 days ago | Shows as `due today` |
| counterpart_owes | Youssef | make / intro to Noor | none | open | 3 days ago | |
| user_owes | Omar | send / Acme pricing | 8 days ago | kept | 8 days ago | Kept 7 days ago, demo evidence link |

Keep rate with Omar before the demo: **1/1**. After the deck is captured: 1/2. After the deck is closed: **2/2**.

## Scripted demo conversation

Used by `FakeStt` (demo mode without `DEEPGRAM_API_KEY`) and by the e2e test. `FakeStt` emits diarization labels in order of first appearance, as Deepgram would: Omar speaks first, so **Omar is `S0` and Karim is `S1`**. This deliberately tests that nothing assumes `S0` is the user (D22).

| # | Speaker | Label | Utterance |
|---|---|---|---|
| 1 | Omar | S0 | "Can we follow up next week, Tuesday at three?" |
| 2 | Karim | S1 | "Tuesday at three works for me." |
| 3 | Karim | S1 | "Actually four is better, let's do four." |
| 4 | Omar | S0 | "Four works for me." |
| 5 | Karim | S1 | "I'll send you the deck by Thursday." |
| 6 | Omar | S0 | "Great, and I'll introduce you to Sara from our ops team." |

Expected results (the e2e test asserts these):
1. After utterance 1 or 2: one ConflictCard for next Tuesday 15:00. Busy line: `Busy: Sara - Acme sync 2:30-3:30`. Options in order: `Free: 4:00 PM`, `Free: 5:00 PM`, `Book 3:00 anyway + note to Sara`, `Keep Sara, skip`. Cursor on `Free: 4:00 PM`. Only one card, because of the same-slot dedupe. Utterance 2 is a mutual agreement on 3:00 itself, which is "Book anyway": never automatic (D48).
2. Utterance 3: one-sided (Karim only). No new card, nothing booked; the card waits.
3. Utterance 4: Omar accepts, so the agreement is mutual (FakeClaude: `agreement_type: "mutual"`, `resolves_card_option_id` = the `Free: 4:00 PM` option, confidence 0.9). Zero-touch books a 30-minute event with Omar at next Tuesday 16:00 with `sendUpdates: 'none'`, no gesture, and the lens shows `Heard: 4:00 PM agreed | Booked | Tap to undo` for 6 s (D48).
4. The e2e test taps the toast: the event is deleted, nothing else changed, and the same card comes back. It then taps `Free: 4:00 PM`, which books 16:00 the usual way. (Without the undo, step 3 alone books it.)
5. Utterance 5: commitment `user_owes`, `send` / `deck`, due this coming Thursday.
6. Utterance 6: commitment `counterpart_owes`, `introduce` / `intro to Sara`, no due date.
6. End session: Review shows 3 items, all checked: `Meet Tue 4:00 PM (send invite)`, `You owe: deck by Thu`, `Omar owes: intro to Sara`.

## Demo-only endpoints

Available only when `DEMO_ENABLED=true` **and** the bearer token belongs to the demo user. Any other caller gets `403`. They never touch a real Google account.

| Method | Path | Body | Effect |
|---|---|---|---|
| POST | `/v1/demo/advance` | `{ days: number }` | Moves the demo clock forward by `days` (used for the "two days later" scene). Cumulative until reset. |
| POST | `/v1/demo/inject-email` | `{ from, subject, snippet }` | Adds a message to the demo inbox, dated at the demo clock's now. Used to show Omar keeping the intro promise. The verifier picks it up on its next run or on `POST /v1/verify/run`. |
| POST | `/v1/demo/reset` | none | Deletes all demo-user data, restores this seed, and re-anchors times to the real now. Clears the clock offset. |

Example inject for the verify scene:
```json
{ "from": "omar@acme.example", "subject": "Intro: Karim <> Sara", "snippet": "Karim, meet Sara, who runs ops at Acme. Sara, Karim is the founder I mentioned..." }
```

## "Two days later" scene (D37)

`POST /v1/demo/advance {days: 2}` from a Wednesday start lands on Friday, 10 minutes before "Acme follow-up with Omar". Home then shows `NEXT <time> - Omar (Acme)`, `You owe: deck - 1d late` (due Thursday) and `Omar owes: intro to Sara`, which is docs/02 Flow C. Started on another weekday, the deck shows a different lateness; the meeting is always 10 minutes away.

## Real demo Google account

The same calendar is created in a real Google account for live-mode recording by `pnpm seed:google` (D51: allowlisted linked account, `DEMO_OMAR_EMAIL` / `DEMO_SARA_EMAIL` as attendees, idempotent, no invitations); the Drive files and Omar's "Coffee this week" email are created by hand (the script prints the list). Use team-controlled inboxes instead of the `.example` addresses so invites and emails can be shown arriving. Keep those real addresses out of git.
