// Safe routing to a relief centre.
//
// Routes come from an OSRM server (the public demo server for the prototype;
// a self-hosted OSRM on Cloud Run in production). OSRM cannot be told to
// avoid arbitrary areas, so the app asks for alternative routes to the
// nearest open centres and rejects any route that passes through a geohash-7
// cell (~150 m) holding a verified flood report. The shortest remaining route
// wins; if every route is blocked, the least-flooded one is shown with a warning.
import { encode, MAP_PRECISION } from './geohash.js';
import { haversineKm } from './geo.js';

export const OSRM_DEMO = 'https://router.project-osrm.org';

/** Points every ~50 m along a polyline of [lng, lat] pairs (GeoJSON order). */
export function densify(coords, stepKm = 0.05) {
  const out = [];
  for (let i = 0; i < coords.length - 1; i++) {
    const a = { lng: coords[i][0], lat: coords[i][1] };
    const b = { lng: coords[i + 1][0], lat: coords[i + 1][1] };
    const n = Math.max(1, Math.ceil(haversineKm(a, b) / stepKm));
    for (let k = 0; k < n; k++) out.push({ lat: a.lat + ((b.lat - a.lat) * k) / n, lng: a.lng + ((b.lng - a.lng) * k) / n });
  }
  if (coords.length) out.push({ lng: coords.at(-1)[0], lat: coords.at(-1)[1] });
  return out;
}

/** Flooded geohash-7 cells a route passes through. */
export function floodedCellsOnRoute(coords, floodedCells) {
  const set = floodedCells instanceof Set ? floodedCells : new Set(floodedCells);
  const hit = new Set();
  for (const p of densify(coords)) {
    const c = encode(p.lat, p.lng, MAP_PRECISION);
    if (set.has(c)) hit.add(c);
  }
  return [...hit];
}

/**
 * Picks the best route among candidates.
 * @param candidates [{ centre, distanceM, durationS, coords: [[lng, lat], ...] }]
 * @returns { route, blocked: boolean, floodedCells: [] } or null
 */
export function chooseSafeRoute(candidates, floodedCells) {
  const scored = candidates.map((r) => ({ ...r, flooded: floodedCellsOnRoute(r.coords, floodedCells) }));
  const safe = scored.filter((r) => r.flooded.length === 0).sort((a, b) => a.durationS - b.durationS);
  if (safe.length) return { route: safe[0], blocked: false, floodedCells: [] };
  const least = scored.sort((a, b) => a.flooded.length - b.flooded.length || a.durationS - b.durationS)[0];
  return least ? { route: least, blocked: true, floodedCells: least.flooded } : null;
}

/** Fetches driving routes (with alternatives) from OSRM. */
export async function fetchRoutes(from, centre, { base = OSRM_DEMO, fetchImpl = fetch } = {}) {
  const url = `${base}/route/v1/driving/${from.lng},${from.lat};${centre.lng},${centre.lat}?alternatives=3&overview=full&geometries=geojson`;
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`Routing failed: ${res.status}`);
  const json = await res.json();
  return (json.routes ?? []).map((r) => ({ centre, distanceM: r.distance, durationS: r.duration, coords: r.geometry.coordinates }));
}
