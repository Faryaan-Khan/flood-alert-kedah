# MoSCoW prioritisation

Priorities were set with the team against two goals: (1) residents get trustworthy, street-level alerts during a flood, and (2) every claim in the research paper is backed by working code and measurements.

```mermaid
pie showData
  title Requirements by priority (FR + NFR, baseline)
  "Must" : 39
  "Should" : 13
  "Could" : 3
  "Won't (this release)" : 1
```

## Must have (release fails without these)

- Accounts and server-enforced roles: FR-01, FR-02
- Public view without sign-in, bilingual UI: FR-03, FR-04
- Flood reports with offline queue and rate limit: FR-05, FR-07, FR-09
- Automatic verification score and decisions: FR-10, FR-11, FR-12, FR-14, FR-16
- Alerts with two-person rule, real-time + push delivery, cell targeting, subscribe, end alert: FR-17 to FR-22
- Map and nearest relief centre: FR-23, FR-24
- Open CAP 1.2 feed: FR-27
- NFR-01 to NFR-04, NFR-06 to NFR-09, NFR-12 to NFR-19, NFR-21, NFR-23

## Should have (important, workaround exists)

- Photo compression, report history: FR-06, FR-08
- EXIF evidence, periodic re-scoring: FR-13, FR-15
- Safe routing around floods, dashboard: FR-25, FR-26
- Signed feeds: FR-28
- NFR-05, NFR-10, NFR-11, NFR-20, NFR-22, NFR-24

## Could have (next releases if time allows)

- FR-29 Cloud Storage for photos in production
- FR-30 Live JPS station ingestion
- FR-31 Relief-centre occupancy updates by operators

## Won't have (this release)

- FR-32 SMS / cell-broadcast delivery (needs telco agreements)
- Native Android/iOS apps (the PWA covers install and push)
- Flood forecasting models (out of scope; the system consumes station data instead)

## By release

| Release | Scope |
|---|---|
| v0.1.0 MVP | FR-01–FR-09, FR-16, FR-17, FR-19, FR-21–FR-24, FR-26, FR-27 |
| v0.2.0 Research contributions | FR-10–FR-15, FR-20, FR-25; NFR-06, NFR-08–NFR-12 measured |
| v0.3.0 Security hardening | FR-09 (rate limit), FR-18, FR-28; NFR-13–NFR-17 |
| v0.4.0 Engineering baseline | this SRS, diagrams, governance, CI |
| v0.5.0 Live deployment | NFR-01/02 measured on live cloud and real devices |
| v1.0.0 Submission | paper-matching, frozen evidence |
