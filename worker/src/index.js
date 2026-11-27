// Alert dispatcher: a Cloudflare Worker (free plan: 100k requests/day).
//
// It replaces a Firestore-triggered Cloud Function, which would need the
// paid Blaze plan. The admin's browser writes the alert to Firestore (rules
// check the admin role) and then calls POST /notify; this worker re-checks
// the caller, reads the alert from Firestore itself (so it only ever sends
// what is stored) and pushes it to the district's FCM topic.
//
// Routes
//   POST /notify       { alertId }                    admin only
//   POST /subscribe    { token, district, previous? } any signed-in user
//   GET  /alerts.json  ?district=                     public JSON feed
//   GET  /cap.xml      ?district=                     public CAP 1.2 Atom feed
//   GET  /cap/:id.xml                                 one CAP 1.2 alert
//   GET  /health

import { Firestore, verifyIdToken, sendFcm, topicMembership } from './google.js';
import { alertToCap, capFeed } from './cap.js';

const SEVERITY_LABEL = { advisory: 'Flood advisory', warning: 'Flood warning', evacuate: 'EVACUATE' };

export const topicFor = (district) => `district_${String(district).replace(/[^a-zA-Z0-9-_.~%]/g, '_')}`;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function config(env) {
  const projectId = env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error('FIREBASE_PROJECT_ID is not set');
  const emulatorHost = env.FIRESTORE_EMULATOR_HOST || undefined;
  const serviceAccount = env.GOOGLE_SERVICE_ACCOUNT ? JSON.parse(env.GOOGLE_SERVICE_ACCOUNT) : undefined;
  if (!emulatorHost && !serviceAccount) throw new Error('GOOGLE_SERVICE_ACCOUNT is not set');
  return {
    projectId,
    emulatorHost,
    serviceAccount,
    authEmulator: env.AUTH_EMULATOR === 'true',
    // Without credentials (local emulator runs) FCM cannot be called, so the
    // send is simulated and reported as such.
    dryRun: env.FCM_DRY_RUN === 'true' || !serviceAccount,
    appUrl: env.APP_URL || '',
    capStatus: env.CAP_STATUS || 'Test',
    allowedOrigins: (env.ALLOWED_ORIGINS || '*').split(',').map((s) => s.trim()),
    db: new Firestore({ projectId, emulatorHost, serviceAccount }),
  };
}

function cors(request, cfg) {
  const origin = request.headers.get('origin');
  const allow = cfg.allowedOrigins.includes('*') ? '*' : cfg.allowedOrigins.includes(origin) ? origin : cfg.allowedOrigins[0];
  return {
    'access-control-allow-origin': allow,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });

async function authenticate(request, cfg) {
  const header = request.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) throw new HttpError(401, 'Missing bearer token');
  try {
    return await verifyIdToken(token, cfg.projectId, { emulator: cfg.authEmulator });
  } catch (e) {
    throw new HttpError(401, e.message);
  }
}

async function readBody(request) {
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, 'Body must be JSON');
  }
}

async function notify(request, cfg) {
  const t0 = Date.now();
  const user = await authenticate(request, cfg);
  const profile = await cfg.db.get(`users/${user.uid}`);
  if (profile?.role !== 'admin') throw new HttpError(403, 'Admins only');

  const { alertId, force } = await readBody(request);
  if (typeof alertId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(alertId)) throw new HttpError(400, 'Invalid alertId');
  const alert = await cfg.db.get(`alerts/${alertId}`);
  if (!alert) throw new HttpError(404, 'Alert not found');
  if (!alert.active) throw new HttpError(409, 'Alert is no longer active');
  if (alert.notifiedAt && !force) throw new HttpError(409, 'Alert was already sent');
  const district = (await districtsById(cfg))[alert.district];
  const tChecked = Date.now();

  const title = `${SEVERITY_LABEL[alert.severity] ?? 'Flood alert'}: ${district?.name ?? alert.district}`;
  const createdAtMs = alert.createdAt instanceof Date ? alert.createdAt.getTime() : Date.now();
  const message = {
    topic: topicFor(alert.district),
    notification: { title, body: alert.title },
    data: {
      alertId,
      district: alert.district,
      severity: alert.severity,
      createdAt: String(createdAtMs),
      dispatchedAt: String(Date.now()),
    },
    android: { priority: 'high' },
    webpush: {
      headers: { Urgency: 'high', TTL: '21600' },
      notification: { requireInteraction: alert.severity === 'evacuate', tag: `alert-${alertId}` },
      ...(cfg.appUrl ? { fcm_options: { link: `${cfg.appUrl}/?alert=${alertId}` } } : {}),
    },
  };

  let messageId = 'dry-run';
  if (!cfg.dryRun) {
    const res = await sendFcm(cfg.projectId, cfg.serviceAccount, message);
    messageId = res.name;
  }
  const tSent = Date.now();

  await cfg.db.set(
    `alerts/${alertId}`,
    { notifiedAt: new Date(tSent), fcmMessageId: messageId, dispatchMs: tSent - t0, dryRun: cfg.dryRun },
    { mask: ['notifiedAt', 'fcmMessageId', 'dispatchMs', 'dryRun'] },
  );

  return json({
    ok: true,
    alertId,
    topic: message.topic,
    messageId,
    dryRun: cfg.dryRun,
    timings: { checksMs: tChecked - t0, fcmMs: tSent - tChecked, totalMs: Date.now() - t0 },
    publishToSendMs: tSent - createdAtMs,
  });
}

