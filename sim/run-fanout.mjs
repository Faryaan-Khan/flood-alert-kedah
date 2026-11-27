// Alert fan-out study.
//
//   node sim/run-fanout.mjs            (needs the Firestore emulator for part B)
//
// Part A — targeting and cloud work (pure computation, SYNTHETIC population):
//   200,000 subscribed devices around Kedah's district centres; the 80 flood
//   events of scenario seeds 1–10. For each event and strategy: who is
//   notified, how many of them are really inside the flooded area, how many
//   FCM sends / function invocations / Firestore reads it takes.
// Part B — dispatch latency (measured): the real dispatch code
//   (server/dispatch.js) against the Firestore emulator holding the device
//   registry, with FCM replaced by an in-process mock that answers after a
//   fixed delay. Sweeps the mock FCM delay and the number of recipients.
// Part C — cost per alert: Part A work priced with list prices
//   (shared/pricing.js), using Part B's measured dispatch time as billed
//   compute time.
import http from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { districts } from '../scripts/data/kedah.js';
import { generate, rng } from './scenario.mjs';
import { cellsCoveringCircle, encode, ALERT_PRECISION } from '../shared/geohash.js';
import { haversineKm } from '../shared/geo.js';
import { plan, targeting, cost, DEVICE_BATCH } from '../shared/fanout.js';
import { PRICING } from '../shared/pricing.js';
import { dispatchAlert, makeSender } from '../server/dispatch.js';
import { Firestore } from '../server/google.js';

const OUT = 'results/fanout';
mkdirSync(OUT, { recursive: true });
const POPULATION = 200_000;
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
};

// ---------------------------------------------------------------- Part A
console.log('Part A: targeting');
const R = rng(7);
const devices = Array.from({ length: POPULATION }, (_, i) => {
  const d = districts[i % districts.length];
  let p;
  do {
    p = { lat: d.lat + R.normal(0, 5) / 110.574, lng: d.lng + R.normal(0, 5) / (111.32 * Math.cos((d.lat * Math.PI) / 180)) };
  } while (haversineKm(p, d) > 20);
  return { token: `t${i}`, district: d.id, lat: p.lat, lng: p.lng, cell: encode(p.lat, p.lng, ALERT_PRECISION) };
});
const events = SEEDS.flatMap((s) => generate(s).events.map((e) => ({ ...e, id: `${s}-${e.id}` })));
const rowsA = [];
for (const e of events) {
  const cells = cellsCoveringCircle(e.lat, e.lng, e.radiusKm, ALERT_PRECISION);
  const affected = devices.filter((d) => haversineKm(d, e) <= e.radiusKm);
  const alert = { district: e.district, cells, lat: e.lat, lng: e.lng };
  for (const strategy of ['district', 'radius25', 'cell', 'device']) {
    const p = plan(strategy, alert, devices);
    const t = targeting(p.recipients, affected);
    rowsA.push({
      event: e.id,
      radiusKm: +e.radiusKm.toFixed(2),
      cells: cells.length,
      strategy,
      recipients: t.recipients,
      affected: t.affected,
      reached: t.reached,
      precision: +t.precision.toFixed(4),
      recall: +t.recall.toFixed(4),
      overNotified: t.overNotified,
      fcmSends: p.fcmSends,
      invocations: p.invocations,
      firestoreReads: p.firestoreReads,
    });
  }
}
writeCsv(`${OUT}/targeting-per-event.csv`, rowsA);
const summaryA = {};
for (const s of ['district', 'radius25', 'cell', 'device']) {
  const r = rowsA.filter((x) => x.strategy === s);
  summaryA[s] = {
    events: r.length,
    recipientsMean: mean(r.map((x) => x.recipients)),
    precisionMean: mean(r.map((x) => x.precision)),
    recallMean: mean(r.map((x) => x.recall)),
    overNotifiedMean: mean(r.map((x) => x.overNotified)),
    fcmSendsMean: mean(r.map((x) => x.fcmSends)),
    invocationsMean: mean(r.map((x) => x.invocations)),
    firestoreReadsMean: mean(r.map((x) => x.firestoreReads)),
  };
  console.log(' ', s.padEnd(9), JSON.stringify(summaryA[s], (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v)));
}

// ---------------------------------------------------------------- Part B
console.log('Part B: dispatch latency (Firestore emulator + mock FCM)');
const PROJECT = 'demo-fanout-study';
const store = new Firestore({ projectId: PROJECT, emulatorHost: process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080' });
await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });

let fcmDelayMs = 100;
let fcmCalls = 0;
const mock = http.createServer((req, res) => {
  fcmCalls++;
  req.resume();
  const d = Math.max(1, fcmDelayMs * (0.8 + 0.4 * Math.random()));
  setTimeout(() => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ name: `projects/${PROJECT}/messages/${fcmCalls}` }));
  }, d);
});
mock.maxConnections = 10000;
await new Promise((r) => mock.listen(0, r));
const mockUrl = `http://127.0.0.1:${mock.address().port}`;
const send = makeSender({ mode: 'mock', projectId: PROJECT, mockUrl });

