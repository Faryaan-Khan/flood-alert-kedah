# User stories

Format: *As a ⟨role⟩, I want ⟨goal⟩ so that ⟨benefit⟩*, with acceptance tests in Given/When/Then. Story points use a Fibonacci scale.

## Epic E1: Know what is happening

**US-01** As a resident, I want alerts only for the streets around me so that I take them seriously. *(FR-20, NFR-11 · 8 pts)*
- **Given** I enabled push alerts in cell `w1p6gf`
- **When** an admin publishes an alert whose cells include `w1p6gf`
- **Then** my phone receives a push notification, even with the app closed
- **And** a resident subscribed only in a cell outside the alert does not

**US-02** As a visitor, I want to see verified floods on a map without signing up so that I can plan a trip. *(FR-03, FR-23 · 3 pts)*
- **Given** I am not signed in **When** I open the map **Then** I see verified reports from the last 24 h, active alerts and relief centres

**US-03** As a Malay-speaking resident, I want the app in Bahasa Melayu so that I understand every instruction. *(FR-04 · 3 pts)*
- **Given** any screen **When** I tap *BM* **Then** all text switches to Bahasa Melayu and the choice is remembered

## Epic E2: Report a flood

**US-04** As a resident, I want to report a flood in a few taps so that I can do it while dealing with rising water. *(FR-05, NFR-20 · 5 pts)*
- **Given** I am signed in with location allowed
- **When** I tap *Use my location*, choose *Knee* and *Send report*
- **Then** the report is saved as pending with my location and district

**US-05** As a resident with no signal, I want my report kept and sent later so that it isn't lost. *(FR-07 · 5 pts)*
- **Given** my phone is offline **When** I send a report **Then** the app says it is queued
- **And When** my phone reconnects **Then** the report reaches the server without my action

**US-06** As a resident, I want to see whether my reports were verified so that I know they helped. *(FR-08 · 2 pts)*

## Epic E3: Trustworthy verification

**US-07** As an admin, I want confident reports verified automatically so that I only check the uncertain ones. *(FR-10–FR-14, NFR-10 · 13 pts)*
- **Given** a report with S ≥ 0.65 and a station at alert level within 20 km
- **When** it is assessed **Then** it is verified and shown on the public map without admin action

**US-08** As an admin, I want fake reports from new accounts not to be published automatically so that attackers can't fake a flood. *(FR-12, FR-14, NFR-14 · 8 pts)*
- **Given** 20 accounts created today report the same fake flood with forged EXIF and no station evidence
- **When** the reports are assessed **Then** none is auto-verified and they appear in the admin queue

**US-09** As an admin, I want the queue sorted by score with photos so that I decide quickly. *(FR-16 · 3 pts)*

## Epic E4: Safe alerts

**US-10** As an admin, I want to draft an alert from a report so that the location is right. *(FR-17 · 3 pts)*

**US-11** As the district committee, we want evacuation orders approved by a second admin so that one hijacked account can't order a false evacuation. *(FR-18 · 5 pts)*
- **Given** admin A creates an *evacuate* alert
- **When** admin A tries to approve it **Then** the write is refused
- **And When** admin B approves it **Then** it becomes public and is dispatched

## Epic E5: Get to safety

**US-12** As a resident, I want the nearest open relief centre and a route that avoids flooded streets so that I get my family there safely. *(FR-24, FR-25 · 8 pts)*
- **Given** verified flood reports block the fastest route
- **When** I ask for directions **Then** the app shows a clean alternative route, or warns me if every route is flooded

## Epic E6: Share with other systems

**US-13** As an agency engineer, I want verified alerts in signed CAP 1.2 so that my system can ingest and trust them. *(FR-27, FR-28 · 5 pts)*
- **Given** an active verified alert **When** I fetch `/cap/{id}.xml` **Then** the document validates as CAP 1.2
- **And** its signature verifies with the key at `/.well-known/feed-signing-key.json`

## Epic E7: Oversight

**US-14** As a district officer, I want a dashboard of reports and alerts per district so that I can allocate volunteers. *(FR-26 · 3 pts)*

**US-15** As a developer, I want to run the whole system locally without a cloud account so that I can test changes safely. *(NFR-22 · 3 pts)*
