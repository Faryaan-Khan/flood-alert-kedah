// Alert dispatcher: a Cloudflare Worker (free plan: 100k requests/day).
//
// It replaces a Firestore-triggered Cloud Function, which would need the
// paid Blaze plan. The admin's browser writes the alert to Firestore (rules
// check the admin role) and then calls POST /notify; this worker re-checks
// the caller, reads the alert from Firestore itself (so it only ever sends
// what is stored) and pushes it to the district's FCM topic.
//
// Routes
//   POST /notify       { alertId, strategy? }          admin only; strategy: district | cell | device
//   POST /subscribe    { token, district, lat?, lng? } signed-in user; registers device and topics
//   POST /assess       { reportId }                    signed-in user; scores a report server-side
//   POST /sweep                                        admin; re-scores pending reports (also on cron)
//   GET  /alerts.json  ?district=                     public JSON feed
//   GET  /cap.xml      ?district=                     public CAP 1.2 Atom feed
//   GET  /cap/:id.xml                                 one CAP 1.2 alert
//   GET  /health

import { Firestore, verifyIdToken, topicMembership } from '../../server/google.js';
import { dispatchAlert, makeSender } from '../../server/dispatch.js';
import { assessReport, sweepPending } from '../../server/assess.js';
import { STRATEGIES, cellTopic } from '../../shared/fanout.js';
import { encode, ALERT_PRECISION } from '../../shared/geohash.js';
import { verifyAppCheck, rateLimiter, clientIp, signBody, SECURITY_HEADERS } from '../../server/security.js';

// Limits per instance. Per IP they are loose, because many phones share one
// address behind mobile carrier NAT; per signed-in account they are tight.
const writeLimit = rateLimiter({ capacity: 120, refillPerSec: 2 }); // POST per IP
const readLimit = rateLimiter({ capacity: 600, refillPerSec: 10 }); // GET per IP (feeds are cached anyway)
const userLimit = rateLimiter({ capacity: 10, refillPerSec: 1 / 6 }); // POST per account: 10/min
const MAX_BODY_BYTES = 32 * 1024;
import { alertToCap, capFeed } from '../../shared/cap.js';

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
  // A service-account key (Worker secret) or, on Cloud Functions, the runtime's own identity.
  const serviceAccount = env.GOOGLE_SERVICE_ACCOUNT
    ? JSON.parse(env.GOOGLE_SERVICE_ACCOUNT)
    : env.GOOGLE_RUNTIME_CREDENTIALS === 'metadata' && !env.FIRESTORE_EMULATOR_HOST
      ? 'metadata'
      : undefined;
  if (!emulatorHost && !serviceAccount) throw new Error('GOOGLE_SERVICE_ACCOUNT is not set');
  const fcmMode = env.FCM_MOCK_URL ? 'mock' : env.FCM_DRY_RUN === 'true' || !serviceAccount ? 'dry' : 'fcm';
  return {
    projectId,
    emulatorHost,
    serviceAccount,
    authEmulator: env.AUTH_EMULATOR === 'true',
    // fcm: real sends. mock: an HTTP mock of FCM (load tests). dry: no call (local emulators).
    fcmMode,
    defaultFanout: STRATEGIES.includes(env.DEFAULT_FANOUT) ? env.DEFAULT_FANOUT : 'cell',
    // Hardening switches (see docs/security.md)
    appCheckRequired: env.APPCHECK_REQUIRED === 'true',
    // Only for load tests that simulate thousands of users from one machine.
    rateLimits: env.RATE_LIMITS !== 'off',
    projectNumber: env.FIREBASE_PROJECT_NUMBER,
    adminMfaRequired: env.ADMIN_MFA_REQUIRED === 'true',
    signingKey: env.CAP_SIGNING_KEY,
    publicKey: env.CAP_PUBLIC_KEY,
    appUrl: env.APP_URL || '',
    capStatus: env.CAP_STATUS || 'Test',
    allowedOrigins: (env.ALLOWED_ORIGINS || '*').split(',').map((s) => s.trim()),
    db: new Firestore({ projectId, emulatorHost, serviceAccount }),
    send: makeSender({ mode: fcmMode, projectId, credentials: serviceAccount, mockUrl: env.FCM_MOCK_URL }),
  };
}

