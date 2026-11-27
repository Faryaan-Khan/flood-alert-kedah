import { describe, expect, it } from 'vitest';
import { encode, bounds, center, withNeighbours, cellsCoveringCircle, polygon, inCells } from '../../shared/geohash.js';
import { buildApp1, parseExif, extractApp1 } from '../../shared/exif.js';
import { hydroEvidence, levelBand, readingAt, NO_DATA_H } from '../../shared/hydro.js';
import { assess, photoEvidence, corroborationEvidence, reputation, decide, accountTrust, WEIGHTS, TAU_HIGH, TAU_LOW } from '../../shared/verification.js';
import { plan, targeting, cellConditions, cost } from '../../shared/fanout.js';
import { PRICING } from '../../shared/pricing.js';
import { chooseSafeRoute, floodedCellsOnRoute } from '../../shared/routing.js';
import { alertToCap } from '../../shared/cap.js';
import { haversineKm } from '../../shared/geo.js';

const T = Date.UTC(2026, 10, 27, 2, 0, 0);
const AS = { lat: 6.121, lng: 100.368 }; // Alor Setar

describe('geohash', () => {
  it('encodes a known point', () => {
    expect(encode(57.64911, 10.40744, 11)).toBe('u4pruydqqvj'); // reference value from the geohash spec examples
  });
  it('round-trips through bounds and centre', () => {
    const h = encode(AS.lat, AS.lng, 7);
    const b = bounds(h);
    expect(AS.lat).toBeGreaterThanOrEqual(b.south);
    expect(AS.lat).toBeLessThanOrEqual(b.north);
    expect(encode(center(h).lat, center(h).lng, 7)).toBe(h);
  });
  it('precision 6 cells are about 1.2 km x 0.6 km in Kedah', () => {
    const b = bounds(encode(AS.lat, AS.lng, 6));
    const w = haversineKm({ lat: b.south, lng: b.west }, { lat: b.south, lng: b.east });
    const h = haversineKm({ lat: b.south, lng: b.west }, { lat: b.north, lng: b.west });
    expect(w).toBeGreaterThan(1.0);
    expect(w).toBeLessThan(1.3);
    expect(h).toBeGreaterThan(0.5);
    expect(h).toBeLessThan(0.7);
  });
  it('has 9 cells with neighbours', () => {
    expect(withNeighbours(encode(AS.lat, AS.lng, 6))).toHaveLength(9);
  });
  it('covers a circle: every point within the radius falls in a returned cell', () => {
    const cells = cellsCoveringCircle(AS.lat, AS.lng, 1.5, 6);
    for (let a = 0; a < 360; a += 30) {
      const p = { lat: AS.lat + (1.4 / 110.574) * Math.sin((a * Math.PI) / 180), lng: AS.lng + (1.4 / 110.6) * Math.cos((a * Math.PI) / 180) };
      expect(inCells(p.lat, p.lng, cells)).toBe(true);
    }
    expect(inCells(AS.lat + 0.1, AS.lng, cells)).toBe(false);
  });
  it('produces closed polygons', () => {
    const p = polygon(encode(AS.lat, AS.lng, 6));
    expect(p).toHaveLength(5);
    expect(p[0]).toEqual(p[4]);
  });
});

describe('EXIF', () => {
  it('writes and reads GPS and capture time', () => {
    const app1 = buildApp1({ lat: 6.12345, lng: 100.36789, takenAt: T });
    const e = parseExif(app1);
    expect(e.hasGps).toBe(true);
    expect(e.lat).toBeCloseTo(6.12345, 4);
    expect(e.lng).toBeCloseTo(100.36789, 4);
    expect(e.takenAt).toBe(T);
  });
  it('finds the APP1 segment inside a JPEG', () => {
    const app1 = buildApp1({ lat: 6.1, lng: 100.3 });
    const jpeg = new Uint8Array([0xff, 0xd8, ...app1, 0xff, 0xda, 0, 2]);
    expect(extractApp1(jpeg)).toEqual(app1);
    expect(parseExif(jpeg).hasGps).toBe(true);
  });
  it('handles photos without EXIF and garbage', () => {
    expect(parseExif(new Uint8Array([0xff, 0xd8, 0xff, 0xda]))).toEqual({ hasGps: false, hasTime: false });
    expect(parseExif(new Uint8Array([1, 2, 3]))).toEqual({ hasGps: false, hasTime: false });
  });
});

