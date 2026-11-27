// Verification experiment. SYNTHETIC data (sim/scenario.mjs), seeded.
//
//   node sim/run-verification.mjs
//
// 1. Calibration on seeds 101–105: choose weights and thresholds that save
//    the most admin work while keeping auto-verify precision ≥ 0.97 and
//    missed true reports (auto-dismissed) ≤ 1%.
// 2. Test on unseen seeds 1–10 with the chosen settings, against baselines
//    (admin reviews everything; corroboration only) and ablations (each
//    component removed, remaining weights rescaled).
// 3. τ_high sweep on the test seeds (precision vs coverage trade-off).
// Writes results/verification/*.csv|json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { generate } from './scenario.mjs';
import { runProcess } from './verify-process.mjs';

const OUT = 'results/verification';
mkdirSync(OUT, { recursive: true });
// Seeds below 1000 use the normal mix; seeds ≥ 1000 the hard mix (≈4x more
// false reports, incl. coordinated fake clusters). Calibration uses both.
const HARD = { pranks: 300, mistakenPerRainEpisode: 25, coordinatedClusters: 8 };
const CAL = [101, 102, 103, 1101, 1102, 1103];
const TEST = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const TEST_HARD = TEST.map((s) => 1000 + s);
const MIN_PRECISION = 0.995; // in every calibration scenario
const MAX_MISSED = 0.01;

const scenarios = new Map();
const sc = (seed) => {
  if (!scenarios.has(seed)) scenarios.set(seed, seed >= 1000 ? generate(seed - 1000, HARD) : generate(seed));
  return scenarios.get(seed);
};
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => {
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};
const KEYS = ['autoPrecision', 'autoRecall', 'workloadSaved', 'missedTrueRate', 'dismissPrecision', 'falsePublished', 'medianMinutesToPublishTrue'];

function evaluate(seeds, cfg) {
  const runs = seeds.map((s) => runProcess(sc(s), cfg));
  const agg = {};
  for (const k of KEYS) {
    const v = runs.map((r) => (Number.isFinite(r[k]) ? r[k] : k === 'autoPrecision' || k === 'dismissPrecision' ? 1 : 0));
    agg[k] = { mean: mean(v), sd: sd(v), min: Math.min(...v), max: Math.max(...v) };
  }
  agg.reports = mean(runs.map((r) => r.reports));
  agg.falseShare = mean(runs.map((r) => r.falseReports / r.reports));
  const kinds = {};
  for (const r of runs)
    for (const [k, v] of Object.entries(r.byKind)) {
      kinds[k] ??= { n: 0, auto_verified: 0, auto_dismissed: 0, admin: 0 };
      for (const f of Object.keys(kinds[k])) kinds[k][f] += v[f];
    }
  agg.byKind = kinds;
  return { agg, runs };
}

const feasible = (a) => a.autoPrecision.min >= MIN_PRECISION && a.missedTrueRate.max <= MAX_MISSED;

// ---- 1. Calibration -------------------------------------------------------
const weightGrid = [];
for (let h = 1; h <= 6; h++)
  for (let c = 1; c <= 6; c++)
    for (let e = 1; e <= 6; e++) {
      const r = 10 - h - c - e;
      if (r >= 1) weightGrid.push({ h: h / 10, c: c / 10, e: e / 10, r: r / 10 });
    }
const tauHighs = [0.55, 0.6, 0.65, 0.7, 0.75];
const tauLows = [0.25, 0.3, 0.35];
console.log(`Calibrating ${weightGrid.length} weight sets × ${tauHighs.length * tauLows.length} threshold pairs on seeds ${CAL.join(',')}`);
// Settings are evaluated in parallel worker threads (one slice per CPU core).
const settings = weightGrid.flatMap((w) => tauHighs.flatMap((tauHigh) => tauLows.map((tauLow) => ({ weights: w, tauHigh, tauLow }))));
const nWorkers = Math.max(1, Math.min(availableParallelism() - 2, 16));
const calRows = [];
await Promise.all(
  Array.from({ length: nWorkers }, (_, k) => {
    const slice = settings.filter((_, i) => i % nWorkers === k);
    return new Promise((resolve, reject) => {
      const w = new Worker(new URL('./cal-worker.mjs', import.meta.url), { workerData: { configs: slice, seeds: CAL, hard: HARD } });
      w.on('message', (row) => {
        calRows.push({ ...row, feasible: row.precisionMin >= MIN_PRECISION && row.missedMax <= MAX_MISSED });
        process.stdout.write(`  ${calRows.length}/${settings.length} settings evaluated   `);
      });
      w.on('error', reject);
      w.on('exit', resolve);
    });
  }),
);
calRows.sort((a, b) => a.h - b.h || a.c - b.c || a.e - b.e || a.tauHigh - b.tauHigh || a.tauLow - b.tauLow);
let best = calRows.filter((r) => r.feasible).sort((a, b) => b.workloadSaved - a.workloadSaved)[0] ?? null;
console.log();
if (!best) {
  // Nothing met both constraints: take the most precise setting, then the most work saved.
  best = [...calRows].sort((a, b) => b.precisionMin - a.precisionMin || b.workloadSaved - a.workloadSaved)[0];
  console.log('No setting met the constraints; using the most precise one.');
}
writeCsv(`${OUT}/calibration.csv`, calRows);
const chosen = { weights: { h: best.h, c: best.c, e: best.e, r: best.r }, tauHigh: best.tauHigh, tauLow: best.tauLow };
console.log('Chosen:', JSON.stringify(chosen));