function cors(request, cfg) {
  const origin = request.headers.get('origin');
  const allow = cfg.allowedOrigins.includes('*') ? '*' : cfg.allowedOrigins.includes(origin) ? origin : cfg.allowedOrigins[0];
  return {
    'access-control-allow-origin': allow,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type, x-firebase-appcheck',
    'access-control-expose-headers': 'x-feed-signature',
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
  let user;
  try {
    user = await verifyIdToken(token, cfg.projectId, { emulator: cfg.authEmulator });
  } catch (e) {
    throw new HttpError(401, e.message);
  }
  if (cfg.rateLimits) {
    const limit = userLimit(user.uid);
    if (!limit.ok) throw Object.assign(new HttpError(429, 'Too many requests from this account'), { retryAfterS: limit.retryAfterS });
  }
  return user;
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
  await requireAdmin(user, cfg);

  const { alertId, force, strategy: requested } = await readBody(request);
  if (typeof alertId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(alertId)) throw new HttpError(400, 'Invalid alertId');
  const alert = await cfg.db.get(`alerts/${alertId}`);
  if (!alert) throw new HttpError(404, 'Alert not found');
  if (!alert.active) throw new HttpError(409, 'Alert is no longer active');
  if (alert.notifiedAt && !force) throw new HttpError(409, 'Alert was already sent');
  // Two-person rule: an evacuation order is sent only after a second admin approves it.
  if (alert.approved === false) throw new HttpError(409, 'Awaiting approval by a second admin');
  const strategy = STRATEGIES.includes(requested) ? requested : STRATEGIES.includes(alert.strategy) ? alert.strategy : cfg.defaultFanout;
  const district = (await districtsById(cfg))[alert.district];
  const tChecked = Date.now();

  const result = await dispatchAlert({
    db: cfg.db,
    send: cfg.send,
    alertId,
    alert,
    districtName: district?.name,
    strategy,
    appUrl: cfg.appUrl,
  });
  const tSent = Date.now();
  const createdAtMs = alert.createdAt instanceof Date ? alert.createdAt.getTime() : tSent;

  await cfg.db.set(
    `alerts/${alertId}`,
    {
      notifiedAt: new Date(tSent),
      fcmMessageId: result.messageId ?? cfg.fcmMode,
      dispatchMs: tSent - t0,
      dryRun: cfg.fcmMode !== 'fcm',
      delivery: {
        strategy: result.strategy,
        fcmSends: result.fcmSends,
        failed: result.failed,
        firestoreReads: result.firestoreReads,
        recipients: result.recipients,
      },
    },
    { mask: ['notifiedAt', 'fcmMessageId', 'dispatchMs', 'dryRun', 'delivery'] },
  );

  return json({
    ok: true,
    alertId,
    topic: result.strategy === 'district' ? topicFor(alert.district) : `${(alert.cells ?? []).length} cells`,
    strategy: result.strategy,
    fcmSends: result.fcmSends,
    failed: result.failed,
    firestoreReads: result.firestoreReads,
    recipients: result.recipients,
    dryRun: cfg.fcmMode !== 'fcm',
    fcmMode: cfg.fcmMode,
    timings: { checksMs: tChecked - t0, fcmMs: tSent - tChecked, totalMs: Date.now() - t0 },
    publishToSendMs: tSent - createdAtMs,
  });
}

async function subscribe(request, cfg) {
  const user = await authenticate(request, cfg);
  const { token, district, previous, lat, lng, previousCell } = await readBody(request);
  if (typeof token !== 'string' || token.length < 20 || token.length > 4096) throw new HttpError(400, 'Invalid token');
  if (typeof district !== 'string' || !(await districtsById(cfg))[district]) throw new HttpError(400, 'Unknown district');
  const hasPos = Number.isFinite(lat) && Number.isFinite(lng) && lat > 0.5 && lat < 7.6 && lng > 99.5 && lng < 119.5;
  const cell = hasPos ? encode(lat, lng, ALERT_PRECISION) : null;
  // Device registry for the per-device strategy. Position is kept only as a ~1 km cell.
  const key = await sha256Hex(token);
  await cfg.db.set(`devices/${key}`, { token, uid: user.uid, district, cell, updatedAt: new Date() });
  if (cfg.fcmMode === 'fcm') {
    if (typeof previous === 'string' && previous && previous !== district) {
      await topicMembership(cfg.serviceAccount, { token, topic: topicFor(previous), remove: true }).catch(() => {});
    }
    if (typeof previousCell === 'string' && previousCell && previousCell !== cell) {
      await topicMembership(cfg.serviceAccount, { token, topic: cellTopic(previousCell), remove: true }).catch(() => {});
    }
    await topicMembership(cfg.serviceAccount, { token, topic: topicFor(district) });
    if (cell) await topicMembership(cfg.serviceAccount, { token, topic: cellTopic(cell) });
  }
  return json({ ok: true, topics: [topicFor(district), ...(cell ? [cellTopic(cell)] : [])], cell, dryRun: cfg.fcmMode !== 'fcm' });
}

async function assessRoute(request, cfg) {
  await authenticate(request, cfg);
  const { reportId } = await readBody(request);
  if (typeof reportId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(reportId)) throw new HttpError(400, 'Invalid reportId');
  const result = await assessReport(cfg.db, reportId);
  return json({ ok: true, reportId, result });
}

async function requireAdmin(user, cfg) {
  const profile = await cfg.db.get(`users/${user.uid}`);
  if (profile?.role !== 'admin') throw new HttpError(403, 'Admins only');
  // With Identity Platform MFA enabled, admin actions need a second factor in this sign-in.
  if (cfg.adminMfaRequired && !user.firebase?.sign_in_second_factor) throw new HttpError(403, 'Admin actions need two-factor sign-in');
  return profile;
}

async function sweepRoute(request, cfg) {
  const user = await authenticate(request, cfg);
  await requireAdmin(user, cfg);
  return json({ ok: true, ...(await sweepPending(cfg.db)) });
}

async function sha256Hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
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
    (a) => a.approved !== false && (!district || a.district === district) && (!a.expiresAt || new Date(a.expiresAt).getTime() > now),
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
        cells: a.cells ?? [],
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
  if (!alert || alert.approved === false) throw new HttpError(404, 'Alert not found');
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
  if (request.method === 'GET' && pathname === '/.well-known/feed-signing-key.json') {
    if (!cfg.publicKey) throw new HttpError(404, 'Feeds are not signed on this deployment');
    return json(JSON.parse(cfg.publicKey), 200, { 'cache-control': 'public, max-age=3600' });
  }
  if (request.method === 'GET' && pathname === '/health') return json({ ok: true, fcmMode: cfg.fcmMode, defaultFanout: cfg.defaultFanout });
  if (request.method === 'POST' && pathname === '/notify') return notify(request, cfg);
  if (request.method === 'POST' && pathname === '/subscribe') return subscribe(request, cfg);
  if (request.method === 'POST' && pathname === '/assess') return assessRoute(request, cfg);
  if (request.method === 'POST' && pathname === '/sweep') return sweepRoute(request, cfg);
  if (request.method === 'GET' && pathname === '/alerts.json') return alertsJson(url, cfg);
  if (request.method === 'GET' && pathname === '/cap.xml') return capFeedXml(url, cfg);
  const capMatch = /^\/cap\/([^/]+)\.xml$/.exec(pathname);
  if (request.method === 'GET' && capMatch) return capOne(capMatch[1], cfg);
  throw new HttpError(404, 'Not found');
}

