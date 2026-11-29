# 10 - Demo Video, README and Submission

## Positioning (use this exact line everywhere)

> Others are assistants for you. Handshake is an agreement between two people: what you say out loud gets booked, tracked, confirmed by both sides, and verified.

It is the first line of the README, the landing page (`/`), the /preview intro, the DoraHacks description and the video's last slide. Never name or compare to other teams; say what Handshake does that an assistant does not: it acts during the conversation, books on a spoken mutual agreement with no touch, gives both sides a receipt to confirm, and verifies promises from Gmail.

## Demo video (3:00 max)

Principles: the lens big and sharp (2x, nearest-neighbor), real Google Calendar and Gmail on second screens to prove it is live, one gesture per action, short narration, captions burned in (judges may watch muted). If any shot runs on demo data, the lens header shows `DEMO` and the narration says "demo data".

### Cast and setup

- **Karim** (wears the G2, the user). **Omar** (from Acme, the counterpart, holds a phone).
- Two team-controlled Google accounts (Karim's linked on /link; Omar's only receives email). Seed Karim's calendar per docs/13: "Coffee with Omar" now, "Acme sync with Sara" next Tuesday 14:30-15:30, "Prep: Acme sync" 14:00-14:30, Drive file `Acme_deck_v3` shared by link. Keep the real addresses out of git.
- Server with `DEEPGRAM_API_KEY`, the LLM key, Google OAuth and `ZERO_TOUCH=on`, reachable from the phone (Render or the Cloudflare tunnel, docs/HUMAN_TODO.md). Relink Karim within 7 days of recording.
- Rehearse the dialogue three times. Speak each line clearly and pause about a second after it (end of utterance drives the card).

### Script

| Time | Scene | On screen | Dialogue (exact) | Narration (VO, short) |
|---|---|---|---|---|
| 0:00-0:20 | The clash, mid-sentence | Two-shot at the table, then the lens: Home `Now with Omar (Acme)`, Karim taps `Start listening`, header `REC 00:03 \| Omar (Acme)`. While Karim is still answering, the lens shows `Checking your calendar for Tue...`, then `CONFLICT` / `Tue 3:00 PM clashes with Sara` with `Book Omar at 4:00 PM` highlighted. | **Omar:** "Can we follow up next week, Tuesday at three?" **Karim:** "Tuesday at three works for me." | "He asks for Tuesday at three. Before I've finished saying yes, my glasses know I already have Sara." |
| 0:20-0:40 | Zero-touch booking | Lens: `BOOKED` / `Heard: 4:00 PM agreed` / `Booked Tue 4:00 PM with Omar. Invite goes out when you save.` / `Tap to undo \| 2x keep`. No hand moves. Cut to Karim's Google Calendar: the event at 4:00 PM with Omar, no invite sent. | **Karim:** "Actually four is better, let's do four." **Omar:** "Four works for me." | "We both said four. It booked four. I didn't touch anything, and nothing was sent to him yet." |
| 0:40-1:10 | Promises, Review, one hold | Lens: `Caught: deck by Thu`, then `Caught: Omar owes intro to Sara`. Karim taps (stop and review). Review: `■ Meeting Tue 4:00 PM + invite`, `■ You owe: deck by Thu`, `■ Omar owes: intro to Sara`, `■ Send receipt to Omar`, `Save 3 of 3?`. Karim holds: `Release to save`, then `SAVED` / `Saved 3. Reminder set for Thu. Receipt sent to Omar.` Cut to Omar's phone: the invite and the email "Re: Coffee this week" arrive. | **Karim:** "I'll send you the deck by Thursday." **Omar:** "Great, and I'll introduce you to Sara from our ops team." | "Promises both ways, caught as we talk. One hold saves them, sends the invite, and sends Omar a receipt." |
| 1:10-1:30 | Both sides confirm | Omar's phone (screen recording): opens the receipt, the list ("Meeting: Tue, Dec 1 at 4:00 PM", "Karim will send the deck by Thu", "Omar will make the intro to Sara"), taps the link, page "What you and Karim agreed", taps **Confirm all**. Lens Home: `Omar confirmed the agreement`. | **Omar** (reading, to Karim): "Got it. Confirmed." | "He gets the same list, no app, no account. One tap and we both hold the same agreement." |
| 1:30-2:10 | Two days later: close the loop | Title card "Two days later". Lens Home: `Omar (Acme) in 10 min`, `▶ You owe: deck - 1d late`. Tap. S7: `To: omar@...`, `File: Acme_deck_v3`, `Subject: Re: Coffee this week`, the first line. Hold: `Release to send now`, then `Sending in 2 - tap to undo` with the draining bar, then `SENT` / `Sent the deck to Omar` / `Promise kept. 2 of 2 kept with Omar.` Cut to Gmail: the email sits in the same thread as the receipt, with the Drive link. | (none) | "Ten minutes before I see him again, it shows what I owe. A hold sends the real email with the right file, as a reply in our thread. Two seconds to undo." |
| 2:10-2:30 | Verified from Gmail | Omar's phone: he sends "Intro: Karim <> Sara". Lens (on open or within 5 minutes): `KEPT` / `Omar kept: intro to Sara` / `Found in Omar's email, Nov 27. Closed for you.`, then Home: `Kept: intro to Sara \| Omar's email, Nov 27`. | **Omar:** "Sending the intro now." | "And when he keeps his promise, Gmail shows it, and it's closed with the proof." |
| 2:30-3:00 | Trust and numbers | Text slides over the lens: "No audio stored" · "Both sides see what was captured" · "Nothing sent without a hold (2-second undo); a spoken booking has a 6-second undo and invites only on save" · the measured numbers from `eval/results.json` (live run) and the conflict-card latency from the server log · the positioning line · "Track 04 - AI Assistants & Work" + repo URL. | (none) | "No audio stored. Both sides see what was captured. Nothing is sent without a hold. Others are assistants for you. Handshake is an agreement between two people." |

