# Architecture decision records

Short records of the decisions that shape the system, in the [Michael Nygard format](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions). A decision is never edited after it is accepted; a new ADR supersedes it.

| ADR | Decision | Status |
|---|---|---|
| [0001](0001-two-deployment-profiles.md) | One shared core, two deployment profiles (Blaze production, free demo on Cloudflare Workers) | Accepted |
| [0002](0002-photos-in-firestore.md) | Store compressed photos in Firestore instead of Cloud Storage | Accepted |
| [0003](0003-geohash-targeting.md) | Geohash cells (precision 6 for alerts, 7 for map/routing) for street-level targeting | Accepted |
| [0004](0004-verification-score-and-gate.md) | Weighted confidence score with an independent-evidence gate | Accepted |
| [0005](0005-open-signed-cap-feed.md) | Publish alerts as an open, Ed25519-signed CAP 1.2 feed | Accepted |

New ADRs copy [template.md](template.md).
