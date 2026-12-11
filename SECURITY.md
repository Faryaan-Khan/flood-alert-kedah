# Security policy

Banjir Alert Kedah sends flood warnings and evacuation orders, so a security flaw can put people at risk. Please report vulnerabilities privately.

## Reporting a vulnerability

- Use **[Report a vulnerability](https://github.com/Faryaan-Khan/flood-alert-kedah/security/advisories/new)** (GitHub private vulnerability reporting).
- Do **not** open a public issue, pull request or discussion for a security problem.
- Include what you found, the steps to reproduce it, the affected component (web app, Firestore rules, dispatcher Worker, Cloud Functions, CAP feed) and the impact you expect.

We aim to acknowledge reports within **3 days** and to agree a fix and disclosure date within **14 days**. Credit is given in the release notes unless you prefer otherwise.

## Supported versions

| Version | Supported |
|---|---|
| latest release (`main`) | ✅ |
| older tags | ❌ (research snapshots, kept for reproducibility) |

## Testing the live demo

The live demo (https://banjir-alert-kedah-79ee8.web.app) runs on free quotas that other people rely on. Please:

- do **not** run load tests, scanners or denial-of-service tests against it; use the local emulators (`npm run emulators`) and `k6/flood-surge.js` instead;
- do **not** submit false flood reports or try to trigger real push notifications;
- stop and report as soon as you can show impact; do not access other people's data beyond what is needed.

Good-faith research that follows these rules is welcome.

## Design

The threat model (T1–T12), the fake-report defences and the measured attack results are documented in [docs/security.md](docs/security.md).
