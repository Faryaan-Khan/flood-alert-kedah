# Banjir Alert Kedah

**Community flood reporting, verified alerts and the nearest relief centre, on free serverless cloud services.**

[![CI](https://github.com/Faryaan-Khan/flood-alert-kedah/actions/workflows/ci.yml/badge.svg)](https://github.com/Faryaan-Khan/flood-alert-kedah/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Firebase](https://img.shields.io/badge/Firebase-Spark%20(free)-FFCA28?logo=firebase&logoColor=black)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20(free)-F38020?logo=cloudflare&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)

Kedah floods almost every monsoon season. In September 2024, 8,066 people were evacuated to 41 relief centres across five districts. During floods, residents often get news late and unverified, through WhatsApp forwards and word of mouth.

Banjir Alert Kedah turns residents into the sensor network. They report flooding from their phones; the cloud **verifies reports automatically** from river-gauge data, nearby reports, photo metadata and each reporter's record, so admins only check the uncertain ones; and alerts go **street by street** to the phones in the flooded cells, with a route to the nearest open relief centre that avoids reported flooding. Verified alerts are also published as an open **CAP 1.2** feed for national systems. It needs no sensors of its own and no GPUs, runs on serverless Google Cloud (Firebase), and has a free deployment for demos.

<p align="center">
  <img src="docs/images/map-alert.jpg" alt="Map with an active evacuation alert, relief centres and the new-alert banner" width="49%">
  <img src="docs/images/admin-queue.jpg" alt="Admin review queue sorted by corroboration score" width="49%">
</p>
<p align="center">
  <img src="docs/images/report-form.jpg" alt="Flood report form with water level picker" width="49%">
  <img src="docs/images/dashboard.jpg" alt="Dashboard of reports by district and status" width="49%">
</p>

## Features

**For the public (no account needed)**
- Live map of verified flood reports, active alerts by district and relief centres (Leaflet + OpenStreetMap)
- Nearest open relief centre from your location, with one-tap Google Maps and Waze directions
- English and Bahasa Melayu; installable as an app (PWA)

**For residents**
- Report a flood with GPS location, water level (ankle, knee, waist), an optional photo and a note
- **Works offline:** reports are queued on the phone and sent when signal returns
- Confident reports go public automatically within about a minute
- Push alerts for the ~1 km cell you are in (and your district), even when the app is closed
- **Safe route** to the nearest open relief centre, avoiding streets with verified flood reports

**For admins**
- **Automatic verification:** each report gets a confidence score S from river/rain stations, nearby reports, photo EXIF and reporter record; only uncertain reports reach the queue
- **Street-level alerts:** target the geohash cells around a flood instead of a whole district
- Dashboard of reports per district and status

**Security**
- Fake-account resistance (account-trust weighting, independent-evidence gate), rate limits, Firebase App Check against bots
- Two-person rule: an evacuation order is sent only after a second admin approves it; optional MFA for admins
- Signed alert feeds (Ed25519), strict security headers, 39 security-rules tests ([threat model](docs/security.md))

**For other systems**
- Verified alerts published as an open **CAP 1.2** feed (the Common Alerting Protocol used by public warning systems) and as JSON

## What is new compared with existing work

| | Forecast models (Najafi et al., 2024) | Citizen apps (Hoffmann et al., 2026) | IoT alert systems (Zhang et al., 2025) | NADMA MyDIMS (2026) | **Banjir Alert Kedah** |
|---|---|---|---|---|---|
| Hardware | GPUs, high-resolution terrain data | phones | sensor network, edge nodes | phones | **phones + existing river gauges** |
| Report validation | n/a | minimal | sensors | – | **automatic score; admins see only uncertain reports** |
| Alert targeting | n/a | none | device | 25 km radius | **~1 km geohash cells** |
| Route to shelter | no | no | no | centre map | **route avoiding reported floods** |
| Works without signal | n/a | no | LoRa backup | – | **offline report queue** |
| Shares alerts with other systems | no | no | no | – | **open CAP 1.2 feed** |

## Architecture

```mermaid
flowchart LR
  R[Residents and public] -->|web app| H[Firebase Hosting]
  R <-->|reports, real-time alerts| F[(Cloud Firestore<br/>+ security rules)]
  G[JPS river and rain stations<br/>via data adapter] --> F
  A[Admins] <-->|uncertain reports, alerts| F
  F -->|new report / new alert| D[Cloud Functions in production<br/>Cloudflare Worker in the free demo]
  D -->|score S, auto-verify| F
  D -->|geohash-cell topics| M[Firebase Cloud Messaging]
  M -->|web push| R
  X[Agency systems] -->|GET /cap.xml| D
```

The same core code runs in two deployment profiles:

- **Production** (Firebase Blaze, pay-as-you-go, `asia-southeast1`): Cloud Functions triggered by new reports and alerts, a 10-minute scheduled sweep, and an HTTPS API. This is the design the paper describes.
- **Free demo** (Firebase Spark + Cloudflare Workers free plan): the app calls a Cloudflare Worker that runs the same scoring and fan-out code, with a cron trigger for the sweep.

Details: [docs/architecture.md](docs/architecture.md).

## Results

From the [evaluation](results/README.md) on the Firebase emulators (one laptop, all security rules on, 0% errors at every level):

| Concurrent users | 10 | 25 | 50 | 100 | 200 | 400 |
|---|---:|---:|---:|---:|---:|---:|
| Throughput (req/s) | 9.7 | 24.5 | 49.2 | 97.8 | 116.4 | 105.4 |
| p95 response, reads (ms) | 25 | 24 | 20 | 20 | 23 | 27 |
| p95 response, report submission (ms) | 136 | 120 | 113 | 372 | 20,536 | 40,036 |

The emulator's single process saturates on report writes from 200 users; reads stay fast throughout. An open app receives a new alert a median **14 ms** after an admin publishes it, and the push is dispatched in a median 31 ms. These are emulator figures on localhost; a live run is planned.

**Automatic verification** (20 synthetic test scenarios, 12–38% false reports): 89–92% less admin work, auto-verify precision 0.998–1.000, 0.03% of true reports dismissed, true reports public in under a minute instead of ~20; none of 507 coordinated fake reports was auto-verified (corroboration alone let 7.8–33.2 false reports per scenario through).

**Attack resistance** (150 injected fake-report attacks of 3–50 accounts, incl. forged photo EXIF and accounts prepared days in advance): 1 succeeded with the defences in use, against 112 of 150 with none.

**Street-level alerts** (200k synthetic subscribers, 80 floods): geohash-cell topics alert ~770 phones per flood instead of ~16,700 (district) or ~43,900 (25 km radius), still reaching everyone in the flooded area, at the same ~125 ms dispatch and ~$0.0035 per 1,000 alerts; per-device sending costs ~80× more.

## Quick start (local, no accounts needed)

Requirements: Node.js 20+, Java 11+ (Firebase emulators). Optional: k6 and Python 3 with matplotlib for the evaluation.

```bash
git clone https://github.com/Faryaan-Khan/flood-alert-kedah.git
cd flood-alert-kedah
npm install && npm --prefix web install
npm install -g firebase-tools

firebase emulators:start --project demo-flood-alert --only auth,firestore   # terminal 1
npm run seed -- --demo && npm run hydro:replay                              # terminal 2
npm run worker:dev                                                           # terminal 3
cp web/.env.example web/.env.development.local && npm run web:dev            # terminal 4
```

Open http://localhost:5173 and sign in as `admin@demo.test` or `resident1@demo.test` (password in [`scripts/seed.mjs`](scripts/seed.mjs); emulator only).

> On Windows, if the Firestore emulator stops with `Unable to establish loopback connection`, your user folder path likely contains a space. Set `JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=C:\Users\Public\jtmp` (and create that folder) before starting the emulators.

## Tests

```bash
npm test            # 39 security-rules tests + 57 unit tests on the Firestore emulator
npm run test:unit   # unit tests only
```

CI runs both and builds the app on every push.

## Documentation

| Document | For |
|---|---|
| [User guide](docs/user-guide.md) | residents, the public and admins |
| [Architecture](docs/architecture.md) | components, data flows, data model, scaling |
| [Automatic verification](docs/verification.md) | the confidence score S, thresholds, data sources |
| [Street-level targeting and fan-out](docs/targeting-and-fanout.md) | geohash cells, delivery strategies, safe routing |
| [Crowd-corroboration score](docs/corroboration-score.md) | the corroboration component in detail |
| [Dispatcher API](docs/api.md) | push endpoints and the open CAP/JSON feeds |
| [Security, abuse resistance and availability](docs/security.md) | threat model, fake-report defences, hijack protection, what is public |
| [Deployment](docs/deployment.md) | going live on free plans |
| [Evaluation](results/README.md) | load-test and latency method and results |

## Project structure

```
web/        React app (PWA): pages, service worker
shared/     pure logic: verification score, river evidence, EXIF, geohash, fan-out, routing, CAP
server/     cloud I/O shared by both profiles: scoring, dispatch, Firestore/FCM REST
functions/  production profile: Cloud Functions
worker/     free profile: Cloudflare Worker
firebase/   Firestore security rules and indexes
data/hydro/ SAMPLE river stations and replayable readings
sim/        synthetic scenarios, verification and fan-out studies
scripts/    seeding, hydro replay adapter, admin promotion, latency, charts
tests/      security-rules and unit tests (Vitest)
k6/         flood-surge load test
results/    raw data, tables and charts
docs/       documentation
```

## Data notes

District centre points are approximate. **The relief centres and river stations are sample data**, labelled "SAMPLE", until real data is confirmed from official sources (JPS Public InfoBanjir has no official API; the station adapter replays recorded-style sample readings). Simulation results use synthetic scenarios. The CAP feed is marked `Test` by default.

## Acknowledgements

Group project for CDE2333 Cloud Computing, School of Computing and Informatics, Albukhary International University: Faryaan Khan Boodhoo, Hammad Hassan and Maria Saibaa. Map data © OpenStreetMap contributors.

## Licence

[MIT](LICENSE)