export default {
  // Cron trigger (wrangler.toml): the free-plan stand-in for a scheduled Cloud Function.
  async scheduled(_event, env, ctx) {
    const cfg = config(env);
    ctx.waitUntil(sweepPending(cfg.db).then((r) => console.log('sweep', JSON.stringify(r))));
  },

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
      const limit = cfg.rateLimits ? (request.method === 'POST' ? writeLimit : readLimit)(clientIp(request)) : { ok: true };
      if (!limit.ok) {
        throw Object.assign(new HttpError(429, 'Too many requests'), { retryAfterS: limit.retryAfterS });
      }
      if (request.method === 'POST') {
        if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) throw new HttpError(413, 'Request too large');
        if (cfg.appCheckRequired) {
          try {
            await verifyAppCheck(request.headers.get('x-firebase-appcheck'), cfg.projectNumber);
          } catch (e) {
            throw new HttpError(401, `App Check failed: ${e.message}`);
          }
        }
      }
      res = await route(request, cfg);
      // Sign public feed bodies so consumers can detect forged or altered alerts.
      const signable = request.method === 'GET' && cfg.signingKey && /(\.xml|\.json)$/.test(new URL(request.url).pathname) && res.status === 200;
      if (signable) {
        const body = await res.text();
        const sig = await signBody(body, cfg.signingKey);
        const kid = JSON.parse(cfg.signingKey).kid ?? 'feed';
        res = new Response(body, { status: res.status, headers: res.headers });
        res.headers.set('x-feed-signature', `ed25519;kid=${kid};sig=${sig}`);
      }
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      res = json({ ok: false, error: status === 500 ? 'Internal error' : e.message }, status, e.retryAfterS ? { 'retry-after': String(e.retryAfterS) } : {});
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(corsHeaders)) out.headers.set(k, v);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
    return out;
  },
};
