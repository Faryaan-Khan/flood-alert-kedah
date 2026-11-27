// Flood-surge load test.
//
// Simulates residents opening the app during a flood: most requests read the
// active alerts and the verified-report map layer, some submit new reports.
// Load steps up through fixed concurrency levels (one k6 scenario per level)
// so throughput, p95 latency and error rate can be reported per level.
//
//   k6 run k6/flood-surge.js                          (local emulators, defaults)
//   k6 run -e LEVELS=10,50,100 -e STEP=60s k6/flood-surge.js
//
// Targets: Firestore REST API (emulator or live) and the dispatcher's public
// alert feed. Against a live Spark project, keep LEVELS/STEP small: the free
// quota is 50k reads and 20k writes per day.

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
import exec from 'k6/execution';

const PROJECT = __ENV.PROJECT_ID || 'demo-flood-alert';
const LIVE = __ENV.LIVE === 'true';
const FIRESTORE = LIVE ? 'https://firestore.googleapis.com' : `http://${__ENV.FIRESTORE_HOST || '127.0.0.1:8080'}`;
const AUTH = LIVE ? 'https://identitytoolkit.googleapis.com' : `http://${__ENV.AUTH_HOST || '127.0.0.1:9099'}/identitytoolkit.googleapis.com`;
const API_KEY = __ENV.API_KEY || 'demo-key';
const DISPATCHER = __ENV.DISPATCHER_URL || 'http://127.0.0.1:8787';
const DOCS = `${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents`;

const LEVELS = (__ENV.LEVELS || '10,25,50,100,200').split(',').map(Number);
const STEP = __ENV.STEP || '45s';
const STEP_S = parseInt(STEP, 10) * (STEP.endsWith('m') ? 60 : 1);
// Each account may submit one report per 20 s (security rules), so the pool
// must be large enough for the write rate: ~2,000 accounts for 400 VUs.
const USERS = Number(__ENV.USERS || 2000);
const WRITE_SHARE = Number(__ENV.WRITE_SHARE || 0.1);

const DISTRICTS = [
  ['kota-setar', 6.121, 100.368],
  ['kubang-pasu', 6.268, 100.421],
  ['pendang', 5.996, 100.477],
  ['yan', 5.8, 100.375],
  ['kuala-muda', 5.647, 100.488],
  ['baling', 5.677, 100.917],
];
const LEVEL_NAMES = ['ankle', 'knee', 'waist'];

export const reportsCreated = new Counter('reports_created');

const RAMP_S = 5;
// One ramping scenario: ramp to each level, then hold it for STEP. Requests
// made while holding a level are tagged with it; ramp periods are tagged "ramp".
const stages = LEVELS.flatMap((vus) => [
  { duration: `${RAMP_S}s`, target: vus },
  { duration: `${STEP_S}s`, target: vus },
]);
stages.push({ duration: `${RAMP_S}s`, target: 0 });

function currentLevel() {
  const t = (Date.now() - exec.scenario.startTime) / 1000;
  const slot = Math.floor(t / (RAMP_S + STEP_S));
  const inHold = t - slot * (RAMP_S + STEP_S) >= RAMP_S;
  return slot < LEVELS.length && inHold ? String(LEVELS[slot]) : 'ramp';
}

export const options = {
  scenarios: {
    surge: { executor: 'ramping-vus', startVUs: 0, stages, gracefulRampDown: '5s' },
  },
  thresholds: {
    http_req_failed: ['rate<0.05'],
    // Per-level sub-metrics so the summary export has one row per level.
    ...Object.fromEntries(
      LEVELS.flatMap((vus) => [
        [`http_req_duration{level:${vus}}`, ['p(95)<5000']],
        [`http_req_failed{level:${vus}}`, ['rate<1']],
        [`http_reqs{level:${vus}}`, ['count>=0']],
      ]),
    ),
    ...Object.fromEntries(
      ['read_alerts', 'read_map', 'submit_report', 'feed_json'].flatMap((n) => [
        [`http_req_duration{name:${n}}`, ['p(95)<5000']],
        ...LEVELS.map((vus) => [`http_req_duration{name:${n},level:${vus}}`, ['p(95)<5000']]),
      ]),
    ),
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

// Sign up a pool of resident accounts (Auth emulator or live) once.
export function setup() {
  const runId = Date.now();
  const users = [];
  for (let i = 0; i < USERS; i++) {
    const res = http.post(
      `${AUTH}/v1/accounts:signUp?key=${API_KEY}`,
      JSON.stringify({ email: `k6-${runId}-${i}@loadtest.test`, password: 'k6-load-test-pw', returnSecureToken: true }),
      { headers: { 'content-type': 'application/json' }, tags: { name: 'setup' } },
    );
    if (res.status !== 200) continue;
    const uid = res.json('localId');
    const token = res.json('idToken');
    // Profile document, as the app creates on first sign-in.
    http.post(
      `${DOCS}:commit`,
      JSON.stringify({
        writes: [
          {
            update: { name: `projects/${PROJECT}/databases/(default)/documents/users/${uid}`, fields: { displayName: { stringValue: 'k6' }, role: { stringValue: 'resident' } } },
            currentDocument: { exists: false },
            updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
          },
        ],
      }),
      { headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, tags: { name: 'setup' } },
    );
    users.push({ uid, token });
  }
  if (!users.length) throw new Error('Could not create load-test users. Are the emulators running?');
  return { users };
}

const fsHeaders = (token) => ({ headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } });
const tags = (name) => ({ name, level: currentLevel() });

function readActiveAlerts(token) {
  const body = {
    structuredQuery: {
      from: [{ collectionId: 'alerts' }],
      where: {
        compositeFilter: {
          op: 'AND',
          filters: [
            { fieldFilter: { field: { fieldPath: 'active' }, op: 'EQUAL', value: { booleanValue: true } } },
            { fieldFilter: { field: { fieldPath: 'approved' }, op: 'EQUAL', value: { booleanValue: true } } },
          ],
        },
      },
      orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
      limit: 50,
    },
  };
  const res = http.post(`${DOCS}:runQuery`, JSON.stringify(body), { ...fsHeaders(token), tags: tags('read_alerts') });
  check(res, { 'alerts 200': (r) => r.status === 200 });
}

function readVerifiedReports(token) {
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const body = {
    structuredQuery: {
      from: [{ collectionId: 'reports' }],
      where: {
        compositeFilter: {
          op: 'AND',
          filters: [
            { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'verified' } } },
            { fieldFilter: { field: { fieldPath: 'createdAt' }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: since } } },
          ],
        },
      },
      orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
      limit: 200,
    },
  };
  const res = http.post(`${DOCS}:runQuery`, JSON.stringify(body), { ...fsHeaders(token), tags: tags('read_map') });
  check(res, { 'map 200': (r) => r.status === 200 });
}

