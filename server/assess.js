// Server-side report verification, shared by the Cloud Functions (production:
// Firestore onCreate trigger + scheduled sweep) and the Cloudflare Worker
// (free demo: POST /assess + cron). Only server code may auto-verify,
// because clients can never set a report's status themselves.
import { assess, decide, expired, TAU_HIGH, TAU_LOW, WEIGHTS } from '../shared/verification.js';
import { hydroEvidence, nearbyStations, MAX_READING_AGE_MIN } from '../shared/hydro.js';
import { encode, withNeighbours } from '../shared/geohash.js';
import { haversineKm } from '../shared/geo.js';
import { RADIUS_KM, WINDOW_MS } from '../shared/corroboration.js';
import { parseExif } from '../shared/exif.js';
import { b64urlDecode } from './google.js';

const toMs = (v) => (v instanceof Date ? v.getTime() : typeof v === 'number' ? v : 0);
const eq = (field, value) => ({ fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value } });
const str = (s) => ({ stringValue: s });

let stationCache = null;
async function stations(db) {
  if (stationCache && stationCache.exp > Date.now()) return stationCache.rows;
  const rows = await db.runQuery({ from: [{ collectionId: 'stations' }], limit: 2000 });
  stationCache = { rows, exp: Date.now() + 10 * 60000 };
  return rows;
}

/** Latest reading of each nearby station at time t (one small query per station tried). */
async function hydroFor(db, point, t) {
  const all = await stations(db);
  const readings = new Map();
  for (const s of nearbyStations(point, all)) {
    const rows = await db.runQuery({
      from: [{ collectionId: 'stationReadings' }],
      where: {
        compositeFilter: {
          op: 'AND',
          filters: [
            eq('stationId', str(s.id)),
            { fieldFilter: { field: { fieldPath: 'ts' }, op: 'LESS_THAN_OR_EQUAL', value: { integerValue: String(Math.round(t)) } } },
          ],
        },
      },
      orderBy: [{ field: { fieldPath: 'ts' }, direction: 'DESCENDING' }],
      limit: 1,
    });
    readings.set(s.id, rows);
    if (rows[0] && t - rows[0].ts <= MAX_READING_AGE_MIN * 60000) break; // nearest fresh station found
  }
  return hydroEvidence(point, t, all, (id) => readings.get(id) ?? []);
}

/** Reports within ±3 h in the surrounding geohash-5 cells (≈ 5 km), filtered to 1 km by distance. */
async function neighbourhood(db, r) {
  const cells = withNeighbours(encode(r.lat, r.lng, 5));
  const rows = await db.runQuery({
    from: [{ collectionId: 'reports' }],
    where: { fieldFilter: { field: { fieldPath: 'gh5' }, op: 'IN', value: { arrayValue: { values: cells.map(str) } } } },
    orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
    limit: 500,
  });
  const t = toMs(r.createdAt);
  return rows.filter((o) => Math.abs(toMs(o.createdAt) - t) <= WINDOW_MS && haversineKm(o, r) <= RADIUS_KM);
}

/** Reporter's track record from reviewed reports (auto-dismissals are not held against them). */
async function historyOf(db, uid) {
  const rows = await db.runQuery({
    from: [{ collectionId: 'reports' }],
    where: eq('uid', str(uid)),
    select: { fields: [{ fieldPath: 'status' }, { fieldPath: 'reviewedBy' }] },
    limit: 300,
  });
  const h = { verified: 0, rejected: 0 };
  for (const o of rows) {
    if (o.status === 'verified') h.verified++;
    else if (o.status === 'rejected' && o.reviewedBy !== 'auto-dismiss') h.rejected++;
  }
  return { [uid]: h };
}

async function exifOf(db, r) {
  if (!r.hasPhoto) return null;
  const p = await db.get(`reportPhotos/${r.id}`);
  if (!p?.exif) return { hasGps: false, hasTime: false };
  try {
    return parseExif(b64urlDecode(p.exif.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')));
  } catch {
    return { hasGps: false, hasTime: false };
  }
}

/**
 * Scores one report and stores the result. Auto-verifies when S ≥ τ_high.
 * @returns the assessment, or null if the report is no longer pending
 */
export async function assessReport(db, reportId, { now = Date.now(), settings = {}, rescoreNeighbours = true } = {}) {
  const r = await db.get(`reports/${reportId}`);
  if (!r || r.status !== 'pending') return null;
  const t = toMs(r.createdAt) || now;
  const gh = { gh5: encode(r.lat, r.lng, 5), gh6: encode(r.lat, r.lng, 6), gh7: encode(r.lat, r.lng, 7) };
  if (!r.gh5) {
    await db.set(`reports/${reportId}`, gh, { mask: Object.keys(gh) });
    Object.assign(r, gh);
  }
  const [recent, history, exif, profile] = await Promise.all([neighbourhood(db, r), historyOf(db, r.uid), exifOf(db, r), db.get(`users/${r.uid}`)]);
  const accountCreated = profile?.createdAt instanceof Date ? profile.createdAt.getTime() : t;
  const accountAgeH = Math.max(0, (t - accountCreated) / 3600000);
  // River levels rise after the rain: use the strongest evidence seen so far within the window.
  const hyd = await hydroFor(db, r, Math.min(now, t + WINDOW_MS));
  const prevH = r.confidence?.components?.h ?? 0;
  const result = assess(r, {
    recent,
    history,
    exif,
    accountAgeH,
    hydro: { ...hyd, h: Math.max(hyd.h, prevH) },
    weights: settings.weights ?? WEIGHTS,
    tauHigh: settings.tauHigh ?? TAU_HIGH,
    tauLow: settings.tauLow ?? TAU_LOW,
  });
  const update = { confidence: { ...result, assessedAt: new Date(now) }, reporterTrust: result.reporterTrust, reporterVerified: result.reporterVerified };
  const mask = ['confidence', 'reporterTrust', 'reporterVerified'];
  if (result.decision === 'auto_verified') {
    Object.assign(update, { status: 'verified', reviewedBy: 'auto', reviewedAt: new Date(now) });
    mask.push('status', 'reviewedBy', 'reviewedAt');
  }
  await db.set(`reports/${reportId}`, update, { mask });

  // A new report can lift pending neighbours over the threshold.
  if (rescoreNeighbours) {
    for (const o of recent) {
      if (o.id !== reportId && o.status === 'pending') await assessReport(db, o.id, { now, settings, rescoreNeighbours: false });
    }
  }
  return result;
}

/**
 * Periodic sweep (every 10–15 min): re-scores pending reports inside their
 * window (river levels change) and dismisses those still below τ_low after it.
 */
export async function sweepPending(db, { now = Date.now(), settings = {} } = {}) {
  const rows = await db.runQuery({
    from: [{ collectionId: 'reports' }],
    where: eq('status', str('pending')),
    limit: 1000,
  });
  let rescored = 0;
  let dismissed = 0;
  for (const r of rows) {
    if (expired(r, now)) {
      const score = r.confidence?.score ?? 0;
      if (decide(score, settings) === 'low') {
        await db.set(`reports/${r.id}`, { status: 'rejected', reviewedBy: 'auto-dismiss', reviewedAt: new Date(now) }, { mask: ['status', 'reviewedBy', 'reviewedAt'] });
        dismissed++;
      }
      continue;
    }
    await assessReport(db, r.id, { now, settings, rescoreNeighbours: false });
    rescored++;
  }
  return { pending: rows.length, rescored, dismissed };
}
