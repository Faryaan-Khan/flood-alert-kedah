// Promotes an existing user to admin (roles can't be changed from the app).
//   node scripts/set-admin.mjs <uid>
import { db, live, projectId } from './lib/target.mjs';

const uid = process.argv[2];
if (!uid) {
  console.error('Usage: node scripts/set-admin.mjs <uid>');
  process.exit(1);
}
const store = db();
const user = await store.get(`users/${uid}`);
if (!user) {
  console.error(`No users/${uid} document. The user must sign in to the app once first.`);
  process.exit(1);
}
await store.set(`users/${uid}`, { role: 'admin' }, { mask: ['role'] });
console.log(`users/${uid} is now admin on ${live ? 'LIVE' : 'emulator'} project ${projectId}`);
