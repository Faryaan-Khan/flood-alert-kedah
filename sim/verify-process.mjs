// Replays a scenario through the online verification process and scores it
// against ground truth. Mirrors what the cloud functions do:
//   - score each report on arrival and re-score nearby pending reports when a new one arrives
//   - re-score all pending reports every 15 min (river levels change)
//   - after a grace period, uncertain reports go to the admin queue
//   - admins clear the queue after a delay (assumed always correct: an upper bound)
//   - low-confidence reports still low when the 3 h window closes are dismissed
import { haversineKm } from '../shared/geo.js';
import { assess, decide, TAU_HIGH, TAU_LOW, WEIGHTS } from '../shared/verification.js';
import { hydroEvidence } from '../shared/hydro.js';
import { WINDOW_MS, RADIUS_KM } from '../shared/corroboration.js';

export const PROCESS = { graceMin: 10, adminDelayMin: 20, rescoreEveryMin: 15 };

export function runProcess(sc, cfg = {}) {
  const weights = cfg.weights ?? WEIGHTS;
  const tauHigh = cfg.tauHigh ?? TAU_HIGH;
  const tauLow = cfg.tauLow ?? TAU_LOW;
  const mode = cfg.mode ?? 'auto'; // 'auto' | 'admin-only'
  const p = { ...PROCESS, ...(cfg.process ?? {}) };
  const MIN = 60000;

  const history = structuredClone(sc.history);
  const stationReadings = (id) => sc.readings.get(id) ?? [];
  const reports = sc.reports.map((r) => ({ ...r, status: 'pending', state: null, queuedAt: null, outcome: null, decidedAt: null, hMax: 0 }));
  const seen = []; // reports that have arrived
  let open = []; // arrived reports without a final outcome
  const queue = []; // { r, dueAt }
  let ri = 0;
  const end = Math.max(...reports.map((r) => r.createdAt)) + WINDOW_MS + 2 * 60 * MIN;
  const start = reports[0]?.createdAt ?? 0;

  const score = (r, now) => {
    const hAt = Math.min(now, r.createdAt + WINDOW_MS);
    const hyd = hydroEvidence(r, hAt, sc.stations, stationReadings);
    r.hMax = Math.max(r.hMax, hyd.h);
    const recent = seen.filter((o) => Math.abs(o.createdAt - r.createdAt) <= WINDOW_MS);
    const accountAgeH = sc.accountCreated ? (r.createdAt - (sc.accountCreated[r.uid] ?? r.createdAt)) / 3600000 : 1000;
    const a = assess(r, {
      recent,
      history,
      hydro: { ...hyd, h: r.hMax },
      exif: r.exif,
      weights,
      tauHigh,
      tauLow,
      accountAgeH,
      sybilWeighting: cfg.sybilWeighting ?? true,
      independentGate: cfg.independentGate ?? true,
    });
    r.score = a.score;
    r.reporterTrust = a.reporterTrust;
    r.reporterVerified = a.reporterVerified;
    r.state = a.decision;
    return a;
  };

  const finish = (r, outcome, at) => {
    r.outcome = outcome;
    r.decidedAt = at;
    if (outcome === 'auto_verified' || outcome === 'admin_verified') {
      r.status = 'verified';
      history[r.uid] ??= { verified: 0, rejected: 0 };
      history[r.uid].verified++;
    } else if (outcome === 'admin_rejected') {
      r.status = 'rejected';
      history[r.uid] ??= { verified: 0, rejected: 0 };
      history[r.uid].rejected++;
    } else {
      r.status = 'rejected'; // auto-dismissed: hidden, but not held against the reporter
    }
  };

  const consider = (r, now) => {
    if (r.outcome) return;
    if (mode === 'admin-only') {
      if (r.queuedAt == null) {
        r.queuedAt = now;
        queue.push({ r, dueAt: now + p.adminDelayMin * MIN });
      }
      return;
    }
    const a = score(r, now);
    if (a.decision === 'auto_verified') return finish(r, 'auto_verified', now);
    if (a.decision === 'review' && r.queuedAt == null && now - r.createdAt >= p.graceMin * MIN) {
      r.queuedAt = now;
      queue.push({ r, dueAt: now + p.adminDelayMin * MIN });
    }
  };

  for (let now = start; now <= end; now += MIN) {
    // arrivals
    const arrived = [];
    while (ri < reports.length && reports[ri].createdAt <= now) {
      seen.push(reports[ri]);
      arrived.push(reports[ri]);
      ri++;
    }
    open.push(...arrived);
    for (const r of arrived) {
      consider(r, now);
      // a new report can lift its neighbours
      for (const o of open) if (!o.outcome && o !== r && haversineKm(o, r) <= RADIUS_KM) consider(o, now);
    }
    const tick = (now - start) % (p.rescoreEveryMin * MIN) === 0;
    if (open.some((r) => r.outcome)) open = open.filter((r) => !r.outcome);
    for (const r of open) {
      if (r.outcome) continue;
      if (tick || now - r.createdAt === p.graceMin * MIN) consider(r, now);
      if (!r.outcome && r.queuedAt == null && now - r.createdAt > WINDOW_MS) {
        // window closed: still uncertain -> admin, still low -> dismissed
        if (mode === 'auto' && decide(r.score ?? 0, { tauHigh, tauLow }) === 'low') finish(r, 'auto_dismissed', now);
        else {
          r.queuedAt = now;
          queue.push({ r, dueAt: now + p.adminDelayMin * MIN });
        }
      }
    }
    // admin works through the queue
    for (let k = queue.length - 1; k >= 0; k--) {
      const q = queue[k];
      if (q.dueAt > now) continue;
      queue.splice(k, 1);
      if (q.r.outcome) continue; // auto-verified while waiting: no admin work
      q.r.adminReviewed = true;
      finish(q.r, q.r.truth ? 'admin_verified' : 'admin_rejected', now);
    }
  }
  return metrics(reports);
}

