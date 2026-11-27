import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { app, appCheck, auth, db, dispatcherUrl, pushConfigured, vapidKey } from './firebase.js';

let swRegistration = null;

/** Registers the service worker (offline app shell + background push display). */
export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return null;
  if (import.meta.env.DEV) return null; // avoid caching stale dev bundles
  try {
    swRegistration = await navigator.serviceWorker.register('/sw.js');
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.type === 'alert-received') logReceipt(e.data.alertId, 'fcm', e.data.receivedAt);
    });
    return swRegistration;
  } catch (e) {
    console.warn('service worker', e);
    return null;
  }
}

/** Calls the dispatcher worker with the user's ID token. */
export async function callDispatcher(path, body) {
  const token = await auth.currentUser?.getIdToken();
  const appCheckToken = appCheck
    ? await import('firebase/app-check').then(({ getToken }) => getToken(appCheck).then((r) => r.token)).catch(() => null)
    : null;
  const res = await fetch(`${dispatcherUrl}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(appCheckToken ? { 'x-firebase-appcheck': appCheckToken } : {}),
    },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

/**
 * Asks for notification permission, gets an FCM token and subscribes it to the
 * district's topic through the dispatcher. Returns the token.
 */
export async function enablePush(district, previous) {
  if (!pushConfigured) throw new Error('Push is not configured for this deployment');
  const { getMessaging, getToken, isSupported } = await import('firebase/messaging');
  if (!(await isSupported())) throw new Error('This browser does not support web push');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notification permission was not granted');
  const registration = swRegistration ?? (await registerServiceWorker());
  const token = await getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: registration ?? undefined });
  // Street-level alerts: also subscribe to this phone's ~1 km geohash cell, if location is allowed.
  const pos = await new Promise((resolve) =>
    navigator.geolocation
      ? navigator.geolocation.getCurrentPosition((p) => resolve(p.coords), () => resolve(null), { timeout: 8000, maximumAge: 600000 })
      : resolve(null),
  );
  const res = await callDispatcher('/subscribe', {
    token,
    district,
    previous,
    previousCell: localStorage.getItem('pushCell'),
    ...(pos ? { lat: pos.latitude, lng: pos.longitude } : {}),
  });
  localStorage.setItem('pushDistrict', district);
  if (res.cell) localStorage.setItem('pushCell', res.cell);
  return token;
}

/** Foreground messages: the page is open, so show an in-app toast instead of a system notification. */
export async function listenForegroundPush(onAlert) {
  if (!pushConfigured) return () => {};
  const { getMessaging, onMessage, isSupported } = await import('firebase/messaging');
  if (!(await isSupported())) return () => {};
  return onMessage(getMessaging(app), (payload) => {
    const receivedAt = Date.now();
    logReceipt(payload.data?.alertId, 'fcm', receivedAt);
    onAlert?.(payload);
  });
}

const logged = new Set();

/**
 * Records when this device received an alert. Used to measure end-to-end
 * alert latency (publish -> received) for the evaluation.
 */
export async function logReceipt(alertId, channel, receivedAtClient = Date.now()) {
  const uid = auth.currentUser?.uid;
  const key = `${alertId}:${channel}`;
  if (!uid || !alertId || logged.has(key)) return;
  logged.add(key);
  try {
    await addDoc(collection(db, 'alertReceipts'), {
      alertId,
      uid,
      channel,
      receivedAtClient,
      receivedAt: serverTimestamp(),
    });
  } catch (e) {
    console.warn('receipt', e);
  }
}

/** Receipts the service worker stored while no page was open. */
export async function flushStoredReceipts() {
  if (!auth.currentUser || !('caches' in window)) return;
  try {
    const cache = await caches.open('receipts');
    const res = await cache.match('/__receipts');
    if (!res) return;
    const list = await res.json();
    await cache.delete('/__receipts');
    for (const r of list) await logReceipt(r.alertId, 'fcm', r.receivedAt);
  } catch {
    /* nothing stored */
  }
}
