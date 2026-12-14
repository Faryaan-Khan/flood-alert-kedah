<div align="center">

# 🌊 Banjir Alert Kedah

**Community flood reporting, automatically verified alerts sent street by street, and a safe route to the nearest relief centre, on serverless cloud.**

[![Live demo](https://img.shields.io/badge/demo-live-2ea44f?logo=firebase&logoColor=white)](https://banjir-alert-kedah-79ee8.web.app)
[![CAP 1.2 feed](https://img.shields.io/badge/CAP%201.2-feed-orange?logo=rss&logoColor=white)](https://flood-alert-dispatcher.faryaank.workers.dev/cap.xml)
[![CI](https://github.com/Faryaan-Khan/flood-alert-kedah/actions/workflows/ci.yml/badge.svg)](https://github.com/Faryaan-Khan/flood-alert-kedah/actions/workflows/ci.yml)
[![CodeQL](https://github.com/Faryaan-Khan/flood-alert-kedah/actions/workflows/codeql.yml/badge.svg)](https://github.com/Faryaan-Khan/flood-alert-kedah/actions/workflows/codeql.yml)
[![Release](https://img.shields.io/github/v/release/Faryaan-Khan/flood-alert-kedah?sort=semver)](https://github.com/Faryaan-Khan/flood-alert-kedah/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
<br/>
![Firebase](https://img.shields.io/badge/Firebase-FFCA28?logo=firebase&logoColor=black)
![Google Cloud](https://img.shields.io/badge/Google%20Cloud-asia--southeast1-4285F4?logo=googlecloud&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![PWA](https://img.shields.io/badge/PWA-offline%20ready-5A0FC8?logo=pwa&logoColor=white)

### [▶ Open the live demo](https://banjir-alert-kedah-79ee8.web.app) · [📡 CAP alert feed](https://flood-alert-dispatcher.faryaank.workers.dev/cap.xml) · [📄 Research paper](#research-paper) · [📚 Docs](docs/README.md) · [🗺️ Roadmap](#roadmap)

</div>

> [!NOTE]
> Research prototype. Relief centres and river stations are **sample data**, and the feed is marked `Test`. In a real flood, follow NADMA and JPS instructions and call **999**.

<details>
<summary><b>Contents</b></summary>

- [Features](#features)
- [What is new compared with existing work](#what-is-new-compared-with-existing-work)
- [Architecture](#architecture)
- [Results](#results)
- [Research paper](#research-paper)
- [Quick start](#quick-start-local-no-accounts-needed)
- [Tests](#tests)
- [Engineering documentation](#engineering-documentation)
- [Project structure](#project-structure)
- [Data notes](#data-notes)
- [Versioning and releases](#versioning-and-releases)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [Team](#team)
- [Licence](#licence)

</details>

Kedah floods almost every monsoon season. In September 2024, 8,066 people were evacuated to 41 relief centres across five districts. During floods, residents often get news late and unverified, through WhatsApp forwards and word of mouth.

Banjir Alert Kedah turns residents into the sensor network. They report flooding from their phones; the cloud **verifies reports automatically** from river-gauge data, nearby reports, photo metadata and each reporter's record, so admins only check the uncertain ones; and alerts go **street by street** to the phones in the flooded cells, with a route to the nearest open relief centre that avoids reported flooding. Verified alerts are also published as an open **CAP 1.2** feed for national systems. It needs no sensors of its own and no GPUs, runs on serverless Google Cloud (Firebase), and has a free deployment for demos.

<p align="center">
  <img src="docs/images/v0.5.0/map-light.jpg" alt="Map with your location, the nearest relief centre and Google Maps, Waze, Apple Maps and Grab buttons" width="24%">
  <img src="docs/images/v0.5.0/compass-beam.jpg" alt="Compass beam on your location showing which way the phone points" width="24%">
  <img src="docs/images/v0.5.0/route-options.jpg" alt="Safest route to a relief centre with other route options" width="24%">
  <img src="docs/images/v0.5.0/navigation.jpg" alt="Turn-by-turn navigation with the tilted camera and next-turn banner" width="24%">
</p>
<p align="center">
  <img src="docs/images/v0.5.0/map-dark.jpg" alt="Night map with the sun-to-moon toggle" width="24%">
  <img src="docs/images/v0.5.0/compass-beam-dark.jpg" alt="Compass beam on the night map" width="24%">
</p>
<p align="center">
  <img src="docs/images/v0.5.0/desktop.jpg" alt="Desktop layout with the map and side panel" width="98%">
</p>

<details>
<summary>Earlier screens: report form, admin queue, dashboard (v0.1.0 design)</summary>

<p align="center">
  <img src="docs/images/report-form.jpg" alt="Flood report form with water level picker" width="32%">
  <img src="docs/images/admin-queue.jpg" alt="Admin review queue sorted by corroboration score" width="32%">
  <img src="docs/images/dashboard.jpg" alt="Dashboard of reports by district and status" width="32%">
</p>
</details>

## Features

**For the public (no account needed)**
- Live map of verified flood reports, active alerts by district and relief centres (MapLibre GL vector map with a night style after sunset)
- Nearest open relief centre with live spaces left; full centres are greyed out and never picked
- **Turn-by-turn navigation** that avoids flooded roads: Waze-style tilted camera, spoken directions in English and Bahasa Melayu, automatic rerouting when a flood appears ahead
- Open the route in Google Maps, Waze, Grab or Apple Maps; if Waze or Grab isn't installed, the app offers the App Store, Play Store or Waze on the web
- Car-ferry routes (e.g. to Langkawi) are marked and need a deliberate confirm, with a warning that ferries stop in storms
- Compass beam on your location, map key for alert severity and report depth, Alerts page listing active alerts by urgency
- Light and dark design ("Tide") that follows sunset in Kedah, with a sun-to-moon toggle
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

Details: [docs/architecture.md](docs/architecture.md). More diagrams (C4 context and containers, end-to-end sequence, verification flow, state machines, data model, CI/CD): [docs/diagrams](docs/diagrams/README.md). Key design decisions are recorded as [ADRs](docs/adr/README.md).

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

## Research paper

This repository is the implementation and evidence for the paper **"Cloud-Based Flood Alert and Community Assistance System"** (CDE2333 Cloud Computing, Albukhary International University, 2026), by Faryaan Khan Boodhoo, Hammad Hassan and Maria Saibaa. The paper describes the production (pay-as-you-go) architecture; this repository runs it, plus a free deployment for the public demo.

**Contributions and where to find them**

| # | Contribution | Design | Code | Evidence |
|---|---|---|---|---|
| 1 | Automatic report verification (score *S* + independent-evidence gate) | [verification.md](docs/verification.md), [ADR-0004](docs/adr/0004-verification-score-and-gate.md) | [`shared/verification.js`](shared/verification.js) | [results](results/README.md#automatic-verification) |
| 2 | Street-level geohash targeting and flood-avoiding routing | [targeting-and-fanout.md](docs/targeting-and-fanout.md), [ADR-0003](docs/adr/0003-geohash-targeting.md) | [`shared/geohash.js`](shared/geohash.js), [`shared/routing.js`](shared/routing.js) | [results](results/README.md#alert-fan-out) |
| 3 | Cloud-efficiency study of alert fan-out strategies | [targeting-and-fanout.md](docs/targeting-and-fanout.md) | [`shared/fanout.js`](shared/fanout.js), [`server/dispatch.js`](server/dispatch.js) | [results](results/README.md#alert-fan-out) |
| 4 | Open, signed CAP 1.2 feed | [api.md](docs/api.md), [ADR-0005](docs/adr/0005-open-signed-cap-feed.md) | [`shared/cap.js`](shared/cap.js) | [live feed](https://flood-alert-dispatcher.faryaank.workers.dev/cap.xml) |
| + | Security and Sybil resistance | [security.md](docs/security.md) | [`server/security.js`](server/security.js), [`firebase/firestore.rules`](firebase/firestore.rules) | [results](results/README.md#fake-report-attack-sybil) |

**Reproducing the paper's results**

| Result in the paper | Command | Data | Chart |
|---|---|---|---|
| Verification: admin workload, precision, ablation | `node sim/run-verification.mjs` | [`results/verification/`](results/verification/) | [`verification-workload`](results/charts/verification-workload.png), [`verification-tau-sweep`](results/charts/verification-tau-sweep.png) |
| Sybil attack study | `node sim/run-sybil.mjs` | [`results/security/`](results/security/) | [`sybil-attack`](results/charts/sybil-attack.png) |
| Targeting precision and fan-out cost/latency | `node sim/run-fanout.mjs` (part B needs the Firestore emulator) | [`results/fanout/`](results/fanout/) | [`fanout-targeting`](results/charts/fanout-targeting.png), [`fanout-latency`](results/charts/fanout-latency.png), [`fanout-cost`](results/charts/fanout-cost.png) |
| Flood-surge load test | `k6 run -e LEVELS=10,25,50,100,200,400 -e STEP=45s -e USERS=60 -e OUT_PREFIX=results/raw/k6-emulator k6/flood-surge.js` | [`results/load-test-emulator.csv`](results/load-test-emulator.csv) | [`load-test-emulator`](results/charts/load-test-emulator.png) |
| Alert latency | `node scripts/alert-latency.mjs --trials 50` | [`results/raw/`](results/raw/) | [`alert-latency-emulator`](results/charts/alert-latency-emulator.png) |

Charts are regenerated with `npm run charts`. Set-up, environment and threats to validity: [results/README.md](results/README.md). Each release is a frozen snapshot of code and results; the paper cites the release it was written against, and **v1.0.0** will be the submitted version.

**Cite this work:** use GitHub's *Cite this repository* button (from [`CITATION.cff`](CITATION.cff)).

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

## Engineering documentation

| Area | Document |
|---|---|
| **Requirements (SRS)** | [Overview](docs/requirements/README.md) · [Stakeholders and personas](docs/requirements/stakeholders.md) · [Functional (FR)](docs/requirements/functional.md) · [Non-functional (NFR)](docs/requirements/non-functional.md) · [MoSCoW](docs/requirements/moscow.md) · [Use cases](docs/requirements/use-cases.md) · [User stories](docs/requirements/user-stories.md) · [Traceability](docs/requirements/traceability.md) |
| **Design** | [Architecture](docs/architecture.md) · [Diagrams](docs/diagrams/README.md) · [Decision records](docs/adr/README.md) |
| **Algorithms** | [Automatic verification](docs/verification.md) · [Targeting and fan-out](docs/targeting-and-fanout.md) · [Corroboration score](docs/corroboration-score.md) |
| **Interfaces** | [Dispatcher API and CAP/JSON feeds](docs/api.md) |
| **Security** | [Threat model and defences](docs/security.md) · [Security policy](SECURITY.md) |
| **Operations** | [Deployment](docs/deployment.md) · [Evaluation](results/README.md) |
| **Users** | [User guide](docs/user-guide.md) |
| **Project** | [Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Changelog](CHANGELOG.md) · [Support](SUPPORT.md) |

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

## Versioning and releases

The project follows [Semantic Versioning](https://semver.org/) and keeps a [changelog](CHANGELOG.md). Every [release](https://github.com/Faryaan-Khan/flood-alert-kedah/releases) has notes, screenshots or charts for that version, and downloadable build and results bundles.

| Version | Highlights |
|---|---|
| [v0.1.0](https://github.com/Faryaan-Khan/flood-alert-kedah/releases/tag/v0.1.0) | MVP: reports, admin review, district alerts, map, dashboard, offline queue, CAP feed |
| [v0.2.0](https://github.com/Faryaan-Khan/flood-alert-kedah/releases/tag/v0.2.0) | Automatic verification, street-level targeting, fan-out study, production profile |
| [v0.3.0](https://github.com/Faryaan-Khan/flood-alert-kedah/releases/tag/v0.3.0) | Security hardening: Sybil defences, rate limits, two-person rule, signed feeds |
| [v0.4.0](https://github.com/Faryaan-Khan/flood-alert-kedah/releases/tag/v0.4.0) | Requirements, diagrams, decision records, CI and project governance |
| [v0.5.0](https://github.com/Faryaan-Khan/flood-alert-kedah/releases/tag/v0.5.0) | "Tide" redesign: vector map, turn-by-turn navigation around floods, light and dark mode, live on Firebase |
| [v0.5.1](https://github.com/Faryaan-Khan/flood-alert-kedah/releases/tag/v0.5.1) | Finger-following bottom sheet, smoother tabs, car-ferry route warnings |
| [v0.5.2](https://github.com/Faryaan-Khan/flood-alert-kedah/releases/tag/v0.5.2) | Waze and Grab open the app or offer the store, quicker tab glide |
| [v0.5.3](https://github.com/Faryaan-Khan/flood-alert-kedah/releases/tag/v0.5.3) | Easier-to-read pop-up dialogs |

## Roadmap

Tracked on the [project board](https://github.com/users/Faryaan-Khan/projects/2) and in [milestones](https://github.com/Faryaan-Khan/flood-alert-kedah/milestones).

- [x] MVP on free cloud plans
- [x] Automatic verification, street-level alerts, fan-out study
- [x] Security hardening and attack study
- [x] Requirements specification, diagrams and engineering process
- [x] **v0.5.0** "Tide" redesign with turn-by-turn navigation, deployed live
- [ ] **v0.6.0** Live deployment measurements: load test within free quotas, real-device push latency
- [ ] Traffic-aware arrival times (TomTom or Google Routes), see [known limitation](docs/targeting-and-fanout.md#known-limitation-no-live-traffic)
- [ ] Verification calibrated on real labelled reports
- [ ] Photos in Cloud Storage for the production profile
- [ ] Live JPS station data when an official source is available
- [ ] **v1.0.0** Version submitted with the paper

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md), pick an issue and open a pull request. Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## Team

Group project for CDE2333 Cloud Computing, School of Computing and Informatics, Albukhary International University, Alor Setar, Kedah.

| | Role |
|---|---|
| **Faryaan Khan Boodhoo** ([@Faryaan-Khan](https://github.com/Faryaan-Khan)) | Lead developer, architecture, evaluation |
| **Hammad Hassan** ([@imhammad](https://github.com/imhammad)) | Team member |
| **Maria Saibaa** | Team member |

Map data © OpenStreetMap contributors. Vector tiles by [OpenFreeMap](https://openfreemap.org).

## Licence

[MIT](LICENSE)
