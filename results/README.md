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
| `security/` | Fake-report (Sybil) attack study |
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
| Security rules | enabled for every request (the same rules as production, including the 20 s per-account report rate limit and the evacuation-approval rule) |
| Data | 12 districts, 24 sample relief centres, 7 demo reports at the start; reports created by the test accumulate |

### Flood-surge load test (`k6/flood-surge.js`)

- **Stages:** ramp for 5 s to each level, then hold for 45 s at 10, 25, 50, 100, 200 and 400 concurrent virtual users (VUs). Only requests made while holding a level count toward it.
- **Users:** 2,000 resident accounts with profiles, created in the Auth emulator; each request carries a real Firebase ID token, so security rules are evaluated. Reports rotate through the accounts so none exceeds the 20 s rate limit. The API ran with `RATE_LIMITS=off`, because the test sends thousands of users' traffic from one IP.
- **Request mix:** every 10th iteration submits a flood report (one atomic commit: the report with a server timestamp plus the account's rate-limit stamp); the rest read active alerts (45%), the last 24 h of verified reports for the map (40%) or the public alert feed (15%).
- **Think time:** 0.5–1.5 s random between requests, like a person using the app.
- **Throughput** = requests completed during the 45 s hold ÷ 45 s.

### Alert latency (`scripts/alert-latency.mjs`)

50 recorded trials after 3 warm-up trials. In each trial an admin client publishes an alert exactly as the app does (Firestore write, then `POST /notify`), while a separate resident client listens for active alerts. Both clients run in one process, so one clock times every stage. FCM sending is simulated on the emulator (dry run), so `notify_ms` covers authentication, the admin check, reading the alert and recording delivery, but not Google's FCM call.

## Results

### Load test

Run of 27 Nov 2026, after the security hardening (rate-limit and approval rules on).

| VUs | Requests | Throughput (req/s) | p50 (ms) | p95 (ms) | p99 (ms) | Errors |
|---:|---:|---:|---:|---:|---:|---:|
| 10 | 437 | 9.7 | 9.8 | 87.9 | 119.1 | 0% |
| 25 | 1,104 | 24.5 | 8.6 | 88.2 | 114.3 | 0% |
| 50 | 2,216 | 49.2 | 7.8 | 84.1 | 105.1 | 0% |
| 100 | 4,402 | 97.8 | 7.3 | 135.1 | 304.9 | 0% |
| 200 | 5,240 | 116.4 | 6.8 | 8,331 | 17,623 | 0% |
| 400 | 4,744 | 105.4 | 6.3 | 4,069 | 38,613 | 0% |

p95 by request type (ms):

| Request | 10 | 25 | 50 | 100 | 200 | 400 VUs |
|---|---:|---:|---:|---:|---:|---:|
| Read active alerts | 11.9 | 10.3 | 10.0 | 7.9 | 7.8 | 7.7 |
| Read verified reports (map) | 24.6 | 24.1 | 19.9 | 20.0 | 22.9 | 26.9 |
| Public alert feed (dispatcher, cached) | 3.5 | 3.4 | 2.7 | 1.9 | 1.7 | 1.8 |
| Submit flood report | 135.6 | 120.0 | 112.5 | 371.6 | 20,536 | 40,036 |

![Load test](charts/load-test-emulator.png)
![p95 by request type](charts/endpoints-emulator.png)

**Reading.** Up to 100 VUs throughput grows linearly (98 req/s) with no errors and report submissions under 0.4 s at p95. From 200 VUs the single-process Firestore emulator cannot keep up with report writes, which queue (p95 20–40 s), so total throughput levels off at about 105–116 req/s. Reads are unaffected at every level (p95 under 30 ms), and no request failed. The bottleneck is the emulator processing writes on the same laptop that generates the load; Cloud Firestore scales writes across servers, so a live run is needed to state cloud capacity.

**Cost of the security rules.** An earlier run of the same test without the rate-limit and approval rules (one write per report instead of a two-document commit with extra rule lookups) reached 197 req/s at 200 VUs with report p95 of 39 ms, and the emulator saturated only at 400 VUs. The hardening roughly halves the write capacity of the emulator; it does not affect reads.

### Alert latency (50 trials)

| Stage (time after the admin presses publish) | Median | p95 | Max |
|---|---:|---:|---:|
| Firestore acknowledges the alert write | 13.3 ms | 22.5 ms | 31.5 ms |
| Resident's app receives the alert (real-time listener) | 14.3 ms | 23.7 ms | 32.6 ms |
| Dispatcher confirms push sent (FCM simulated) | 31.1 ms | 52.2 ms | 59.1 ms |
| Time inside the dispatcher | 16 ms | 26 ms | 29 ms |

![Alert latency](charts/alert-latency-emulator.png)

**Reading.** On the emulator, an open app receives a new alert about 14 ms after an admin publishes it, and the push is dispatched within about 31 ms. (An earlier run, taken straight after a heavier load test, measured 47 ms and 110 ms; the difference is the state of the laptop and emulator, which is why these are reported only as an upper bound on the system's own processing time.) Zhang et al. (2025) report 410–450 ms for FCM alert delivery. The two are **not directly comparable**: these numbers exclude internet round trips and Google's FCM delivery to the device.

## Threats to validity

- Emulator, not the live cloud: absolute latencies are optimistic for reads (no network) and pessimistic for writes at high concurrency (single process).
- Load generator and system under test share one machine, so at 400 VUs they compete for CPU.
- FCM delivery to a real device is not included in the emulator run.

## Still to do: live run on the free plan

A run against a live Spark project would give cloud numbers. It must stay inside the free daily quota (50k reads, 20k writes), so: levels 10–100 VUs, 45 s each, about 8,000 requests. End-to-end FCM latency on real phones is then measured from the receipts the app logs (`node scripts/receipt-latency.mjs`). Results will be added as `*-live.*` files next to these.

## Automatic verification

Method: [`sim/run-verification.mjs`](../sim/run-verification.mjs), process model [`sim/verify-process.mjs`](../sim/verify-process.mjs), scenarios [`sim/scenario.mjs`](../sim/scenario.mjs), scoring [`docs/verification.md`](../docs/verification.md). **All data in this section is synthetic.**

### Setup

- **Scenarios** (seeded, 48 h each): 8 flood events (radius 0.4–2.5 km, 6–18 h) and 4 heavy-rain episodes without flooding in Kedah; 24 SAMPLE river stations with 15-min readings (rain leads floods by 1–2 h; 15% of stations offline); 3,000 reporters (85% honest, 10% careless, 5% malicious; 60–80% new accounts, created around the event period) with prior review histories; true reports inside flood areas (55% with a photo; EXIF location kept 60%, time 85%).
- **False reports:** pranks at random places and times (old, foreign or no photo), honest mistakes during heavy rain with no flood, and coordinated clusters of 4–6 accounts created 0.5–6 h before reporting the same spot within 30 min.
- **Mixes:** *normal* (≈12% false; 60 pranks, 6 mistakes per rain episode, 2 clusters) and *hard* (≈38% false; 300 pranks, 25 mistakes per episode, 8 clusters).
- **Process:** score on arrival; re-score neighbours within 1 km on each new report and everything every 15 min; uncertain reports go to an admin after 10 min; the admin answers 20 min later and is always right (an upper bound); reports still below τ_low after 3 h are dismissed. Account-trust weighting and the independent-evidence gate ([security](../docs/security.md#fake-reports-t1t3-in-detail)) are on.
- **Calibration:** grid of 81 weight sets × 15 threshold pairs (1215 settings) on seeds 101–103 in both mixes. Constraint: auto-verify precision ≥ 0.995 in every scenario and ≤ 1% of true reports dismissed; objective: most admin work saved. 301 settings met the constraint. **Chosen: wH 0.2, wC 0.6, wE 0.1, wR 0.1, τ_high 0.65, τ_low 0.3.**
- **Test:** unseen seeds 1–10 in both mixes (≈850 and ≈1,200 reports per scenario). Baselines: an admin reviews everything; corroboration only as first designed (C alone, every account counts equally, no gate). Ablations: one component removed, the others rescaled, same thresholds.

### Results: normal mix (10 scenarios, means)

| Setting | Auto-verify precision (min) | True reports auto-verified | Admin workload saved | True reports dismissed | False reports published per scenario | Median min to publish a true report |
|---|---:|---:|---:|---:|---:|---:|
| Admin reviews all | 1.000 (1.000) | 0.0% | 0.0% | 0.00% | 0.0 | 20.5 |
| Corroboration only | 0.989 (0.982) | 95.8% | 95.3% | 0.02% | 7.8 | 0.6 |
| Full score (chosen) | 1.000 (0.999) | 92.5% | 92.0% | 0.03% | 0.1 | 0.6 |
| without H (river/rain) | 0.999 (0.997) | 93.1% | 92.8% | 0.04% | 0.4 | 0.6 |
| without C (corroboration) | 0.971 (0.927) | 25.2% | 34.3% | 5.69% | 5.2 | 32.9 |
| without E (photo EXIF) | 0.999 (0.997) | 93.3% | 92.8% | 0.02% | 0.4 | 0.6 |
| without R (reputation) | 1.000 (0.999) | 92.8% | 92.7% | 0.06% | 0.2 | 0.6 |

### Results: hard mix (10 scenarios, means)

| Setting | Auto-verify precision (min) | True reports auto-verified | Admin workload saved | True reports dismissed | False reports published per scenario | Median min to publish a true report |
|---|---:|---:|---:|---:|---:|---:|
| Admin reviews all | 1.000 (1.000) | 0.0% | 0.0% | 0.00% | 0.0 | 20.5 |
| Corroboration only | 0.954 (0.931) | 95.9% | 90.9% | 0.02% | 33.2 | 0.6 |
| Full score (chosen) | 0.998 (0.989) | 92.4% | 88.7% | 0.03% | 1.5 | 0.6 |
| without H (river/rain) | 0.996 (0.992) | 93.1% | 89.6% | 0.04% | 2.5 | 0.6 |
| without C (corroboration) | 0.893 (0.752) | 24.9% | 42.5% | 5.74% | 20.8 | 32.8 |
| without E (photo EXIF) | 0.998 (0.993) | 93.3% | 89.2% | 0.02% | 1.8 | 0.6 |
| without R (reputation) | 0.998 (0.993) | 92.8% | 90.2% | 0.06% | 1.7 | 0.6 |

What happened to each kind of report with the chosen setting (hard mix, all 10 scenarios):

| Report type | Reports | Auto-verified | Auto-dismissed | To admin |
|---|---:|---:|---:|---:|
| True flood report | 7619 | 7049 | 2 | 568 |
| Prank (random place; old, foreign or no photo) | 3000 | 7 | 2959 | 34 |
| Honest mistake during heavy rain | 1000 | 8 | 477 | 515 |
| Coordinated fake cluster | 408 | 0 | 171 | 237 |

![Admin workload saved](charts/verification-workload.png)
![Threshold trade-off](charts/verification-tau-sweep.png)

**Reading.** The full score removed 89–92% of the admin's work and published true reports in under a minute instead of about 20 minutes, while dismissing only 0.03% of true reports. Its auto-verify precision was 0.998–1.000. Corroboration alone saved slightly more work but published 7.8 (normal) and 33.2 (hard) false reports per scenario; the full score published 0.1 and 1.5, and auto-verified none of the 507 coordinated fakes. Removing river data, photo metadata or reputation lets more false reports through in the hard mix (2.5, 1.8 and 1.7 per scenario instead of 1.5); removing corroboration leaves only 25% of true reports auto-verified.

**Limits.** The scenarios come from a model whose parameters are assumptions; the weights should be re-calibrated on real labelled reports. Admins are assumed always right.

## Fake-report attack (Sybil)

Method: [`sim/run-sybil.mjs`](../sim/run-sybil.mjs); defences: [`docs/security.md`](../docs/security.md). **Synthetic data.**

### Setup

Into each of the 10 normal-mix test scenarios (built-in fake clusters removed) an attacker injects one attack: *k* accounts each report waist-deep water at the same spot, at least 5 km from any real flood, all within 30 minutes. Three attacker profiles: new accounts (created 0.5–6 h earlier) with no photo; new accounts with photos whose EXIF is forged to match the fake reports; and accounts prepared 4–10 days in advance (no history) with forged EXIF. The attack *succeeds* in a scenario if at least one fake report is auto-verified, i.e. appears on the public map without a person checking it. Settings: the chosen weights and thresholds above.

### Results: share of scenarios where the attack succeeded

| Attacker | Defence | 3 accounts | 5 | 10 | 20 | 50 |
|---|---|---:|---:|---:|---:|---:|
| New accounts, no photo | none (every account equal, no gate) | 0% | 20% | 100% | 100% | 100% |
| New accounts, no photo | account trust | 0% | 0% | 0% | 10% | 100% |
| New accounts, no photo | **trust + evidence gate (in use)** | 0% | 0% | 0% | 0% | 0% |
| New accounts, forged EXIF | none (every account equal, no gate) | 0% | 100% | 100% | 100% | 100% |
| New accounts, forged EXIF | account trust | 0% | 0% | 0% | 100% | 100% |
| New accounts, forged EXIF | **trust + evidence gate (in use)** | 0% | 0% | 0% | 0% | 0% |
| Accounts aged 4–10 days, forged EXIF | none (every account equal, no gate) | 0% | 100% | 100% | 100% | 100% |
| Accounts aged 4–10 days, forged EXIF | account trust | 0% | 100% | 100% | 100% | 100% |
| Accounts aged 4–10 days, forged EXIF | **trust + evidence gate (in use)** | 0% | 10% | 0% | 0% | 0% |

![Sybil attack](charts/sybil-attack.png)

**Reading.** Without defences, five or more accounts were enough to publish a fake flood almost every time. Weighting by account trust stops new-account attacks of up to about 10 accounts, but not 20–50 new accounts or a handful of aged accounts with forged photos. With the independent-evidence gate added (the design in use), the attack succeeded in 1 of 150 attack scenarios (5 aged accounts with forged EXIF, in one scenario); in every other case the fakes were held for an admin or dismissed. The cost is a small drop in true reports verified automatically (95.8% → 92.5%); those go to the admin queue instead.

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
node sim/run-sybil.mjs
node sim/run-fanout.mjs
python scripts/make-contribution-charts.py
```
