import { describe, expect, it } from 'vitest';
import { rateLimiter, signBody, verifyBody, verifyAppCheck, clientIp } from '../../server/security.js';
import worker from '../../worker/src/index.js';

describe('rate limiter', () => {
  it('allows a burst, then refills over time', () => {
    const limit = rateLimiter({ capacity: 3, refillPerSec: 1 });
    const t = 1_000_000;
    expect([1, 2, 3].map(() => limit('ip', t).ok)).toEqual([true, true, true]);
    const blocked = limit('ip', t);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterS).toBe(1);
    expect(limit('ip', t + 1000).ok).toBe(true);
    expect(limit('other', t).ok).toBe(true);
  });
  it('reads the client IP from proxy headers', () => {
    expect(clientIp(new Request('http://x', { headers: { 'cf-connecting-ip': '1.2.3.4' } }))).toBe('1.2.3.4');
    expect(clientIp(new Request('http://x', { headers: { 'x-forwarded-for': '5.6.7.8, 10.0.0.1' } }))).toBe('5.6.7.8');
  });
});

describe('feed signatures', () => {
  it('signs and verifies, and detects tampering', async () => {
    const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
    const priv = JSON.stringify(await crypto.subtle.exportKey('jwk', privateKey));
    const pub = await crypto.subtle.exportKey('jwk', publicKey);
    const body = '<alert>Evacuate Kota Setar</alert>';
    const sig = await signBody(body, priv);
    expect(await verifyBody(body, sig, pub)).toBe(true);
    expect(await verifyBody(body.replace('Kota Setar', 'Yan'), sig, pub)).toBe(false);
  });
});

describe('App Check', () => {
  it('rejects missing or malformed tokens', async () => {
    await expect(verifyAppCheck(undefined, '123')).rejects.toThrow();
    await expect(verifyAppCheck('not.a.jwt', '123')).rejects.toThrow();
  });
});

describe('API hardening', () => {
  const env = { FIREBASE_PROJECT_ID: 'demo-x', FIRESTORE_EMULATOR_HOST: '127.0.0.1:1', AUTH_EMULATOR: 'true', APPCHECK_REQUIRED: 'true', FIREBASE_PROJECT_NUMBER: '123' };
  it('refuses writes without App Check when it is required', async () => {
    const res = await worker.fetch(new Request('http://x/assess', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } }), env);
    expect(res.status).toBe(401);
    expect((await res.json()).error).toMatch(/App Check/);
  });
  it('refuses oversized bodies', async () => {
    const res = await worker.fetch(new Request('http://x/assess', { method: 'POST', body: 'x'.repeat(40000), headers: { 'content-length': '40000' } }), env);
    expect(res.status).toBe(413);
  });
  it('sets security headers on every response', async () => {
    const res = await worker.fetch(new Request('http://x/nope'), env);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
  });
  it('rate-limits a flood of requests from one address', async () => {
    const e = { ...env, APPCHECK_REQUIRED: 'false' };
    let last;
    for (let i = 0; i < 130; i++) last = await worker.fetch(new Request('http://x/sweep', { method: 'POST', headers: { 'cf-connecting-ip': '9.9.9.9' } }), e);
    expect(last.status).toBe(429);
    expect(last.headers.get('retry-after')).toBeTruthy();
  });
});
