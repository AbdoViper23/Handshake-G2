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
| Email content | not stored; subjects/snippets sent to the LLM transiently for verification | 0 | Verifier |
| Receipts (D49): the agreed items as sent (first names only), the SHA-256 of the link token | Postgres | 30 days, then deleted | Let the counterpart confirm or fix |
| Counterpart's answer on a receipt: confirm, or a fix of max 140 chars | Postgres | deleted with the receipt (30 days); an applied/accepted fix is kept on the promise as a note, cleared after 30 days like quotes | Keep both sides' lists the same |

## Third parties

- Google APIs (Calendar, Gmail, Drive): user data, under Google API Services User Data Policy. Use data only for the user-facing features described. No ads, no transfer, no human reading.
- Deepgram: audio for transcription. Every request sets `mip_opt_out=true` (docs/06) to opt out of model improvement.
- Anthropic: transcript snippets, promise text, email subjects/snippets for classification and drafting. API data is not used for training by default.

## Threats and mitigations

| Threat | Mitigation |
|---|---|
| Key leakage via `.ehpk` | All keys on server; CI grep test on `dist`; `.env` gitignored |
| Token theft from glasses storage | Device token is revocable, scoped to one user, rotated on relink |
| Pairing code brute force | 6 digits, 10-minute expiry, 5 attempts per IP per minute, single use |
| Prompt injection via emails (verifier) | Emails are data, not instructions; verifier tool only returns a boolean judgement; it cannot trigger sends |
| Receipt link guessed or leaked | 192-bit random token, hash-only storage, 30-day expiry, per-IP rate limit, `noindex`, `no-referrer`; the page shows first names and the agreed items only; each item can be answered once |
| Wrong recipient | Lens shows the exact To address before hold-to-send; recipient comes from Calendar attendee or user-confirmed Gmail address |
| Accidental booking or send | Defaults to safe options, hold gestures, undo window, review step for invites |
| Recording people without awareness | Explicit session start, visible REC, documented guidance: tell the other person you take notes (like any note-taker) |

## Handshake Receipt: the counterpart's side (D49)

- What they get: one plain-text email, sent only when the user holds to save Review with "Send receipt" checked. It says it was created with Handshake from notes taken during the conversation and links to /privacy.
- What the page shows: only the agreed items and first names (no emails, last names, companies, calendars or other people's meetings). No account, no cookies, no tracking.
- The link: a random 192-bit token in the URL; only its SHA-256 is stored. It expires after 30 days. The page sends `noindex`, `Referrer-Policy: no-referrer` and `Cache-Control: no-store`. 30 page views and 10 answers per IP per minute (in-memory counter, IPs not stored).
- What they can do: confirm everything, or fix one item once (max 140 characters). A fix to their own promise updates the user's ledger at once; a fix to the user's promise or the meeting waits for the user's tap on the lens.
- Retention and deletion: the receipt and every answer are deleted when the link expires (30 days). A counterpart who wants their answer removed earlier can ask the sender or the contact on /privacy; deleting the user's account deletes all receipts too.
- Nudge: a reminder email for a late promise they owe, sent like any Handshake email (hold plus 2-second undo).

## Privacy page (apps/web/privacy) must state

- What we collect (table above), why, retention, third parties, how to delete.
- The backend domain(s) used by the app (required by Even Hub review).
- Microphone use: only during sessions or while holding to record a note.
- Contact email.

## Compliance notes (not legal advice)

- Recording laws vary (one-party vs all-party consent). The app is a note-taking aid; the user is responsible for informing the other party. Show a one-time notice in the pairing flow.
- UAE PDPL and GDPR treat voice as personal data; we avoid biometric processing entirely and minimize retention.
