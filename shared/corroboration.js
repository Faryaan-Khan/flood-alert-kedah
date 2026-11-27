import { haversineKm } from './geo.js';

/**
 * Crowd-corroboration score for pending flood reports.
 *
 * Citizen-science flood apps collect reports but leave validation to a person
 * reading them one by one. Here each pending report gets a 0–100 score from
 * signals that are free to compute in the browser, and the admin queue is
 * sorted by it, so the reports most likely to be real are checked first:
 *
 *  - independent corroboration: other residents reporting within RADIUS_KM
 *    and WINDOW_MS (diminishing returns, so 10 reports is not 10x one)
 *  - agreement: how many of those report the same or an adjacent water level
 *  - evidence: a photo is attached
 *  - reporter trust: the reporter's past verified/rejected record
 *    (Laplace-smoothed, so a new user starts neutral at 0.5)
 *  - context: an already-verified report nearby
 */
export const RADIUS_KM = 1.0;
export const WINDOW_MS = 3 * 60 * 60 * 1000;

export const WEIGHTS = Object.freeze({
  corroboration: 45,
  agreement: 15,
  photo: 10,
  trust: 20,
  verifiedNearby: 10,
});

const LEVELS = ['ankle', 'knee', 'waist'];
const levelIndex = (l) => LEVELS.indexOf(l);

const timeOf = (r) => {
  const t = r.createdAt;
  if (t == null) return 0;
  if (typeof t === 'number') return t;
  if (t instanceof Date) return t.getTime();
  if (typeof t.toMillis === 'function') return t.toMillis();
  return 0;
};

/** Reports by other users close to `r` in space and time (rejected ones ignored). */
export function neighboursOf(r, all) {
  const t = timeOf(r);
  return all.filter(
    (o) =>
      o.id !== r.id &&
      o.uid !== r.uid &&
      o.status !== 'rejected' &&
      Math.abs(timeOf(o) - t) <= WINDOW_MS &&
      haversineKm(r, o) <= RADIUS_KM,
  );
}

export function trustOf(uid, history = {}) {
  const h = history[uid] ?? { verified: 0, rejected: 0 };
  return (h.verified + 1) / (h.verified + h.rejected + 2);
}

/**
 * @param r        the report being scored
 * @param all      recent reports (any status) to compare against
 * @param history  { [uid]: { verified, rejected } } past review outcomes per reporter
 * @returns { score, corroborators, agreement, trust, verifiedNearby, priority }
 */
export function scoreReport(r, all, history = {}) {
  const near = neighboursOf(r, all);
  // One vote per person: several reports from the same neighbour count once.
  const byUser = new Map();
  for (const o of near) {
    const prev = byUser.get(o.uid);
    if (!prev || timeOf(o) > timeOf(prev)) byUser.set(o.uid, o);
  }
  const others = [...byUser.values()];
  const n = others.length;

  const corroboration = 1 - Math.exp(-n / 2);
  const myLevel = levelIndex(r.waterLevel);
  const agreement =
    n === 0 ? 0 : others.filter((o) => Math.abs(levelIndex(o.waterLevel) - myLevel) <= 1).length / n;
  const trust = trustOf(r.uid, history);
  const verifiedNearby = others.some((o) => o.status === 'verified');

  const score =
    WEIGHTS.corroboration * corroboration +
    WEIGHTS.agreement * agreement +
    WEIGHTS.photo * (r.hasPhoto ? 1 : 0) +
    WEIGHTS.trust * trust +
    WEIGHTS.verifiedNearby * (verifiedNearby ? 1 : 0);

  const rounded = Math.round(score);
  return {
    score: rounded,
    corroborators: n,
    agreement,
    trust,
    verifiedNearby,
    priority: rounded >= 60 ? 'high' : rounded >= 35 ? 'medium' : 'low',
  };
}

/** Pending reports sorted for the admin: highest score first, then deeper water, then oldest. */
export function rankPending(all, history = {}) {
  return all
    .filter((r) => r.status === 'pending')
    .map((r) => ({ ...r, corroboration: scoreReport(r, all, history) }))
    .sort(
      (a, b) =>
        b.corroboration.score - a.corroboration.score ||
        levelIndex(b.waterLevel) - levelIndex(a.waterLevel) ||
        timeOf(a) - timeOf(b),
    );
}

/** Per-reporter review history, derived from reviewed reports. */
export function historyFrom(reports) {
  const h = {};
  for (const r of reports) {
    if (r.status !== 'verified' && r.status !== 'rejected') continue;
    h[r.uid] ??= { verified: 0, rejected: 0 };
    h[r.uid][r.status] += 1;
  }
  return h;
}