export function metrics(reports) {
  const n = reports.length;
  const truePos = reports.filter((r) => r.truth);
  const falses = reports.filter((r) => !r.truth);
  const auto = reports.filter((r) => r.outcome === 'auto_verified');
  const dismissed = reports.filter((r) => r.outcome === 'auto_dismissed');
  const admin = reports.filter((r) => r.adminReviewed);
  const published = reports.filter((r) => r.status === 'verified');
  const median = (xs) => {
    const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
    return s.length ? s[Math.floor(s.length / 2)] : NaN;
  };
  const latencyMin = truePos.filter((r) => r.status === 'verified').map((r) => (r.decidedAt - r.createdAt) / 60000);
  const byKind = {};
  for (const r of reports) {
    byKind[r.kind] ??= { n: 0, auto_verified: 0, auto_dismissed: 0, admin: 0 };
    byKind[r.kind].n++;
    if (r.outcome === 'auto_verified') byKind[r.kind].auto_verified++;
    if (r.outcome === 'auto_dismissed') byKind[r.kind].auto_dismissed++;
    if (r.adminReviewed) byKind[r.kind].admin++;
  }
  return {
    reports: n,
    trueReports: truePos.length,
    falseReports: falses.length,
    autoVerified: auto.length,
    autoPrecision: auto.length ? auto.filter((r) => r.truth).length / auto.length : NaN,
    autoRecall: truePos.length ? auto.filter((r) => r.truth).length / truePos.length : NaN,
    autoDismissed: dismissed.length,
    dismissPrecision: dismissed.length ? dismissed.filter((r) => !r.truth).length / dismissed.length : NaN,
    missedTrueRate: truePos.length ? dismissed.filter((r) => r.truth).length / truePos.length : NaN,
    adminReviewed: admin.length,
    adminShare: admin.length / n,
    workloadSaved: 1 - admin.length / n,
    falsePublished: published.filter((r) => !r.truth).length,
    medianMinutesToPublishTrue: median(latencyMin),
    byKind,
  };
}
