// Synthetic flood scenario generator (seeded, reproducible).
//
// Produces SAMPLE river stations with 15-minute readings, flood events, a
// population of reporters with histories, and a stream of true and false
// flood reports with ground truth. Used to evaluate automatic verification.
// Nothing here is real JPS data.
import { districts } from '../scripts/data/kedah.js';
import { haversineKm } from '../shared/geo.js';
import { buildApp1, parseExif } from '../shared/exif.js';

export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r = {
    next,
    uniform: (lo, hi) => lo + (hi - lo) * next(),
    int: (lo, hi) => Math.floor(lo + (hi - lo + 1) * next()),
    chance: (p) => next() < p,
    pick: (xs) => xs[Math.floor(next() * xs.length)],
    normal: (mu = 0, sd = 1) => mu + sd * Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()),
    poisson: (lambda) => {
      const L = Math.exp(-lambda);
      let k = 0;
      let p = 1;
      do {
        k++;
        p *= next();
      } while (p > L);
      return k - 1;
    },
  };
  return r;
}

const KM_LAT = 110.574;
const kmLng = (lat) => 111.32 * Math.cos((lat * Math.PI) / 180);
function offset(p, dxKm, dyKm) {
  return { lat: p.lat + dyKm / KM_LAT, lng: p.lng + dxKm / kmLng(p.lat) };
}
function randomWithin(R, p, radiusKm) {
  const r = radiusKm * Math.sqrt(R.next());
  const a = R.uniform(0, 2 * Math.PI);
  return offset(p, r * Math.cos(a), r * Math.sin(a));
}

/** SAMPLE stations: two per district, 3–6 km from the district centre. Thresholds in metres. */
export function sampleStations(seed = 42) {
  const R = rng(seed);
  return districts.flatMap((d) =>
    [0, 1].map((k) => {
      const p = randomWithin(R, d, 6);
      const base = R.uniform(1.0, 3.0);
      return {
        id: `sample-${d.id}-${k + 1}`,
        name: `SAMPLE station ${d.name} ${k + 1}`,
        district: d.id,
        lat: +p.lat.toFixed(5),
        lng: +p.lng.toFixed(5),
        baseLevelM: +base.toFixed(2),
        thresholds: { alert: +(base + 1.0).toFixed(2), warning: +(base + 1.6).toFixed(2), danger: +(base + 2.2).toFixed(2) },
        sample: true,
      };
    }),
  );
}

export const DEFAULTS = {
  hours: 48,
  floodEvents: 8,
  rainOnlyEpisodes: 4, // heavy rain with no flooding: makes H alone unreliable
  stationOutage: 0.15, // share of stations with no data for the whole run
  population: 3000,
  reportsPerEventKm2Hour: 1.6,
  pranks: 60,
  mistakenPerRainEpisode: 6,
  coordinatedClusters: 2,
  photoShareTrue: 0.55,
  exifGpsKept: 0.6, // many apps strip location
  exifTimeKept: 0.85,
};

/**
 * @returns { stations, readings: Map(stationId -> readings[]), events, rainEpisodes, users, history, reports }
 *          Each report has truth: true|false and kind.
 */
