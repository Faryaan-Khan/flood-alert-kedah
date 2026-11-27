// Automatic report verification.
//
//   S = wH·H + wC·C + wE·E + wR·R          (all components in [0, 1])
//
//   H  hydrological evidence: nearest JPS river-level / rainfall station (hydro.js)
//   C  crowd corroboration: independent nearby reports in space and time
//   E  photo evidence: EXIF GPS and capture time against the report
//   R  reporter reputation: past verified vs rejected reports
//
//   S ≥ τ_high  -> auto-verified (published without waiting for an admin)
//   S < τ_low   -> held as low confidence; auto-dismissed if still low when
//                  the corroboration window closes
//   otherwise   -> sent to an admin
//
// Scores are recomputed whenever a new report arrives nearby, so a report
// that starts uncertain can be promoted once others confirm it.
import { haversineKm } from './geo.js';
import { neighboursOf, WINDOW_MS } from './corroboration.js';

// Chosen by grid search on synthetic calibration scenarios (sim/run-verification.mjs,
// results/verification/): the most admin work saved with auto-verify precision
// ≥ 0.995 in every calibration scenario and ≤ 1% true reports dismissed.
export const WEIGHTS = Object.freeze({ h: 0.2, c: 0.6, e: 0.1, r: 0.1 });
export const TAU_HIGH = 0.65;
export const TAU_LOW = 0.3;

// Photo evidence thresholds
export const EXIF_NEAR_M = 200; // full credit when the photo was taken within 200 m
export const EXIF_FAR_M = 2000; // no credit beyond 2 km
export const EXIF_MISMATCH_KM = 5; // more than 5 km away: contradicting evidence
export const EXIF_FRESH_MIN = 30; // full credit when taken within 30 min of the report
export const EXIF_STALE_H = 6; // no credit when taken more than 6 h before
export const EXIF_OLD_H = 24; // older than a day: contradicting evidence (recycled photo)

const LEVELS = ['ankle', 'knee', 'waist'];
const lerp01 = (x, full, zero) => (x <= full ? 1 : x >= zero ? 0 : 1 - (x - full) / (zero - full));
const timeOf = (r) => {
  const t = r.createdAt;
  if (typeof t === 'number') return t;
  if (t instanceof Date) return t.getTime();
  if (t?.toMillis) return t.toMillis();
  return 0;
};

/** C: corroboration from distinct nearby reporters, weighted by water-level agreement. */
// Sybil resistance: a neighbour's report counts in proportion to how much its
// account can be trusted. Creating many fresh accounts is cheap; keeping
// accounts for days and earning verified reports is not.
export const ACCOUNT_MATURE_H = 72; // an account counts fully after 3 days
export const NEW_ACCOUNT_FLOOR = 0.2; // a brand-new account still counts a little
export const UNKNOWN_TRUST = 0.5; // report scored before trust was recorded
export const INDEPENDENT_H = 0.5; // river at "alert" band or ≥ 20 mm rain in the last hour

/** Weight in [0, 1] of one account's report as corroboration for others. */
export function accountTrust(accountAgeH, rep) {
  const age = Math.min(1, Math.max(NEW_ACCOUNT_FLOOR, (accountAgeH ?? 0) / ACCOUNT_MATURE_H));
  const record = Math.min(1, Math.max(0, 2 * (rep ?? 0.5))); // 0.5 (no history) -> 1; mostly rejected -> towards 0
  return age * record;
}

/**
 * C: corroboration from distinct nearby reporters, each weighted by its
 * account trust (report.reporterTrust, recorded when that report was scored),
 * and by water-level agreement.
 * Set `weighted: false` to count every account equally (the earlier design).
 */
export function corroborationEvidence(report, recent, { weighted = true } = {}) {
  const near = neighboursOf(report, recent);
  const byUser = new Map();
  for (const o of near) if (!byUser.has(o.uid) || timeOf(o) > timeOf(byUser.get(o.uid))) byUser.set(o.uid, o);
  const others = [...byUser.values()];
  const n = others.length;
  const w = (o) => (weighted ? (o.reporterTrust ?? UNKNOWN_TRUST) : 1);
  const nEff = others.reduce((a, o) => a + w(o), 0);
  const mine = LEVELS.indexOf(report.waterLevel);
  const agreeing = others.filter((o) => Math.abs(LEVELS.indexOf(o.waterLevel) - mine) <= 1).reduce((a, o) => a + w(o), 0);
  const agreement = nEff ? agreeing / nEff : 0;
  const verifiedNearby = others.some((o) => o.status === 'verified');
  // Neighbours whose accounts already have verified reports: hard for an attacker to fake.
  const trustedCorroborators = others.filter((o) => (o.reporterVerified ?? 0) > 0).length;
  const c = Math.min(1, (1 - Math.exp(-nEff / 2)) * (0.5 + 0.5 * agreement) + (verifiedNearby ? 0.2 : 0));
  return { c, corroborators: n, effectiveCorroborators: Math.round(nEff * 100) / 100, trustedCorroborators, agreement, verifiedNearby };
}

