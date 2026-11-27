// Hydrological data adapter: REPLAY of recorded/sample readings.
//
// JPS Public InfoBanjir has no official API. Any adapter only needs to write
// stations/{id} and stationReadings/{stationId_ts} documents shaped like these;
// a live adapter (scraper or an official feed, with permission) can replace
// this one without touching the verification code.
//
//   node scripts/hydro-replay.mjs                 replay so the series ends now
//   node scripts/hydro-replay.mjs --start-hours 20  replay so "now" is 20 h into the series
// Targets the emulators unless GOOGLE_APPLICATION_CREDENTIALS is set (see scripts/lib/target.mjs).
import { readFileSync } from 'node:fs';
import { db, live, projectId } from './lib/target.mjs';

const args = process.argv.slice(2);
const startHours = args.includes('--start-hours') ? Number(args[args.indexOf('--start-hours') + 1]) : 20;
const stations = JSON.parse(readFileSync('data/hydro/stations-sample.json', 'utf8'));
const lines = readFileSync('data/hydro/readings-sample.csv', 'utf8').trim().split('\n').slice(1);
const now = Date.now();
const t0 = now - startHours * 3600_000;

const store = db();
console.log(`Replaying SAMPLE hydro data into ${live ? 'LIVE' : 'emulator'} ${projectId}; series starts ${startHours} h ago`);
for (const { id, ...s } of stations) await store.set(`stations/${id}`, s);
let n = 0;
for (const line of lines) {
  const [stationId, minutes, levelM, rain1hMm] = line.split(',');
  const ts = t0 + Number(minutes) * 60000;
  if (ts > now) continue; // the rest is "the future"
  if (now - ts > 6 * 3600_000) continue; // only the last 6 h are needed for verification
  await store.set(`stationReadings/${stationId}_${ts}`, { stationId, ts, levelM: Number(levelM), rain1hMm: Number(rain1hMm), sample: true });
  n++;
}
console.log(`  ${stations.length} SAMPLE stations, ${n} readings`);
