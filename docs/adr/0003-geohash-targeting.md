# 0003. Geohash cells for street-level targeting

- **Status:** Accepted
- **Date:** 2026-11-27
- **Requirements:** FR-17, FR-20, FR-21, FR-25, NFR-11, NFR-21

## Context

District-wide alerts reach many people far from the flood (2.4% of notified devices were in the flooded area in our simulation); a 25 km radius is worse. Per-device targeting needs stored positions, which is a privacy cost, and scales poorly.

## Decision

Index alerts and reports by geohash: precision **6** (≈ 1.2 × 0.6 km) for alert targeting and FCM topics `cell_<gh6>`, precision **7** (≈ 153 m) for the map index and flood-avoiding routing, precision **5** for neighbour lookup. An alert stores at most 60 cells covering a centre + radius. Push uses FCM conditions of up to five cell topics. Devices register only their cell.

## Consequences

- 48.5% of notified devices are in the flooded area with 100% coverage, at topic-send cost (~$0.0035 per 1,000 alerts).
- No exact positions are stored for push.
- Cell edges mean some devices just outside the circle are notified; acceptable for safety.