**The measured numbers:** show only numbers from a live model run (`pnpm eval` with a key, `"liveClaude": true` or the provider named) and the p50/p90 "scheduling card" `totalMs` from the recording session's server log. The committed FakeClaude numbers only prove the harness and must never appear in the video. If no live run exists by recording day, the slide says "Accuracy: measured on 70 labeled cases, see README" and shows only the latency measured during the take.

### Shot list

| # | Shot | Source | Used in |
|---|---|---|---|
| 1 | Two-shot at a cafe table, Karim in G2, Omar opposite with a phone | camera, locked off | 0:00, 0:40, 1:10, 2:10 |
| 2 | Lens capture, full frame 2x | simulator window or `GET /api/screenshot/glasses` frames at 2x nearest-neighbor (on hardware: the Even app mirror) | every scene |
| 3 | Karim's Google Calendar, week view on next Tuesday | laptop screen recording | 0:20 (event at 4:00, no invite), 0:40 (invite after save) |
| 4 | Omar's phone: inbox, the receipt email, the /r page, Confirm all | phone screen recording | 0:40, 1:10, 2:10 |
| 5 | Karim's Gmail thread "Coffee this week": receipt, then the deck email, then Omar's intro | laptop screen recording | 1:30, 2:10 |
| 6 | Title cards: "Two days later", closing slides | editor | 1:30, 2:30 |

### Recording notes

- Two days later: record on a later day, or use the demo clock in demo mode (the header then says `DEMO`; say so). Never edit a lens frame.
- The verifier runs every 5 minutes and on app open; reopen the app (or `POST /v1/verify/run`) after Omar sends the intro so the KEPT toast appears on camera.
- If live speech-to-text misfires, retake. Never fake a screen.
- Zero-touch needs both lines: Karim's "let's do four" alone only waits; Omar's "Four works for me." books it.

## README structure (judge-facing, public)

