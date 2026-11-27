// Alert delivery, shared by the Cloud Function (production) and the
// Cloudflare Worker (free demo). Implements the three fan-out strategies
// compared in the evaluation (see shared/fanout.js).
import { cellConditions, districtTopic, FIRESTORE_IN_MAX } from '../shared/fanout.js';
import { sendFcm } from './google.js';

const SEVERITY_LABEL = { advisory: 'Flood advisory', warning: 'Flood warning', evacuate: 'EVACUATE' };

/**
 * A function that sends one FCM v1 message.
 * mode: 'fcm' (real), 'mock' (HTTP mock server, for load tests), 'dry' (no call)
 */
export function makeSender({ mode, projectId, credentials, mockUrl }) {
  if (mode === 'dry') return async () => ({ name: 'dry-run' });
  if (mode === 'mock') return (message) => sendFcm(projectId, credentials, message, { baseUrl: mockUrl });
  return (message) => sendFcm(projectId, credentials, message);
}

async function pool(items, limit, fn) {
  let i = 0;
  let failed = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++];
      try {
        await fn(item);
      } catch {
        failed++;
      }
    }
  });
  await Promise.all(workers);
  return failed;
}

/** Device tokens registered in any of the cells (chunks of 30 for Firestore 'in'). */
export async function devicesInCells(db, cells) {
  const out = [];
  let reads = 0;
  for (let k = 0; k < cells.length; k += FIRESTORE_IN_MAX) {
    const chunk = cells.slice(k, k + FIRESTORE_IN_MAX);
    const rows = await db.runQuery({
      from: [{ collectionId: 'devices' }],
      where: {
        fieldFilter: { field: { fieldPath: 'cell' }, op: 'IN', value: { arrayValue: { values: chunk.map((c) => ({ stringValue: c })) } } },
      },
      select: { fields: [{ fieldPath: 'token' }] },
    });
    reads += Math.max(1, rows.length);
    for (const r of rows) if (r.token) out.push(r.token);
  }
  return { tokens: out, reads };
}

/**
 * Delivers one alert.
 * @returns { strategy, fcmSends, failed, firestoreReads, recipients, ms }
 */
export async function dispatchAlert({ db, send, alertId, alert, districtName, strategy, appUrl = '', concurrency = 100 }) {
  const t0 = Date.now();
  const createdAt = alert.createdAt instanceof Date ? alert.createdAt.getTime() : Date.now();
  const base = {
    notification: { title: `${SEVERITY_LABEL[alert.severity] ?? 'Flood alert'}: ${districtName ?? alert.district}`, body: alert.title },
    data: { alertId, district: alert.district, severity: alert.severity, createdAt: String(createdAt), strategy },
    android: { priority: 'high' },
    webpush: {
      headers: { Urgency: 'high', TTL: '21600' },
      notification: { requireInteraction: alert.severity === 'evacuate', tag: `alert-${alertId}` },
      ...(appUrl ? { fcm_options: { link: `${appUrl}/?alert=${alertId}` } } : {}),
    },
  };
  const cells = Array.isArray(alert.cells) ? alert.cells : [];
  let fcmSends = 0;
  let failed = 0;
  let firestoreReads = 0;
  let recipients = null;
  let messageId = null;

  if (strategy === 'district' || (strategy !== 'device' && !cells.length)) {
    const res = await send({ ...base, topic: districtTopic(alert.district) });
    messageId = res?.name ?? null;
    fcmSends = 1;
    strategy = 'district';
  } else if (strategy === 'cell') {
    const msgs = cellConditions(cells);
    failed = await pool(msgs, concurrency, (m) => send({ ...base, ...m }));
    fcmSends = msgs.length;
  } else if (strategy === 'device') {
    const { tokens, reads } = await devicesInCells(db, cells);
    firestoreReads = reads;
    recipients = tokens.length;
    failed = await pool(tokens, concurrency, (token) => send({ ...base, token }));
    fcmSends = tokens.length;
  } else {
    throw new Error(`Unknown strategy ${strategy}`);
  }
  return { strategy, fcmSends, failed, firestoreReads, recipients, messageId, ms: Date.now() - t0 };
}
