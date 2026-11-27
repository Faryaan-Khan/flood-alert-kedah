# API (dispatcher)

The API is served by the Cloudflare Worker in the free demo ([`worker/src/index.js`](../worker/src/index.js)) and by the `api` Cloud Function in production ([`functions/index.js`](../functions/index.js)), which reuses the same handler. It scores reports, sends push alerts and publishes the open alert feeds. Locally it runs on Node with `npm run worker:dev` at `http://localhost:8787`. In production, scoring and fan-out are also triggered automatically by Firestore, so the app does not call `/assess` or `/notify`.

All responses carry CORS headers for the origins in `ALLOWED_ORIGINS`. Errors are JSON: `{ "ok": false, "error": "..." }`.

## Open data (no authentication)

### `GET /alerts.json`

Active, unexpired alerts as JSON. Optional `?district=<id>` (for example `kota-setar`). Cached for 30 s.

```json
{
  "generatedAt": "2026-11-27T08:30:39.108Z",
  "count": 1,
  "alerts": [
    {
      "id": "VNrUV0PRR8SW50s3WAGR",
      "district": "kota-setar",
      "severity": "evacuate",
      "title": "Waist-level flooding reported in Kota Setar",
      "message": "...",
      "createdAt": "2026-11-27T08:30:24.317Z",
      "cap": "https://<worker>/cap/VNrUV0PRR8SW50s3WAGR.xml"
    }
  ]
}
```

### `GET /cap.xml`

An Atom feed of active alerts, each entry linking to its CAP document. Optional `?district=<id>`. Cached for 30 s. This is the usual shape of a CAP feed, so aggregators that already read government CAP feeds can subscribe to it.

### `GET /cap/{alertId}.xml`

One alert as an OASIS **CAP 1.2** document. Ended alerts are returned with `msgType` `Cancel`. Street-level alerts list one `<polygon>` and one `<geocode>` (`valueName` `geohash`) per cell; district-wide alerts use a 10 km `<circle>`.

| App severity | CAP `urgency` | CAP `severity` | CAP `responseType` |
|---|---|---|---|
| `advisory` | Future | Minor | Monitor |
| `warning` | Expected | Moderate | Prepare |
| `evacuate` | Immediate | Severe | Evacuate |

`certainty` is `Observed` (alerts follow verified reports). `status` is `Test` unless the `CAP_STATUS` variable says otherwise.

### `GET /.well-known/feed-signing-key.json`

The public Ed25519 key (JWK) that verifies feed signatures. When signing is configured, every `/alerts.json`, `/cap.xml` and `/cap/{id}.xml` response carries `x-feed-signature: ed25519;kid=<key id>;sig=<base64url signature over the exact body>`. Consumers should reject unsigned or badly signed copies.

### `GET /health`

`{ "ok": true, "dryRun": false }`

## Authenticated (Firebase ID token)

All POST endpoints: maximum body 32 KB; rate limits per IP (loose, because of carrier NAT) and per account (10 per minute), answered with `429` and `Retry-After`. With `APPCHECK_REQUIRED=true` they also need a valid `X-Firebase-AppCheck` header. With `ADMIN_MFA_REQUIRED=true`, admin endpoints need a second-factor sign-in. `/notify` refuses evacuation orders that a second admin has not approved (`409`).

Send `Authorization: Bearer <Firebase ID token>`. The worker verifies the RS256 signature against Google's published keys and checks issuer, audience (the project ID) and expiry.

### `POST /notify` (admins)

```json
{ "alertId": "VNrUV0PRR8SW50s3WAGR", "strategy": "cell" }
```

Checks that the caller's `users/{uid}.role` is `admin`, reads the alert from Firestore, and delivers it with one of three strategies ([details](targeting-and-fanout.md)): `district` (topic `district_<id>`), `cell` (topics `cell_<geohash6>` for the alert's cells, grouped 5 per FCM condition; the default) or `device` (one message per registered device in the cells). `strategy` overrides the alert's own. Returns:

```json
{
  "ok": true,
  "alertId": "VNrUV0PRR8SW50s3WAGR",
  "topic": "district_kota-setar",
  "messageId": "projects/<id>/messages/...",
  "dryRun": false,
  "timings": { "checksMs": 21, "fcmMs": 88, "totalMs": 112 },
  "publishToSendMs": 160
}
```

| Status | When |
|---|---|
| 401 | missing or invalid token |
| 403 | caller is not an admin |
| 404 | no such alert |
| 409 | alert already sent (pass `"force": true` to resend) or no longer active |

### `POST /subscribe` (signed-in users)

```json
{ "token": "<FCM registration token>", "district": "kota-setar", "previous": "yan", "lat": 6.12, "lng": 100.37, "previousCell": "w1ztbx" }
```

Subscribes the device to its district topic and, if a position is given, to the topic of its geohash-6 cell; unsubscribes it from `previous` / `previousCell`. Registers the device in `devices/` with the cell only (not the exact position). Returns `{ ok, topics, cell }`.

### `POST /assess` (signed-in users)

```json
{ "reportId": "LvYlUkcvBZoM47gG7z48" }
```

Scores a pending report on the server ([verification](verification.md)), stores `confidence` on it, auto-verifies it if S ≥ τ_high, and re-scores pending neighbours within 1 km. Returns `{ ok, result: { score, decision, components: { h, c, e, r }, detail, flags } }`. The app calls it right after a report syncs; the periodic sweep scores anything missed.

### `POST /sweep` (admins; also every 10 min on a schedule)

Re-scores pending reports inside their 3 h window and dismisses those still below τ_low after it. Returns `{ pending, rescored, dismissed }`.

## Configuration

| Variable | Where | Meaning |
|---|---|---|
| `FIREBASE_PROJECT_ID` | `wrangler.toml` | Firebase project |
| `GOOGLE_SERVICE_ACCOUNT` | secret (`wrangler secret put`) | Service-account JSON for Firestore and FCM |
| `APP_URL` | `wrangler.toml` | Web app URL, used in push links and CAP `<web>` |
| `ALLOWED_ORIGINS` | `wrangler.toml` | Comma-separated CORS origins |
| `CAP_STATUS` | `wrangler.toml` | `Test` (default) or `Actual` |
| `DEFAULT_FANOUT` | `wrangler.toml` / function env | `cell` (default), `district` or `device` |
| `FCM_MOCK_URL` | load tests only | send FCM calls to a mock server |
| `APPCHECK_REQUIRED`, `FIREBASE_PROJECT_NUMBER` | config | require Firebase App Check on POST endpoints |
| `ADMIN_MFA_REQUIRED` | config | require two-factor sign-in for admin endpoints |
| `CAP_SIGNING_KEY` (secret), `CAP_PUBLIC_KEY` | config | sign the public feeds (`node scripts/gen-signing-key.mjs`) |
| `RATE_LIMITS` | load tests only | `off` disables in-code rate limits |
| `FIRESTORE_EMULATOR_HOST`, `AUTH_EMULATOR`, `FCM_DRY_RUN` | local only | Emulator mode; FCM sends are simulated |
