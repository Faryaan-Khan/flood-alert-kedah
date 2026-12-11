# Use cases

## Use-case diagram

```mermaid
flowchart LR
  P(["👤 Public visitor"])
  R(["👤 Resident"])
  A(["👤 Admin"])
  A2(["👤 Second admin"])
  X(["🖥️ Agency system"])
  S(["⏱️ Scheduler"])
  J(["📡 JPS station adapter"])

  subgraph System["Banjir Alert Kedah"]
    UC1(["UC-01 View flood map and alerts"])
    UC2(["UC-02 Find nearest relief centre / safe route"])
    UC3(["UC-03 Report a flood"])
    UC4(["UC-04 Subscribe to push alerts"])
    UC5(["UC-05 Verify report automatically"])
    UC6(["UC-06 Review uncertain reports"])
    UC7(["UC-07 Publish targeted alert"])
    UC8(["UC-08 Approve evacuation order"])
    UC9(["UC-09 Consume CAP feed"])
    UC10(["UC-10 View dashboard"])
  end

  P --> UC1 & UC2
  R --> UC1 & UC2 & UC3 & UC4
  A --> UC6 & UC7 & UC10
  A2 --> UC8
  X --> UC9
  S --> UC5
  J --> UC5
  UC3 -. triggers .-> UC5
  UC5 -. uncertain .-> UC6
  UC7 -. evacuate .-> UC8
```

## UC-01 View flood map and alerts
**Actor:** public visitor, resident · **Requirements:** FR-03, FR-23
**Main flow:** 1. User opens the app. 2. Map loads verified reports (24 h), active alerts and relief centres. 3. A new alert shows as a banner in real time.
**Alternate:** offline → the cached app shell and last data are shown with an offline bar.

## UC-02 Find nearest relief centre and safe route
**Actor:** public visitor, resident · **Requirements:** FR-24, FR-25
**Precondition:** location permission granted.
**Main flow:** 1. User taps *Find my nearest relief centre*. 2. App lists the three closest open centres. 3. App requests routes and draws the fastest route that avoids flooded cells. 4. User opens Google Maps or Waze.
**Alternate:** all routes blocked → least-flooded route shown with a warning.

## UC-03 Report a flood
**Actor:** resident · **Requirements:** FR-05–FR-09
**Precondition:** signed in.
**Main flow:** 1. Resident taps *Use my location*; district is filled in. 2. Chooses water level, optionally adds photo and note. 3. Sends. 4. Report is saved as pending and UC-05 starts.
**Alternate:** offline → queued and sent on reconnect. Sent within 20 s of the last report → refused with a message.
**Postcondition:** report stored with server timestamp and geohash cells.

## UC-04 Subscribe to push alerts
**Actor:** resident · **Requirements:** FR-21
**Main flow:** 1. Resident picks district in *Account*. 2. Taps *Enable push alerts* and allows notifications. 3. Device token is registered for district and geohash-6 cell topics.

## UC-05 Verify a report automatically
**Actor:** system (triggered by a new report, nearby report or scheduler); JPS station adapter · **Requirements:** FR-10–FR-15
**Main flow:** 1. Compute H, C, E, R and S. 2. If S ≥ τ_high and the independent-evidence gate passes → verified and public. 3. If S < τ_low → held; dismissed if still low after 3 h. 4. Otherwise → admin queue after a 10-minute grace period.

## UC-06 Review uncertain reports
**Actor:** admin · **Requirements:** FR-16
**Main flow:** 1. Admin opens the queue sorted by score. 2. Opens the photo if any. 3. Verifies or rejects; the action is recorded with the admin's ID and time.

## UC-07 Publish a targeted alert
**Actor:** admin · **Requirements:** FR-17, FR-19, FR-20, FR-22
**Main flow:** 1. Admin drafts an alert from a report (centre pre-filled) or picks a district. 2. Sets severity, title, message, radius. 3. Publishes; open apps update at once; dispatcher sends push to cell topics and records delivery. 4. Later, admin ends the alert.
**Alternate:** severity *evacuate* → stored unapproved, continues in UC-08.

## UC-08 Approve an evacuation order
**Actor:** second admin · **Requirements:** FR-18
**Main flow:** 1. A different admin sees the pending order. 2. Approves; the order becomes public and is dispatched.
**Exception:** the same admin who created it cannot approve it.

## UC-09 Consume the CAP feed
**Actor:** agency system · **Requirements:** FR-27, FR-28
**Main flow:** 1. System polls `GET /cap.xml`. 2. Fetches each `/cap/{id}.xml`. 3. Verifies the Ed25519 signature with the published key.

## UC-10 View dashboard
**Actor:** admin · **Requirements:** FR-26
**Main flow:** 1. Admin opens *Dashboard*. 2. Sees report counts by district and status and active alerts by severity. 3. Refreshes on demand.
