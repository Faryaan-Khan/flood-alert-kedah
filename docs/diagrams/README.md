# System diagrams

All diagrams are [Mermaid](https://mermaid.js.org/) source, so GitHub renders them and they stay versioned with the code. The paper's own figures are kept in the Overleaf project and are not redrawn here.

1. [System context (C4 level 1)](#1-system-context-c4-level-1)
2. [Containers (C4 level 2)](#2-containers-c4-level-2)
3. [Deployment profiles](#3-deployment-profiles)
4. [Report to alert, end to end](#4-report-to-alert-end-to-end)
5. [Verification decision flow](#5-verification-decision-flow)
6. [Report lifecycle (state machine)](#6-report-lifecycle-state-machine)
7. [Alert lifecycle with the two-person rule](#7-alert-lifecycle-with-the-two-person-rule)
8. [Data model](#8-data-model)
9. [Alert fan-out strategies](#9-alert-fan-out-strategies)
10. [CI/CD and release pipeline](#10-cicd-and-release-pipeline)
11. [Release history](#11-release-history)

Use cases are drawn in [requirements/use-cases.md](../requirements/use-cases.md).

## 1. System context (C4 level 1)

```mermaid
flowchart TB
  R(["👤 Resident<br/><i>reports floods, gets alerts</i>"])
  P(["👤 Public visitor<br/><i>views map, finds shelter</i>"])
  A(["👤 Admin<br/><i>reviews reports, issues alerts</i>"])
  S["<b>Banjir Alert Kedah</b><br/>verifies community flood reports and<br/>sends street-level alerts"]
  JPS["JPS river and rain stations<br/><i>(Public InfoBanjir, via adapter)</i>"]
  FCM["Firebase Cloud Messaging<br/><i>push delivery</i>"]
  OSM["OpenFreeMap + OSRM<br/><i>vector tiles, routing</i>"]
  AG["Agency and alert platforms<br/><i>NADMA, MyDIMS, aggregators</i>"]

  R & P & A --> S
  JPS -->|readings every 15 min| S
  S -->|push messages| FCM --> R
  S -->|tiles, routes| OSM
  AG -->|pull signed CAP 1.2 feed| S

  classDef sys fill:#1168bd,color:#fff,stroke:#0b4884
  classDef ext fill:#999,color:#fff,stroke:#6b6b6b
  class S sys
  class JPS,FCM,OSM,AG ext
```

## 2. Containers (C4 level 2)

```mermaid
flowchart LR
  subgraph Client["Phone / browser"]
    WEB["Web app (PWA)<br/>React 19, Vite, MapLibre GL"]
    SW["Service worker<br/>offline shell + push"]
    CACHE[("Firestore<br/>offline cache")]
  end

  subgraph Google["Google Cloud · asia-southeast1"]
    HOST["Firebase Hosting<br/>CDN"]
    AUTH["Firebase Auth"]
    FS[("Cloud Firestore<br/>+ security rules")]
    FN["Cloud Functions 2nd gen<br/>assessOnReport · dispatchOnAlert<br/>dispatchOnApproval · sweep · api"]
    SCH["Cloud Scheduler<br/>every 10 min"]
    FCM["FCM"]
  end

  subgraph CF["Cloudflare edge (free demo)"]
    WK["Dispatcher Worker<br/>/assess /notify /subscribe /sweep<br/>/cap.xml /alerts.json"]
    CRON["Cron trigger"]
  end

  ADP["Hydro data adapter<br/>scripts/hydro-replay.mjs"]

  WEB --- SW
  WEB --- CACHE
  WEB -->|static files| HOST
  WEB -->|sign in| AUTH
  CACHE <-->|sync| FS
  FS -->|triggers| FN
  SCH --> FN
  FN --> FS
  FN --> FCM
  WEB -->|ID token| WK
  CRON --> WK
  WK -->|REST| FS
  WK --> FCM
  FCM -->|web push| SW
  ADP -->|stations, readings| FS
```

## 3. Deployment profiles

One shared core (`shared/` pure logic, `server/` cloud I/O) runs in both profiles. See [ADR-0001](../adr/0001-two-deployment-profiles.md).

```mermaid
flowchart TB
  CORE["shared/ + server/<br/>verification · geohash · fan-out · CAP · routing"]
  subgraph PROD["Production profile · Firebase Blaze (pay-as-you-go)"]
    F1["Cloud Functions triggers"]
    F2["Cloud Scheduler sweep"]
    F3["HTTPS api function"]
  end
  subgraph DEMO["Free demo profile · Firebase Spark + Cloudflare Workers free"]
    W1["Worker routes /assess /notify"]
    W2["Worker cron sweep"]
    W3["Worker feeds"]
  end
  CORE --> F1 & F2 & F3
  CORE --> W1 & W2 & W3
  PROD & DEMO --> DB[("Same Firestore schema and rules")]
```

## 4. Report to alert, end to end

```mermaid
sequenceDiagram
  autonumber
  actor Res as Resident
  participant App as Web app
  participant FS as Firestore
  participant V as Verifier (Function / Worker)
  participant St as Station data
  actor Adm as Admin
  participant D as Dispatcher
  participant M as FCM
  actor Near as Residents in flooded cells

  Res->>App: report (GPS, level, photo)
  App->>FS: reports/{id} status=pending (queued if offline)
  FS-->>V: onCreate / POST /assess
  V->>St: nearest station ≤ 20 km, reading ≤ 45 min
  V->>FS: neighbours within 1 km / 3 h, reporter history
  V->>V: S = 0.2H + 0.6C + 0.1E + 0.1R, evidence gate
  alt S ≥ 0.65 and gate passes
    V->>FS: status=verified (public on map)
  else uncertain
    V->>FS: confidence stored, admin queue
    Adm->>FS: verify
  end
  Adm->>FS: alerts/{id} with geohash-6 cells
  FS-->>App: real-time listener (open apps)
  FS-->>D: onCreate / POST /notify
  D->>M: send to cell topics (≤ 5 per condition)
  M-->>Near: web push
  D->>FS: delivery stats, notifiedAt
```

## 5. Verification decision flow

```mermaid
flowchart TD
  N([New or re-scored report]) --> H["H: station evidence<br/>band score or rain/40 mm"]
  N --> C["C: trust-weighted reporters<br/>within 1 km and 3 h"]
  N --> E["E: photo + EXIF GPS/time match"]
  N --> R["R: reporter reputation (v+1)/(v+r+2)"]
  H & C & E & R --> S["S = 0.2H + 0.6C + 0.1E + 0.1R"]
  S --> F{EXIF flagged?<br/>> 5 km or > 24 h}
  F -->|yes| Q
  F -->|no| T{S ≥ τ_high 0.65?}
  T -->|yes| G{"Independent evidence?<br/>station H ≥ 0.5 · verified neighbour<br/>· verified report nearby · reporter verified before"}
  G -->|yes| V([✅ Auto-verified, public])
  G -->|no| Q([🧑‍💼 Admin queue])
  T -->|no| L{S < τ_low 0.30?}
  L -->|no| Q
  L -->|yes| W{Still low after 3 h?}
  W -->|yes| X([❌ Auto-dismissed])
  W -->|no, re-score every 10 min| N
```

## 6. Report lifecycle (state machine)

```mermaid
stateDiagram-v2
  [*] --> Queued: sent offline
  Queued --> Pending: connection returns
  [*] --> Pending: sent online
  Pending --> Verified: S ≥ 0.65 and gate passes
  Pending --> Held: S < 0.30
  Pending --> InReview: uncertain after 10 min grace
  Held --> Pending: new nearby evidence
  Held --> Rejected: still low after 3 h (auto-dismiss)
  InReview --> Verified: admin verifies
  InReview --> Rejected: admin rejects
  Verified --> [*]
  Rejected --> [*]
```

`Held` and `InReview` are decisions stored in `reports/{id}.confidence.decision`; the `status` field stays `pending` until verified or rejected.

## 7. Alert lifecycle with the two-person rule

```mermaid
stateDiagram-v2
  [*] --> Active: advisory or warning published
  [*] --> AwaitingApproval: evacuate published (approved=false, hidden)
  AwaitingApproval --> Active: a different admin approves
  AwaitingApproval --> Ended: withdrawn
  Active --> Dispatched: push sent, delivery recorded
  Dispatched --> Ended: admin ends alert
  Active --> Ended: admin ends alert
  Ended --> [*]
```

## 8. Data model

```mermaid
erDiagram
  USERS ||--o{ REPORTS : submits
  USERS ||--o{ ALERTS : "creates / approves / ends"
  USERS ||--o{ DEVICES : registers
  USERS ||--o{ ALERT_RECEIPTS : records
  REPORTS ||--o| REPORT_PHOTOS : has
  DISTRICTS ||--o{ REPORTS : contains
  DISTRICTS ||--o{ RELIEF_CENTRES : contains
  DISTRICTS ||--o{ ALERTS : targets
  ALERTS }o--o{ REPORTS : "cites (reportIds)"
  ALERTS ||--o{ ALERT_RECEIPTS : "delivered as"
  STATIONS ||--o{ STATION_READINGS : produces

  USERS {
    string uid PK
    string role "resident | admin"
    string district
    timestamp lastReportAt
  }
  REPORTS {
    string id PK
    string uid FK
    string district FK
    float lat
    float lng
    string waterLevel "ankle | knee | waist"
    string status "pending | verified | rejected"
    map confidence "score, decision, h, c, e, r"
    string gh6
    string gh7
  }
  REPORT_PHOTOS {
    string reportId PK
    string data "JPEG data URL"
    string exif
  }
  ALERTS {
    string id PK
    string severity "advisory | warning | evacuate"
    array cells "geohash-6, max 60"
    bool approved
    bool active
    map delivery
  }
  DEVICES {
    string id PK "sha256(token)"
    string cell "geohash-6 only"
    string district
  }
  DISTRICTS {
    string id PK
    string name
  }
  RELIEF_CENTRES {
    string id PK
    int capacity
    string status
  }
  STATIONS {
    string id PK
    map thresholds
  }
  STATION_READINGS {
    string id PK
    float levelM
    float rain1hMm
  }
  ALERT_RECEIPTS {
    string id PK
    string channel "fcm | realtime"
  }
```

## 9. Alert fan-out strategies

```mermaid
flowchart LR
  A[Alert with N cells] --> S{Strategy}
  S -->|district| D["1 send to district_ID<br/>~16,700 devices / alert<br/>2.4% in flood area"]
  S -->|"cells (default)"| C["⌈N/5⌉ condition sends<br/>~770 devices / alert<br/>48.5% in flood area"]
  S -->|per device| P["registry query + 1 send per token<br/>same 770 devices<br/>~80× cost, 6.3 s for 5,000"]
```

## 10. CI/CD and release pipeline

```mermaid
flowchart LR
  B[feature branch] -->|push| PR[Pull request]
  PR --> CI{CI}
  CI --> L[Lint web]
  CI --> U[Unit tests]
  CI --> RT[Rules tests<br/>Firestore emulator]
  CI --> BU[Build web]
  CI --> CQ[CodeQL]
  L & U & RT & BU & CQ --> REV[Review by CODEOWNERS]
  REV -->|squash merge| M[main]
  M -->|tag vX.Y.Z| REL[Release workflow]
  REL --> ART["GitHub Release<br/>notes + web-dist.zip + results.zip"]
  M -.->|manual| DEP["firebase deploy<br/>wrangler deploy"]
```

## 11. Release history

```mermaid
gitGraph
  commit id: "MVP" tag: "v0.1.0"
  commit id: "verification + targeting" tag: "v0.2.0"
  commit id: "security hardening" tag: "v0.3.0"
  branch docs/requirements
  commit id: "SRS"
  checkout main
  merge docs/requirements
  branch docs/diagrams
  commit id: "diagrams"
  checkout main
  merge docs/diagrams tag: "v0.4.0"
```
