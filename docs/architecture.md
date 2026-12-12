# Architecture

Banjir Alert Kedah is a serverless web application. Every component is a managed cloud service on a free tier, so there are no servers to run and cost stays at zero until usage grows past the free quotas.

## Two deployment profiles, one core

The decision logic lives in plain JavaScript modules (`shared/` for pure logic, `server/` for cloud I/O) that both profiles run unchanged.

| | **Production** (Firebase Blaze, pay-as-you-go) | **Free demo** (Firebase Spark + Cloudflare) |
|---|---|---|
| Report scoring | Cloud Function on `reports/{id}` create | app calls `POST /assess` on the Worker |
| Re-scoring / dismissal | Cloud Scheduler, every 10 min | Worker Cron Trigger |
| Alert fan-out | Cloud Function on `alerts/{id}` create | app calls `POST /notify` on the Worker |
| Feeds and API | HTTPS Cloud Function (`api`) | Cloudflare Worker |
| Photos | Firestore data URL today; Cloud Storage is the natural production upgrade (not yet implemented) | Firestore data URL (Storage needs Blaze) |
| Credentials | function's own service account | service-account key as a Worker secret |
| Region | `asia-southeast1` (Singapore) | Firestore `asia-southeast1`; Worker at the edge |
| Code | [`functions/index.js`](../functions/index.js) | [`worker/src/index.js`](../worker/src/index.js) |

The production profile is the architecture the paper describes; it scales with demand and is billed per use. The free profile exists so the prototype can run publicly at no cost. The web app selects the mode with `VITE_DISPATCH_MODE` (`trigger` for production).

## Components

```mermaid
flowchart LR
  subgraph Clients
    R["Resident<br/>(phone browser / PWA)"]
    A["Admin<br/>(browser)"]
    X["Other alert platforms<br/>(CAP consumers)"]
  end

  subgraph Firebase["Firebase (Spark plan, Google Cloud)"]
    H["Hosting<br/>static web app"]
    AU["Authentication"]
    FS[("Cloud Firestore<br/>+ security rules")]
    FCM["Cloud Messaging<br/>topic per district"]
  end

  subgraph CF["Cloudflare Workers (free plan)"]
    D["Dispatcher<br/>/notify /subscribe<br/>/cap.xml /alerts.json"]
  end

  R -- loads app --> H
  A -- loads app --> H
  R -- sign in --> AU
  A -- sign in --> AU
  R -- "reports, receipts<br/>(offline queue)" --> FS
  FS -- "real-time alerts,<br/>verified reports" --> R
  A -- "verify reports,<br/>publish alerts" --> FS
  A -- "POST /notify (ID token)" --> D
  R -- "POST /subscribe (ID token)" --> D
  D -- "REST, service account" --> FS
  D -- "HTTP v1 send" --> FCM
  FCM -- web push --> R
  X -- "GET /cap.xml" --> D
```

| Component | Service | Why |
|---|---|---|
| Web app | React 19 + Vite, served by Firebase Hosting | Static files on a global CDN; installable as a PWA |
| Map | MapLibre GL JS + OpenFreeMap vector tiles (OpenStreetMap data) | Free, no API key; vector tiles allow a night style, POI icons, 3D buildings and turn-by-turn |
| Accounts | Firebase Authentication | Email/password and Google sign-in |
| Database | Cloud Firestore | Real-time listeners push alerts to open apps; offline cache queues writes |
| Access control | Firestore security rules | Roles and validation enforced on the server, not trusted to the client |
| Push | Firebase Cloud Messaging (FCM) | Free web push, one topic per district |
| Push sender and open feeds | Cloudflare Worker | Replaces a Cloud Function, which would need the paid Blaze plan |

## Key flows

### 1. A resident reports a flood

```mermaid
sequenceDiagram
  participant P as Resident's phone
  participant C as Firestore local cache
  participant F as Cloud Firestore
  P->>P: GPS fix, guess district, compress photo (< 280 KB JPEG)
  P->>C: write reports/{id} (status "pending")
  P->>C: write reportPhotos/{id}
  Note over C: offline? writes wait here
  C->>F: sync in order when online
  F->>F: rules check: owner, pending, valid level,<br/>known district, inside Malaysia, server timestamp
```

The report is written to the local cache first. With no signal, the app tells the resident the report is queued, and Firestore sends it when the connection returns.

### 2. An admin reviews reports

The admin page listens to pending reports and the last 72 hours of reports. In the browser it computes a [crowd-corroboration score](corroboration-score.md) for each pending report and sorts the queue by it. Verifying or rejecting changes only `status`, `reviewedBy` and `reviewedAt`, which the rules enforce.

### 3. An admin publishes an alert

