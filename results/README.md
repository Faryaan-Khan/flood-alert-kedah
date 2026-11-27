# Evaluation results

All numbers here come from the scripts in this repository and can be regenerated. Files:

| File | Contents |
|---|---|
| `load-test-emulator.csv` | Throughput, latency percentiles and error rate per concurrency level |
| `endpoints-emulator.csv` | p50/p95 per request type, overall and per level |
| `raw/k6-emulator-summary.json` | Full k6 summary (all metrics, test configuration) |
| `raw/alert-latency-emulator.csv` | One row per alert-latency trial |
| `raw/alert-latency-emulator-summary.json` | Mean, SD, min, p50, p95, max per latency stage |
| `verification/` | Automatic-verification study: calibration grid, test results, τ sweep, summary |
| `fanout/` | Fan-out study: targeting per event, dispatch latency, cost per alert, summary |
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

## Automatic verification

Method: [`sim/run-verification.mjs`](../sim/run-verification.mjs), process model [`sim/verify-process.mjs`](../sim/verify-process.mjs), scenarios [`sim/scenario.mjs`](../sim/scenario.mjs), scoring [`docs/verification.md`](../docs/verification.md). **All data in this section is synthetic.**

### Setup

- **Scenarios** (seeded, 48 h each): 8 flood events (radius 0.4–2.5 km, 6–18 h) and 4 heavy-rain episodes without flooding in Kedah; 24 SAMPLE river stations with 15-min readings (rain leads floods by 1–2 h; 15% of stations offline); 3,000 reporters (85% honest, 10% careless, 5% malicious; 60–80% new accounts) with prior review histories; true reports inside flood areas (55% with a photo; EXIF location kept 60%, time 85%).
- **False reports:** pranks at random places and times (old, foreign or no photo), honest mistakes during heavy rain with no flood, and coordinated clusters of 4–6 new accounts reporting the same spot within 30 min.
- **Mixes:** *normal* (≈12% false; 60 pranks, 6 mistakes per rain episode, 2 clusters) and *hard* (≈38% false; 300 pranks, 25 mistakes per episode, 8 clusters).
- **Process:** score on arrival; re-score neighbours within 1 km on each new report and everything every 15 min; uncertain reports go to an admin after 10 min; the admin answers 20 min later and is always right (an upper bound); reports still below τ_low after 3 h are dismissed.
- **Calibration:** grid of 56 weight sets × 15 threshold pairs on seeds 101–103 in both mixes. Constraint: auto-verify precision ≥ 0.995 in every scenario and ≤ 1% of true reports dismissed; objective: most admin work saved. 95 of 840 settings met the constraint. **Chosen: wH 0.1, wC 0.6, wE 0.1, wR 0.2, τ_high 0.75, τ_low 0.35.**
- **Test:** unseen seeds 1–10 in both mixes (≈835 and ≈1,181 reports per scenario). Baselines: an admin reviews everything; corroboration only (C with weight 1, same thresholds). Ablations: one component removed, the others rescaled, same thresholds.

### Results: normal mix (10 scenarios, means)

| Setting | Auto-verify precision (min) | True reports auto-verified | Admin workload saved | True reports dismissed | False reports published per scenario | Median min to publish a true report |
|---|---:|---:|---:|---:|---:|---:|
| Admin reviews all | 1.000 (1.000) | 0.0% | 0.0% | 0.0% | 0.0 | 20.5 |
| Corroboration only | 0.990 (0.987) | 95.8% | 95.3% | 0.0% | 6.7 | 0.6 |
| Full score (chosen) | 1.000 (0.999) | 87.3% | 87.0% | 0.0% | 0.1 | 0.7 |
| without H (river/rain) | 1.000 (1.000) | 94.3% | 93.2% | 0.0% | 0.0 | 0.6 |
| without C (corroboration) | 0.969 (0.942) | 9.7% | 19.8% | 5.0% | 2.2 | 34.4 |
| without E (photo EXIF) | 1.000 (0.999) | 95.1% | 94.0% | 0.0% | 0.1 | 0.6 |
| without R (reputation) | 1.000 (0.999) | 95.2% | 94.2% | 0.0% | 0.1 | 0.6 |

### Results: hard mix (10 scenarios, means)

| Setting | Auto-verify precision (min) | True reports auto-verified | Admin workload saved | True reports dismissed | False reports published per scenario | Median min to publish a true report |
|---|---:|---:|---:|---:|---:|---:|
| Admin reviews all | 1.000 (1.000) | 0.0% | 0.0% | 0.0% | 0.0 | 20.5 |
| Corroboration only | 0.954 (0.928) | 95.9% | 90.6% | 0.0% | 31.9 | 0.6 |
| Full score (chosen) | 0.999 (0.992) | 87.0% | 82.6% | 0.0% | 0.8 | 0.7 |
| without H (river/rain) | 0.998 (0.991) | 94.0% | 87.0% | 0.0% | 1.5 | 0.6 |
| without C (corroboration) | 0.877 (0.773) | 9.5% | 30.7% | 5.3% | 8.9 | 34.4 |
| without E (photo EXIF) | 0.992 (0.975) | 95.0% | 87.9% | 0.0% | 5.2 | 0.6 |
| without R (reputation) | 0.996 (0.974) | 95.2% | 88.7% | 0.0% | 2.6 | 0.6 |