function submitReport(user) {
  const [district, lat, lng] = DISTRICTS[Math.floor(Math.random() * DISTRICTS.length)];
  const id = `k6${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  const name = `projects/${PROJECT}/databases/(default)/documents/reports/${id}`;
  const fields = {
    uid: { stringValue: user.uid },
    district: { stringValue: district },
    lat: { doubleValue: lat + (Math.random() - 0.5) * 0.02 },
    lng: { doubleValue: lng + (Math.random() - 0.5) * 0.02 },
    accuracy: { integerValue: '15' },
    waterLevel: { stringValue: LEVEL_NAMES[Math.floor(Math.random() * 3)] },
    hasPhoto: { booleanValue: false },
    status: { stringValue: 'pending' },
    note: { stringValue: 'k6 load test' },
    clientCreatedAt: { integerValue: String(Date.now()) },
  };
  // Commit with a server-side timestamp so the security rules (createdAt == request.time) pass.
  const body = {
    writes: [
      {
        update: { name, fields },
        currentDocument: { exists: false },
        updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
      },
      // Rate-limit stamp in the same atomic commit (security rules require it).
      {
        transform: {
          document: `projects/${PROJECT}/databases/(default)/documents/users/${user.uid}`,
          fieldTransforms: [{ fieldPath: 'lastReportAt', setToServerValue: 'REQUEST_TIME' }],
        },
      },
    ],
  };
  const res = http.post(`${DOCS}:commit`, JSON.stringify(body), { ...fsHeaders(user.token), tags: tags('submit_report') });
  if (check(res, { 'report 200': (r) => r.status === 200 })) reportsCreated.add(1);
}

function readFeed() {
  const res = http.get(`${DISPATCHER}/alerts.json`, { tags: tags('feed_json') });
  check(res, { 'feed 200': (r) => r.status === 200 });
}

export default function (data) {
  const user = data.users[exec.vu.idInTest % data.users.length];
  // Writes are every (1/WRITE_SHARE)-th iteration across the whole test, and
  // rotate through the account pool, so no account reports twice within the
  // 20 s rate limit unless the test runs faster than USERS/WRITE_SHARE/20 iterations per second.
  const i = exec.scenario.iterationInTest;
  const every = Math.max(1, Math.round(1 / WRITE_SHARE));
  const roll = Math.random();
  if (i % every === 0) submitReport(data.users[Math.floor(i / every) % data.users.length]);
  else if (roll < 0.45) readActiveAlerts(user.token);
  else if (roll < 0.85) readVerifiedReports(user.token);
  else readFeed();
  sleep(0.5 + Math.random()); // think time: 0.5–1.5 s
}

export function handleSummary(data) {
  const out = __ENV.OUT_PREFIX || 'results/raw/k6';
  delete data.setup_data; // holds the load-test users' ID tokens
  data.testConfig = {
    target: LIVE ? 'live' : 'emulator',
    project: PROJECT,
    levels: LEVELS,
    stepSeconds: STEP_S,
    users: USERS,
    writeShare: WRITE_SHARE,
    mix: { submit_report: WRITE_SHARE, read_alerts: (1 - WRITE_SHARE) * 0.45, read_map: (1 - WRITE_SHARE) * 0.4, feed_json: (1 - WRITE_SHARE) * 0.15 },
    thinkTimeSeconds: [0.5, 1.5],
  };
  return {
    [`${out}-summary.json`]: JSON.stringify(data, null, 2),
    stdout: `\nSummary written to ${out}-summary.json\n`,
  };
}
