# Automatic report verification

Every flood report gets a confidence score **S** on the server. Confident reports are published at once; uncertain ones go to an admin; weak ones wait for confirmation and are dismissed if none comes. Admins only see the reports that need a person.

Code: [`shared/verification.js`](../shared/verification.js) (score), [`shared/hydro.js`](../shared/hydro.js) (river data), [`shared/exif.js`](../shared/exif.js) (photo metadata), [`server/assess.js`](../server/assess.js) (runs it in the cloud). Evaluation: [`results/README.md`](../results/README.md#automatic-verification).

## The score

```
S = wH·H + wC·C + wE·E + wR·R        each component in [0, 1]
```

| | Component | How it is computed |
|---|---|---|
| **H** | River and rain | Nearest JPS telemetry station within 20 km with a reading at most 45 min old. `H = max(level band, rain1h / 40 mm)`, level bands normal 0.1, alert 0.5, warning 0.8, danger 1.0. Full weight within 5 km, fading to neutral (0.5) at 20 km. No usable station → 0.5. The highest value seen during the report's 3 h window is kept, because rivers rise after the rain. |
| **C** | Nearby reports | Distinct other reporters within 1 km and 3 h (one vote each, rejected reports ignored): `C = (1 − e^(−n/2)) · (0.5 + 0.5·agreement) + 0.2 if a verified report is nearby`, capped at 1. *agreement* = share of neighbours reporting the same or an adjacent water level. |
| **E** | Photo metadata | No photo 0. Photo without EXIF 0.3. Otherwise `0.3 + 0.35·g + 0.35·h`, where *g* is 1 if the EXIF GPS is within 200 m of the report, falling to 0 at 2 km, and *h* is 1 if the photo was taken within 30 min before the report, falling to 0 at 6 h. **E = 0 and the report is flagged** when the photo was taken more than 5 km away or more than 24 h earlier (a recycled photo). |
| **R** | Track record | `(verified + 1) / (verified + rejected + 2)`. New reporters start at 0.5. Auto-dismissals do not count against anyone. |

## Decisions

| Condition | Result |
|---|---|
| S ≥ τ_high | **Auto-verified**: published on the map and available for alerts, `reviewedBy: "auto"` |
| τ_low ≤ S < τ_high, after a 10 min grace period | Sent to the **admin queue** |
| S < τ_low | **Held**; re-scored as evidence arrives; **dismissed** if still below τ_low when its 3 h window closes |
| Contradicting photo metadata (flag) | Never auto-verified; goes to an admin |

Reports are re-scored when a new report arrives within 1 km and every 10 minutes (Cloud Scheduler in production, a Cron Trigger on the free demo), so a report that starts uncertain can be promoted once others confirm it or the river rises.

### Values in use

| wH | wC | wE | wR | τ_high | τ_low |
|---|---|---|---|---|---|
| 0.1 | 0.6 | 0.1 | 0.2 | 0.75 | 0.35 |

They were chosen by a grid search (56 weight sets × 15 threshold pairs) on six calibration scenarios, three with a normal share of false reports and three with a hard one, keeping the setting that saves the most admin work while auto-verify precision stays ≥ 0.995 in every scenario and ≤ 1% of true reports are dismissed. They were then tested on 20 unseen scenarios; see [`results/README.md`](../results/README.md#automatic-verification).

With these weights crowd evidence alone stops just short of τ_high: ten agreeing new reporters with no river data and no photo reach S ≈ 0.746. Something else (a rising river, a matching photo, a reporter with a good record or an already-verified neighbour) has to add to it, which is why coordinated fake clusters were never auto-verified in the tests.

## Where the data comes from

- **River and rain.** JPS publishes readings on Public InfoBanjir about every 15 minutes but offers no official API. The system reads stations through an adapter that writes `stations/{id}` and `stationReadings/{id}` documents. The repository includes a **replay adapter** over SAMPLE data (`data/hydro/`, `scripts/hydro-replay.mjs`). A live adapter needs JPS's permission or an official feed, and only has to write the same documents.
- **Photo metadata.** The phone keeps the original EXIF block (a few KB) before it shrinks the photo, because re-encoding strips it. EXIF can be edited, so it can only add a little confidence or flag a contradiction; it can never verify a report alone.

## Limits

- The evaluation uses synthetic scenarios. Their parameters (how often people report, how many reports are false, how stations behave) are assumptions, and a calibration on real labelled reports would be needed before relying on the thresholds.
- Coordinated fake reports from several new accounts in one place raise C. Because C alone cannot reach τ_high, such clusters end up with an admin (none of 492 coordinated fakes in the tests were auto-verified), but a larger or better-prepared attack could still succeed.
- Admin decisions are assumed correct in the evaluation.
