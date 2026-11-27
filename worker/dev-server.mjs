// Runs the Worker's fetch handler on Node for local development against the
// Firebase emulators. FCM is simulated (dry run) unless real credentials are set.
import http from 'node:http';
import worker from './src/index.js';

const env = {
  FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID ?? 'demo-flood-alert',
  FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080',
  AUTH_EMULATOR: process.env.AUTH_EMULATOR ?? 'true',
  FCM_DRY_RUN: process.env.FCM_DRY_RUN ?? 'true',
  GOOGLE_SERVICE_ACCOUNT: process.env.GOOGLE_SERVICE_ACCOUNT,
  APP_URL: process.env.APP_URL ?? 'http://localhost:5173',
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS ?? '*',
  CAP_STATUS: process.env.CAP_STATUS ?? 'Test',
};
const port = Number(process.env.PORT ?? 8787);

http
  .createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const headers = { ...req.headers };
    for (const h of ['connection', 'transfer-encoding', 'content-length', 'keep-alive']) delete headers[h];
    const request = new Request(`http://${req.headers.host}${req.url}`, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
    });
    const response = await worker.fetch(request, env);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  })
  .listen(port, () => console.log(`dispatcher (dev) on http://localhost:${port}  project=${env.FIREBASE_PROJECT_ID}`));
