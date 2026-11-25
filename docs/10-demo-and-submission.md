# 10 - Demo Video, README and Submission

## Demo video (max 3:00)

Principles: show the lens big, prove it is live (real Calendar and Gmail visible on a second screen), show one gesture per action, keep narration short. Record in the simulator (allowed) and add a laptop or phone view of Google Calendar and Gmail updating.

| Time | Scene | On screen | Narration (short) |
|---|---|---|---|
| 0:00-0:15 | Hook | Two people at a cafe table (or simple title card), then the lens | "You agree a meeting time, and you are already booked. You promise a deck, and you forget it. Handshake catches both, in the conversation." |
| 0:15-0:35 | Start | Lens: Home shows NEXT Coffee with Omar. Tap Listen. Header `REC Omar (Acme)` | "Tap once. It knows who you are with from your calendar." |
| 0:35-1:15 | Conflict (hero) | Dialogue: "Tuesday at three?" "Works for me." Within about 2 s the lens shows CONFLICT, Busy: Sara 2:30-3:30, options with Free 4:00 PM already highlighted. "Actually four is better, let's do four." Tap. Toast: Booked. Cut to Google Calendar showing the new event. | "It heard the time, checked my calendar, and caught the clash before I committed. It already offers the free slot. One tap." |
| 1:15-1:45 | Promises | Dialogue: "I'll send you the deck by Thursday." "I'll intro you to Sara." Tap End. Review card with 3 items. Hold to save. Calendar shows the invite sent and a Thursday reminder. | "Promises both ways. I confirm with one hold." |
| 1:45-2:15 | Right moment + close | Title "Two days later". Home: NEXT Omar, You owe: deck 1d late. Tap. Close card shows real To, Subject, first line, file. Hold, 2 s countdown, Receipt "Kept with Omar: 2/2". Cut to Gmail Sent showing the email with the Drive link. | "Before I see him again, it shows what I owe. One hold sends the real email with the right file. Two seconds to undo." |
| 2:15-2:30 | Verify | Gmail: Omar's intro email arrives. Home: "Omar kept: intro to Sara". | "And it checks when they keep theirs." |
| 2:30-2:50 | Trust and numbers | Text slide: no audio stored, no biometrics, nothing sent without a hold. Eval table: precision/recall, p50 latency. | "No audio stored, nothing sent without you. Measured: <numbers>." |
| 2:50-3:00 | Close | Logo + "Track 04 - AI Assistants & Work" + repo URL | "Handshake. Keep your word." |

Production tips:
- Script the dialogue from `docs/13-demo-seed.md` and use the demo Google account. Rehearse 3 times.
- If live STT misfires during recording, re-take; never fake a screen. If any part uses demo mode, the header shows `DEMO` and the narration says so.
- Capture the lens with the simulator window or `GET /api/screenshot/glasses` frames; scale 2x with nearest-neighbor so text stays sharp.
- Burn in captions for the dialogue (judges may watch muted).

## README structure (judge-facing, public)

1. Title, one line, 20-second GIF of the conflict card.
2. Track: 04 AI Assistants & Work. Apps used: Google Calendar, Gmail, Drive, Claude (and Notion if shipped). STT: Deepgram (infrastructure).
3. The problem (3 bullets) and who it is for.
4. How it works: the 5-step loop, gesture table, screenshots (576 x 288, scaled 2x).
5. Try it: (a) browser preview link (if shipped), (b) simulator with demo mode: exact commands, (c) on G2 via `.ehpk` or QR, (d) with your own Google account (test user note).
6. Architecture diagram and data flow (from docs/04, simplified).
7. Evaluation: table with precision/recall/direction accuracy/latency, how the set was built, known failure modes.
8. Safety and privacy: no audio stored, quotes only, 30-day retention, no auto-send (hold + 2 s undo), no biometrics, minimal scopes, delete-my-data endpoint, secrets server-side only.
9. Business: users, pricing sketch, expansion.
10. Feature requests (the 5 below).
11. Build disclosure: "Built during Nov 23-29, 2026." What existed before Nov 23: official Even Hub `asr` template, open-source libraries (list), Google/Deepgram/Anthropic SDKs. Nothing else.
12. Team.
13. License (MIT).

## Short description (DoraHacks form)

Problem: People agree meeting times and make promises face to face, then double-book and forget. Calendars catch conflicts in email, not in the conversation.
Who: founders, sales, BD and consultants who live in Google Workspace.
How: Handshake listens only when you start a session. When a time is agreed it checks Google Calendar instantly and offers one-tap fixes on the lens. It captures promises in both directions, shows what you owe before you meet that person again, drafts the follow-up Gmail with the right Drive file (hold to send, 2 s undo), and checks Gmail to mark promises kept.
Track: 04 AI Assistants & Work (Google Calendar, Gmail, Drive, Claude).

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

- 3-minute live pitch: problem (20 s), live conflict demo with a teammate playing Omar (60 s), promises and close (40 s), trust and numbers (30 s), business (30 s).
- Backup: recorded video on a laptop, demo mode ready, phone hotspot for network.
