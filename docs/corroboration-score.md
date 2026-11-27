# Crowd-corroboration score

Citizen flood reports are only useful once someone trusts them, and reading every report one by one does not scale during a flood. The admin review queue therefore ranks pending reports by a 0–100 score, so the reports most likely to be real are checked first. The score is computed in the admin's browser from data already loaded, so it adds no cloud cost.

Source: [`web/src/lib/corroboration.js`](../web/src/lib/corroboration.js). Tests: [`tests/unit/logic.test.js`](../tests/unit/logic.test.js).

## Inputs

For a pending report *r*:

- **Neighbours**: reports by *other* users within **1 km** and **3 hours** of *r*, excluding rejected ones. Several reports by the same neighbour count once (their latest).
- **n**: the number of distinct neighbours.
- **Agreement**: the share of neighbours whose water level is the same as *r*'s or one step away (ankle–knee, knee–waist).
- **Photo**: whether *r* has a photo.
- **Trust**: the reporter's track record, `(verified + 1) / (verified + rejected + 2)`. A new reporter starts at 0.5 (Laplace smoothing), so nobody is punished for being new.
- **Verified nearby**: whether any neighbour's report is already verified.

## Formula

```
score = 45 · (1 − e^(−n/2))      corroboration, with diminishing returns
      + 15 · agreement
      + 10 · photo
      + 20 · trust
      + 10 · verifiedNearby
```

| n (neighbours) | 0 | 1 | 2 | 3 | 5 | 10 |
|---|---|---|---|---|---|---|
| corroboration points | 0 | 17.7 | 28.4 | 35.0 | 41.3 | 44.7 |

Diminishing returns stop a large group from inflating a report far beyond a few independent confirmations, and they limit what a handful of fake accounts can achieve.

**Priority bands:** high ≥ 60, medium 35–59, low < 35. The queue is sorted by score, then by water depth (deeper first), then by age (older first).

## Examples

| Situation | Score |
|---|---|
| A lone report from a new user, no photo | 10 (low) |
| The same with a photo | 20 (low) |
| Three other residents within 1 km agree, new reporter | 60 (high) |
| The same, and one of those neighbours' reports is already verified | 70 (high) |
| A lone report from someone with 2 verified and 0 rejected reports | 15 (low) |

## Limits

- The score orders the queue; an admin still decides. It is never used to verify a report automatically.
- Coordinated fake accounts in one place can raise a score. Reporter trust, the one-vote-per-person rule and diminishing returns reduce the effect, and a rejection lowers each reporter's trust for later reports.
- Radius and window are fixed (1 km, 3 h). Urban and rural areas might suit different values; they are constants at the top of the file.