describe('hydrological evidence', () => {
  const station = { id: 's1', lat: AS.lat, lng: AS.lng, thresholds: { alert: 3, warning: 3.6, danger: 4.2 } };
  it('maps levels to bands', () => {
    expect(levelBand(2.0, station.thresholds)).toBe('normal');
    expect(levelBand(3.7, station.thresholds)).toBe('warning');
    expect(levelBand(5, station.thresholds)).toBe('danger');
  });
  it('ignores stale readings', () => {
    expect(readingAt([{ ts: T - 60 * 60000 }], T)).toBeNull();
    expect(readingAt([{ ts: T - 10 * 60000 }], T)).not.toBeNull();
  });
  it('uses the river band or heavy rain, whichever is stronger', () => {
    const at = (levelM, rain1hMm) => hydroEvidence(AS, T, [station], () => [{ ts: T - 5 * 60000, levelM, rain1hMm }]).h;
    expect(at(2, 0)).toBeCloseTo(0.1);
    expect(at(4.5, 0)).toBeCloseTo(1);
    expect(at(2, 40)).toBeCloseTo(1);
  });
  it('is neutral with no station nearby', () => {
    expect(hydroEvidence({ lat: 1.5, lng: 110 }, T, [station], () => []).h).toBe(NO_DATA_H);
  });
});

describe('verification score', () => {
  const r = (id, uid, extra = {}) => ({ id, uid, lat: AS.lat, lng: AS.lng, waterLevel: 'knee', hasPhoto: false, createdAt: T, status: 'pending', ...extra });
  it('weights sum to 1 and thresholds are ordered', () => {
    expect(WEIGHTS.h + WEIGHTS.c + WEIGHTS.e + WEIGHTS.r).toBeCloseTo(1);
    expect(TAU_LOW).toBeLessThan(TAU_HIGH);
    expect(decide(0.9)).toBe('auto_verified');
    expect(decide(0.5)).toBe('review');
    expect(decide(0.1)).toBe('low');
  });
  it('a lone report with no evidence stays low', () => {
    const a = assess(r('a', 'u1'), { recent: [], hydro: { h: 0.1 } });
    expect(a.decision).toBe('low');
  });
  it('rising river + several agreeing neighbours + a matching photo auto-verifies', () => {
    const me = r('a', 'u1', { hasPhoto: true });
    const est = { reporterTrust: 1 }; // established accounts
    const recent = [me, r('b', 'u2', est), r('c', 'u3', est), r('d', 'u4', est), r('e', 'u5', est)];
    const exif = parseExif(buildApp1({ lat: AS.lat + 0.0005, lng: AS.lng, takenAt: T - 5 * 60000 }));
    const a = assess(me, { recent, hydro: { h: 0.8 }, exif });
    expect(a.score).toBeGreaterThanOrEqual(TAU_HIGH);
    expect(a.decision).toBe('auto_verified');
  });
  it('photo evidence: credit for matching EXIF, zero and a flag for recycled or far-away photos', () => {
    const me = r('a', 'u1', { hasPhoto: true });
    expect(photoEvidence(me, parseExif(buildApp1({ lat: AS.lat, lng: AS.lng, takenAt: T - 60000 }))).e).toBeCloseTo(1);
    const old = photoEvidence(me, parseExif(buildApp1({ lat: AS.lat, lng: AS.lng, takenAt: T - 3 * 86400000 })));
    expect(old.e).toBe(0);
    expect(old.flags).toContain('exif_old');
    const far = photoEvidence(me, parseExif(buildApp1({ lat: 5.4, lng: 100.5, takenAt: T })));
    expect(far.flags).toContain('exif_far');
    expect(photoEvidence(me, { hasGps: false, hasTime: false }).e).toBeCloseTo(0.3);
  });
  it('contradicting photo evidence never auto-verifies', () => {
    const me = r('a', 'u1', { hasPhoto: true });
    const recent = [me, r('b', 'u2'), r('c', 'u3'), r('d', 'u4'), r('e', 'u5'), r('f', 'u6', { status: 'verified' })];
    const exif = parseExif(buildApp1({ lat: 5.4, lng: 100.5, takenAt: T }));
    expect(assess(me, { recent, hydro: { h: 1 }, exif, history: { u1: { verified: 9, rejected: 0 } } }).decision).toBe('review');
  });
  it('corroboration counts each neighbour once and rewards agreement', () => {
    const me = r('a', 'u1');
    const c1 = corroborationEvidence(me, [me, r('b', 'u2'), r('b2', 'u2')]);
    expect(c1.corroborators).toBe(1);
    const disagree = corroborationEvidence({ ...me, waterLevel: 'ankle' }, [me, r('b', 'u2', { waterLevel: 'waist' })]);
    expect(disagree.c).toBeLessThan(c1.c);
  });
  it('fresh accounts count much less as corroboration (Sybil resistance)', () => {
    const me = r('a', 'u1');
    const sybils = Array.from({ length: 10 }, (_, i) => r(`s${i}`, `sy${i}`, { reporterTrust: accountTrust(1, 0.5) }));
    const locals = Array.from({ length: 3 }, (_, i) => r(`l${i}`, `lo${i}`, { reporterTrust: accountTrust(24 * 30, 0.8) }));
    const withSybils = corroborationEvidence(me, [me, ...sybils]);
    expect(withSybils.effectiveCorroborators).toBeCloseTo(2, 1);
    expect(corroborationEvidence(me, [me, ...locals]).c).toBeGreaterThan(withSybils.c);
    expect(corroborationEvidence(me, [me, ...sybils], { weighted: false }).c).toBeGreaterThan(withSybils.c);
  });
  it('account trust grows with age and track record', () => {
    expect(accountTrust(0, 0.5)).toBeCloseTo(0.2);
    expect(accountTrust(72, 0.5)).toBe(1);
    expect(accountTrust(720, 0.2)).toBeCloseTo(0.4);
  });
  it('reputation is Laplace-smoothed', () => {
    expect(reputation('x')).toBe(0.5);
    expect(reputation('x', { x: { verified: 3, rejected: 1 } })).toBeCloseTo(4 / 6);
  });
});