What happened to each kind of report with the chosen setting (hard mix, all 10 scenarios):

| Report type | Reports | Auto-verified | Auto-dismissed | To admin |
|---|---:|---:|---:|---:|
| True flood report | 7415 | 6428 | 0 | 987 |
| Prank (random place; old, foreign or no photo) | 3000 | 2 | 2936 | 62 |
| Honest mistake during heavy rain | 1000 | 6 | 373 | 621 |
| Coordinated fake cluster | 399 | 0 | 6 | 393 |

![Admin workload saved](charts/verification-workload.png)
![Threshold trade-off](charts/verification-tau-sweep.png)

**Reading.** The full score removed about 83–87% of the admin's work and published true reports in under a minute instead of about 20 minutes, without dismissing a single true report. Its auto-verify precision stayed at 0.999–1.000. Corroboration alone saved slightly more work but published 6.7 (normal) and 31.9 (hard) false reports per scenario, including coordinated fake clusters; the full score published 0.1 and 0.8, and auto-verified none of the 492 coordinated fakes. Removing river data, photo metadata or reputation lets more false reports through in the hard mix (1.5, 5.2 and 2.6 per scenario instead of 0.8); removing corroboration leaves only 10% of true reports auto-verified. In the threshold sweep, precision reaches 1.0 from τ_high = 0.7, while the share of true reports verified automatically falls sharply above 0.75.

**Limits.** The scenarios come from a model whose parameters are assumptions; the weights should be re-calibrated on real labelled reports. Admins are assumed always right.

## Alert fan-out

Method: [`sim/run-fanout.mjs`](../sim/run-fanout.mjs); strategies: [`docs/targeting-and-fanout.md`](../docs/targeting-and-fanout.md).

### Setup

- **Targeting (synthetic):** 200,000 subscribed devices around Kedah's 12 district centres (Gaussian, σ = 5 km); the 80 flood events of scenario seeds 1–10. *Affected* = devices inside the flood circle. Alerts use the geohash-6 cells covering the circle.
- **Dispatch time (measured):** the real dispatch code against the Firestore emulator holding 100, 1,000 or 5,000 registered devices in a ~2 km-radius area (~25 cells); FCM replaced by an in-process mock that answers after 50, 100 or 200 ms (±20%); 100 sends in parallel; 10 repetitions each.
- **Cost:** list prices (Cloud Run functions Tier 1: $0.40 per million invocations, $0.000024 per vCPU-s, $0.0000025 per GiB-s; Firestore $0.03 per 100k reads; FCM free; checked 27 Nov 2026, Singapore prices may be higher), 1 vCPU and 256 MiB, billed time = measured dispatch time at 100 ms FCM latency, 500 tokens per invocation for per-device sending.

### Results

| Strategy | Devices notified per alert | Of those, in the flood area | Affected devices reached | FCM calls | Function invocations | Registry reads | Dispatch, 1,000 devices (p50) | Dispatch, 5,000 devices (p50) | Cost per 1,000 alerts |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| District topic | 16,667 | 2.4% | 95.1% | 1 | 1 | 0 | 110 ms | 110 ms | $0.0032 |
| 25 km radius | 43,885 | 1.2% | 100.0% | – | – | – | – | – | – |
| **Geohash-6 cell topics** | **770** | **48.5%** | **100.0%** | 4.0 | 1 | 0 | 126 ms | 125 ms | $0.0035 |
| Per-device tokens | 770 | 48.5% | 100.0% | 770 | 3.0 | 770 | 1436 ms | 6302 ms | $0.2715 |

The 25 km radius row models the radius used by NADMA's MyDIMS app, for targeting comparison only. Full latency grid: [`fanout/dispatch-latency.csv`](fanout/dispatch-latency.csv).

![Targeting](charts/fanout-targeting.png)
![Dispatch time](charts/fanout-latency.png)
![Cost](charts/fanout-cost.png)

**Reading.** Cell topics cut the number of people alerted per flood from about 16,700 (district) or 43,900 (25 km) to about 770 while still reaching everyone in the flooded area: about half of those alerted are inside the flood circle, against 1–2% for the wider schemes. They keep the cost and speed of a topic message: one function invocation, about four FCM calls and ~125 ms dispatch however many phones are in the area. Sending to each device individually reaches the same people (the registry stores positions only at cell resolution, for privacy) but costs about 80 times more, and its dispatch time grows with the number of devices (6.3 s for 5,000).

**Limits.** FCM's own delivery to phones is mocked; it must be measured on real devices. District recall is below 100% because some floods cross district boundaries.

## Reproduce

```bash
firebase emulators:start --project demo-flood-alert --only auth,firestore
npm run seed -- --demo
npm run worker:dev
k6 run -e LEVELS=10,25,50,100,200,400 -e STEP=45s -e USERS=60 -e OUT_PREFIX=results/raw/k6-emulator k6/flood-surge.js
node scripts/alert-latency.mjs --trials 50
python scripts/make-charts.py --target emulator

# contributions (fan-out part B needs the Firestore emulator)
node sim/run-verification.mjs
node sim/run-fanout.mjs
python scripts/make-contribution-charts.py
```
