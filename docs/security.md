# Security and privacy

## Roles

There are two roles, `resident` and `admin`, stored in `users/{uid}.role`.

- A new account can only create its profile with role `resident`.
- No user can change their own role afterwards. Promotion to admin needs service-account credentials (`scripts/set-admin.mjs`), which only the project owner has.
- Firestore rules check the role with `get()` on every privileged write, so the server enforces it, not the app.

## What the rules enforce

The full rules are in [`firebase/firestore.rules`](../firebase/firestore.rules) and are covered by 27 tests in [`tests/rules/`](../tests/rules/firestore.rules.test.js).

| Data | Rule |
|---|---|
| Reports | Signed-in users create reports only as themselves, only as `pending`, with a valid water level, an existing district, coordinates inside Malaysia, a note of at most 500 characters and a **server** timestamp. Nobody can delete a report. |
| Report review | Only admins, and only `status` (to `verified`/`rejected`), `reviewedBy` (themselves) and `reviewedAt` (server time) may change. |
| Report visibility | Pending and rejected reports are visible only to their author and admins. Verified reports are public (they appear on the map). |
| Photos | Only the report's author can attach one; it must be a JPEG data URL under 400,000 characters. Photos are visible only to the author and admins, never public. |
| Alerts | Only admins publish; severity, district and text length are validated. Admins can end an alert but not rewrite it. Delivery fields can only be written by the dispatcher's service account. |
| Receipts | Users log only their own delivery receipts; only admins read them. |
| Districts, relief centres | Public read, admin write. |

## Dispatcher

- Verifies every Firebase ID token cryptographically (RS256 against Google's keys; issuer, audience, expiry).
- Re-checks the admin role in Firestore for `/notify`, independently of the browser.
- Reads alert content from Firestore instead of the request, so it cannot be used to send arbitrary text.
- Refuses to send the same alert twice unless forced.
- The service-account key is a Worker secret and is never in the repository. `.gitignore` excludes key files, `.env*` and `.dev.vars`.

## Privacy

- Location is collected only when a resident taps "Use my location" for a report or to find the nearest centre. The nearest-centre search runs on the phone; that location is not stored.
- A public, verified report shows its position, water level, time, note and an opaque account ID, but not the reporter's name or email. Residents are told reports are reviewed before they appear publicly.
- Photos are never public.

## Known limits

- Firebase web config keys are public by design; protection comes from the rules and from restricting the API key to the app's domains in the Google Cloud console.
- The CAP feed is marked `Test` by default. It should only be set to `Actual` once a responsible authority operates the system.
- Load-test and demo accounts exist only on the local emulators.
