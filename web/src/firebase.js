import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import {
  initializeFirestore,
  connectFirestoreEmulator,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';

const env = import.meta.env;
export const useEmulators = env.VITE_USE_EMULATORS === 'true';

const config = useEmulators
  ? { apiKey: 'demo-key', authDomain: 'localhost', projectId: 'demo-flood-alert', appId: 'demo-app' }
  : {
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: env.VITE_FIREBASE_APP_ID,
    };

export const app = initializeApp(config);

// App Check: proves requests come from this app on a real browser (reCAPTCHA v3),
// so scripts and bots cannot use the backend even with a valid account.
// Enforce it for Firestore in the Firebase console and with APPCHECK_REQUIRED on the API.
export const appCheck = env.VITE_APPCHECK_SITE_KEY
  ? await import('firebase/app-check').then(({ initializeAppCheck, ReCaptchaV3Provider }) =>
      initializeAppCheck(app, { provider: new ReCaptchaV3Provider(env.VITE_APPCHECK_SITE_KEY), isTokenAutoRefreshEnabled: true }),
    )
  : null;
export const auth = getAuth(app);

// Offline-first: reads are served from the local cache and writes (e.g. a flood
// report sent from a spot with no signal) are queued and synced when the phone
// reconnects. Mobile data often drops during floods.
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

if (useEmulators) {
  const host = window.location.hostname;
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
}

export const dispatcherUrl = (env.VITE_DISPATCHER_URL || 'http://localhost:8787').replace(/\/$/, '');
export const vapidKey = env.VITE_FIREBASE_VAPID_KEY;
// 'trigger': production Cloud Functions react to new reports/alerts, so the app
// does not call the dispatcher itself. 'client' (default): free demo with the Worker.
export const dispatchByTrigger = env.VITE_DISPATCH_MODE === 'trigger';
export const pushConfigured = !useEmulators && Boolean(vapidKey && config.messagingSenderId);
