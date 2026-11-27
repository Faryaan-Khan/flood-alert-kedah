// Seeds districts, SAMPLE relief centres and demo accounts.
//   npm run seed              -> local emulators
//   npm run seed -- --demo    -> also adds sample flood reports for the demo
// Against a live project: set FIREBASE_PROJECT_ID, FIREBASE_API_KEY and
// GOOGLE_APPLICATION_CREDENTIALS (service-account JSON path). Demo accounts
// are only created on the emulators.
import { districts, reliefCentres } from './data/kedah.js';
import { db, live, projectId, ensureUser } from './lib/target.mjs';

// Emulator-only demo accounts. These are test credentials for the local Auth emulator.
const DEMO_PASSWORD = 'demo-password-123';
const DEMO_ADMIN = 'admin@demo.test';
const demoResidents = Array.from({ length: 6 }, (_, i) => `resident${i + 1}@demo.test`);

const store = db();
console.log(`Seeding ${live ? 'LIVE project' : 'emulator'} ${projectId}`);

for (const { id, ...d } of districts) await store.set(`districts/${id}`, d);
console.log(`  ${districts.length} districts`);
for (const { id, ...c } of reliefCentres) await store.set(`reliefCentres/${id}`, c);
console.log(`  ${reliefCentres.length} SAMPLE relief centres`);

if (!live) {
  const admin = await ensureUser(DEMO_ADMIN, DEMO_PASSWORD);
  await store.set(`users/${admin.uid}`, { displayName: 'Demo Admin', role: 'admin', district: 'kota-setar', lang: 'en', createdAt: new Date() });
  // A second admin, to approve evacuation orders (two-person rule).
  const admin2 = await ensureUser('admin2@demo.test', DEMO_PASSWORD);
  await store.set(`users/${admin2.uid}`, { displayName: 'Demo Admin 2', role: 'admin', district: 'kota-setar', lang: 'en', createdAt: new Date() });
  const residents = [];
  for (const [i, email] of demoResidents.entries()) {
    const u = await ensureUser(email, DEMO_PASSWORD);
    residents.push(u);
    await store.set(`users/${u.uid}`, { displayName: `Demo Resident ${i + 1}`, role: 'resident', district: 'kota-setar', lang: 'en', createdAt: new Date() });
  }
  console.log(`  demo accounts: ${DEMO_ADMIN}, admin2@demo.test + ${demoResidents.length} residents (password in scripts/seed.mjs)`);

  if (process.argv.includes('--demo')) {
    // A cluster of agreeing reports near Alor Setar, plus a few isolated ones,
    // so the corroboration ranking has something to show.
    const now = Date.now();
    const spots = [
      { d: 'kota-setar', lat: 6.1235, lng: 100.3712, level: 'knee', u: 0, ago: 40 },
      { d: 'kota-setar', lat: 6.1241, lng: 100.3698, level: 'knee', u: 1, ago: 35 },
      { d: 'kota-setar', lat: 6.1229, lng: 100.3725, level: 'waist', u: 2, ago: 20, photo: true },
      { d: 'kota-setar', lat: 6.1250, lng: 100.3705, level: 'knee', u: 3, ago: 10 },
      { d: 'pendang', lat: 5.9981, lng: 100.4752, level: 'ankle', u: 4, ago: 90 },
      { d: 'baling', lat: 5.6790, lng: 100.9150, level: 'waist', u: 5, ago: 15 },
      { d: 'kuala-muda', lat: 5.6490, lng: 100.4860, level: 'knee', u: 4, ago: 200, status: 'verified' },
    ];
    for (const [i, s] of spots.entries()) {
      const at = new Date(now - s.ago * 60_000);
      await store.set(`reports/demo-${i + 1}`, {
        uid: residents[s.u].uid,
        district: s.d,
        lat: s.lat,
        lng: s.lng,
        accuracy: 15,
        waterLevel: s.level,
        note: 'SAMPLE demo report',
        hasPhoto: Boolean(s.photo),
        status: s.status ?? 'pending',
        createdAt: at,
        clientCreatedAt: at.getTime(),
      });
    }
    console.log(`  ${spots.length} SAMPLE demo reports`);
  }
}
console.log('Done.');
