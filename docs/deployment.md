# Deployment

There are two ways to run the system ([architecture](architecture.md#two-deployment-profiles-one-core)):

- **Production (Firebase Blaze, pay-as-you-go):** Cloud Functions handle scoring, fan-out, the schedule and the API. See [Production profile](#production-profile-blaze) at the end.
- **Free demo (Firebase Spark + Cloudflare Workers):** everything below.

## Free demo

The live system uses two free accounts: a **Firebase project on the Spark plan** (no card needed) and a **Cloudflare account on the Workers free plan**. Nothing here requires billing.

## 1. Create the Firebase project

1. In the [Firebase console](https://console.firebase.google.com), add a project. Leave Google Analytics off. The project stays on **Spark**.
2. **Authentication** → Get started → enable **Email/Password** and **Google**. Under Settings → Authorized domains, add your hosting domain if it is custom.
3. **Firestore Database** → Create database → production mode → region `asia-southeast1` (Singapore, nearest to Kedah).
4. **Project settings → General → Your apps** → add a **Web app**. Copy its config.
5. **Project settings → Cloud Messaging → Web Push certificates** → Generate key pair. Copy the key.
6. **Project settings → Service accounts** → Generate new private key. Save the JSON somewhere outside the repository. Never commit it.

Then link the CLI:

```bash
firebase login
firebase use --add            # pick the project, alias "prod"
```

## 2. Deploy rules and indexes

```bash
firebase deploy --only firestore --project prod
```

## 3. Deploy the dispatcher (Cloudflare Worker)

```bash
cd worker
npx wrangler login
# edit wrangler.toml: FIREBASE_PROJECT_ID, APP_URL, ALLOWED_ORIGINS
npx wrangler secret put GOOGLE_SERVICE_ACCOUNT   # paste the whole service-account JSON
npx wrangler deploy
```

Wrangler prints the URL, for example `https://flood-alert-dispatcher.<account>.workers.dev`. Check it with `curl <url>/health`.

## 4. Build and host the web app

Create `web/.env.production.local`:

```
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=<project>.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=<project>
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
VITE_FIREBASE_VAPID_KEY=...
VITE_DISPATCHER_URL=https://flood-alert-dispatcher.<account>.workers.dev
```

```bash
npm run web:build
firebase deploy --only hosting --project prod
```

The app is now live at `https://<project>.web.app`.

## 5. Seed reference data

```bash
FIREBASE_PROJECT_ID=<project> GOOGLE_APPLICATION_CREDENTIALS=/path/key.json npm run seed
```

This writes the 12 Kedah districts and the **sample** relief centres. Load the SAMPLE river stations with `node scripts/hydro-replay.mjs` (same variables); replace it with a live adapter when a data source is agreed with JPS. Replace the sample centres with confirmed ones before real use (edit `scripts/data/kedah.js` or the documents in the console). Demo accounts and demo reports are never created on a live project.

## 6. Make yourself admin

Sign in to the live app once (this creates your profile as a resident). Find your UID under Authentication → Users, then:

```bash
FIREBASE_PROJECT_ID=<project> GOOGLE_APPLICATION_CREDENTIALS=/path/key.json node scripts/set-admin.mjs <uid>
```

Reload the app; the **Admin** and **Dashboard** tabs appear.

## 7. Harden the API key

In the Google Cloud console → APIs & Services → Credentials, restrict the browser API key to HTTP referrers `https://<project>.web.app/*` and `https://<project>.firebaseapp.com/*`.

## Free-tier limits

| Service | Free allowance | Typical use per day |
|---|---|---|
| Firestore | 50k reads, 20k writes, 20k deletes, 1 GiB | each app open ≈ 30–50 reads; each report = 2 writes |
| Authentication | 50k monthly active users | |
| Hosting | 10 GB storage, 360 MB/day transfer | app ≈ 350 KB gzipped |
| FCM | unlimited | |
| Cloudflare Workers | 100k requests/day | one per alert, one per subscription, feeds cached 30 s |

When a limit is reached, Spark stops serving that resource until the next day rather than charging. For a large rollout, switching the Firebase project to Blaze keeps the same code.

## Production profile (Blaze)

1. Upgrade the Firebase project to **Blaze** and set a budget alert in Google Cloud Billing.
2. `cd functions && npm install`
3. Deploy rules, indexes and functions (the predeploy step copies `shared/`, `server/` and the API handler into `functions/lib/`):

   ```bash
   firebase deploy --only firestore,functions --project prod
   ```

   This creates `assessOnReport` and `dispatchOnAlert` (Firestore triggers), `sweep` (every 10 minutes) and `api` (HTTPS) in `asia-southeast1`. They use the functions' own service account; no key file is needed. Give that account the *Firebase Cloud Messaging Admin* role.
4. Build the web app with `VITE_DISPATCH_MODE=trigger` and `VITE_DISPATCHER_URL=<api function URL>`, then deploy hosting.
5. Optional environment variables for the functions: `APP_URL`, `ALLOWED_ORIGINS`, `CAP_STATUS`, `DEFAULT_FANOUT`.

The cost per alert of each fan-out strategy is analysed in [`results/README.md`](../results/README.md#alert-fan-out).

