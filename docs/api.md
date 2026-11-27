# Dispatcher API

The dispatcher is a Cloudflare Worker ([`worker/src/index.js`](../worker/src/index.js)). It sends push alerts and publishes the open alert feeds. Locally it runs on Node with `npm run worker:dev` at `http://localhost:8787`.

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

One alert as an OASIS **CAP 1.2** document. Ended alerts are returned with `msgType` `Cancel`.

| App severity | CAP `urgency` | CAP `severity` | CAP `responseType` |
|---|---|---|---|
| `advisory` | Future | Minor | Monitor |
| `warning` | Expected | Moderate | Prepare |
| `evacuate` | Immediate | Severe | Evacuate |

`certainty` is `Observed` (alerts follow verified reports). The `area` has the district name and a 10 km circle around the district centre. `status` is `Test` unless the `CAP_STATUS` variable says otherwise.

### `GET /health`

`{ "ok": true, "dryRun": false }`

## Authenticated (Firebase ID token)

Send `Authorization: Bearer <Firebase ID token>`. The worker verifies the RS256 signature against Google's published keys and checks issuer, audience (the project ID) and expiry.

### `POST /notify` (admins)

```json
{ "alertId": "VNrUV0PRR8SW50s3WAGR" }
```

Checks that the caller's `users/{uid}.role` is `admin`, reads the alert from Firestore, and sends it to the FCM topic `district_<districtId>`. Returns:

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
{ "token": "<FCM registration token>", "district": "kota-setar", "previous": "yan" }
```

Subscribes the device to the district's topic, and unsubscribes it from `previous` if given.

## Configuration

| Variable | Where | Meaning |
|---|---|---|
| `FIREBASE_PROJECT_ID` | `wrangler.toml` | Firebase project |
| `GOOGLE_SERVICE_ACCOUNT` | secret (`wrangler secret put`) | Service-account JSON for Firestore and FCM |
| `APP_URL` | `wrangler.toml` | Web app URL, used in push links and CAP `<web>` |
| `ALLOWED_ORIGINS` | `wrangler.toml` | Comma-separated CORS origins |
| `CAP_STATUS` | `wrangler.toml` | `Test` (default) or `Actual` |
| `FIRESTORE_EMULATOR_HOST`, `AUTH_EMULATOR`, `FCM_DRY_RUN` | local only | Emulator mode; FCM sends are simulated |
