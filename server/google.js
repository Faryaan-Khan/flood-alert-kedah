// Minimal Google/Firebase REST helpers built only on fetch + WebCrypto, so the
// same code runs on Cloudflare Workers (free plan) and on Node for local dev.
// No firebase-admin: that needs Node APIs Workers don't have, and Cloud
// Functions (where it usually runs) need the paid Blaze plan.

const enc = new TextEncoder();

export function b64url(input) {
  const bytes = typeof input === 'string' ? enc.encode(input) : new Uint8Array(input);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlDecode(str) {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

const decodeJson = (part) => JSON.parse(new TextDecoder().decode(b64urlDecode(part)));

// ---------------------------------------------------------------------------
// Service-account OAuth (JWT bearer grant)
// ---------------------------------------------------------------------------

const SCOPES = [
  'https://www.googleapis.com/auth/datastore',
  'https://www.googleapis.com/auth/firebase.messaging',
].join(' ');

let cachedToken = null; // { token, exp, email }

async function importPrivateKey(pem) {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
}

/**
 * OAuth access token. `serviceAccount` is either a service-account JSON
 * object (Cloudflare Worker, scripts) or the string 'metadata' (Cloud
 * Functions / Cloud Run, where the runtime's own identity is used).
 */
export async function getAccessToken(serviceAccount) {
  const now = Math.floor(Date.now() / 1000);
  if (serviceAccount === 'metadata') {
    if (cachedToken?.email === 'metadata' && cachedToken.exp - 60 > now) return cachedToken.token;
    const res = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', {
      headers: { 'Metadata-Flavor': 'Google' },
    });
    if (!res.ok) throw new Error(`Metadata token request failed: ${res.status}`);
    const json = await res.json();
    cachedToken = { token: json.access_token, exp: now + json.expires_in, email: 'metadata' };
    return cachedToken.token;
  }
  if (cachedToken && cachedToken.email === serviceAccount.client_email && cachedToken.exp - 60 > now) {
    return cachedToken.token;
  }
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({
      iss: serviceAccount.client_email,
      scope: SCOPES,
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  );
  const key = await importPrivateKey(serviceAccount.private_key);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(`${header}.${claims}`));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claims}.${b64url(sig)}`,
    }),
  });
  if (!res.ok) throw new Error(`OAuth token request failed: ${res.status} ${await res.text()}`);
  const json = await res.json();
  cachedToken = { token: json.access_token, exp: now + json.expires_in, email: serviceAccount.client_email };
  return cachedToken.token;
}

// ---------------------------------------------------------------------------
// Firebase ID token verification
// ---------------------------------------------------------------------------

const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let jwksCache = null; // { keys, exp }

async function getJwks() {
  if (jwksCache && jwksCache.exp > Date.now()) return jwksCache.keys;
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new Error(`Could not fetch Firebase signing keys: ${res.status}`);
  const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 3600);
  const { keys } = await res.json();
  jwksCache = { keys, exp: Date.now() + maxAge * 1000 };
  return keys;
}

/**
 * Verifies a Firebase Auth ID token and returns its claims.
 * With `emulator: true` it accepts the unsigned tokens the Auth emulator issues
 * (never enable that in production).
 */
export async function verifyIdToken(token, projectId, { emulator = false } = {}) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed token');
  const [h, p, s] = parts;
  const header = decodeJson(h);
  const claims = decodeJson(p);
  const now = Math.floor(Date.now() / 1000);

  if (!emulator) {
    if (header.alg !== 'RS256') throw new Error('Unexpected token algorithm');
    const jwk = (await getJwks()).find((k) => k.kid === header.kid);
    if (!jwk) throw new Error('Unknown signing key');
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlDecode(s), enc.encode(`${h}.${p}`));
    if (!ok) throw new Error('Bad token signature');
    if (claims.iss !== `https://securetoken.google.com/${projectId}`) throw new Error('Wrong token issuer');
  }
  if (claims.aud !== projectId) throw new Error('Wrong token audience');
  if (typeof claims.exp !== 'number' || claims.exp < now - 5) throw new Error('Token expired');
  if (!claims.sub) throw new Error('Token has no subject');
  return { ...claims, uid: claims.sub };
}

