// Shared connection settings for the scripts: the local emulators by default,
// or a live project when FIREBASE_PROJECT_ID and GOOGLE_APPLICATION_CREDENTIALS are set.
import { readFileSync } from 'node:fs';
import { Firestore } from '../../worker/src/google.js';

export const live = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS);
export const projectId = process.env.FIREBASE_PROJECT_ID ?? 'demo-flood-alert';
export const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080';
export const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099';

export function db() {
  if (live) {
    const serviceAccount = JSON.parse(readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8'));
    return new Firestore({ projectId, serviceAccount });
  }
  return new Firestore({ projectId, emulatorHost: firestoreHost });
}

/** Auth REST base URL (emulator or live). Live calls need FIREBASE_API_KEY. */
export function authUrl(method) {
  const key = process.env.FIREBASE_API_KEY ?? 'demo-key';
  const base = live ? 'https://identitytoolkit.googleapis.com' : `http://${authHost}/identitytoolkit.googleapis.com`;
  return `${base}/v1/accounts:${method}?key=${key}`;
}

/** Signs up (or signs in, if the account exists) and returns { uid, idToken }. */
export async function ensureUser(email, password) {
  for (const method of ['signUp', 'signInWithPassword']) {
    const res = await fetch(authUrl(method), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    const json = await res.json();
    if (res.ok) return { uid: json.localId, idToken: json.idToken, refreshToken: json.refreshToken };
    if (method === 'signUp' && json.error?.message === 'EMAIL_EXISTS') continue;
    throw new Error(`${method} ${email}: ${json.error?.message ?? res.status}`);
  }
}
