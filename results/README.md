# Evaluation results

All numbers here come from the scripts in this repository and can be regenerated. Files:

| File | Contents |
|---|---|
| `load-test-emulator.csv` | Throughput, latency percentiles and error rate per concurrency level |
| `endpoints-emulator.csv` | p50/p95 per request type, overall and per level |
| `raw/k6-emulator-summary.json` | Full k6 summary (all metrics, test configuration) |
| `raw/alert-latency-emulator.csv` | One row per alert-latency trial |
| `raw/alert-latency-emulator-summary.json` | Mean, SD, min, p50, p95, max per latency stage |
| `charts/*.png`, `charts/*.pdf` | Figures sized for one IEEE column (3.5 in), 300 dpi |

## Setup (run of 27 Nov 2026)

| Item | Value |
|---|---|
| Target | **Firebase Local Emulator Suite** (Auth + Firestore, firebase-tools 15.37.0, Firestore emulator 1.22.0) and the dispatcher on Node 26, all on one machine |
| Machine | Intel Core Ultra 5 125H (18 logical CPUs), 15.5 GB RAM, Windows 11 |
| Network | localhost (no internet round trip) |
| Plan | Spark (free); no paid services used |
| Load tool | k6 2.4.0, generated on the same machine |
| Security rules | enabled for every request (the same rules as production) |
| Data | 12 districts, 24 sample relief centres, 7 demo reports at the start; reports created by the test accumulate |

### Flood-surge load test (`k6/flood-surge.js`)

- **Stages:** ramp for 5 s to each level, then hold for 45 s at 10, 25, 50, 100, 200 and 400 concurrent virtual users (VUs). Only requests made while holding a level count toward it.
- **Users:** 60 resident accounts created in the Auth emulator; each request carries a real Firebase ID token, so security rules are evaluated.
- **Request mix per iteration:** 10% submit a flood report (Firestore commit with server timestamp), 40% read active alerts, 35% read the last 24 h of verified reports (map layer), 15% read the public alert feed from the dispatcher.
- **Think time:** 0.5–1.5 s random between requests, like a person using the app.
- **Throughput** = requests completed during the 45 s hold ÷ 45 s.

### Alert latency (`scripts/alert-latency.mjs`)

50 recorded trials after 3 warm-up trials. In each trial an admin client publishes an alert exactly as the app does (Firestore write, then `POST /notify`), while a separate resident client listens for active alerts. Both clients run in one process, so one clock times every stage. FCM sending is simulated on the emulator (dry run), so `notify_ms` covers authentication, the admin check, reading the alert and recording delivery, but not Google's FCM call.

## Results

### Load test

| VUs | Requests | Throughput (req/s) | p50 (ms) | p95 (ms) | p99 (ms) | Errors |
|---:|---:|---:|---:|---:|---:|---:|
| 10 | 440 | 9.8 | 8.2 | 25.4 | 27.8 | 0% |
| 25 | 1,116 | 24.8 | 7.6 | 25.7 | 28.9 | 0% |
| 50 | 2,227 | 49.5 | 6.8 | 24.3 | 29.1 | 0% |
| 100 | 4,461 | 99.1 | 5.2 | 20.1 | 28.4 | 0% |
| 200 | 8,883 | 197.4 | 4.6 | 22.8 | 36.3 | 0% |
| 400 | 9,995 | 222.1 | 16.1 | 5,833 | 16,385 | 0% |

p95 by request type (ms):

| Request | 10 | 25 | 50 | 100 | 200 | 400 VUs |
|---|---:|---:|---:|---:|---:|---:|
| Read active alerts | 8.4 | 8.4 | 7.6 | 6.2 | 5.3 | 222 |
| Read verified reports (map) | 26.2 | 26.3 | 26.1 | 21.4 | 24.2 | 730 |
| Public alert feed (dispatcher, cached) | 3.3 | 2.9 | 2.8 | 2.3 | 2.1 | 19.2 |
| Submit flood report | 28.7 | 29.5 | 29.1 | 30.3 | 39.2 | 16,596 |

![Load test](charts/load-test-emulator.png)
![p95 by request type](charts/endpoints-emulator.png)

**Reading.** Throughput grows linearly with users up to 200 VUs (197 req/s) with p95 under 40 ms and no errors. At 400 VUs throughput stops growing (222 req/s) and report submissions queue up (p95 16.6 s), while reads stay below 1 s. No request failed at any level. The bottleneck at 400 VUs is the single-process Firestore emulator handling writes on the same laptop that generates the load; it is a limit of the test setup, not of Cloud Firestore, which scales writes across servers. A live run is needed to state cloud capacity.

### Alert latency (50 trials)

| Stage (time after the admin presses publish) | Median | p95 | Max |
|---|---:|---:|---:|
| Firestore acknowledges the alert write | 45.4 ms | 88.4 ms | 99.6 ms |
| Resident's app receives the alert (real-time listener) | 46.9 ms | 91.5 ms | 101.5 ms |
| Dispatcher confirms push sent (FCM simulated) | 110.4 ms | 171.2 ms | 208.1 ms |
| Time inside the dispatcher | 62 ms | 88 ms | 103 ms |

![Alert latency](charts/alert-latency-emulator.png)

**Reading.** On the emulator, an open app receives a new alert about 47 ms after an admin publishes it, and the push is dispatched within about 110 ms. Zhang et al. (2025) report 410–450 ms for FCM alert delivery. The two are **not directly comparable**: these numbers exclude internet round trips and Google's FCM delivery to the device. They show that the system's own processing adds well under 0.2 s.

## Threats to validity

- Emulator, not the live cloud: absolute latencies are optimistic for reads (no network) and pessimistic for writes at high concurrency (single process).
- Load generator and system under test share one machine, so at 400 VUs they compete for CPU.
- FCM delivery to a real device is not included in the emulator run.

## Still to do: live run on the free plan

A run against a live Spark project would give cloud numbers. It must stay inside the free daily quota (50k reads, 20k writes), so: levels 10–100 VUs, 45 s each, about 8,000 requests. End-to-end FCM latency on real phones is then measured from the receipts the app logs (`node scripts/receipt-latency.mjs`). Results will be added as `*-live.*` files next to these.

## Reproduce

```bash
firebase emulators:start --project demo-flood-alert --only auth,firestore
npm run seed -- --demo
npm run worker:dev
k6 run -e LEVELS=10,25,50,100,200,400 -e STEP=45s -e USERS=60 -e OUT_PREFIX=results/raw/k6-emulator k6/flood-surge.js
node scripts/alert-latency.mjs --trials 50
python scripts/make-charts.py --target emulator
```
