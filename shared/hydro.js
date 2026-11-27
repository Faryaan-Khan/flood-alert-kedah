// River-level and rainfall evidence (the H component of the verification score).
//
// JPS (Department of Irrigation and Drainage) publishes telemetry station
// readings on Public InfoBanjir about every 15 minutes, with four river-level
// bands per station: normal, alert, warning, danger. There is no official API,
// so the system reads stations through an adapter. The repository ships a
// replay adapter over recorded/sample readings (data/hydro/); a live adapter
// only has to produce the same { stationId, ts, levelM, rain1hMm } rows.
import { haversineKm } from './geo.js';

export const STATION_RADIUS_KM = 20; // ignore stations further than this from a report
export const MAX_READING_AGE_MIN = 45; // a reading older than this (3 missed updates) is stale
export const RAIN_FULL_MM = 40; // 40 mm in one hour counts as fully supportive (very heavy rain)
export const NO_DATA_H = 0.5; // no usable station: neutral, neither for nor against

export const LEVEL_SCORE = { normal: 0.1, alert: 0.5, warning: 0.8, danger: 1.0 };

/** River-level band for a reading, from the station's thresholds (metres). */
export function levelBand(levelM, t) {
  if (!t || !Number.isFinite(levelM)) return 'normal';
  if (levelM >= t.danger) return 'danger';
  if (levelM >= t.warning) return 'warning';
  if (levelM >= t.alert) return 'alert';
  return 'normal';
}

/** Stations within STATION_RADIUS_KM, nearest first. */
export function nearbyStations(point, stations, radiusKm = STATION_RADIUS_KM) {
  return stations
    .map((s) => ({ ...s, distanceKm: haversineKm(point, s) }))
    .filter((s) => s.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

/** Latest reading at or before `atMs` that is not stale, or null. */
export function readingAt(readings, atMs, maxAgeMin = MAX_READING_AGE_MIN) {
  let best = null;
  for (const r of readings) {
    if (r.ts > atMs || atMs - r.ts > maxAgeMin * 60000) continue;
    if (!best || r.ts > best.ts) best = r;
  }
  return best;
}

/**
 * H in [0, 1]. Uses the nearest station that has a fresh reading:
 * H = max(river-level band score, rain in the last hour / RAIN_FULL_MM),
 * discounted towards neutral with distance (full weight within 5 km).
 *
 * @param point          { lat, lng } of the report
 * @param atMs           report time
 * @param stations       [{ id, lat, lng, thresholds: { alert, warning, danger } }]
 * @param readingsFor    (stationId) => readings array
 */
export function hydroEvidence(point, atMs, stations, readingsFor) {
  for (const s of nearbyStations(point, stations)) {
    const r = readingAt(readingsFor(s.id) ?? [], atMs);
    if (!r) continue;
    const band = levelBand(r.levelM, s.thresholds);
    const rain = Number.isFinite(r.rain1hMm) ? Math.min(1, r.rain1hMm / RAIN_FULL_MM) : 0;
    const raw = Math.max(LEVEL_SCORE[band], rain);
    // Distance discount: a station 20 km away says less about this street than one next door.
    const trust = s.distanceKm <= 5 ? 1 : Math.max(0, 1 - (s.distanceKm - 5) / (STATION_RADIUS_KM - 5));
    const h = NO_DATA_H + (raw - NO_DATA_H) * trust;
    return { h, stationId: s.id, band, rain1hMm: r.rain1hMm ?? null, distanceKm: s.distanceKm, readingTs: r.ts };
  }
  return { h: NO_DATA_H, stationId: null, band: null, rain1hMm: null, distanceKm: null, readingTs: null };
}