async function subscribe(request, cfg) {
  await authenticate(request, cfg);
  const { token, district, previous } = await readBody(request);
  if (typeof token !== 'string' || token.length < 20 || token.length > 4096) throw new HttpError(400, 'Invalid token');
  if (typeof district !== 'string' || !(await districtsById(cfg))[district]) throw new HttpError(400, 'Unknown district');
  if (cfg.dryRun) return json({ ok: true, dryRun: true, topic: topicFor(district) });
  if (typeof previous === 'string' && previous && previous !== district) {
    await topicMembership(cfg.serviceAccount, { token, topic: topicFor(previous), remove: true }).catch(() => {});
  }
  await topicMembership(cfg.serviceAccount, { token, topic: topicFor(district) });
  return json({ ok: true, topic: topicFor(district) });
}

// Public feeds are read far more often than alerts change. A short per-isolate
// cache keeps Firestore reads (50k/day on the free plan) independent of feed
// traffic: at most one query per 30 s per worker instance.
const FEED_TTL_MS = 30_000;
const memo = new Map();
async function cached(key, ttl, load) {
  const hit = memo.get(key);
  if (hit && hit.exp > Date.now()) return hit.value;
  const value = await load();
  memo.set(key, { value, exp: Date.now() + ttl });
  return value;
}

async function activeAlerts(cfg, district) {
  const rows = await cached(`alerts:${cfg.projectId}`, FEED_TTL_MS, () => queryActiveAlerts(cfg));
  const now = Date.now();
  return rows.filter(
    (a) => (!district || a.district === district) && (!a.expiresAt || new Date(a.expiresAt).getTime() > now),
  );
}

async function queryActiveAlerts(cfg) {
  return cfg.db.runQuery({
    from: [{ collectionId: 'alerts' }],
    where: { fieldFilter: { field: { fieldPath: 'active' }, op: 'EQUAL', value: { booleanValue: true } } },
    orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
    limit: 100,
  });
}

async function districtsById(cfg) {
  return cached(`districts:${cfg.projectId}`, 10 * 60_000, async () => {
    const rows = await cfg.db.runQuery({ from: [{ collectionId: 'districts' }], limit: 500 });
    return Object.fromEntries(rows.map((d) => [d.id, d]));
  });
}

async function alertsJson(url, cfg) {
  const district = url.searchParams.get('district') || undefined;
  const alerts = await activeAlerts(cfg, district);
  return json(
    {
      generatedAt: new Date().toISOString(),
      count: alerts.length,
      alerts: alerts.map((a) => ({
        id: a.id,
        district: a.district,
        severity: a.severity,
        title: a.title,
        message: a.message,
        createdAt: a.createdAt?.toISOString?.() ?? null,
        cap: `${url.origin}/cap/${a.id}.xml`,
      })),
    },
    200,
    { 'cache-control': 'public, max-age=30, s-maxage=30' },
  );
}

async function capFeedXml(url, cfg) {
  const district = url.searchParams.get('district') || undefined;
  const alerts = await activeAlerts(cfg, district);
  const body = capFeed(alerts, { selfUrl: url.href, baseUrl: url.origin });
  return new Response(body, {
    headers: { 'content-type': 'application/atom+xml; charset=utf-8', 'cache-control': 'public, max-age=30, s-maxage=30' },
  });
}

async function capOne(id, cfg) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new HttpError(400, 'Invalid alert id');
  const alert = await cfg.db.get(`alerts/${id}`);
  if (!alert) throw new HttpError(404, 'Alert not found');
  const districts = await districtsById(cfg);
  const xml = alertToCap(alert, districts[alert.district], {
    status: cfg.capStatus,
    web: cfg.appUrl ? `${cfg.appUrl}/?alert=${id}` : undefined,
  });
  return new Response(xml, {
    headers: { 'content-type': 'application/cap+xml; charset=utf-8', 'cache-control': 'public, max-age=60, s-maxage=60' },
  });
}

async function route(request, cfg) {
  const url = new URL(request.url);
  const { pathname } = url;
  if (request.method === 'GET' && pathname === '/health') return json({ ok: true, dryRun: cfg.dryRun });
  if (request.method === 'POST' && pathname === '/notify') return notify(request, cfg);
  if (request.method === 'POST' && pathname === '/subscribe') return subscribe(request, cfg);
  if (request.method === 'GET' && pathname === '/alerts.json') return alertsJson(url, cfg);
  if (request.method === 'GET' && pathname === '/cap.xml') return capFeedXml(url, cfg);
  const capMatch = /^\/cap\/([^/]+)\.xml$/.exec(pathname);
  if (request.method === 'GET' && capMatch) return capOne(capMatch[1], cfg);
  throw new HttpError(404, 'Not found');
}

export default {
  async fetch(request, env) {
    let cfg;
    try {
      cfg = config(env);
    } catch (e) {
      return json({ ok: false, error: e.message }, 500);
    }
    const corsHeaders = cors(request, cfg);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders });
    let res;
    try {
      res = await route(request, cfg);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      res = json({ ok: false, error: status === 500 ? 'Internal error' : e.message }, status);
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(corsHeaders)) out.headers.set(k, v);
    return out;
  },
};
