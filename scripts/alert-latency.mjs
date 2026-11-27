// Measures end-to-end alert latency.
//
// For each trial an admin client publishes an alert exactly as the web app
// does (Firestore write, then POST /notify to the dispatcher), while a second,
// independent resident client listens for active alerts. Both run on this
// machine, so one clock times every step:
//
//   write_ack_ms         publish -> Firestore acknowledged the write
//   realtime_ms          publish -> resident client received the alert (real-time listener)
//   notify_ms            publish -> dispatcher confirmed the FCM send (dry run on emulators)
//   dispatch_ms          time spent inside the dispatcher (auth checks + FCM call)
//
// FCM delivery to a phone is measured separately from receipts the app logs
// (scripts/receipt-latency.mjs), because it needs a real device.
//
//   node scripts/alert-latency.mjs [--trials 50]
// Live: FIREBASE_PROJECT_ID, FIREBASE_API_KEY, DISPATCHER_URL, ADMIN_EMAIL,
//       ADMIN_PASSWORD, RESIDENT_EMAIL, RESIDENT_PASSWORD, LIVE=true
import { mkdirSync, writeFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth';
import {
  getFirestore,
  connectFirestoreEmulator,
  collection,
  addDoc,
  updateDoc,
  doc,
  onSnapshot,
  query,
  where,
  serverTimestamp,
} from 'firebase/firestore';

const live = process.env.LIVE === 'true';
const args = process.argv.slice(2);
const trials = Number(args[args.indexOf('--trials') + 1] || 50) || 50;
// Warm-up trials open connections and load code paths; they are run but not recorded.
const warmup = args.includes('--warmup') ? Number(args[args.indexOf('--warmup') + 1]) : 3;
const projectId = process.env.FIREBASE_PROJECT_ID || 'demo-flood-alert';
const dispatcher = (process.env.DISPATCHER_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
const creds = {
  admin: [process.env.ADMIN_EMAIL || 'admin@demo.test', process.env.ADMIN_PASSWORD || 'demo-password-123'],
  resident: [process.env.RESIDENT_EMAIL || 'resident1@demo.test', process.env.RESIDENT_PASSWORD || 'demo-password-123'],
};
const districts = ['kota-setar', 'kubang-pasu', 'pendang', 'yan', 'kuala-muda', 'baling'];

function client(name) {
  const app = initializeApp({ apiKey: process.env.FIREBASE_API_KEY || 'demo-key', projectId, authDomain: `${projectId}.firebaseapp.com` }, name);
  const auth = getAuth(app);
  const db = getFirestore(app);
  if (!live) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  return { auth, db };
}

const now = () => performance.timeOrigin + performance.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
const stats = (xs) => {
  const v = xs.filter((x) => Number.isFinite(x));
  if (!v.length) return null;
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
  return { n: v.length, mean: +mean.toFixed(1), sd: +sd.toFixed(1), min: +Math.min(...v).toFixed(1), p50: +pct(v, 50).toFixed(1), p95: +pct(v, 95).toFixed(1), max: +Math.max(...v).toFixed(1) };
};

const admin = client('admin');
const resident = client('resident');
await signInWithEmailAndPassword(admin.auth, ...creds.admin);
await signInWithEmailAndPassword(resident.auth, ...creds.resident);

// Resident side: record when each alert first arrives from the server.
const arrivals = new Map();
const waiters = new Map();
const unsub = onSnapshot(query(collection(resident.db, 'alerts'), where('active', '==', true), where('approved', '==', true)), (snap) => {
  const t = now();
  for (const ch of snap.docChanges()) {
    if (ch.type !== 'added' || arrivals.has(ch.doc.id)) continue;
    arrivals.set(ch.doc.id, t);
    waiters.get(ch.doc.id)?.(t);
  }
});
const arrival = (id, timeoutMs = 15000) =>
  arrivals.has(id)
    ? Promise.resolve(arrivals.get(id))
    : new Promise((resolve) => {
        waiters.set(id, resolve);
        setTimeout(() => resolve(NaN), timeoutMs);
      });
await sleep(1500); // let the listener attach and load existing alerts

const rows = [];
console.log(`Running ${trials} trials against ${live ? 'LIVE' : 'emulator'} project ${projectId}`);
for (let i = -warmup; i < trials; i++) {
  const t0 = now();
  const ref = await addDoc(collection(admin.db, 'alerts'), {
    district: districts[(i + warmup) % districts.length],
    severity: 'advisory',
    title: i < 0 ? 'Latency warm-up' : `Latency test ${i + 1}`,
    message: 'Automated latency measurement. Not a real alert.',
    active: true,
    approved: true,
    createdBy: admin.auth.currentUser.uid,
    createdAt: serverTimestamp(),
    clientCreatedAt: Date.now(),
  });
  const tAck = now();
  const realtime = arrival(ref.id);

  const token = await admin.auth.currentUser.getIdToken();
  const res = await fetch(`${dispatcher}/notify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ alertId: ref.id }),
  });
  const body = await res.json().catch(() => ({}));
  const tNotify = now();
  const tRealtime = await realtime;

  if (i < 0) {
    await updateDoc(doc(admin.db, 'alerts', ref.id), { active: false, endedAt: serverTimestamp(), endedBy: admin.auth.currentUser.uid });
    continue;
  }
  rows.push({
    trial: i + 1,
    alert_id: ref.id,
    write_ack_ms: +(tAck - t0).toFixed(1),
    realtime_ms: +(tRealtime - t0).toFixed(1),
    notify_ms: +(tNotify - t0).toFixed(1),
    dispatch_ms: body.timings?.totalMs ?? NaN,
    fcm_call_ms: body.timings?.fcmMs ?? NaN,
    notify_ok: res.ok,
    dry_run: body.dryRun ?? null,
  });
  process.stdout.write(`\r  trial ${i + 1}/${trials}  realtime ${rows.at(-1).realtime_ms} ms  notify ${rows.at(-1).notify_ms} ms   `);
  await updateDoc(doc(admin.db, 'alerts', ref.id), { active: false, endedAt: serverTimestamp(), endedBy: admin.auth.currentUser.uid });
  await sleep(300);
}
unsub();
console.log();

const target = live ? 'live' : 'emulator';
mkdirSync('results/raw', { recursive: true });
const cols = Object.keys(rows[0]);
writeFileSync(`results/raw/alert-latency-${target}.csv`, [cols.join(','), ...rows.map((r) => cols.map((c) => r[c]).join(','))].join('\n') + '\n');
const summary = {
  target,
  projectId,
  trials,
  warmupTrials: warmup,
  generatedAt: new Date().toISOString(),
  dryRunFcm: rows.every((r) => r.dry_run),
  failedNotifies: rows.filter((r) => !r.notify_ok).length,
  ms: Object.fromEntries(['write_ack_ms', 'realtime_ms', 'notify_ms', 'dispatch_ms', 'fcm_call_ms'].map((k) => [k, stats(rows.map((r) => r[k]))])),
};
writeFileSync(`results/raw/alert-latency-${target}-summary.json`, JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary.ms, null, 2));
process.exit(0);
