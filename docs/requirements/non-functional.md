# Non-functional requirements

Each NFR has a measurable target and, where it has been measured, the result. Measurements come from [`results/README.md`](../../results/README.md) (Firebase emulators on one laptop unless stated; synthetic data for the verification and fan-out studies).

## Performance and scalability

| ID | Requirement | Priority | Target | Measured | Status |
|---|---|---|---|---|---|
| NFR-01 | Alert latency to open apps | M | median < 1 s after publish | median 14.3 ms, p95 23.7 ms (50 trials, emulator) | ✅ |
| NFR-02 | Push dispatch time | M | median < 2 s from publish to FCM send | median 31.1 ms, p95 52.2 ms (FCM mocked) | ✅ (live run pending) |
| NFR-03 | Read latency under surge | M | p95 < 500 ms for map/alert reads up to 400 concurrent users | p95 ≤ 27 ms at every level, 10–400 VUs | ✅ |
| NFR-04 | Error rate under surge | M | < 1% | 0% at every level | ✅ |
| NFR-05 | Throughput | S | ≥ 100 req/s on the test setup | 116.4 req/s at 200 VUs (emulator write saturation above) | ✅ |
| NFR-06 | Dispatch cost independent of audience size | M | topic fan-out time and calls constant in the number of devices | district/cell ≈ 110–125 ms for 5,000 devices; per-device 6.3 s | ✅ |
| NFR-07 | Horizontal scaling | M | no server to size; scale from one district to all of Malaysia by adding data | serverless (Firestore, FCM, Functions/Workers); districts are documents | ✅ (by design) |

## Accuracy and targeting

| ID | Requirement | Priority | Target | Measured | Status |
|---|---|---|---|---|---|
| NFR-08 | Auto-verification precision | M | ≥ 0.99 | 1.000 normal / 0.998 hard mix | ✅ |
| NFR-09 | True reports wrongly dismissed | M | ≤ 1% | 0.03% | ✅ |
| NFR-10 | Admin workload reduction | S | ≥ 50% of reports decided automatically | 92.0% / 88.7% | ✅ |
| NFR-11 | Alert precision | S | > 25% of notified devices are in the flooded area | 48.5% (cells) vs 2.4% (district), 1.2% (25 km) | ✅ |
| NFR-12 | Alert coverage | M | ≥ 99% of devices in the flooded area notified | 100% | ✅ |

## Security

| ID | Requirement | Priority | Target | Measured / evidence | Status |
|---|---|---|---|---|---|
| NFR-13 | Role-based access enforced server-side | M | every rule path covered by automated tests | 39 rules tests in CI | ✅ |
| NFR-14 | Resistance to coordinated fake reports (Sybil) | M | ≤ 1% of injected attacks publish a fake report | 1 / 150 attacks (vs 112 / 150 undefended) | ✅ |
| NFR-15 | Abuse limits on API | M | per-IP and per-account rate limits, 32 KB body limit, App Check switch | unit tests *API hardening*, *rate limiter* | ✅ |
| NFR-16 | Transport and browser hardening | M | HTTPS + HSTS, CSP, `frame-ancestors 'none'`, nosniff | `firebase.json` headers | ✅ |
| NFR-17 | Secrets never in the repository | M | 0 keys in git; secrets in Worker/Functions config | `.gitignore`, review checklist | ✅ |

## Availability, cost, usability, privacy

| ID | Requirement | Priority | Target | Evidence | Status |
|---|---|---|---|---|---|
| NFR-18 | Availability during floods | M | three independent delivery paths; app usable offline | FCM push, real-time listener, CAP feed; service worker + offline queue | ✅ |
| NFR-19 | Cost | M | demo at RM 0 / month; production ≤ US$0.01 per 1,000 alerts for fan-out | free plans; $0.0035 per 1,000 alerts (cell topics, list prices) | ✅ |
| NFR-20 | Usability and accessibility | S | report in ≤ 5 taps; bilingual; WCAG 2.1 AA contrast; installable PWA | 4 taps + optional photo; EN/BM; PWA manifest | 🟡 (formal accessibility audit planned) |
| NFR-21 | Privacy (PDPA 2010) | M | exact positions not stored for push; photos visible only to reporter and admins; location for nearest centre stays on the phone | device registry stores geohash-6 cell only; rules tests *report photos* | ✅ |
| NFR-22 | Maintainability | S | decision logic in pure modules shared by both profiles; CI on every PR | `shared/`, `server/`; GitHub Actions | ✅ |
| NFR-23 | Interoperability | M | alerts valid CAP 1.2 | CAP unit tests | ✅ |
| NFR-24 | Data residency | S | data in Malaysia's nearest region | Firestore `asia-southeast1` | ✅ |

## Threats to validity

Emulator figures exclude internet round trips and real FCM delivery; verification and fan-out results use synthetic scenarios. A live-cloud run and real-device FCM measurements are tracked for release v0.5.0.
