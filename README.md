# Banjir Alert Kedah

**Community flood reporting, verified alerts and the nearest relief centre, on free serverless cloud services.**

[![CI](https://github.com/Faryaan-Khan/flood-alert-kedah/actions/workflows/ci.yml/badge.svg)](https://github.com/Faryaan-Khan/flood-alert-kedah/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Firebase](https://img.shields.io/badge/Firebase-Spark%20(free)-FFCA28?logo=firebase&logoColor=black)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers%20(free)-F38020?logo=cloudflare&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)

Kedah floods almost every monsoon season. In September 2024, 8,066 people were evacuated to 41 relief centres across five districts. During floods, residents often get news late and unverified, through WhatsApp forwards and word of mouth.

Banjir Alert Kedah turns residents into the sensor network. They report flooding from their phones, admins verify the reports with help from a crowd-corroboration score, and verified alerts reach everyone in the district as push notifications, with directions to the nearest relief centre. It needs no sensors, no GPUs and no paid cloud plan.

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
- Push alerts for your district, even when the app is closed

**For admins**
- Review queue ranked by a **crowd-corroboration score** (0–100), so the most credible reports are checked first
- Publish district alerts that appear instantly in open apps and as push notifications
- Dashboard of reports per district and status

**For other systems**
- Verified alerts published as an open **CAP 1.2** feed (the Common Alerting Protocol used by public warning systems) and as JSON

## What is new compared with existing work

| | Forecast models (Najafi et al., 2024) | Citizen apps (Hoffmann et al., 2026) | IoT alert systems (Zhang et al., 2025) | **Banjir Alert Kedah** |
|---|---|---|---|---|
| Hardware | GPUs, high-resolution terrain data | phones | sensor network, edge nodes | **phones only** |
| Reports validated | n/a | minimal | sensors | **admin review ranked by corroboration score** |
| Alerts back to residents | no | no | yes | **yes, push + real-time** |
| Works without signal | n/a | no | LoRa backup | **offline report queue** |
| Shares alerts with other systems | no | no | no | **open CAP 1.2 feed** |
| Running cost | high | low | high | **free tier** |

## Architecture

```mermaid
flowchart LR
  R[Residents and public] -->|web app| H[Firebase Hosting]
  R <-->|reports, real-time alerts| F[(Cloud Firestore<br/>+ security rules)]
  A[Admins] <-->|verify, publish| F
  A -->|POST /notify| D[Dispatcher<br/>Cloudflare Worker]
  D -->|read alert| F
  D -->|topic send| M[Firebase Cloud Messaging]
  M -->|web push| R
  X[Other alert platforms] -->|GET /cap.xml| D
```

The usual way to send a push when a Firestore document is created is a Cloud Function, which needs the paid Blaze plan. Here the admin's app calls a small Cloudflare Worker instead (free: 100k requests/day). It verifies the admin's Firebase ID token, reads the alert from Firestore and sends it with FCM's HTTP v1 API. Photos are compressed on the phone and stored in Firestore, because Cloud Storage also needs Blaze. Details: [docs/architecture.md](docs/architecture.md).

## Results

From the [evaluation](results/README.md) on the Firebase emulators (one laptop, security rules on, 0% errors at every level):

| Concurrent users | 10 | 25 | 50 | 100 | 200 | 400 |
|---|---:|---:|---:|---:|---:|---:|
| Throughput (req/s) | 9.8 | 24.8 | 49.5 | 99.1 | 197.4 | 222.1 |
| p95 response (ms) | 25 | 26 | 24 | 20 | 23 | 5,833 |

An open app receives a new alert a median **47 ms** after an admin publishes it (p95 92 ms), and the push is dispatched in a median 110 ms. These are emulator figures on localhost; a live run is planned.

## Quick start (local, no accounts needed)

Requirements: Node.js 20+, Java 11+ (Firebase emulators). Optional: k6 and Python 3 with matplotlib for the evaluation.

```bash
git clone https://github.com/Faryaan-Khan/flood-alert-kedah.git
cd flood-alert-kedah
npm install && npm --prefix web install
npm install -g firebase-tools

firebase emulators:start --project demo-flood-alert --only auth,firestore   # terminal 1
npm run seed -- --demo                                                       # terminal 2
npm run worker:dev                                                           # terminal 3
cp web/.env.example web/.env.development.local && npm run web:dev            # terminal 4
```

Open http://localhost:5173 and sign in as `admin@demo.test` or `resident1@demo.test` (password in [`scripts/seed.mjs`](scripts/seed.mjs); emulator only).

> On Windows, if the Firestore emulator stops with `Unable to establish loopback connection`, your user folder path likely contains a space. Set `JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=C:\Users\Public\jtmp` (and create that folder) before starting the emulators.

## Tests

```bash
npm test            # 27 security-rules tests + 18 unit tests on the Firestore emulator
npm run test:unit   # unit tests only
```

CI runs both and builds the app on every push.

## Documentation

| Document | For |
|---|---|
| [User guide](docs/user-guide.md) | residents, the public and admins |
| [Architecture](docs/architecture.md) | components, data flows, data model, scaling |
| [Crowd-corroboration score](docs/corroboration-score.md) | how reports are ranked |
| [Dispatcher API](docs/api.md) | push endpoints and the open CAP/JSON feeds |
| [Security and privacy](docs/security.md) | roles, rules, what is public |
| [Deployment](docs/deployment.md) | going live on free plans |
| [Evaluation](results/README.md) | load-test and latency method and results |

## Project structure

```
web/        React app (PWA): pages, pure logic in src/lib, service worker
worker/     Cloudflare Worker: push dispatcher and open feeds
firebase/   Firestore security rules and indexes
scripts/    seeding, admin promotion, latency measurement, charts
tests/      security-rules and unit tests (Vitest)
k6/         flood-surge load test
results/    raw data, tables and charts
docs/       documentation
```

## Data notes

District centre points are approximate. **The relief centres are sample data**, labelled "SAMPLE" in the app, until real centres are confirmed from official sources. The CAP feed is marked `Test` by default.

## Acknowledgements

Group project for CDE2333 Cloud Computing, School of Computing and Informatics, Albukhary International University: Faryaan Khan Boodhoo, Hammad Hassan and Maria Saibaa. Map data © OpenStreetMap contributors.

## Licence

[MIT](LICENSE)
