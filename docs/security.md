# Security, abuse resistance and availability

A flood alert system is a target in its own right: fake reports can send people the wrong way, a hijacked admin account can order a false evacuation, and an outage during a flood is worse than no app at all. This page lists the threats considered and what defends against each. Results of the attack experiment are in [`results/README.md`](../results/README.md#fake-report-attack-sybil).

## Threat model

| # | Threat | Attacker | Defences |
|---|---|---|---|
| T1 | **Fake reports from many accounts** (Sybil attack) to make a false flood appear verified | anyone; can script sign-ups | account-trust weighting, independent-evidence gate, per-account rate limit, App Check, admin queue |
| T2 | **Forged photo metadata** (EXIF set to the fake location and time) | same | photo evidence is capped at weight 0.1 and can never satisfy the gate on its own |
| T3 | **Prepared ("aged") fake accounts** kept for days to look established | patient attacker | gate needs evidence that cannot be bought with time alone: a river/rain station above normal, a neighbour with *verified* reports, or a verified report nearby |
| T4 | **Report spam / flooding the database** | script, botnet | 1 report per 20 s per account (security rules), App Check, Firestore quotas and budget alerts |
| T5 | **API abuse / denial of service** | botnet | Cloudflare / Google front-end DDoS absorption, per-IP and per-account rate limits, 32 KB body limit, cached public feeds, function `maxInstances` cap |
| T6 | **Admin account takeover** → false evacuation order | phishing, password reuse | **two-person rule** for evacuation orders, optional mandatory MFA for admin actions, roles only changeable with server credentials, every action records who did it |
| T7 | **Privilege escalation** (resident makes themselves admin, edits others' reports) | signed-in user | Firestore security rules (39 automated rules tests) |
| T8 | **Forged alerts in downstream systems** (someone serves a fake copy of the feed) | man-in-the-middle, look-alike site | HTTPS + HSTS; **Ed25519 signature** on every feed response, public key at `/.well-known/feed-signing-key.json` |
| T9 | **Push hijack** (sending notifications to residents) | outsider | FCM sends need the project's service-account credentials, held only by the server; topic subscription goes through the server |
| T10 | **Script injection / clickjacking** in the web app | malicious report text | React escapes all text; XML output escaped; strict Content-Security-Policy, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff` |
| T11 | **Leaking hidden data** | curious user | rules hide unapproved orders, pending reports and photos; queries that do not filter correctly are refused (see "Rules pitfall" below) |
| T12 | **Outage during a flood** | DDoS, cloud incident, phone network loss | multi-channel delivery (FCM push, real-time listener, CAP feed for agencies), offline app shell and report queue, serverless autoscaling, edge-cached feeds |

## Fake reports (T1–T3) in detail

**Account trust.** A nearby report counts as corroboration in proportion to its account's trust:

```
trust = clamp(account age / 72 h, 0.2, 1) × clamp(2 × reputation, 0, 1)
```

A brand-new account counts 0.2; an account three days old with no history counts 1; an account whose reports were mostly rejected counts little. The effective number of corroborators is the sum of trusts. Trust is computed on the server when each report is scored and stored with it.

**Independent-evidence gate.** Even with a high score, a report is auto-verified only if at least one of these holds; otherwise it goes to an admin:

- the nearest river/rain station is at "alert" or above (H ≥ 0.5), which an attacker cannot change;
- a nearby reporter's account already has verified reports;
- a verified report is nearby;
- the reporter's own account has verified reports.

Crowd reports and photo metadata can both be manufactured, so neither alone can publish a report.

**Rate limit.** The security rules accept a new report only in the same atomic write as a server-timestamped `users/{uid}.lastReportAt`, and only if the previous one is at least 20 s old.

**App Check.** With [Firebase App Check](https://firebase.google.com/docs/app-check) (reCAPTCHA v3) enforced for Firestore and `APPCHECK_REQUIRED=true` on the API, requests must come from the real app in a real browser, so mass-scripted accounts cannot write even with valid credentials.

## Admin hijack (T6)

- **Two-person rule.** An *evacuate* alert is stored with `approved: false`. It is invisible to the public and is not sent until a **different** admin approves it (enforced by the security rules and re-checked by the dispatcher). Advisory and warning alerts, which are less disruptive, go out immediately.
- **MFA.** With Identity Platform multi-factor sign-in enabled, `ADMIN_MFA_REQUIRED=true` makes the API refuse admin actions unless the ID token shows a second factor.
- **Least privilege.** Nobody can change their own role; admins cannot edit report content or rewrite an alert, only review, approve or end. `reviewedBy`, `createdBy`, `approvedBy` and `endedBy` record who did what, with server timestamps.

## Availability (T5, T12)

| Layer | Protection |
|---|---|
| Web app | Firebase Hosting global CDN; service worker keeps the app usable offline |
| API | Cloudflare edge (free plan includes DDoS mitigation) or Google Front End for Cloud Functions; rate limits; feeds cached 30 s |
| Data | Cloud Firestore (multi-zone regional, 99.99% SLA); offline cache on each phone |
| Alerts | three independent paths: FCM push, Firestore real-time listener, CAP/JSON feed consumed by agency systems |
| Cost-based DoS | Cloud Functions `maxInstances: 100`; Google Cloud budget alerts; Spark plan stops rather than bills when quotas run out |

Rate limits are per instance and loose per IP (many phones share an IP behind mobile carrier NAT), tighter per account. For production, also add a Cloudflare WAF rate-limiting rule on `/assess` and `/subscribe`.

## Rules pitfall found during testing

A read rule written as `resource.data.get('approved', true) != false` let an unfiltered public query return hidden evacuation orders on the emulator. It was replaced by `resource.data.approved == true || isAdmin()`, which makes the server refuse any public query that does not itself filter on `approved == true`. A regression test covers it.

## Configuration checklist for production

1. Firebase console → App Check: register the web app with reCAPTCHA v3, then **enforce** for Firestore. Set `VITE_APPCHECK_SITE_KEY`, `APPCHECK_REQUIRED=true` and `FIREBASE_PROJECT_NUMBER`.
2. Upgrade Authentication to Identity Platform, enable TOTP MFA, enrol every admin, set `ADMIN_MFA_REQUIRED=true`.
3. `node scripts/gen-signing-key.mjs`; store the private key as the secret `CAP_SIGNING_KEY`, set `CAP_PUBLIC_KEY`.
4. Restrict the browser API key to the app's domains; set a billing budget alert.
5. Cloudflare: WAF rate-limit rule for POST endpoints; Hosting headers are already in `firebase.json`.
6. Keep at least two admins per district so the two-person rule never blocks an urgent order.

## Privacy

- Location is collected only when a resident taps "Use my location" for a report, to find the nearest centre or to enable cell alerts. Push subscriptions store the ~1 km geohash cell, not the position.
- A public, verified report shows its position, water level, time, note and an opaque account ID, but not the reporter's name or email.
- Photos and their EXIF are visible only to the reporter and admins.

## Known limits

- An attacker controlling a station feed, or many accounts with genuinely verified history near a real rain event, could still push a fake report through; the admin queue and the low weight of any single signal are the remaining safeguards.
- Rate limiting in code is per instance; distributed attacks rely on the platform layer.
- The CAP feed is marked `Test` until a responsible authority operates the system.
