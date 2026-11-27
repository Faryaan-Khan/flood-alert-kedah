// PRODUCTION profile (Firebase Blaze, pay-as-you-go): Cloud Functions 2nd gen.
//
// The same core as the free demo's Cloudflare Worker, triggered by Firestore
// instead of by the browser:
//   assessOnReport   reports/{id} created  -> score, auto-verify if S ≥ τ_high
//   dispatchOnAlert  alerts/{id} created   -> fan out to FCM (cell topics by default)
//   sweep            every 10 minutes      -> re-score pending reports, dismiss stale low ones
//   api              HTTPS                 -> /alerts.json, /cap.xml, /cap/:id.xml, /subscribe, /assess, /notify
// Credentials come from the function's own service account (metadata server).
// Run `npm run prepare-shared` (copies the shared core into lib/) before deploying.
import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onRequest } from 'firebase-functions/v2/https';
import { setGlobalOptions } from 'firebase-functions/v2';
import { Firestore } from './lib/server/google.js';
import { assessReport, sweepPending } from './lib/server/assess.js';
import { dispatchAlert, makeSender } from './lib/server/dispatch.js';
import { STRATEGIES } from './lib/shared/fanout.js';
import worker from './lib/worker/src/index.js';

setGlobalOptions({ region: 'asia-southeast1', memory: '256MiB', maxInstances: 100 });

const projectId = process.env.GCLOUD_PROJECT ?? process.env.GCP_PROJECT;
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
const credentials = emulatorHost ? undefined : 'metadata';
const db = new Firestore({ projectId, emulatorHost, serviceAccount: credentials });
const fcmMode = process.env.FCM_MOCK_URL ? 'mock' : emulatorHost ? 'dry' : 'fcm';
const send = makeSender({ mode: fcmMode, projectId, credentials, mockUrl: process.env.FCM_MOCK_URL });
const DEFAULT_FANOUT = STRATEGIES.includes(process.env.DEFAULT_FANOUT) ? process.env.DEFAULT_FANOUT : 'cell';

export const assessOnReport = onDocumentCreated('reports/{id}', async (event) => {
  await assessReport(db, event.params.id);
});

export const dispatchOnAlert = onDocumentCreated('alerts/{id}', (event) => deliver(event.params.id));

// Two-person rule: an evacuation order is sent when a second admin approves it.
export const dispatchOnApproval = onDocumentUpdated('alerts/{id}', async (event) => {
  if (event.data.before.data()?.approved === false && event.data.after.data()?.approved === true) await deliver(event.params.id);
});

async function deliver(alertId) {
  const alert = await db.get(`alerts/${alertId}`);
  if (!alert?.active || alert.notifiedAt || alert.approved === false) return;
  const t0 = Date.now();
  const district = await db.get(`districts/${alert.district}`);
  const strategy = STRATEGIES.includes(alert.strategy) ? alert.strategy : DEFAULT_FANOUT;
  const r = await dispatchAlert({ db, send, alertId, alert, districtName: district?.name, strategy, appUrl: process.env.APP_URL ?? '' });
  await db.set(
    `alerts/${alertId}`,
    {
      notifiedAt: new Date(),
      dispatchMs: Date.now() - t0,
      dryRun: fcmMode !== 'fcm',
      delivery: { strategy: r.strategy, fcmSends: r.fcmSends, failed: r.failed, firestoreReads: r.firestoreReads, recipients: r.recipients },
    },
    { mask: ['notifiedAt', 'dispatchMs', 'dryRun', 'delivery'] },
  );
}

export const sweep = onSchedule('every 10 minutes', async () => {
  console.log('sweep', JSON.stringify(await sweepPending(db)));
});

// The HTTP API reuses the Worker's request handler unchanged.
const env = {
  FIREBASE_PROJECT_ID: projectId,
  FIRESTORE_EMULATOR_HOST: emulatorHost,
  AUTH_EMULATOR: process.env.FUNCTIONS_EMULATOR === 'true' ? 'true' : 'false',
  GOOGLE_RUNTIME_CREDENTIALS: 'metadata',
  APP_URL: process.env.APP_URL ?? '',
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS ?? '*',
  CAP_STATUS: process.env.CAP_STATUS ?? 'Test',
  DEFAULT_FANOUT,
  FCM_MOCK_URL: process.env.FCM_MOCK_URL,
};
export const api = onRequest({ cors: false }, async (req, res) => {
  const url = `https://${req.get('host')}${req.originalUrl}`;
  const request = new Request(url, {
    method: req.method,
    headers: Object.fromEntries(Object.entries(req.headers).filter(([k]) => !['content-length', 'connection', 'transfer-encoding'].includes(k))),
    body: ['GET', 'HEAD'].includes(req.method) ? undefined : req.rawBody,
  });
  const response = await worker.fetch(request, env);
  res.status(response.status);
  response.headers.forEach((v, k) => res.set(k, v));
  res.send(Buffer.from(await response.arrayBuffer()));
});
