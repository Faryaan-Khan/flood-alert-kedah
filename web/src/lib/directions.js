// Turn-by-turn directions on top of the shared safe-routing logic.
// Same OSRM request as shared/routing.js fetchRoutes, plus steps=true, so each
// candidate route carries its manoeuvres. chooseSafeRoute() keeps the extra
// fields, so the flood-avoidance decision itself is unchanged.
import { OSRM_DEMO } from '@shared/routing.js';
import { haversineKm } from '@shared/geo.js';
import { bounds } from '@shared/geohash.js';

export async function fetchRoutesWithSteps(from, centre, { base = OSRM_DEMO, signal, via = null } = {}) {
  const pts = [from, ...(via ? [via] : []), centre].map((p) => `${p.lng},${p.lat}`).join(';');
  // OSRM only returns alternatives for two-point routes.
  const url = `${base}/route/v1/driving/${pts}?alternatives=${via ? 'false' : '3'}&overview=full&geometries=geojson&steps=true`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Routing failed: ${res.status}`);
  const json = await res.json();
  return (json.routes ?? []).map((r) => ({
    centre,
    distanceM: r.distance,
    durationS: r.duration,
    coords: r.geometry.coordinates,
    // Car-ferry legs (e.g. Kuala Kedah or Kuala Perlis to Langkawi) cross open
    // water; they are drawn dashed and flagged, since ferries stop in storms.
    ferries: (r.legs ?? []).flatMap((leg) => (leg.steps ?? []).filter((s) => s.mode === 'ferry' && s.geometry?.coordinates?.length > 1).map((s) => s.geometry.coordinates)),
    steps: (r.legs ?? []).flatMap((leg) =>
      (leg.steps ?? []).map((s) => ({
        type: s.maneuver.type,
        modifier: s.maneuver.modifier ?? null,
        exit: s.maneuver.exit ?? null,
        mode: s.mode ?? 'driving',
        location: { lng: s.maneuver.location[0], lat: s.maneuver.location[1] },
        name: s.name || s.ref || '',
        distanceM: s.distance,
        durationS: s.duration,
      })),
    ),
  }));
}

/**
 * When every normal route crosses a reported flood, ask for detours: routes
 * forced through a point beside the flooded stretch, on either side, at two
 * distances. The safe-routing rule then picks the fastest one that is dry.
 */
export async function fetchFloodDetours(from, centre, floodedOnRoute, opts = {}) {
  if (!floodedOnRoute.length) return [];
  const cs = floodedOnRoute.map((c) => {
    const b = bounds(c);
    return { lat: (b.north + b.south) / 2, lng: (b.east + b.west) / 2 };
  });
  const mid = { lat: cs.reduce((a, p) => a + p.lat, 0) / cs.length, lng: cs.reduce((a, p) => a + p.lng, 0) / cs.length };
  const kx = 111.32 * Math.cos((mid.lat * Math.PI) / 180);
  const ky = 110.574;
  // Unit vector across the direction of travel, in km.
  const dx = (centre.lng - from.lng) * kx;
  const dy = (centre.lat - from.lat) * ky;
  const len = Math.hypot(dx, dy) || 1;
  const px = -dy / len;
  const py = dx / len;
  const spread = Math.max(0.6, Math.min(2.5, haversineKm(from, centre) * 0.15));
  const offsets = [spread, -spread, spread * 2, -spread * 2];
  const vias = offsets.map((k) => ({ lng: mid.lng + (px * k) / kx, lat: mid.lat + (py * k) / ky }));
  const results = await Promise.all(vias.map((via) => fetchRoutesWithSteps(from, centre, { ...opts, via }).catch(() => [])));
  return results.flat();
}

const WORDS = {
  en: {
    left: 'left', right: 'right', 'slight left': 'slightly left', 'slight right': 'slightly right',
    'sharp left': 'sharp left', 'sharp right': 'sharp right', straight: 'straight', uturn: 'U-turn',
    turn: (d, n) => (d === 'U-turn' ? 'Make a U-turn' : `Turn ${d}`) + (n ? ` onto ${n}` : ''),
    continue: (n) => (n ? `Continue on ${n}` : 'Continue straight'),
    depart: (n) => (n ? `Head out on ${n}` : 'Start driving'),
    ferry: (n) => (n ? `Take the ferry: ${n}` : 'Take the car ferry'),
    arrive: (n) => `Arrive at ${n}`,
    roundabout: (x, n) => `At the roundabout, take exit ${x ?? 1}` + (n ? ` onto ${n}` : ''),
    merge: (n) => (n ? `Merge onto ${n}` : 'Merge'),
    ramp: (d, n) => `Take the ramp ${d}` + (n ? ` to ${n}` : ''),
    fork: (d, n) => `Keep ${d} at the fork` + (n ? ` onto ${n}` : ''),
    endOfRoad: (d, n) => `At the end of the road, turn ${d}` + (n ? ` onto ${n}` : ''),
  },
  ms: {
    left: 'kiri', right: 'kanan', 'slight left': 'sedikit ke kiri', 'slight right': 'sedikit ke kanan',
    'sharp left': 'tajam ke kiri', 'sharp right': 'tajam ke kanan', straight: 'terus', uturn: 'pusingan U',
    turn: (d, n) => (d === 'pusingan U' ? 'Buat pusingan U' : `Belok ${d}`) + (n ? ` ke ${n}` : ''),
    continue: (n) => (n ? `Terus di ${n}` : 'Terus lurus'),
    depart: (n) => (n ? `Mula di ${n}` : 'Mula memandu'),
    ferry: (n) => (n ? `Naik feri: ${n}` : 'Naik feri kenderaan'),
    arrive: (n) => `Tiba di ${n}`,
    roundabout: (x, n) => `Di bulatan, ambil susur keluar ${x ?? 1}` + (n ? ` ke ${n}` : ''),
    merge: (n) => (n ? `Masuk ke ${n}` : 'Masuk ke jalan'),
    ramp: (d, n) => `Ambil susur ${d}` + (n ? ` ke ${n}` : ''),
    fork: (d, n) => `Ikut ${d} di simpang` + (n ? ` ke ${n}` : ''),
    endOfRoad: (d, n) => `Di hujung jalan, belok ${d}` + (n ? ` ke ${n}` : ''),
  },
};

/** Spoken-style instruction for a step, e.g. "Turn left onto Jalan Kodiang". */
export function instruction(step, lang = 'en', destination = '') {
  const w = WORDS[lang] ?? WORDS.en;
  const dir = w[step.modifier] ?? w.straight;
  const n = step.name;
  if (step.mode === 'ferry' && step.type !== 'arrive') return w.ferry(n);
  switch (step.type) {
    case 'depart':
      return w.depart(n);
    case 'arrive':
      return w.arrive(destination || n);
    case 'roundabout':
    case 'rotary':
    case 'roundabout turn':
      return w.roundabout(step.exit, n);
    case 'merge':
      return w.merge(n);
    case 'on ramp':
    case 'off ramp':
      return w.ramp(dir, n);
    case 'fork':
      return w.fork(dir, n);
    case 'end of road':
      return w.endOfRoad(dir, n);
    case 'continue':
    case 'new name':
      return step.modifier && !/straight/.test(step.modifier) ? w.turn(dir, n) : w.continue(n);
    default:
      return w.turn(dir, n);
  }
}

/** Icon key for a step (see components/Icon.jsx maneuver icons). */
export function maneuverIcon(step) {
  if (!step) return 'straight';
  if (step.type === 'arrive') return 'arrive';
  if (/roundabout|rotary/.test(step.type)) return 'roundabout';
  const m = step.modifier ?? 'straight';
  if (m === 'uturn') return 'uturn';
  if (m.includes('left')) return m.includes('slight') ? 'slight-left' : 'left';
  if (m.includes('right')) return m.includes('slight') ? 'slight-right' : 'right';
  return 'straight';
}

export function formatDistance(m) {
  if (m >= 1000) return `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km`;
  if (m >= 100) return `${Math.round(m / 50) * 50} m`;
  return `${Math.max(10, Math.round(m / 10) * 10)} m`;
}

export function formatDuration(s, lang = 'en') {
  const min = Math.max(1, Math.round(s / 60));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const r = min % 60;
  return lang === 'ms' ? `${h} j ${r} min` : `${h} h ${r} min`;
}

export function arrivalTime(s, lang = 'en') {
  return new Date(Date.now() + s * 1000).toLocaleTimeString(lang === 'ms' ? 'ms-MY' : 'en-MY', { hour: 'numeric', minute: '2-digit' });
}

/**
 * Where the traveller is along the route: the next manoeuvre, the distance
 * to it and what is left of the trip. Uses the closest route vertex, which is
 * plenty at car speeds with GPS updates every second or two.
 */
// Project a point onto segment a-b in a local metric frame (fine at street
// scale). Returns the fraction along the segment and the distance in metres.
function project(here, a, b) {
  const k = Math.cos((here.lat * Math.PI) / 180) * 111320;
  const ax = a[0] * k, ay = a[1] * 110540;
  const bx = b[0] * k, by = b[1] * 110540;
  const px = here.lng * k, py = here.lat * 110540;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  const qx = ax + t * dx, qy = ay + t * dy;
  return { t, d: Math.hypot(px - qx, py - qy) };
}

const segKm = (a, b) => haversineKm({ lng: a[0], lat: a[1] }, { lng: b[0], lat: b[1] });

/**
 * Where you are along the route, like Waze: your position is projected onto
 * the nearest part of the line (so a shortcut that rejoins further on skips
 * ahead, and going back brings the line back), and only the part ahead is
 * returned for drawing.
 */
export function progress(route, here) {
  if (!route?.steps?.length || !here || route.coords.length < 2) return null;
  const pts = route.coords;
  let seg = 0;
  let best = { t: 0, d: Infinity };
  for (let i = 0; i < pts.length - 1; i++) {
    const p = project(here, pts[i], pts[i + 1]);
    // Prefer the later segment on near-ties, so a road that doubles back on
    // itself counts as progress.
    if (p.d < best.d - 0.5 || (Math.abs(p.d - best.d) <= 0.5 && i > seg)) {
      best = p;
      seg = i;
    }
  }
  const a = pts[seg];
  const b = pts[seg + 1];
  const snap = [a[0] + (b[0] - a[0]) * best.t, a[1] + (b[1] - a[1]) * best.t];
  // Along-route distance from the snapped point to each vertex ahead.
  const cum = new Array(pts.length).fill(0);
  cum[seg + 1] = segKm(snap, b);
  for (let i = seg + 2; i < pts.length; i++) cum[i] = cum[i - 1] + segKm(pts[i - 1], pts[i]);
  const remainingKm = cum[pts.length - 1];
  const vertexOf = (loc) => {
    let k = 0;
    let kd = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const d = haversineKm(loc, { lng: pts[i][0], lat: pts[i][1] });
      if (d < kd) {
        kd = d;
        k = i;
      }
    }
    return k;
  };
  const stepVertices = route.__sv ?? (route.__sv = route.steps.map((s) => vertexOf(s.location)));
  let idx = stepVertices.findIndex((v, i) => i > 0 && v > seg);
  if (idx === -1) idx = route.steps.length - 1;
  const next = route.steps[idx];
  const toNextKm = stepVertices[idx] > seg ? cum[stepVertices[idx]] : haversineKm(here, next.location);
  const ratio = route.distanceM ? (remainingKm * 1000) / route.distanceM : 0;
  return {
    stepIndex: idx,
    next,
    then: route.steps[idx + 1] ?? null,
    toNextM: toNextKm * 1000,
    remainingM: remainingKm * 1000,
    remainingS: route.durationS * ratio,
    offRouteM: best.d,
    snapped: { lng: snap[0], lat: snap[1] },
    ahead: [snap, ...pts.slice(seg + 1)],
  };
}

// Distances read aloud are rounded the way people say them.
export function spokenDistance(m, lang = 'en') {
  let v;
  if (m >= 950) {
    const km = Math.round(m / 500) / 2;
    v = `${km.toString().replace('.', lang === 'ms' ? ',' : '.')} ${lang === 'ms' ? 'kilometer' : km === 1 ? 'kilometre' : 'kilometres'}`;
  }
  else if (m >= 300) v = `${Math.round(m / 100) * 100} ${lang === 'ms' ? 'meter' : 'metres'}`;
  else v = `${Math.max(50, Math.round(m / 50) * 50)} ${lang === 'ms' ? 'meter' : 'metres'}`;
  return lang === 'ms' ? `Dalam ${v}` : `In ${v}`;
}

/**
 * When to speak, scaled to speed like Waze: an early prompt about a minute
 * before the turn and a "now" prompt about 10 s before, never closer than a
 * walker needs (150 m / 25 m).
 */
export function promptDistances(speedMs) {
  const v = Number.isFinite(speedMs) && speedMs > 0 ? speedMs : 1.4;
  return { early: Math.min(3000, Math.max(150, v * 60)), now: Math.min(500, Math.max(25, v * 10)) };
}
