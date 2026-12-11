# Contributing to Banjir Alert Kedah

Thanks for helping. This project is a flood alert system for Kedah, Malaysia, and the research prototype behind a cloud-computing paper, so changes should keep the app working **and** keep the published results reproducible.

## Ways to contribute

- **Report a bug** or **suggest a feature** with the [issue forms](https://github.com/Faryaan-Khan/flood-alert-kedah/issues/new/choose).
- **Propose a requirement** (new FR/NFR) with the *Requirement* form. Accepted requirements are added to [`docs/requirements/`](docs/requirements/) with an ID.
- **Fix documentation**, add tests or pick an issue labelled `good first issue`.
- **Security problems:** do not open a public issue. See [SECURITY.md](SECURITY.md).

## Development setup

Follow [Quick start](README.md#quick-start-local-no-accounts-needed) in the README. Everything runs locally on the Firebase emulators; no cloud account is needed.

```bash
npm install && npm --prefix web install
npm test             # security-rules + unit tests on the Firestore emulator
npm run web:build    # production build of the web app
```

## Workflow

1. Open or pick an issue and say you are working on it.
2. Branch from `main`:

   | Prefix | For |
   |---|---|
   | `feat/` | new behaviour |
   | `fix/` | bug fixes |
   | `docs/` | documentation only |
   | `test/` | tests only |
   | `ci/` | workflows and tooling |
   | `chore/` | maintenance, dependencies, repo settings |

3. Make small commits with [Conventional Commit](https://www.conventionalcommits.org/) messages, for example `feat(verification): add station freshness check` or `docs(requirements): add NFR for alert latency`.
4. Open a pull request using the template. Link the issue (`Closes #12`) and the requirement IDs it touches (`FR-07`).
5. CI must pass. At least one maintainer reviews before a squash merge.

## Standards

- **Rules first.** Any new collection or field needs a Firestore security rule and a rules test in `tests/rules/`.
- **Pure logic in `shared/`.** Decision code (scores, geohash, fan-out, CAP) stays free of cloud I/O so both deployment profiles and the simulations use the same code, with unit tests in `tests/unit/`.
- **Results are evidence.** If a change alters verification, targeting or fan-out behaviour, rerun the relevant study (`npm run sim:verification`, `npm run sim:fanout`) and update `results/`. Do not edit numbers by hand.
- **No secrets.** Never commit service-account keys, `.env` files or Worker secrets.
- **Sample data stays labelled** "SAMPLE" until confirmed from an official source.
- **Bilingual UI.** New user-facing text needs English and Bahasa Melayu strings in `web/src/i18n.jsx`.

## Versioning and releases

The project follows [Semantic Versioning](https://semver.org/). Every user-visible change gets a line under *Unreleased* in [CHANGELOG.md](CHANGELOG.md). Maintainers tag releases (`vMAJOR.MINOR.PATCH`) and GitHub Releases are generated from merged pull requests by label.

## Code of conduct

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
