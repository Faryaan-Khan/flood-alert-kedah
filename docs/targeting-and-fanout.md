# Street-level targeting and alert fan-out

## Geohash cells

Alerts and reports are indexed by [geohash](https://en.wikipedia.org/wiki/Geohash) cells ([`shared/geohash.js`](../shared/geohash.js)):

| Precision | Cell size in Kedah | Used for |
|---|---|---|
| 5 | ≈ 4.9 km × 4.9 km | finding neighbouring reports for verification (9-cell block) |
| **6** | **≈ 1.2 km × 0.6 km** | **alert targeting and push topics** (`cell_<geohash6>`) |
| **7** | **≈ 153 m × 153 m** | map index of verified reports; flooded spots avoided by routing |

An admin targets an alert at a flood by giving a centre (pre-filled from a report) and a radius; the alert stores every geohash-6 cell that intersects that circle (at most 60, about 40 km²). Whole-district alerts are still available.

When a phone turns on push alerts it subscribes to its district topic and to the topic of its current geohash-6 cell. The device registry stores the token and the cell only, never the exact position.

## Fan-out strategies

| Strategy | What the cloud function does | FCM calls | Registry reads | Function invocations |
|---|---|---|---|---|
| District topic | one send to `district_<id>` | 1 | 0 | 1 |
| **Cell topics** (default) | one send per FCM condition of up to 5 cell topics | ⌈cells / 5⌉ | 0 | 1 |
| Per device | query the registry for tokens in the cells, one send per token (100 in parallel) | N | N | 1 + ⌈N / 500⌉ |

The implementation is [`server/dispatch.js`](../server/dispatch.js); the planner and cost model are [`shared/fanout.js`](../shared/fanout.js). An admin can pick the strategy per alert; `DEFAULT_FANOUT` sets the default.

## Results (summary)

From [`sim/run-fanout.mjs`](../sim/run-fanout.mjs); details in [`results/README.md`](../results/README.md#alert-fan-out):

- **Targeting** (200,000 synthetic subscribers, 80 flood events): a district topic notified 16,667 devices per alert, of which 2.4% were in the flooded area; a 25 km radius notified 43,885 (1.2%); geohash-6 cells notified 770 (48.5%) and reached every device in the flooded area.
- **Dispatch time** (Firestore emulator, FCM mocked at 100 ms per call): district and cell topics took about 110–125 ms whatever the number of devices; per-device sending grew with the number of devices, to 6.3 s for 5,000.
- **Cost** (list prices): about $0.003 per 1,000 alerts for district or cell topics and $0.27 per 1,000 alerts per device, about 80 times more, because of registry reads and longer function time.

Cell topics give street-level precision at topic cost. Per-device sending adds nothing in targeting here, because the registry stores positions at cell resolution for privacy; it would only pay off with finer positions.

## Safe routing

[`shared/routing.js`](../shared/routing.js) asks an OSRM routing server for up to three alternative driving routes to each of the two nearest open relief centres, walks each route in 50 m steps and rejects any route that enters a geohash-7 cell holding a verified flood report. The fastest clean route is drawn on the map. If every route is blocked, the least-flooded one is shown with a warning. The prototype uses the public OSRM demo server; production would run OSRM on Cloud Run.

When every normal route crosses a flood, the web app also asks OSRM for detours through via points placed to either side of the flooded cells, and keeps the fastest clean one. During turn-by-turn navigation it reroutes on its own when a new verified report lands on the route ahead or the driver is more than about 70 m off the route.

### Known limitation: no live traffic

OSRM computes travel times from road speed profiles, not live traffic, so arrival times can be optimistic in jams. During navigation the app blends the routed time with the driver's measured speed, which corrects much of the error once the car is moving, but it cannot see congestion further ahead. A traffic-aware routing API (for example TomTom Routing, which has a free developer tier, or Google Routes) would give Waze-level arrival times and let the route choice avoid jams as well as floods. It is left out of the demo only because of cost and API-key handling at public scale; the routing call is isolated in `web/src/lib/directions.js`, so swapping providers does not touch the flood-avoidance logic. This is planned future work.
