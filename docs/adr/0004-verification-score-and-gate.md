# 0004. Weighted confidence score with an independent-evidence gate

- **Status:** Accepted
- **Date:** 2026-11-27
- **Requirements:** FR-10 – FR-15, NFR-08 – NFR-10, NFR-14

## Context

Admins cannot check every report during a flood, but publishing fake reports is dangerous. Crowd corroboration alone can be gamed with many fake accounts (Sybil attack), and photo metadata can be forged.

## Decision

Score each report S = 0.2·H + 0.6·C + 0.1·E + 0.1·R (station evidence, trust-weighted corroboration, photo/EXIF evidence, reputation). Auto-verify at S ≥ 0.65 **only if** independent evidence exists (station at alert or above, a neighbour or the reporter with verified history, or a verified report nearby). Hold below 0.30 and dismiss after 3 h. Everything else goes to admins. Weights and thresholds were chosen by grid search (1,215 settings) for precision ≥ 0.995 in every calibration scenario and ≤ 1% true reports dismissed.

## Consequences

- 89–92% less admin work at precision 0.998–1.000 on synthetic data; 1 of 150 injected attacks succeeded.
- Slightly fewer true reports auto-verified (95.8% → 92.5%) because of the gate.
- Weights must be re-calibrated on real labelled reports before operational use.
