// Geohash cells for street-level targeting.
//
// A geohash splits the map into a grid of named cells; each extra character
// makes cells 32 times smaller. At Kedah's latitude (~6°N):
//   precision 6 ≈ 1.2 km × 0.6 km   used for alert targeting / push topics
//   precision 7 ≈ 153 m × 153 m     used to index verified reports on the map
import { haversineKm } from './geo.js';

export const ALERT_PRECISION = 6;
export const MAP_PRECISION = 7;

const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';
const DECODE = Object.fromEntries([...BASE32].map((c, i) => [c, i]));

export function encode(lat, lng, precision = ALERT_PRECISION) {
  let latMin = -90;
  let latMax = 90;
  let lngMin = -180;
  let lngMax = 180;
  let hash = '';
  let bit = 0;
  let ch = 0;
  let even = true;
  while (hash.length < precision) {
    if (even) {
      const mid = (lngMin + lngMax) / 2;
      if (lng >= mid) {
        ch = (ch << 1) | 1;
        lngMin = mid;
      } else {
        ch <<= 1;
        lngMax = mid;
      }
    } else {
      const mid = (latMin + latMax) / 2;
      if (lat >= mid) {
        ch = (ch << 1) | 1;
        latMin = mid;
      } else {
        ch <<= 1;
        latMax = mid;
      }
    }
    even = !even;
    if (++bit === 5) {
      hash += BASE32[ch];
      bit = 0;
      ch = 0;
    }
  }
  return hash;
}

/** Bounding box of a cell: { south, west, north, east }. */
export function bounds(hash) {
  let latMin = -90;
  let latMax = 90;
  let lngMin = -180;
  let lngMax = 180;
  let even = true;
  for (const c of hash) {
    const v = DECODE[c];
    if (v === undefined) throw new Error(`Invalid geohash character "${c}"`);
    for (let b = 4; b >= 0; b--) {
      const on = (v >> b) & 1;
      if (even) {
        const mid = (lngMin + lngMax) / 2;
        if (on) lngMin = mid;
        else lngMax = mid;
      } else {
        const mid = (latMin + latMax) / 2;
        if (on) latMin = mid;
        else latMax = mid;
      }
      even = !even;
    }
  }
  return { south: latMin, west: lngMin, north: latMax, east: lngMax };
}

export function center(hash) {
  const b = bounds(hash);
  return { lat: (b.south + b.north) / 2, lng: (b.west + b.east) / 2 };
}

/** The 8 surrounding cells plus the cell itself. */
export function withNeighbours(hash) {
  const b = bounds(hash);
  const dLat = b.north - b.south;
  const dLng = b.east - b.west;
  const c = center(hash);
  const out = new Set();
  for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) out.add(encode(c.lat + dy * dLat, c.lng + dx * dLng, hash.length));
  return [...out];
}

/** Cells whose area intersects a circle (centre point, radius in km). */
export function cellsCoveringCircle(lat, lng, radiusKm, precision = ALERT_PRECISION) {
  const probe = bounds(encode(lat, lng, precision));
  const dLat = probe.north - probe.south;
  const dLng = probe.east - probe.west;
  const latSpan = radiusKm / 110.574 + dLat;
  const lngSpan = radiusKm / (111.32 * Math.cos((lat * Math.PI) / 180)) + dLng;
  const cells = new Set();
  for (let y = lat - latSpan; y <= lat + latSpan; y += dLat / 2) {
    for (let x = lng - lngSpan; x <= lng + lngSpan; x += dLng / 2) {
      const h = encode(y, x, precision);
      if (cells.has(h)) continue;
      const bb = bounds(h);
      // Closest point of the cell to the centre.
      const px = Math.min(Math.max(lng, bb.west), bb.east);
      const py = Math.min(Math.max(lat, bb.south), bb.north);
      if (haversineKm({ lat, lng }, { lat: py, lng: px }) <= radiusKm) cells.add(h);
    }
  }
  return [...cells].sort();
}

/** Closed polygon ring of a cell as [[lat, lng], ...], for maps and CAP <polygon>. */
export function polygon(hash) {
  const b = bounds(hash);
  return [
    [b.south, b.west],
    [b.north, b.west],
    [b.north, b.east],
    [b.south, b.east],
    [b.south, b.west],
  ];
}

/** Does a point fall inside any of the given cells (any precision)? */
export function inCells(lat, lng, cells) {
  return cells.some((c) => encode(lat, lng, c.length) === c);
}