// Device registry for one alert area: N devices spread over K cells around Alor Setar.
async function seedDevices(n, cells) {
  const writes = [];
  for (let i = 0; i < n; i++) {
    const name = `projects/${PROJECT}/databases/(default)/documents/devices/n${n}_${i}`;
    writes.push({ update: { name, fields: { token: { stringValue: `tok_${n}_${i}` }, cell: { stringValue: cells[i % cells.length] } } } });
  }
  for (let k = 0; k < writes.length; k += 500) {
    const res = await fetch(`${store.root}:commit`, {
      method: 'POST',
      headers: await store.headers(),
      body: JSON.stringify({ writes: writes.slice(k, k + 500) }),
    });
    if (!res.ok) throw new Error(`seed failed ${res.status} ${await res.text()}`);
  }
}

const baseCells = cellsCoveringCircle(6.121, 100.368, 2.0, ALERT_PRECISION); // ≈ a 2 km-radius flood
const rowsB = [];
const RECIPIENTS = [100, 1000, 5000];
const DELAYS = [50, 100, 200];
const REPEATS = 10;
const alertBase = { district: 'kota-setar', severity: 'warning', title: 'Fan-out study', createdAt: new Date() };
for (const n of RECIPIENTS) {
  // Synthetic cell ids, unique per level, so the registry query returns exactly n devices.
  const area = baseCells.map((c) => `${c}_${n}`);
  await seedDevices(n, area);
  for (const delay of DELAYS) {
    fcmDelayMs = delay;
    for (const strategy of ['district', 'cell', 'device']) {
      const times = [];
      let last;
      for (let k = 0; k < REPEATS; k++) {
        last = await dispatchAlert({ db: store, send, alertId: `study_${n}_${delay}_${k}`, alert: { ...alertBase, cells: area }, strategy, concurrency: 100 });
        times.push(last.ms);
      }
      rowsB.push({
        recipients: n,
        cells: area.length,
        fcmDelayMs: delay,
        strategy,
        fcmSends: last.fcmSends,
        firestoreReads: last.firestoreReads,
        p50Ms: pct(times, 0.5),
        p95Ms: pct(times, 0.95),
        meanMs: +mean(times).toFixed(1),
      });
      console.log(`  n=${n} delay=${delay} ${strategy.padEnd(8)} p50=${pct(times, 0.5)} ms sends=${last.fcmSends}`);
    }
  }
}
mock.close();
writeCsv(`${OUT}/dispatch-latency.csv`, rowsB);

// ---------------------------------------------------------------- Part C
console.log('Part C: cost per alert');
// Billed compute per invocation ≈ measured dispatch time at 100 ms FCM delay.
// For the device strategy each invocation handles at most DEVICE_BATCH tokens.
const at = (strategy, n) => rowsB.find((r) => r.strategy === strategy && r.fcmDelayMs === 100 && r.recipients === n);
const perTokenSec = (at('device', 5000).meanMs - at('device', 100).meanMs) / 1000 / (5000 - 100);
const fixedSec = {
  district: at('district', 1000).meanMs / 1000,
  cell: at('cell', 1000).meanMs / 1000,
  deviceBase: at('device', 100).meanMs / 1000 - 100 * perTokenSec,
};
const rowsC = [];
for (const s of ['district', 'cell', 'device']) {
  const evs = rowsA.filter((x) => x.strategy === s);
  const usd = evs.map((x) => {
    const secPerInv =
      s === 'device' ? fixedSec.deviceBase + (x.fcmSends / Math.max(1, x.invocations - 1)) * perTokenSec : fixedSec[s];
    return cost({ invocations: x.invocations, firestoreReads: x.firestoreReads }, PRICING, { cpuSecondsPerInvocation: secPerInv }).usd;
  });
  rowsC.push({
    strategy: s,
    usdPerAlertMean: mean(usd),
    usdPer1000AlertsMean: mean(usd) * 1000,
    usdPerAlertP95: pct(usd, 0.95),
    invocationsMean: summaryA[s].invocationsMean,
    firestoreReadsMean: summaryA[s].firestoreReadsMean,
    fcmSendsMean: summaryA[s].fcmSendsMean,
  });
}
writeCsv(`${OUT}/cost-per-alert.csv`, rowsC);
writeFileSync(
  `${OUT}/summary.json`,
  JSON.stringify(
    {
      syntheticPopulation: POPULATION,
      events: events.length,
      pricing: PRICING,
      deviceBatch: DEVICE_BATCH,
      computeModel: { ...fixedSec, perTokenSec },
      targeting: summaryA,
      cost: rowsC,
    },
    null,
    2,
  ) + '\n',
);
console.table(rowsC);
process.exit(0);

function writeCsv(path, rows) {
  const cols = Object.keys(rows[0]);
  writeFileSync(path, [cols.join(','), ...rows.map((r) => cols.map((c) => (typeof r[c] === 'number' ? +r[c].toFixed(6) : r[c])).join(','))].join('\n') + '\n');
}
