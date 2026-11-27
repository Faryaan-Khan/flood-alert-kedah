// End-to-end push latency from real devices.
//
// When a phone or browser receives an alert (FCM push or real-time listener),
// the app writes an alertReceipts document. This script joins receipts to
// their alerts and reports publish -> received latency two ways:
//   device_ms  receivedAtClient - clientCreatedAt  (device clocks; accurate if both are NTP-synced)
//   server_ms  receivedAt - createdAt              (server clock; includes the receipt upload, an upper bound)
//
//   node scripts/receipt-latency.mjs [--since 2026-11-27T00:00:00Z]
// Live: FIREBASE_PROJECT_ID and GOOGLE_APPLICATION_CREDENTIALS must be set.
import { mkdirSync, writeFileSync } from 'node:fs';
import { db, live } from './lib/target.mjs';

const args = process.argv.slice(2);
const sinceArg = args.includes('--since') ? args[args.indexOf('--since') + 1] : null;
const since = sinceArg ? new Date(sinceArg) : new Date(Date.now() - 7 * 86400_000);

const store = db();
const receipts = await store.runQuery({
  from: [{ collectionId: 'alertReceipts' }],
  where: { fieldFilter: { field: { fieldPath: 'receivedAt' }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: since.toISOString() } } },
  limit: 5000,
});

const alerts = new Map();
const rows = [];
for (const r of receipts) {
  if (!alerts.has(r.alertId)) alerts.set(r.alertId, await store.get(`alerts/${r.alertId}`));
  const a = alerts.get(r.alertId);
  if (!a) continue;
  rows.push({
    alert_id: r.alertId,
    channel: r.channel,
    device_ms: a.clientCreatedAt && r.receivedAtClient ? r.receivedAtClient - a.clientCreatedAt : NaN,
    server_ms: a.createdAt && r.receivedAt ? r.receivedAt.getTime() - a.createdAt.getTime() : NaN,
  });
}

if (!rows.length) {
  console.log('No receipts found. Publish an alert while a subscribed device has the app installed, then rerun.');
  process.exit(0);
}

const target = live ? 'live' : 'emulator';
mkdirSync('results/raw', { recursive: true });
const cols = Object.keys(rows[0]);
writeFileSync(`results/raw/receipts-${target}.csv`, [cols.join(','), ...rows.map((r) => cols.map((c) => r[c]).join(','))].join('\n') + '\n');

const summarise = (xs) => {
  const v = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const at = (p) => v[Math.min(v.length - 1, Math.ceil(p * v.length) - 1)];
  return { n: v.length, mean: Math.round(v.reduce((a, b) => a + b, 0) / v.length), p50: at(0.5), p95: at(0.95), max: v.at(-1) };
};
for (const ch of ['fcm', 'realtime']) {
  const sub = rows.filter((r) => r.channel === ch);
  if (!sub.length) continue;
  console.log(ch, { device_ms: summarise(sub.map((r) => r.device_ms)), server_ms: summarise(sub.map((r) => r.server_ms)) });
}
console.log(`Wrote results/raw/receipts-${target}.csv (${rows.length} receipts)`);