1. Title, the positioning line, then the hero GIF: the conflict card appearing mid-conversation and the zero-touch booking.
2. Try it, right away: /preview (no sign-in, guided demo) and /link (real Google sign-in for any account; one line about Google's "unverified app" screen until Google reviews the Gmail scopes).
3. Both sides confirm (the receipt), then verified from Gmail, then everything else below.
4. Track: 04 AI Assistants & Work. Apps used: Google Calendar, Gmail, Drive, Claude (and Notion if shipped). STT: Deepgram (infrastructure).
5. The problem (3 bullets) and who it is for.
6. How it works: the 5-step loop, gesture table, screenshots (576 x 288, scaled 2x).
7. Run it yourself: simulator with demo mode (exact commands), on G2 via `.ehpk` or QR, your own Google account, free-tier LLM, hosting.
8. Architecture diagram and data flow (from docs/04, simplified).
9. Evaluation: table with precision/recall/direction accuracy/latency, how the set was built, known failure modes.
10. Safety and privacy: no audio stored, quotes only, 30-day retention, no auto-send (hold + 2 s undo), no biometrics, minimal scopes, delete-my-data endpoint, secrets server-side only.
11. Business: users, pricing sketch, expansion.
12. Feature requests (the 5 below).
13. Build disclosure: "Built during Nov 23-29, 2026." What existed before Nov 23: official Even Hub `asr` template, open-source libraries (list), Google/Deepgram/Anthropic SDKs. Nothing else.
14. Team.
15. License (MIT).

## Short description (DoraHacks form)

Others are assistants for you. Handshake is an agreement between two people: what you say out loud gets booked, tracked, confirmed by both sides, and verified.
Problem: People agree meeting times and make promises face to face, then double-book and forget. Calendars catch conflicts in email, not in the conversation.
Who: founders, sales, BD and consultants who live in Google Workspace.
How: Handshake listens only when you start a session. When a time is proposed it checks Google Calendar while you are still talking and shows the clash on the lens; when both people agree on a free time, it books it with no touch (6-second undo, no invite until you save). It captures promises in both directions, emails the other person a receipt to confirm or fix, shows what you owe before you meet again, sends the follow-up Gmail with the right Drive file as a thread reply (hold to send, 2 s undo), and checks Gmail to mark promises kept with the source.
Track: 04 AI Assistants & Work (Google Calendar, Gmail, Drive, OpenRouter; Claude supported).
Try it: https://handshake-r9su.onrender.com/preview/ (guided demo, no sign-in; the free server can take up to a minute to wake up).

## Feature requests (submit up to 5)

1. Even Hub SDK: a system-browser or OAuth helper (open URL in the system browser and return to the plugin) so Google sign-in does not need a separate page and pairing code.
2. Even Hub SDK: a background-capable "glance card" API so a plugin can surface a time-critical card (for example a meeting conflict or a due promise) when it is not in the foreground, rate-limited and user-approved.
3. Even Hub SDK: firmware-level speaker role (wearer vs other) with a confidence score on `audioEvent`, documented and stable, to attribute who said what without biometrics.
4. Even Hub SDK: a native hold-to-confirm primitive with a system undo window for irreversible actions (send, pay, book), consistent across apps and the R1 ring.
5. Google Calendar API: a conflict-check endpoint that returns overlapping event summaries for a proposed slot in one call (free/busy returns only busy blocks without titles, so apps need extra `events.list` calls and broader scopes).

## Submission checklist

- [ ] Repo public, default branch `main`, README complete, license file.
- [ ] No secrets in history (`git log -p | grep -E 'sk-ant-|GOCSPX-|AIza'` returns nothing). If anything leaked: rotate the key immediately.
- [ ] `.ehpk` attached to a GitHub release; `app.json` valid (`edition 202601`, name without "Even", version `1.0.0`, only used permissions).
- [ ] Demo video under 3:00, public or unlisted link, plus mirror.
- [ ] Demo mode works without any account (judges).
- [ ] Production server up; `/healthz` OK; demo account relinked within the last 7 days (Testing-mode refresh token expiry).
- [ ] Eval numbers in README match `eval/results.json`.
- [ ] Feature requests in README and in the form.
- [ ] DoraHacks form submitted by Nov 29 16:00 Cairo. Track 04 selected.
- [ ] After submission: open the BUIDL page logged out and check every link.

## Demo Day (Dec 3, if finalist)

- 3-minute live pitch: the positioning line (10 s), live conflict and zero-touch booking with a teammate playing Omar (60 s), receipt confirmed on the teammate's phone (20 s), promises and close (40 s), trust and numbers (30 s), business (20 s).
- Backup: recorded video on a laptop, demo mode ready, phone hotspot for network.
