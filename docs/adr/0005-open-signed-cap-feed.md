# 0005. Open, signed CAP 1.2 feed

- **Status:** Accepted
- **Date:** 2026-11-27
- **Requirements:** FR-27, FR-28, NFR-23

## Context

National systems (NADMA's MyDIMS, aggregators such as Google Public Alerts) already exist. A community system is most useful if they can ingest its verified alerts without a custom integration, and if they can tell a genuine feed from a forged copy.

## Decision

Publish active verified alerts as an Atom feed of CAP 1.2 documents (`/cap.xml`, `/cap/{id}.xml`) and as JSON (`/alerts.json`), cached 30 s at the edge. Sign every response with Ed25519 and publish the public key at `/.well-known/feed-signing-key.json`. Mark alerts `status=Test` until the system is operational.

## Consequences

- Any CAP consumer can integrate with no code; feed traffic costs no Firestore reads.
- Consumers that want authenticity must verify the signature header.
- Key rotation needs a new `kid` and a short overlap period.
