// Abuse and tampering defences for the API (Worker and Cloud Function).
//   - Firebase App Check: only the genuine app (reCAPTCHA-attested) may call write endpoints
//   - per-IP rate limiting
//   - request size limit
//   - Ed25519 signatures on the public alert feeds, so consumers can detect forged alerts
import { b64url, b64urlDecode } from './google.js';

const enc = new TextEncoder();

// ---------------------------------------------------------------------------
// App Check
// ---------------------------------------------------------------------------
const APPCHECK_JWKS = 'https://firebaseappcheck.googleapis.com/v1/jwks';
let appCheckKeys = null;

async function appCheckJwks() {
  if (appCheckKeys && appCheckKeys.exp > Date.now()) return appCheckKeys.keys;
  const res = await fetch(APPCHECK_JWKS);
  if (!res.ok) throw new Error(`App Check keys: ${res.status}`);
  const { keys } = await res.json();
  appCheckKeys = { keys, exp: Date.now() + 6 * 3600_000 };
  return keys;
}

/**
 * Verifies an X-Firebase-AppCheck token (RS256 JWT issued by Firebase App Check).
 * @param projectNumber  the Firebase project number (not the id)
 */
export async function verifyAppCheck(token, projectNumber) {
  const [h, p, s] = String(token ?? '').split('.');
  if (!h || !p || !s) throw new Error('Missing App Check token');
  const header = JSON.parse(new TextDecoder().decode(b64urlDecode(h)));
  const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(p)));
  if (header.alg !== 'RS256' || header.typ !== 'JWT') throw new Error('Bad App Check token header');
  const jwk = (await appCheckJwks()).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('Unknown App Check key');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlDecode(s), enc.encode(`${h}.${p}`));
  if (!ok) throw new Error('Bad App Check signature');
  if (claims.iss !== `https://firebaseappcheck.googleapis.com/${projectNumber}`) throw new Error('Wrong App Check issuer');
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(`projects/${projectNumber}`)) throw new Error('Wrong App Check audience');
  if (claims.exp * 1000 < Date.now()) throw new Error('App Check token expired');
  return claims;
}

// ---------------------------------------------------------------------------
// Rate limiting (token bucket per key, per instance)
// ---------------------------------------------------------------------------
// Each Worker isolate / function instance keeps its own buckets, so this is a
// first line of defence against a single noisy client. Volumetric attacks are
// absorbed upstream by Cloudflare / Google Front End, and a platform rate-limit
// rule should be configured as well (docs/security.md).
export function rateLimiter({ capacity, refillPerSec, maxKeys = 50_000 }) {
  const buckets = new Map();
  return (key, now = Date.now()) => {
    let b = buckets.get(key);
    if (!b) {
      if (buckets.size >= maxKeys) buckets.delete(buckets.keys().next().value);
      b = { tokens: capacity, at: now };
      buckets.set(key, b);
    }
    b.tokens = Math.min(capacity, b.tokens + ((now - b.at) / 1000) * refillPerSec);
    b.at = now;
    if (b.tokens < 1) return { ok: false, retryAfterS: Math.ceil((1 - b.tokens) / refillPerSec) };
    b.tokens -= 1;
    return { ok: true };
  };
}

export function clientIp(request) {
  return (
    request.headers.get('cf-connecting-ip') ||
    (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() ||
    request.headers.get('x-real-ip') ||
    'unknown'
  );
}

// ---------------------------------------------------------------------------
// Feed signatures (Ed25519)
// ---------------------------------------------------------------------------
let signingKey = null;

/** `jwk` is the private Ed25519 JWK (Worker secret CAP_SIGNING_KEY). */
async function importSigningKey(jwk) {
  if (signingKey?.jwk === jwk) return signingKey.key;
  const key = await crypto.subtle.importKey('jwk', JSON.parse(jwk), { name: 'Ed25519' }, false, ['sign']);
  signingKey = { jwk, key };
  return key;
}

/** Detached signature over the exact response bytes, base64url. */
export async function signBody(body, privateJwk) {
  const key = await importSigningKey(privateJwk);
  return b64url(await crypto.subtle.sign({ name: 'Ed25519' }, key, enc.encode(body)));
}

/** For consumers and tests: verifies a body against the published public JWK. */
export async function verifyBody(body, signature, publicJwk) {
  const key = await crypto.subtle.importKey('jwk', publicJwk, { name: 'Ed25519' }, false, ['verify']);
  return crypto.subtle.verify({ name: 'Ed25519' }, key, b64urlDecode(signature), enc.encode(body));
}

export const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-frame-options': 'DENY',
};