describe('fan-out', () => {
  const devices = [
    { token: 'in1', district: 'kota-setar', lat: AS.lat, lng: AS.lng },
    { token: 'in2', district: 'kota-setar', lat: AS.lat + 0.002, lng: AS.lng },
    { token: 'out', district: 'kota-setar', lat: AS.lat + 0.08, lng: AS.lng },
    { token: 'other', district: 'yan', lat: 5.8, lng: 100.375 },
  ];
  const cells = cellsCoveringCircle(AS.lat, AS.lng, 0.5, 6);
  const alert = { district: 'kota-setar', cells, ...AS };
  it('district topic reaches the whole district with one send', () => {
    const p = plan('district', alert, devices);
    expect(p.fcmSends).toBe(1);
    expect(p.recipients.map((d) => d.token)).toEqual(['in1', 'in2', 'out']);
  });
  it('cell topics reach only the flooded cells', () => {
    const p = plan('cell', alert, devices);
    expect(p.recipients.map((d) => d.token).sort()).toEqual(['in1', 'in2']);
    expect(p.fcmSends).toBe(Math.ceil(cells.length / 5));
    expect(targeting(p.recipients, devices.slice(0, 2)).precision).toBe(1);
  });
  it('per-device sends one message and reads one registry entry per device', () => {
    const p = plan('device', alert, devices);
    expect(p.fcmSends).toBe(2);
    expect(p.firestoreReads).toBe(2);
  });
  it('groups at most 5 topics per FCM condition', () => {
    const conds = cellConditions(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(conds).toHaveLength(2);
    expect(conds[0].condition.split('||')).toHaveLength(5);
    expect(conds[1]).toEqual({ topic: 'cell_f' });
  });
  it('prices invocations, compute and reads', () => {
    const c = cost({ invocations: 1e6, firestoreReads: 1e5 }, PRICING, { cpuSecondsPerInvocation: 0 });
    expect(c.usd).toBeCloseTo(PRICING.perMillionInvocations + PRICING.firestorePer100kReads);
  });
});

describe('safe routing', () => {
  const flooded = new Set([encode(6.13, 100.37, 7)]);
  const through = { centre: { name: 'A' }, durationS: 300, distanceM: 2000, coords: [[100.37, 6.12], [100.37, 6.14]] };
  const around = { centre: { name: 'A' }, durationS: 420, distanceM: 2600, coords: [[100.37, 6.12], [100.38, 6.12], [100.38, 6.14]] };
  it('detects flooded cells along a route', () => {
    expect(floodedCellsOnRoute(through.coords, flooded)).toHaveLength(1);
    expect(floodedCellsOnRoute(around.coords, flooded)).toHaveLength(0);
  });
  it('prefers the longer safe route over the shorter flooded one', () => {
    const best = chooseSafeRoute([through, around], flooded);
    expect(best.route.durationS).toBe(around.durationS);
    expect(best.blocked).toBe(false);
  });
  it('falls back to the least-flooded route with a warning', () => {
    expect(chooseSafeRoute([through], flooded).blocked).toBe(true);
  });
});

describe('CAP with street-level cells', () => {
  it('emits one polygon and one geohash geocode per cell', () => {
    const cells = cellsCoveringCircle(AS.lat, AS.lng, 0.5, 6);
    const xml = alertToCap({ id: 'x', district: 'kota-setar', severity: 'warning', title: 't', message: 'm', createdAt: new Date(T), active: true, cells }, { name: 'Kota Setar', state: 'Kedah', ...AS });
    expect(xml.match(/<polygon>/g)).toHaveLength(cells.length);
    expect(xml.match(/<valueName>geohash<\/valueName>/g)).toHaveLength(cells.length);
    expect(xml).not.toContain('<circle>');
  });
});
