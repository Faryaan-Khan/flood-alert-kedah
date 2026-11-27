// Worker thread for run-verification.mjs: evaluates a slice of calibration settings.
import { parentPort, workerData } from 'node:worker_threads';
import { generate } from './scenario.mjs';
import { runProcess } from './verify-process.mjs';

const { configs, seeds, hard } = workerData;
const scenarios = seeds.map((s) => (s >= 1000 ? generate(s - 1000, hard) : generate(s)));
const fin = (x, d) => (Number.isFinite(x) ? x : d);
for (const cfg of configs) {
  const runs = scenarios.map((sc) => runProcess(sc, cfg));
  parentPort.postMessage({
    ...cfg.weights,
    tauHigh: cfg.tauHigh,
    tauLow: cfg.tauLow,
    precisionMin: Math.min(...runs.map((r) => fin(r.autoPrecision, 1))),
    missedMax: Math.max(...runs.map((r) => fin(r.missedTrueRate, 0))),
    workloadSaved: runs.reduce((a, r) => a + r.workloadSaved, 0) / runs.length,
    falsePublishedMean: runs.reduce((a, r) => a + r.falsePublished, 0) / runs.length,
  });
}