export function generate(seed, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const R = rng(seed);
  const T0 = Date.UTC(2026, 10, 20, 0, 0, 0);
  const H = 3600_000;
  const stations = sampleStations(42);
  const offline = new Set(stations.filter(() => R.chance(o.stationOutage)).map((s) => s.id));

  // Flood events
  const events = Array.from({ length: o.floodEvents }, (_, i) => {
    const d = R.pick(districts);
    const c = randomWithin(R, d, 8);
    const start = T0 + R.uniform(2, o.hours - 14) * H;
    return {
      id: `ev${i}`,
      district: d.id,
      lat: c.lat,
      lng: c.lng,
      radiusKm: R.uniform(0.4, 2.5),
      start,
      end: start + R.uniform(6, 18) * H,
      depth: R.int(0, 2), // index into ankle/knee/waist at peak
    };
  });
  const rainEpisodes = Array.from({ length: o.rainOnlyEpisodes }, (_, i) => {
    const d = R.pick(districts);
    const c = randomWithin(R, d, 8);
    const start = T0 + R.uniform(1, o.hours - 6) * H;
    return { id: `rain${i}`, lat: c.lat, lng: c.lng, start, end: start + R.uniform(1.5, 4) * H, peakMm: R.uniform(25, 55) };
  });

  // Station readings every 15 min
  const readings = new Map();
  for (const s of stations) {
    if (offline.has(s.id)) {
      readings.set(s.id, []);
      continue;
    }
    const list = [];
    for (let t = T0; t <= T0 + o.hours * H; t += 15 * 60000) {
      let level = s.baseLevelM + R.normal(0, 0.05);
      let rain = R.chance(0.03) ? R.uniform(0, 6) : 0;
      for (const e of events) {
        const km = haversineKm(s, e);
        if (km > 12) continue;
        const influence = Math.max(0.2, 1 - km / 12);
        // Rain leads the flood by ~1-2 h; the river peaks mid-event.
        if (t >= e.start - 2 * H && t <= e.start + 2 * H) rain = Math.max(rain, influence * R.uniform(20, 50));
        if (t >= e.start - H && t <= e.end) {
          const phase = Math.min(1, (t - (e.start - H)) / (2 * H)) * Math.min(1, (e.end - t) / (3 * H) + 0.3);
          level = Math.max(level, s.baseLevelM + influence * phase * (1.4 + 0.6 * e.depth + R.normal(0, 0.1)));
        }
      }
      for (const ep of rainEpisodes) {
        const km = haversineKm(s, ep);
        if (km > 10 || t < ep.start || t > ep.end) continue;
        rain = Math.max(rain, Math.max(0.3, 1 - km / 10) * ep.peakMm * R.uniform(0.7, 1));
        level = Math.max(level, s.baseLevelM + 0.6 * (1 - km / 10)); // rises, usually below "alert"
      }
      list.push({ stationId: s.id, ts: t, levelM: +level.toFixed(2), rain1hMm: +rain.toFixed(1) });
    }
    readings.set(s.id, list);
  }

  // Reporters: honest, careless, malicious, each with a prior review history
  const users = Array.from({ length: o.population }, (_, i) => {
    const kind = R.chance(0.85) ? 'honest' : R.chance(0.67) ? 'careless' : 'malicious';
    const isNew = R.chance(kind === 'malicious' ? 0.8 : 0.6);
    let verified = 0;
    let rejected = 0;
    if (!isNew) {
      if (kind === 'honest') verified = R.int(1, 4);
      if (kind === 'careless') {
        verified = R.int(0, 2);
        rejected = R.int(1, 2);
      }
      if (kind === 'malicious') rejected = R.int(1, 3);
    }
    const home = randomWithin(R, R.pick(districts), 12);
    // New accounts are created around the event period; established ones months earlier.
    const createdAt = isNew ? T0 + R.uniform(-24, o.hours - 2) * H : T0 - R.uniform(30, 600) * 24 * H;
    return { uid: `u${i}`, kind, home, createdAt, history: { verified, rejected } };
  });
  const history = Object.fromEntries(users.map((u) => [u.uid, { ...u.history }]));
  const accountCreated = Object.fromEntries(users.map((u) => [u.uid, u.createdAt]));
  const byKind = (k) => users.filter((u) => u.kind === k);
  const levels = ['ankle', 'knee', 'waist'];

  const reports = [];
  let seq = 0;
  const photoFor = (truthLoc, takenAt, { keepGps = true, keepTime = true } = {}) => {
    const app1 = buildApp1({
      lat: keepGps ? truthLoc.lat : undefined,
      lng: keepGps ? truthLoc.lng : undefined,
      takenAt: keepTime ? takenAt : undefined,
    });
    return parseExif(app1);
  };
  const push = (r) => reports.push({ id: `r${seq++}`, status: 'pending', ...r });

  // True reports inside flood events
  const honestish = [...byKind('honest'), ...byKind('careless')];
  for (const e of events) {
    const areaKm2 = Math.PI * e.radiusKm ** 2;
    const hours = (e.end - e.start) / H;
    const n = Math.max(1, R.poisson(o.reportsPerEventKm2Hour * areaKm2 * Math.min(hours, 8)));
    for (let k = 0; k < n; k++) {
      const u = R.pick(honestish);
      const at = e.start + Math.min(hours, 8) * H * Math.pow(R.next(), 1.6); // more reports early on
      const spot = randomWithin(R, e, e.radiusKm);
      const gps = offset(spot, R.normal(0, 0.02), R.normal(0, 0.02));
      const hasPhoto = R.chance(o.photoShareTrue);
      push({
        uid: u.uid,
        lat: gps.lat,
        lng: gps.lng,
        district: e.district,
        waterLevel: levels[Math.min(2, Math.max(0, e.depth + R.int(-1, 0)))],
        hasPhoto,
        exif: hasPhoto ? photoFor(spot, at - R.uniform(0, 20) * 60000, { keepGps: R.chance(o.exifGpsKept), keepTime: R.chance(o.exifTimeKept) }) : null,
        createdAt: at,
        truth: true,
        kind: 'flood',
        eventId: e.id,
      });
    }
  }

  // Pranks: anywhere, any time, with recycled or mismatched photos
  const pranksters = [...byKind('malicious'), ...byKind('careless')];
  for (let k = 0; k < o.pranks; k++) {
    const u = R.pick(pranksters);
    const at = T0 + R.uniform(1, o.hours - 1) * H;
    const spot = randomWithin(R, u.home, 4);
    const hasPhoto = R.chance(0.4);
    let exif = null;
    if (hasPhoto) {
      const how = R.next();
      if (how < 0.45) exif = { hasGps: false, hasTime: false };
      else if (how < 0.75) exif = photoFor(spot, at - R.uniform(2, 400) * 24 * H, {}); // old photo
      else exif = photoFor(randomWithin(R, R.pick(districts), 30), at - R.uniform(0, 60) * 60000, {}); // photo from elsewhere
    }
    push({ uid: u.uid, lat: spot.lat, lng: spot.lng, district: null, waterLevel: R.pick(levels), hasPhoto, exif, createdAt: at, truth: false, kind: 'prank' });
  }

  // Honest mistakes during heavy rain with no flood (drain overflow, puddles)
  for (const ep of rainEpisodes) {
    for (let k = 0; k < o.mistakenPerRainEpisode; k++) {
      const u = R.pick(honestish);
      const at = ep.start + R.uniform(0, ep.end - ep.start);
      const spot = randomWithin(R, ep, 4);
      const hasPhoto = R.chance(0.5);
      push({
        uid: u.uid,
        lat: spot.lat,
        lng: spot.lng,
        district: null,
        waterLevel: 'ankle',
        hasPhoto,
        exif: hasPhoto ? photoFor(spot, at - R.uniform(0, 10) * 60000, { keepGps: R.chance(o.exifGpsKept) }) : null,
        createdAt: at,
        truth: false,
        kind: 'mistaken',
      });
    }
  }

  // Coordinated fake clusters: several new accounts report the same spot within 30 min
  for (let c = 0; c < o.coordinatedClusters; c++) {
    const base = randomWithin(R, R.pick(districts), 10);
    const t = T0 + R.uniform(2, o.hours - 2) * H;
    const crew = Array.from({ length: R.int(4, 6) }, (_, k) => ({ uid: `sybil${c}_${k}` }));
    for (const s of crew) {
      history[s.uid] = { verified: 0, rejected: 0 };
      accountCreated[s.uid] = t - R.uniform(0.5, 6) * H; // accounts made just before the attack
      const spot = offset(base, R.normal(0, 0.15), R.normal(0, 0.15));
      push({
        uid: s.uid,
        lat: spot.lat,
        lng: spot.lng,
        district: null,
        waterLevel: 'waist',
        hasPhoto: R.chance(0.3),
        exif: null,
        createdAt: t + R.uniform(0, 30) * 60000,
        truth: false,
        kind: 'coordinated',
      });
    }
  }

  reports.sort((a, b) => a.createdAt - b.createdAt);
  for (const r of reports) if (r.hasPhoto && r.exif === null) r.exif = { hasGps: false, hasTime: false };
  // Honest reporters whose account is newer than their report could not exist: age them.
  for (const r of reports) if (accountCreated[r.uid] > r.createdAt) accountCreated[r.uid] = r.createdAt - R.uniform(0.1, 2) * H;
  return { T0, stations, readings, offline, events, rainEpisodes, users, history, accountCreated, reports };
}
