# Traceability matrix

Links each requirement to its use case, the code that implements it, the tests that check it and the result that measures it. Paths are relative to the repository root.

## Functional requirements

| Req | Use case / story | Implementation | Tests | Evidence |
|---|---|---|---|---|
| FR-01, FR-02 | — | `web/src/auth.jsx`, `firebase/firestore.rules` | `tests/rules` › *users* | — |
| FR-03, FR-23 | UC-01, US-02 | `web/src/pages/MapPage.jsx` | — | screenshot `docs/images/map-alert.jpg` |
| FR-04 | US-03 | `web/src/i18n.jsx` | — | — |
| FR-05, FR-06 | UC-03, US-04 | `web/src/pages/ReportPage.jsx`, `web/src/lib/image.js` | `tests/rules` › *reports*, *report photos* | screenshot `docs/images/report-form.jpg` |
| FR-07 | UC-03, US-05 | `web/src/firebase.js` (persistent cache), `web/public/sw.js` | — | — |
| FR-08 | US-06 | `web/src/pages/MyReportsPage.jsx` | `tests/rules` › *reports* | — |
| FR-09 | UC-03 | `firebase/firestore.rules` | `tests/rules` › *report rate limit* | — |
| FR-10 – FR-14 | UC-05, US-07, US-08 | `shared/verification.js`, `shared/hydro.js`, `shared/exif.js`, `server/assess.js` | `tests/unit/contributions.test.js` › *verification score*, *hydrological evidence*, *EXIF* | `results/verification/`, chart `verification-workload` |
| FR-15 | UC-05 | `functions/index.js` (`sweep`), `worker/src/index.js` (cron) | — | — |
| FR-16 | UC-06, US-09 | `web/src/pages/AdminPage.jsx`, `shared/corroboration.js` | `tests/rules` › *reports*; `tests/unit/logic.test.js` › *crowd corroboration* | screenshot `docs/images/admin-queue.jpg` |
| FR-17, FR-22 | UC-07, US-10 | `web/src/pages/AdminPage.jsx`, `shared/geohash.js` | `tests/rules` › *alerts*, *street-level alerts* | — |
| FR-18 | UC-08, US-11 | `firebase/firestore.rules`, `server/dispatch.js` | `tests/rules` › *two-person rule for evacuation orders* | — |
| FR-19 | UC-07 | `web/src/data.js` (listeners), `web/src/push.js`, `server/dispatch.js` | `tests/rules` › *alert receipts* | `results/raw/alert-latency-emulator.csv` |
| FR-20 | UC-07, US-01 | `shared/fanout.js`, `server/dispatch.js` | `tests/unit/contributions.test.js` › *fan-out* | `results/fanout/`, charts `fanout-*` |
| FR-21 | UC-04 | `web/src/push.js`, `worker/src/index.js` (`/subscribe`) | `tests/unit/logic.test.js` › *push topics* | — |
| FR-24, FR-25 | UC-02, US-12 | `web/src/pages/MapPage.jsx`, `shared/routing.js`, `shared/geo.js` | `tests/unit` › *safe routing*, *geo* | — |
| FR-26 | UC-10, US-14 | `web/src/pages/DashboardPage.jsx` | — | screenshot `docs/images/dashboard.jpg` |
| FR-27 | UC-09, US-13 | `shared/cap.js`, `worker/src/index.js`, `functions/index.js` (`api`) | `tests/unit` › *CAP output*, *CAP with street-level cells* | live feed `/cap.xml` |
| FR-28 | UC-09, US-13 | `server/security.js`, `scripts/gen-signing-key.mjs` | `tests/unit/security.test.js` › *feed signatures* | — |

## Non-functional requirements

| Req | Implementation / setting | Test or study | Evidence |
|---|---|---|---|
| NFR-01, NFR-02 | real-time listeners, `server/dispatch.js` | `scripts/alert-latency.mjs` | `results/raw/alert-latency-emulator-summary.json` |
| NFR-03 – NFR-05 | Firestore, indexes, cached feeds | `k6/flood-surge.js` | `results/load-test-emulator.csv`, chart `load-test-emulator` |
| NFR-06, NFR-11, NFR-12, NFR-19 | `shared/fanout.js`, `shared/pricing.js` | `sim/run-fanout.mjs` | `results/fanout/summary.json` |
| NFR-08 – NFR-10 | `shared/verification.js` | `sim/run-verification.mjs` | `results/verification/summary.json`, chart `verification-tau-sweep` |
| NFR-13 | `firebase/firestore.rules` | `tests/rules/firestore.rules.test.js` (CI) | CI badge |
| NFR-14 | trust weighting + evidence gate | `sim/run-sybil.mjs` | `results/security/sybil-attack.json`, chart `sybil-attack` |
| NFR-15 | `server/security.js` | `tests/unit/security.test.js` | — |
| NFR-16 | `firebase.json` headers | manual check (securityheaders.com) | — |
| NFR-18 | `web/public/sw.js`, CAP feed, FCM | — | `docs/security.md` › Availability |
| NFR-21 | device registry stores cell only; rules | `tests/rules` › *report photos*, *street-level alerts, devices and stations* | `docs/security.md` |
| NFR-23 | `shared/cap.js` | `tests/unit` › *CAP output* | — |

## Paper mapping

Results cited in the research paper map to these requirements: verification (NFR-08 – NFR-10), Sybil study (NFR-14), targeting and fan-out (NFR-06, NFR-11, NFR-12, NFR-19), load test and latency (NFR-01 – NFR-05). See [Reproducing the paper](../../README.md#research-paper) for the commands.
