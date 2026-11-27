// Fake-report (Sybil) attack experiment. SYNTHETIC data.
//
//   node sim/run-sybil.mjs   (after run-verification.mjs, which chooses the settings)
//
// Into each normal-mix test scenario (seeds 1–10) an attacker injects k fake
// reports from k accounts at one place with no flooding, all within 30 min.
// Attacker profiles:
//   fresh          accounts created 0.5–6 h before, no photos
//   fresh+exif     same, with forged photo EXIF that matches the fake reports
//   aged+exif      accounts prepared 4–10 days earlier (no history), forged EXIF
// Defences compared:
//   none           every account counts equally, no independent-evidence gate
//   trust          neighbours weighted by account age and record
//   trust+gate     plus: auto-verify needs a station above normal, a neighbour
//                  with verified history, or a verified report nearby (in use)
// Success for the attacker = at least one fake report auto-verified (it would
// appear on the public map without a person checking it).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { generate, rng } from './scenario.mjs';
import { runProcess } from './verify-process.mjs';
import { haversineKm } from '../shared/geo.js';
import { buildApp1, parseExif } from '../shared/exif.js';
import { districts } from '../scripts/data/kedah.js';

const OUT = 'results/security';
mkdirSync(OUT, { recursive: true });
const { chosen } = JSON.parse(readFileSync('results/verification/summary.json', 'utf8'));
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const SIZES = [3, 5, 10, 20, 50];
const PROFILES = ['fresh', 'fresh+exif', 'aged+exif'];
const DEFENCES = {
  none: { sybilWeighting: false, independentGate: false },
  trust: { sybilWeighting: true, independentGate: false },
  'trust+gate': { sybilWeighting: true, independentGate: true },
};
const H = 3600_000;

function inject(sc, seed, k, profile) {
  const R = rng(seed * 7919 + k);
  // A spot at least 5 km from every flood, at a random time.
  let spot;
  do {
    const d = R.pick(districts);
    spot = { lat: d.lat + R.normal(0, 0.05), lng: d.lng + R.normal(0, 0.05) };
  } while (sc.events.some((e) => haversineKm(e, spot) < 5));
  const t = sc.T0 + R.uniform(4, 40) * H;
  const history = { ...sc.history };
  const accountCreated = { ...sc.accountCreated };
  const fakes = [];
  for (let i = 0; i < k; i++) {
    const uid = `atk${i}`;
    history[uid] = { verified: 0, rejected: 0 };
    const at = t + R.uniform(0, 30) * 60000;
    accountCreated[uid] = profile.startsWith('aged') ? at - R.uniform(4, 10) * 24 * H : at - R.uniform(0.5, 6) * H;
    const p = { lat: spot.lat + R.normal(0, 0.002), lng: spot.lng + R.normal(0, 0.002) };
    const forged = profile.endsWith('exif');
    fakes.push({
      id: `atk_${i}`,
      uid,
      lat: p.lat,
      lng: p.lng,
      waterLevel: 'waist',
      hasPhoto: forged,
      exif: forged ? parseExif(buildApp1({ lat: p.lat, lng: p.lng, takenAt: at - 60000 })) : null,
      createdAt: at,
      truth: false,
      kind: 'attack',
      status: 'pending',
    });
  }
  const reports = [...sc.reports, ...fakes].sort((a, b) => a.createdAt - b.createdAt);
  return { ...sc, history, accountCreated, reports };
}

const rows = [];
const base = new Map(SEEDS.map((s) => [s, generate(s, { coordinatedClusters: 0 })]));
for (const profile of PROFILES)
  for (const k of SIZES)
    for (const [defence, flags] of Object.entries(DEFENCES)) {
      let successes = 0;
      let autoVerifiedFakes = 0;
      let adminFakes = 0;
      let trueRecall = 0;
      for (const seed of SEEDS) {
        const m = runProcess(inject(base.get(seed), seed, k, profile), { ...chosen, ...flags });
        const a = m.byKind.attack;
        if (a.auto_verified > 0) successes++;
        autoVerifiedFakes += a.auto_verified;
        adminFakes += a.admin;
        trueRecall += m.autoRecall;
      }
      rows.push({
        profile,
        accounts: k,
        defence,
        attackSuccessRate: successes / SEEDS.length,
        fakesAutoVerifiedShare: autoVerifiedFakes / (k * SEEDS.length),
        fakesSentToAdminShare: adminFakes / (k * SEEDS.length),
        trueReportsAutoVerified: trueRecall / SEEDS.length,
      });
      console.log(profile.padEnd(11), String(k).padStart(3), defence.padEnd(11), JSON.stringify(rows.at(-1), (key, v) => (typeof v === 'number' ? +v.toFixed(3) : v)));
    }
const cols = Object.keys(rows[0]);
writeFileSync(`${OUT}/sybil-attack.csv`, [cols.join(','), ...rows.map((r) => cols.map((c) => (typeof r[c] === 'number' ? +r[c].toFixed(4) : r[c])).join(','))].join('\n') + '\n');
writeFileSync(`${OUT}/sybil-attack.json`, JSON.stringify({ syntheticData: true, seeds: SEEDS, sizes: SIZES, profiles: PROFILES, defences: DEFENCES, chosen, rows }, null, 2) + '\n');
console.log(`Wrote ${OUT}/sybil-attack.csv`);
