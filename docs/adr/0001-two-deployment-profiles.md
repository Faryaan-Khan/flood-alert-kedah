# 0001. One shared core, two deployment profiles

- **Status:** Accepted
- **Date:** 2026-11-27
- **Requirements:** NFR-07, NFR-19, NFR-22

## Context

The design described in the research paper is a pay-as-you-go Google Cloud architecture with Cloud Functions triggered by Firestore. Cloud Functions need the Firebase Blaze plan, which requires a billing account. The public demo must cost nothing (constraint C-1).

## Decision

Keep all decision logic in plain modules (`shared/` for pure logic, `server/` for Firestore/FCM REST I/O) and run them from two thin hosts:

- **Production:** Cloud Functions 2nd gen in `asia-southeast1` (`assessOnReport`, `dispatchOnAlert`, `dispatchOnApproval`, `sweep`, `api`).
- **Free demo:** a Cloudflare Worker exposing the same operations as HTTPS routes plus a cron trigger; the web app calls it when `VITE_DISPATCH_MODE` is not `trigger`.

## Consequences

- The demo is free and public, and the paper's design stays the reference architecture.
- Simulations and unit tests exercise exactly the code both profiles run.
- In the free profile the client must call the Worker (no database triggers), so the Worker re-reads every document instead of trusting request bodies.
- Two hosts to keep in step; CI runs the shared tests once for both.