// ---- 2. Test --------------------------------------------------------------
const configs = {
  'Admin reviews all': { mode: 'admin-only' },
  'Corroboration only': { weights: { h: 0, c: 1, e: 0, r: 0 }, tauHigh: chosen.tauHigh, tauLow: chosen.tauLow },
  'Full score (chosen)': chosen,
};
const rescale = (drop) => {
  const w = { ...chosen.weights, [drop]: 0 };
  const s = w.h + w.c + w.e + w.r;
  return { weights: { h: w.h / s, c: w.c / s, e: w.e / s, r: w.r / s }, tauHigh: chosen.tauHigh, tauLow: chosen.tauLow };
};
const ablations = { 'without H (river/rain)': rescale('h'), 'without C (corroboration)': rescale('c'), 'without E (photo EXIF)': rescale('e'), 'without R (reputation)': rescale('r') };

const testRows = [];
const summary = { syntheticData: true, hardMix: HARD, calibrationSeeds: CAL, testSeeds: { normal: TEST, hard: TEST_HARD }, constraints: { MIN_PRECISION, MAX_MISSED }, chosen, results: {} };
for (const [mix, seeds] of [['normal', TEST], ['hard', TEST_HARD]])
for (const [name, cfg] of Object.entries({ ...configs, ...ablations })) {
  const { agg } = evaluate(seeds, cfg);
  summary.results[`${mix}: ${name}`] = agg;
  testRows.push({
    mix,
    config: name,
    reports_mean: agg.reports.toFixed(0),
    false_share: agg.falseShare.toFixed(3),
    auto_precision: agg.autoPrecision.mean.toFixed(3),
    auto_precision_min: agg.autoPrecision.min.toFixed(3),
    auto_recall: agg.autoRecall.mean.toFixed(3),
    workload_saved: agg.workloadSaved.mean.toFixed(3),
    workload_saved_sd: agg.workloadSaved.sd.toFixed(3),
    missed_true_rate: agg.missedTrueRate.mean.toFixed(4),
    false_published: agg.falsePublished.mean.toFixed(2),
    median_min_to_publish_true: agg.medianMinutesToPublishTrue.mean.toFixed(1),
  });
  console.log(name.padEnd(28), testRows.at(-1));
}
writeCsv(`${OUT}/test-results.csv`, testRows);

// ---- 3. τ_high sweep --------------------------------------------------------
const sweep = [];
for (let t = 0.5; t <= 0.951; t += 0.05) {
  const { agg } = evaluate([...TEST, ...TEST_HARD], { ...chosen, tauHigh: +t.toFixed(2), tauLow: Math.min(chosen.tauLow, +t.toFixed(2) - 0.05) });
  sweep.push({ tauHigh: +t.toFixed(2), autoPrecision: agg.autoPrecision.mean, autoRecall: agg.autoRecall.mean, workloadSaved: agg.workloadSaved.mean, missedTrueRate: agg.missedTrueRate.mean });
}
writeCsv(`${OUT}/tau-sweep.csv`, sweep);
summary.tauSweep = sweep;
writeFileSync(`${OUT}/summary.json`, JSON.stringify(summary, null, 2) + '\n');
console.log(`Wrote ${OUT}/`);

function writeCsv(path, rows) {
  const cols = Object.keys(rows[0]);
  writeFileSync(path, [cols.join(','), ...rows.map((r) => cols.map((c) => (typeof r[c] === 'number' ? +r[c].toFixed(4) : r[c])).join(','))].join('\n') + '\n');
}