```mermaid
sequenceDiagram
  participant A as Admin browser
  participant F as Firestore
  participant D as Dispatcher (Worker)
  participant M as FCM
  participant R as Residents
  A->>F: create alerts/{id} (rules: admin only)
  F-->>R: real-time listener: open apps show the alert at once
  A->>D: POST /notify {alertId} + Firebase ID token
  D->>D: verify token signature, issuer, audience, expiry
  D->>F: read users/{uid} (must be admin), read the alert
  D->>M: send to topic district_<id>
  M-->>R: web push (also when the app is closed)
  D->>F: record notifiedAt, dispatchMs
```

Alerts reach residents on two paths: the Firestore real-time listener for anyone with the app open, and FCM web push for subscribed devices with the app closed. The dispatcher reads the alert from Firestore rather than trusting the request body, so it can only send what an admin has stored.

### 4. Other systems consume alerts

`GET /cap.xml` returns an Atom feed of active alerts, each linking to a CAP 1.2 document (`/cap/{id}.xml`). `GET /alerts.json` returns the same as JSON. Both are cached for 30 seconds in the Worker, so feed traffic does not consume Firestore reads.

## Data model

| Collection | Written by | Read by | Fields |
|---|---|---|---|
| `users/{uid}` | the user (role fixed to `resident`); role changed only with admin credentials | the user, admins | `displayName`, `role`, `district`, `lang`, `createdAt` |
| `districts/{id}` | admins | everyone | `name`, `state`, `lat`, `lng` |
| `reliefCentres/{id}` | admins | everyone | `name`, `district`, `lat`, `lng`, `capacity`, `occupancy`, `status`, `sample` |
| `reports/{id}` | residents (create only) | owner, admins; everyone once verified | `uid`, `district`, `lat`, `lng`, `accuracy`, `waterLevel`, `note`, `hasPhoto`, `status`, `createdAt`, `clientCreatedAt`, `reviewedBy`, `reviewedAt` |
| `reportPhotos/{reportId}` | the reporter | the reporter, admins | `uid`, `data` (JPEG data URL) |
| `alerts/{id}` | admins; dispatcher adds delivery fields | everyone | `district`, `severity` (`advisory`/`warning`/`evacuate`), `title`, `message`, `active`, `createdBy`, `createdAt`, `clientCreatedAt`, `reportIds`, `notifiedAt`, `fcmMessageId`, `dispatchMs`, `endedAt`, `endedBy` |
| `alertReceipts/{id}` | any signed-in user (own receipts) | admins | `alertId`, `uid`, `channel` (`fcm`/`realtime`), `receivedAtClient`, `receivedAt` |

Added for the verification and targeting work:

| Collection / field | Written by | Contents |
|---|---|---|
| `reports/{id}.confidence` | server | `score`, `decision`, `components {h, c, e, r}`, `detail`, `flags`, `assessedAt` |
| `reports/{id}.gh5/gh6/gh7` | server | geohash cells of the report |
| `reportPhotos/{id}.exif` | the reporter | original EXIF block (base64) |
| `alerts/{id}.cells`, `center`, `radiusKm`, `strategy` | admins | street-level targeting |
| `alerts/{id}.delivery` | server | strategy used, FCM sends, failures, registry reads, recipients |
| `devices/{sha256(token)}` | server only | `token`, `uid`, `district`, `cell` (geohash-6) |
| `stations/{id}`, `stationReadings/{id}` | hydro adapter (admin credentials) | station position and thresholds; `ts`, `levelM`, `rain1hMm` |

Composite indexes are in [`firebase/firestore.indexes.json`](../firebase/firestore.indexes.json).

## Scaling beyond Kedah

- **Districts are data.** Adding a state means adding `districts` and `reliefCentres` documents; the rules already accept any coordinate inside Malaysia's bounding box.
- **Push fan-out is FCM's job.** One topic send reaches every subscriber in a district, whatever their number, so the dispatcher's work per alert is constant.
- **Firestore scales automatically.** Reads are served from the local cache where possible, reference data is loaded once per session, and the dashboard uses count queries (one read per 1,000 matched entries).
- **Free-tier ceilings.** Spark allows 50k reads and 20k writes per day. Past that, switching the project to Blaze needs no code change: the same design simply bills per use.

## Repository layout

```
web/                 React app (pages/, lib/, sw.js service worker)
shared/              pure logic: verification score, hydro evidence, EXIF, geohash,
                     fan-out planner and cost model, routing, CAP, corroboration
server/              cloud I/O shared by both profiles: Firestore/FCM REST, assess, dispatch
functions/           production profile: Cloud Functions (triggers, schedule, API)
worker/              free profile: Cloudflare Worker (same API)
firebase/            Firestore security rules and indexes
data/hydro/          SAMPLE river-station list and replayable readings
sim/                 synthetic scenarios and the verification / fan-out studies
scripts/             seeding, hydro replay adapter, admin promotion, latency, charts
tests/               security-rules and unit tests (Vitest)
k6/                  flood-surge load test
results/             raw data, tables and charts
docs/                this documentation
```
