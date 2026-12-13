# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Until 1.0.0, minor versions may change behaviour and results.

## [Unreleased]

### Planned
- Live-cloud load test within free quotas and real-device push latency (v0.6.0).
- Traffic-aware arrival times (TomTom or Google Routes).

## [0.5.3] - 2026-12-13

### Changed
- Pop-up dialogs (ferry, full centre, app not installed) use a near-solid backdrop so the map sheet no longer shows through their text.

## [0.5.2] - 2026-12-13

### Added
- Waze and Grab buttons open the installed app; if it isn't installed, a pop-up offers the App Store or Play Store (and Waze on the web).

### Changed
- Tab glide a little quicker (0.72 s).

## [0.5.1] - 2026-12-13

Polish and safety follow-ups to the "Tide" redesign.

### Added
- Routes that use a car ferry (e.g. to Langkawi) draw the sea crossing dashed, say "Take the ferry", and warn that ferries stop in storms. Start asks for a deliberate confirm on ferry routes and full centres, offering the nearest open centre on your side first.
- A short note under the map-app buttons that Grab picks the pickup spot from your GPS.

### Changed
- The bottom sheet follows your finger anywhere on it, like Apple Maps, and settles by distance and flick speed; when open, the list scrolls first.
- Slower, smoother glass glide between tabs.

### Fixed
- Long centre names wrap inside the ferry and full-centre confirm buttons instead of spilling out.

## [0.5.0] - 2026-12-13

Full redesign of the web app ("Tide"). Data flows, security rules and the `shared/` logic are unchanged.

### Added
- Vector map (MapLibre GL JS with OpenFreeMap tiles, no API key): street and place icons, 3D buildings, and a night map that switches on after sunset in Kedah or when the phone is in dark mode.
- Turn-by-turn directions to a relief centre: route options with travel times on the map, arrival time, next-turn banner, step list, spoken directions (English and Bahasa Melayu), and a live check that warns and reroutes when a new flood report lands on the route.
- Day/night button in the top bar: the sun morphs into a crescent moon. Auto is light by day and dark after sunset in Kedah; the button or the Light/Dark setting (Profile page, map layers panel) overrides it for the rest of the visit.
- Alerts page listing active alerts, most urgent first, with *Show on map*.
- Relief centres drawn like map places, with a dropped pin for the selected centre.
- Compass beam on the "you" dot showing which way the phone points (asks for motion access on iPhone).
- Waze-style navigation: after Start the camera tilts behind you and turns with your heading; driving only, fastest route that avoids flooded roads, with automatic detours and rerouting when a flood appears ahead or you leave the route.
- Arrival time adapts to your real driving speed during navigation (the routing service has no live traffic data).
- Open the route in Google Maps, Waze, Grab, or Apple Maps (iPhone and iPad).
- Map key shows alert zones by severity (Evacuate, Warning, Advisory) and reports by depth.
- The bottom sheet can be pulled down to a small grabber strip to clear the map; pull up, tap it, or pick a centre to bring it back.
- Liquid-glass tab bar: the selected tab sits on a glass lens that glides between tabs like a water drop.
- Relief centres show live spaces left (capacity minus occupancy). Full centres turn grey on the map and in lists, are never picked as nearest, and show a "This centre is full" notice if chosen.
- Navigation trims the line behind you as you go; a shortcut that rejoins the route skips ahead, going back brings the line back, and leaving the route for a few seconds reroutes from where you are.
- Spoken turns like Waze: an early prompt about a minute ahead with a rounded distance and a "now" prompt about 10 seconds before the turn, timed by your speed.
- Steadier position during navigation: poor GPS fixes are ignored and the dot sits on the route when you are clearly on it.
- A gentle "X is N km closer" hint with Switch when a clearly nearer open centre exists (at least 1 km and 20% closer).

### Changed
- New design system: Inter typeface (self-hosted), glass surfaces, floating tab bar, bottom sheet on phones and side panel on desktop, spring motion that respects *reduce motion*.
- The Sign in / Account tab is now always called Profile; signed-out visitors see the sign-in form there, and the map and alerts stay open to everyone.
- Map, Report, My reports, Profile, Admin and Dashboard pages restyled; the report form's submit and rate-limit logic is untouched.
- Content-Security-Policy allows `tiles.openfreemap.org` instead of the OpenStreetMap raster tile hosts, and `blob:` workers, which the map's tile decoder needs.
- Service-worker shell cache renamed so returning visitors get the new app.
- Safe route goes to the centre you picked, not the nearest one.
- Tapping empty map lets go of a selected relief centre, which returns to a normal map place.
- Quieter squared End button in navigation; Open-in buttons use each app's own colour.
- Routing docs list live traffic (e.g. TomTom) as a known limitation and future work.

