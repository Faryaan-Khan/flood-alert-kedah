# Functional requirements

Priority uses MoSCoW (**M**ust, **S**hould, **C**ould, **W**on't this release). Status: ✅ implemented · 🟡 partial · ⏳ planned.

## Accounts and roles

| ID | Requirement | Priority | Acceptance criterion | Status |
|---|---|---|---|---|
| FR-01 | The system shall let anyone create a resident account with email/password or Google sign-in. | M | A new account's `users/{uid}.role` is `resident`; a client cannot set any other role (rules test *users*). | ✅ |
| FR-02 | The system shall support two roles, resident and admin, and enforce them on the server. | M | Admin-only writes from a resident token are rejected by Firestore rules. | ✅ |
| FR-03 | The system shall let the public view the map, alerts and relief centres without signing in. | M | Map, alerts and centres load for an anonymous visitor. | ✅ |
| FR-04 | The system shall offer the UI in English and Bahasa Melayu, switchable at any time. | M | Every screen has both languages via `web/src/i18n.jsx`. | ✅ |

## Flood reporting

| ID | Requirement | Priority | Acceptance criterion | Status |
|---|---|---|---|---|
| FR-05 | A resident shall be able to submit a flood report with GPS location, district, water level (ankle/knee/waist), optional photo and note. | M | Report stored as `pending` with server timestamp; invalid level, district or out-of-Malaysia coordinates rejected. | ✅ |
| FR-06 | The app shall compress photos on the phone before upload. | S | Uploaded JPEG < ~280 KB. | ✅ |
| FR-07 | The app shall queue reports while offline and send them automatically when the connection returns. | M | Report written offline appears in Firestore after reconnect; UI shows offline state. | ✅ |
| FR-08 | A resident shall see the status of their own reports (pending, verified, rejected). | S | *My reports* lists own reports only. | ✅ |
| FR-09 | The system shall limit each account to one report per 20 seconds. | M | Second report within 20 s rejected (rules test *report rate limit*). | ✅ |

## Automatic verification

| ID | Requirement | Priority | Acceptance criterion | Status |
|---|---|---|---|---|
| FR-10 | The system shall compute a confidence score *S* = w_H·H + w_C·C + w_E·E + w_R·R for every new report. | M | `reports/{id}.confidence` holds score, components and decision after assessment. | ✅ |
| FR-11 | *H* shall use the nearest river/rain station (≤ 20 km, reading ≤ 45 min old) through a replayable data adapter. | M | Unit tests *hydrological evidence*. | ✅ |
| FR-12 | *C* shall count trust-weighted distinct reporters within 1 km and 3 h. | M | Unit tests *verification score*; new accounts weigh 0.2. | ✅ |
| FR-13 | *E* shall compare photo EXIF GPS and time with the report and flag mismatches (> 5 km or > 24 h). | S | Flagged reports are never auto-verified (unit tests *EXIF*). | ✅ |
| FR-14 | Reports with S ≥ τ_high **and** independent evidence shall be auto-verified; reports below τ_low still low after 3 h shall be auto-dismissed; the rest go to the admin queue. | M | Decision recorded per report; gate unit tests. | ✅ |
| FR-15 | Pending reports shall be re-scored when a new report arrives within 1 km and every 10 minutes. | S | Sweep runs on schedule (Cloud Scheduler / Worker cron). | ✅ |
| FR-16 | Admins shall review uncertain reports sorted by score and verify or reject each one. | M | Only `status`, `reviewedBy`, `reviewedAt` change (rules tests *reports*). | ✅ |

## Alerts and delivery

| ID | Requirement | Priority | Acceptance criterion | Status |
|---|---|---|---|---|
| FR-17 | An admin shall publish alerts with severity advisory, warning or evacuate, for a district or a centre + radius. | M | Alert stored with ≤ 60 geohash-6 cells for radius alerts. | ✅ |
| FR-18 | Evacuation orders shall require approval by a different admin before they are public or sent (two-person rule). | M | Rules tests *two-person rule*; dispatcher re-checks. | ✅ |
| FR-19 | Alerts shall reach open apps in real time and closed apps through web push. | M | Real-time listener + FCM delivery; receipts recorded. | ✅ |
| FR-20 | Push delivery shall target subscribers in the alert's geohash-6 cells (default), with district topic and per-device as alternatives. | M | `alerts/{id}.delivery` records strategy and sends (unit tests *fan-out*). | ✅ |
| FR-21 | Residents shall subscribe to push alerts for their district and current cell. | M | Device registry stores token + cell only. | ✅ |
| FR-22 | An admin shall be able to end an active alert. | M | `active=false`, `endedBy`, `endedAt` set. | ✅ |

## Map, routing and dashboards

| ID | Requirement | Priority | Acceptance criterion | Status |
|---|---|---|---|---|
| FR-23 | The map shall show verified reports (24 h), active alerts and relief centres. | M | Layers render on MapLibre GL + OpenFreeMap vector tiles. | ✅ |
| FR-24 | The app shall list the nearest open relief centres from the user's location, with Google Maps / Waze links. | M | Three closest open centres listed; full/closed last. | ✅ |
| FR-25 | The app shall suggest a route to the nearest open centre that avoids geohash-7 cells with verified flood reports. | S | Unit tests *safe routing*; warning shown if all routes are blocked. | ✅ |
| FR-26 | Admins shall see a dashboard of reports per district and status and active alerts by severity. | S | Dashboard uses count queries. | ✅ |

## Open data and integration

| ID | Requirement | Priority | Acceptance criterion | Status |
|---|---|---|---|---|
| FR-27 | The system shall publish active verified alerts as a CAP 1.2 Atom feed, per-alert CAP XML and JSON. | M | `GET /cap.xml`, `/cap/{id}.xml`, `/alerts.json` (unit tests *CAP output*). | ✅ |
| FR-28 | Feed responses shall be signed with Ed25519 and the public key published at `/.well-known/feed-signing-key.json`. | S | Unit tests *feed signatures*. | ✅ |

## Planned (not in the current baseline)

| ID | Requirement | Priority | Status |
|---|---|---|---|
| FR-29 | Store photos in Cloud Storage in the production profile. | C | ⏳ |
| FR-30 | Ingest live JPS station data automatically when an official source is available. | C | ⏳ |
| FR-31 | Relief-centre operators update occupancy from the app. | C | ⏳ |
| FR-32 | SMS / cell-broadcast delivery. | W | ⏳ |
