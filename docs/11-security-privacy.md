# 11 - Security and Privacy

Business potential and safety is 10% of the score, and the Even Realities brand is built on privacy ("Quiet Tech", no camera). Our design must look careful to their judges.

## Principles

1. Listen only on explicit user action. Live sessions start with a tap and show `REC` plus a timer the whole time. Quick notes record only while held.
2. No audio storage. PCM is streamed to Deepgram and dropped. No audio is written to disk, logs or DB.
3. Minimal text retention. We keep only the exact quote (max 200 chars) attached to a saved promise or meeting. Uncommitted session text is deleted after 24 h. Quotes are purged after 30 days.
4. No biometrics. No face recognition, voice prints, speaker identification models, or phone camera.
5. Nothing leaves without a gesture. Emails need a hold plus a 2-second undo. Calendar invites are sent only on Review save. Events created during a session are created with `sendUpdates: 'none'`.
6. Secrets server-side only. The `.ehpk` contains no keys. The only whitelisted origin is our server.
7. User control. `DELETE /v1/me` deletes all user data and revokes the Google token. Unlink is in the contextual menu.

## Data inventory

| Data | Where | Retention | Purpose |
|---|---|---|---|
| Google refresh token | Postgres, AES-256-GCM encrypted | until unlink/delete | Calendar, Gmail, Drive access |
| Device token | Postgres (hash only), glasses localStorage | until unlink | Auth from glasses |
| Promise and meeting records | Postgres | until deleted by user | Core feature |
| Quotes (max 200 chars) | Postgres | 30 days | Show source on lens, eval of accuracy |
| Live transcript | server memory only | session + 24 h if uncommitted | Detection and review |
| Audio | none (streamed) | 0 | STT |
| Email content | not stored; subjects/snippets sent to Claude transiently for verification | 0 | Verifier |

## Third parties

- Google APIs (Calendar, Gmail, Drive): user data, under Google API Services User Data Policy. Use data only for the user-facing features described. No ads, no transfer, no human reading.
- Deepgram: audio for transcription. Set `mip_opt_out=true` on requests to opt out of model improvement if available on our plan.
- Anthropic: transcript snippets, promise text, email subjects/snippets for classification and drafting. API data is not used for training by default.

## Threats and mitigations

| Threat | Mitigation |
|---|---|
| Key leakage via `.ehpk` | All keys on server; CI grep test on `dist`; `.env` gitignored |
| Token theft from glasses storage | Device token is revocable, scoped to one user, rotated on relink |
| Pairing code brute force | 6 digits, 10-minute expiry, 5 attempts per IP per minute, single use |
| Prompt injection via emails (verifier) | Emails are data, not instructions; verifier tool only returns a boolean judgement; it cannot trigger sends |
| Wrong recipient | Lens shows the exact To address before hold-to-send; recipient comes from Calendar attendee or user-confirmed Gmail address |
| Accidental booking or send | Defaults to safe options, hold gestures, undo window, review step for invites |
| Recording people without awareness | Explicit session start, visible REC, documented guidance: tell the other person you take notes (like any note-taker) |

## Privacy page (apps/web/privacy) must state

- What we collect (table above), why, retention, third parties, how to delete.
- The backend domain(s) used by the app (required by Even Hub review).
- Microphone use: only during sessions or while holding to record a note.
- Contact email.

## Compliance notes (not legal advice)

- Recording laws vary (one-party vs all-party consent). The app is a note-taking aid; the user is responsible for informing the other party. Show a one-time notice in the pairing flow.
- UAE PDPL and GDPR treat voice as personal data; we avoid biometric processing entirely and minimize retention.