### Removed
- Leaflet and react-leaflet.

## [0.4.0] - 2026-12-12

Engineering baseline: requirements, design records and project governance. No change to app behaviour or results.

### Added
- Software Requirements Specification in `docs/requirements/`: stakeholders and personas, functional requirements FR-01–FR-32, measurable non-functional requirements NFR-01–NFR-24, MoSCoW prioritisation, use cases UC-01–UC-10, user stories with acceptance tests, and a traceability matrix to code, tests and results.
- Mermaid diagrams in `docs/diagrams/`: C4 context and containers, deployment profiles, end-to-end sequence, verification decision flow, report and alert state machines, data model, fan-out strategies, CI/CD pipeline.
- Architecture decision records ADR-0001–0005 in `docs/adr/`.
- README: live demo and CAP feed links, research-paper section with a results reproduction table, roadmap, releases and team; `CITATION.cff`; documentation index.
- Community files: CONTRIBUTING, CODE_OF_CONDUCT (Contributor Covenant 2.1), SECURITY (private vulnerability reporting), SUPPORT, CODEOWNERS.
- Issue forms (bug, feature, requirement, documentation), pull request template, release-note categories, Dependabot.
- CodeQL scanning and a release workflow that attaches the web build and results bundle to each release.

### Changed
- CI split into separate lint, unit, rules and build jobs.

## [0.3.0] - 2026-11-27

Security hardening against fake reports, abuse and account hijacking.

### Added
- Account-trust weighting of corroboration and an independent-evidence gate before auto-verification.
- Rate limits: one report per 20 s per account in Firestore rules; per-IP and per-account API limits with `Retry-After`; 32 KB body limit.
- Two-person rule for evacuation orders, enforced in rules and the dispatcher (`dispatchOnApproval`).
- Firebase App Check and admin MFA switches.
- Ed25519-signed CAP/JSON feeds with the public key at `/.well-known/feed-signing-key.json`.
- Strict security headers (CSP, HSTS, `X-Frame-Options`, `nosniff`, `Permissions-Policy`).
- Sybil attack study (`sim/run-sybil.mjs`): 1 of 150 injected attacks succeeded with the defences, 112 without.
- Threat model T1–T12 in `docs/security.md`.

### Changed
- Verification recalibrated with the defences on: wH 0.2, wC 0.6, wE 0.1, wR 0.1, τ_high 0.65, τ_low 0.30.
- Load test and alert-latency results rerun with all rules enabled.

### Fixed
- A public query could return hidden (unapproved) evacuation orders; rules now require `approved == true` for non-admins, with a regression test.

## [0.2.0] - 2026-11-27

Research contributions: automatic verification, street-level targeting and a fan-out cost study.

### Added
- Confidence score S from river-station evidence (replayable JPS data adapter), corroboration, photo EXIF and reporter reputation, with auto-verify, hold and auto-dismiss decisions and a 10-minute re-scoring sweep.
- Geohash indexing (precision 6 for alerts and push topics, 7 for map and routing) and radius-based alerts of up to 60 cells.
- Safe routing to the nearest open relief centre that avoids flooded cells (OSRM).
- Fan-out strategies (district topic, cell topics, per device) with a cost model and simulation study.
- Production profile on Cloud Functions 2nd gen (`assessOnReport`, `dispatchOnAlert`, `sweep`, `api`) sharing the core with the free Worker profile.
- CAP alerts with street-level polygons.

## [0.1.0] - 2026-11-27

First working version on free cloud plans.

### Added
- Resident and admin roles on Firebase Auth with Firestore security rules and 27 rules tests.
- Flood reports with GPS, water level, compressed photo and note; offline queue.
- Admin review queue sorted by crowd-corroboration score.
- District alerts delivered by real-time listener and FCM web push through a Cloudflare Worker dispatcher.
- Map of verified reports, alerts and relief centres; nearest relief centre with Google Maps and Waze links.
- Dashboard by district and status; English and Bahasa Melayu; installable PWA.
- Open CAP 1.2 Atom feed and JSON feed.
- k6 flood-surge load test, alert-latency measurement and charts.

[Unreleased]: https://github.com/Faryaan-Khan/flood-alert-kedah/compare/v0.5.3...HEAD
[0.5.3]: https://github.com/Faryaan-Khan/flood-alert-kedah/compare/v0.5.2...v0.5.3
[0.5.2]: https://github.com/Faryaan-Khan/flood-alert-kedah/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/Faryaan-Khan/flood-alert-kedah/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/Faryaan-Khan/flood-alert-kedah/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/Faryaan-Khan/flood-alert-kedah/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/Faryaan-Khan/flood-alert-kedah/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Faryaan-Khan/flood-alert-kedah/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Faryaan-Khan/flood-alert-kedah/releases/tag/v0.1.0
