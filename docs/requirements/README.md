# Software Requirements Specification

**Product:** Banjir Alert Kedah, a cloud-based flood alert and community assistance system
**Version:** 1.0 (matches release v0.4.0) · **Status:** baselined · **Owner:** Faryaan Khan

This folder is the project's Software Requirements Specification (SRS), loosely following ISO/IEC/IEEE 29148. Every requirement has a stable ID, a MoSCoW priority, an acceptance criterion and an implementation status, and is traced to code, tests and measured results.

| Document | Contents |
|---|---|
| [Stakeholders and personas](stakeholders.md) | who the system serves and what each needs |
| [Functional requirements](functional.md) | FR-01 … FR-28, grouped by capability |
| [Non-functional requirements](non-functional.md) | NFR-01 … NFR-20: performance, security, availability, cost, usability, privacy |
| [MoSCoW prioritisation](moscow.md) | Must / Should / Could / Won't, per release |
| [Use cases](use-cases.md) | UC-01 … UC-10 with actors, flows and a use-case diagram |
| [User stories](user-stories.md) | stories with Given/When/Then acceptance tests |
| [Traceability matrix](traceability.md) | requirement → use case → code → test → result |

## 1. Purpose

Residents of Kedah, Malaysia, get flood news late and unverified, through WhatsApp forwards and word of mouth. The system lets residents report floods from their phones, verifies those reports automatically against independent evidence, sends alerts only to the streets affected, routes people to the nearest open relief centre around flooded roads, and shares verified alerts with other warning systems through an open CAP 1.2 feed.

## 2. Scope

**In scope:** web app (PWA) for the public, residents and admins; automatic report verification; geohash-cell alert targeting and push delivery; relief-centre finder and safe routing; open CAP/JSON feeds; dashboards; two deployment profiles (production on Firebase Blaze, free demo on Firebase Spark + Cloudflare Workers).

**Out of scope:** flood forecasting models, physical sensors, SMS/cell-broadcast delivery, native mobile apps, management of relief-centre logistics.

## 3. Definitions

| Term | Meaning |
|---|---|
| Report | a resident's observation: location, water level (ankle/knee/waist), optional photo and note |
| Confidence score *S* | 0–1 score combining river-station evidence *H*, corroboration *C*, photo evidence *E* and reporter reputation *R* ([docs/verification.md](../verification.md)) |
| τ_high / τ_low | thresholds for auto-verify (0.65) and hold/auto-dismiss (0.30) |
| Geohash cell | square-ish map cell; precision 6 ≈ 1.2 × 0.6 km (alerts), 7 ≈ 153 m (map, routing) |
| Fan-out | how one alert becomes push messages: district topic, cell topics or per-device |
| CAP | Common Alerting Protocol 1.2 (OASIS), the XML format used by public warning systems |
| Two-person rule | an evacuation order needs approval from a second admin before it is public or sent |
| SAMPLE data | placeholder relief centres and river stations, clearly labelled, until confirmed from official sources |

## 4. Assumptions and constraints

- **C-1 Cost:** the public demo must run on free plans (Firebase Spark, Cloudflare Workers free). The design must scale on pay-as-you-go plans without code changes.
- **C-2 No hardware:** no sensors or GPUs; existing JPS river and rain stations are the only instrument data, through a replayable data adapter (Public InfoBanjir has no official API).
- **C-3 Region:** data stored in `asia-southeast1` (Singapore), the closest Google Cloud region to Kedah.
- **C-4 Browsers:** recent Chrome, Edge, Firefox and Safari on Android, iOS and desktop.
- **A-1:** most residents have a smartphone with intermittent mobile data during floods.
- **A-2:** admins are trained staff of a district disaster committee or volunteer organisation.

## 5. Change control

Requirements change through the *Requirement proposal* issue form. Accepted changes get a new ID (IDs are never reused), a CHANGELOG line and, for architectural changes, an [ADR](../adr/).
