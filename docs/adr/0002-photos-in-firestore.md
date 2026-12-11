# 0002. Store compressed photos in Firestore

- **Status:** Accepted
- **Date:** 2026-11-27
- **Requirements:** FR-05, FR-06, FR-29

## Context

Since October 2024 new Cloud Storage buckets for Firebase need the Blaze plan. Report photos are evidence for admins only and are rarely viewed.

## Decision

Compress photos on the phone to a JPEG under ~280 KB and store them as a data URL in `reportPhotos/{reportId}`, separate from the report so public map queries never load them. The original EXIF block is kept for evidence scoring.

## Consequences

- Works on the free plan; the same security rules protect photos and reports.
- Each photo is one Firestore document (1 MiB limit), so resolution is limited.
- Cloud Storage remains the production upgrade (FR-29), not yet implemented.
