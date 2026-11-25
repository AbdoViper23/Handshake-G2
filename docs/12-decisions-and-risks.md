# 12 - Decisions and Risks

Record of decisions (ADR style). Add new entries at the bottom with date, decision, reason.

## Decisions

D1. Track 04 (AI Assistants & Work). Track 01 and the crypto tracks are crowded with near-identical apps. Track 04 had 4 builds on Nov 24 and none in our space. Track 04 apps fit the use case (Calendar, Gmail, Drive, Claude).

D2. Headline feature is the live conversation conflict check, not a meeting brief. The organizers' own example is "a short brief before your next meeting", so a brief is table stakes. Live conflict handling plus a two-way promise ledger with auto-verification is not offered by Conversate, Halliday, or any hackathon build we found.

D3. Claude as the LLM. Claude is a Track 04 app, so using it strengthens eligibility. Gemini is not in Track 04 and is excluded.

D4. Deepgram nova-3 for STT. The platform requires us to bring our own STT. Deepgram gives low-latency streaming, diarization and keyterm boosting. On-device options are not reachable from the WebView. We will ask organizers to confirm STT counts as infrastructure.

D5. No FHE. FHE adds value only when encrypted matching happens on a server against a shared database. Our design has no biometric database at all, so FHE would add complexity and demo risk with no privacy gain. Mention only as research direction if a judge asks.

D6. No voice recognition or face recognition. Identity comes from Calendar attendees (the meeting happening now), recent people, or the user saying a name. Biometrics add legal risk (UAE PDPL, GDPR, BIPA), contradict the Even Realities privacy brand, and are unreliable in noisy rooms.

D7. Pairing code plus companion page for Google sign-in. Google sign-in does not work in the WebView and there is no system-browser deep link.

D8. Text containers with a `>` cursor instead of list containers. Lists cannot update in place and have no styling; text gives full control and flicker-free updates.

D9. Invites only on Review. Creating events silently during the session (no invites) and sending invites on Review keeps the conversation flow fast and avoids surprising the other person.

D10. Drive links instead of attachments. Metadata scope is enough for search and links; downloading files needs a broader restricted scope.

D11. Postgres via Drizzle. Simple hosted options (Neon/Railway), works with one server instance.

## Risks

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | STT errors on names and times in noisy settings | Medium | High | Deepgram keyterms with counterpart name and company; chrono-node; confidence thresholds; Review step |
| R2 | False conflict cards annoy users | Medium | High | Precision-first prompt, threshold 0.75, dedupe, eval negatives |
| R3 | Latency above 3 s | Medium | Medium | Parallel Calendar fetch, day cache, fast model, keep-alive clients |
| R4 | Google OAuth Testing-mode token expiry (7 days) during judging | High | Medium | Relink demo account on Nov 29; demo mode always available; clear relink message |
| R5 | Android WebView suspension kills socket and mic | Medium | Medium | Resume logic, 120 s server session grace, demo on simulator/iOS |
| R6 | Speaker attribution wrong (who owes whom) | Medium | Medium | Diarization + energy heuristic + SDK speakerRole hint; user can flip direction on Review (Should); wording-based direction in prompt |
| R7 | Organizers consider Deepgram outside the track | Low | High | Ask early; fallback: phone-mic plus a Track 04 provider (OpenAI/ChatGPT transcription) behind the same STT interface |
| R8 | Simulator differs from hardware (fonts, gestures) | Medium | Low | Keep text short, test on hardware if any team member has G2 |
| R9 | Scope creep | High | High | Cut list in docs/08; Must items only until Day 3 end |
| R10 | Secret leaked to GitHub | Low | High | `.gitignore`, grep test, rotate keys immediately if leaked |
| R11 | Another team ships a similar idea late | Medium | Medium | Ship the measured eval, polished demo, and live Google integration that late entrants will lack |

## Open questions (track answers here)

- Q1. STT provider as infrastructure in Track 04? Answer: (pending)
- Q2. Demo Google account acceptable for the video? Answer: (pending)
- Q3. Exact `speakerRole` availability in SDK 0.0.16 `.d.ts`? Answer: (check on Day 1)
- Q4. Exact field name for event type inside `textEvent`? Answer: (check on Day 1)