/** E: photo evidence from EXIF. `exif` is the parsed EXIF ({ lat, lng, takenAt, hasGps, hasTime }) or null. */
export function photoEvidence(report, exif) {
  if (!report.hasPhoto) return { e: 0, flags: [] };
  if (!exif || (!exif.hasGps && !exif.hasTime)) return { e: 0.3, flags: ['no_exif'] };
  const flags = [];
  let e = 0.3;
  if (exif.hasGps) {
    const m = haversineKm(report, exif) * 1000;
    if (m > EXIF_MISMATCH_KM * 1000) flags.push('exif_far');
    e += 0.35 * lerp01(m, EXIF_NEAR_M, EXIF_FAR_M);
  }
  if (exif.hasTime) {
    const minutesBefore = (timeOf(report) - exif.takenAt) / 60000;
    if (minutesBefore > EXIF_OLD_H * 60) flags.push('exif_old');
    // A photo "taken" well after the report was sent is also suspicious.
    const gap = minutesBefore < -10 ? Infinity : Math.max(0, minutesBefore);
    e += 0.35 * lerp01(gap, EXIF_FRESH_MIN, EXIF_STALE_H * 60);
  }
  if (flags.length) e = 0;
  return { e, flags };
}

/** R: Laplace-smoothed share of the reporter's reviewed reports that were verified. */
export function reputation(uid, history = {}) {
  const h = history[uid] ?? { verified: 0, rejected: 0 };
  return (h.verified + 1) / (h.verified + h.rejected + 2);
}

export function decide(score, { tauHigh = TAU_HIGH, tauLow = TAU_LOW } = {}) {
  if (score >= tauHigh) return 'auto_verified';
  if (score < tauLow) return 'low';
  return 'review';
}

/**
 * @param report   { id, uid, lat, lng, waterLevel, hasPhoto, createdAt, status }
 * @param ctx      { recent: reports, history, hydro: { h, ... }, exif, weights?, tauHigh?, tauLow? }
 */
export function assess(report, ctx) {
  const w = ctx.weights ?? WEIGHTS;
  const hydro = ctx.hydro ?? { h: 0.5 };
  const corr = corroborationEvidence(report, ctx.recent ?? [], { weighted: ctx.sybilWeighting ?? true });
  const photo = photoEvidence(report, ctx.exif ?? null);
  const r = reputation(report.uid, ctx.history);
  // This report's own weight when it corroborates others (stored with the report).
  const reporterTrust = accountTrust(ctx.accountAgeH, r);
  const score = w.h * hydro.h + w.c * corr.c + w.e * photo.e + w.r * r;
  const flags = [...photo.flags];
  let decision = decide(score, ctx);
  // Contradicting photo evidence always goes to a person, however high the rest.
  if (flags.length && decision === 'auto_verified') decision = 'review';
  // Independent-evidence gate: crowd reports and photos can both be produced by
  // an attacker, so auto-verification also needs something they cannot
  // easily fake: a river/rain station above normal, a neighbour whose account
  // already has verified reports, or a verified report nearby.
  const independent = hydro.h >= INDEPENDENT_H || corr.trustedCorroborators > 0 || corr.verifiedNearby || (ctx.history?.[report.uid]?.verified ?? 0) > 0;
  if ((ctx.independentGate ?? true) && decision === 'auto_verified' && !independent) {
    decision = 'review';
    flags.push('no_independent_evidence');
  }
  return {
    score: Math.round(score * 1000) / 1000,
    decision,
    components: {
      h: round3(hydro.h),
      c: round3(corr.c),
      e: round3(photo.e),
      r: round3(r),
    },
    reporterTrust: round3(reporterTrust),
    reporterVerified: ctx.history?.[report.uid]?.verified ?? 0,
    detail: {
      corroborators: corr.corroborators,
      effectiveCorroborators: corr.effectiveCorroborators,
      agreement: round3(corr.agreement),
      verifiedNearby: corr.verifiedNearby,
      stationId: hydro.stationId ?? null,
      stationBand: hydro.band ?? null,
      rain1hMm: hydro.rain1hMm ?? null,
    },
    flags,
  };
}

/** Once the corroboration window has passed, a report still below τ_low is dismissed automatically. */
export function expired(report, nowMs) {
  return nowMs - timeOf(report) > WINDOW_MS;
}

const round3 = (x) => Math.round(x * 1000) / 1000;