// ---------------------------------------------------------------------------
// Firestore REST
// ---------------------------------------------------------------------------

export function toValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  return { mapValue: { fields: toFields(v) } };
}

export const toFields = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, toValue(v)]));

export function fromValue(v) {
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return new Date(v.timestampValue);
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(fromValue);
  if ('mapValue' in v) return fromFields(v.mapValue.fields ?? {});
  if ('geoPointValue' in v) return v.geoPointValue;
  if ('referenceValue' in v) return v.referenceValue;
  return undefined;
}

export const fromFields = (fields = {}) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, fromValue(v)]));

export class Firestore {
  /**
   * @param {{projectId: string, emulatorHost?: string, serviceAccount?: object}} opts
   */
  constructor({ projectId, emulatorHost, serviceAccount }) {
    this.projectId = projectId;
    this.emulator = Boolean(emulatorHost);
    this.serviceAccount = serviceAccount;
    const origin = emulatorHost ? `http://${emulatorHost}` : 'https://firestore.googleapis.com';
    this.root = `${origin}/v1/projects/${projectId}/databases/(default)/documents`;
  }

  async headers() {
    // The emulator treats "Bearer owner" as an admin that bypasses rules.
    const token = this.emulator ? 'owner' : await getAccessToken(this.serviceAccount);
    return { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  }

  async get(path) {
    const res = await fetch(`${this.root}/${path}`, { headers: await this.headers() });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Firestore GET ${path}: ${res.status} ${await res.text()}`);
    const doc = await res.json();
    return { id: doc.name.split('/').pop(), ...fromFields(doc.fields) };
  }

  /** Creates or overwrites a document, or with `mask` updates only those fields. */
  async set(path, data, { mask } = {}) {
    const qs = mask ? '?' + mask.map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&') : '';
    const res = await fetch(`${this.root}/${path}${qs}`, {
      method: 'PATCH',
      headers: await this.headers(),
      body: JSON.stringify({ fields: toFields(data) }),
    });
    if (!res.ok) throw new Error(`Firestore PATCH ${path}: ${res.status} ${await res.text()}`);
    return res.json();
  }

  async runQuery(structuredQuery) {
    const res = await fetch(`${this.root}:runQuery`, {
      method: 'POST',
      headers: await this.headers(),
      body: JSON.stringify({ structuredQuery }),
    });
    if (!res.ok) throw new Error(`Firestore runQuery: ${res.status} ${await res.text()}`);
    const rows = await res.json();
    return rows.filter((r) => r.document).map((r) => ({ id: r.document.name.split('/').pop(), ...fromFields(r.document.fields) }));
  }
}

// ---------------------------------------------------------------------------
// Firebase Cloud Messaging (HTTP v1) and topic management
// ---------------------------------------------------------------------------

export async function sendFcm(projectId, serviceAccount, message, { baseUrl = 'https://fcm.googleapis.com' } = {}) {
  // A mock base URL (load tests) needs no credentials.
  const token = baseUrl === 'https://fcm.googleapis.com' ? await getAccessToken(serviceAccount) : 'mock';
  const res = await fetch(`${baseUrl}/v1/projects/${projectId}/messages:send`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ message }),
  });
  if (!res.ok) throw new Error(`FCM send failed: ${res.status} ${await res.text()}`);
  return res.json(); // { name: "projects/.../messages/..." }
}

/** Adds or removes a device token from an FCM topic (Instance ID batch API). */
export async function topicMembership(serviceAccount, { token, topic, remove = false }) {
  const access = await getAccessToken(serviceAccount);
  const res = await fetch(`https://iid.googleapis.com/iid/v1:${remove ? 'batchRemove' : 'batchAdd'}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${access}`, access_token_auth: 'true', 'content-type': 'application/json' },
    body: JSON.stringify({ to: `/topics/${topic}`, registration_tokens: [token] }),
  });
  if (!res.ok) throw new Error(`Topic ${remove ? 'unsubscribe' : 'subscribe'} failed: ${res.status} ${await res.text()}`);
  const json = await res.json();
  const err = json.results?.[0]?.error;
  if (err) throw new Error(`Topic ${remove ? 'unsubscribe' : 'subscribe'} failed: ${err}`);
  return json;
}
