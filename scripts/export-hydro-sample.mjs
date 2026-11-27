// Writes the SAMPLE station list and a 48 h recorded-style reading series
// (from simulation scenario seed 1) to data/hydro/, for the replay adapter.
import { writeFileSync } from 'node:fs';
import { generate } from '../sim/scenario.mjs';

const sc = generate(Number(process.argv[2] ?? 1));
writeFileSync('data/hydro/stations-sample.json', JSON.stringify(sc.stations, null, 2) + '\n');
const rows = ['stationId,minutesFromStart,levelM,rain1hMm'];
for (const [id, list] of sc.readings) for (const r of list) rows.push(`${id},${(r.ts - sc.T0) / 60000},${r.levelM},${r.rain1hMm}`);
writeFileSync('data/hydro/readings-sample.csv', rows.join('\n') + '\n');
console.log(`${sc.stations.length} stations, ${rows.length - 1} readings`);
