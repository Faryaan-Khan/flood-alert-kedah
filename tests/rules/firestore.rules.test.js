import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  getDocs,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';

let env;
const ADMIN = 'admin-uid';
const ALICE = 'alice-uid';
const ADMIN2 = 'admin2-uid';
const BOB = 'bob-uid';

const report = (uid, extra = {}) => ({
  uid,
  district: 'kota-setar',
  lat: 6.12,
  lng: 100.37,
  accuracy: 10,
  waterLevel: 'knee',
  hasPhoto: false,
  status: 'pending',
  createdAt: serverTimestamp(),
  clientCreatedAt: Date.now(),
  ...extra,
});

const alert = (uid, extra = {}) => ({
  district: 'kota-setar',
  severity: 'warning',
  title: 'Water rising near Sungai Kedah',
  message: 'Move valuables upstairs.',
  active: true,
  approved: true,
  createdBy: uid,
  createdAt: serverTimestamp(),
  ...extra,
});

beforeAll(async () => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
  env = await initializeTestEnvironment({
    projectId: 'demo-flood-alert-rules',
    firestore: { rules: readFileSync('firebase/firestore.rules', 'utf8'), host, port: Number(port) },
  });
});

afterAll(async () => env?.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'districts/kota-setar'), { name: 'Kota Setar', state: 'Kedah', lat: 6.12, lng: 100.37 });
    await setDoc(doc(db, 'users', ADMIN), { role: 'admin', displayName: 'A', createdAt: new Date() });
    await setDoc(doc(db, 'users', ADMIN2), { role: 'admin', displayName: 'A2', createdAt: new Date() });
    await setDoc(doc(db, 'users', ALICE), { role: 'resident', displayName: 'Alice', createdAt: new Date() });
    await setDoc(doc(db, 'users', BOB), { role: 'resident', displayName: 'Bob', createdAt: new Date() });
    await setDoc(doc(db, 'reports/alice-pending'), { ...report(ALICE), createdAt: new Date() });
    await setDoc(doc(db, 'reports/alice-verified'), { ...report(ALICE), status: 'verified', createdAt: new Date() });
    await setDoc(doc(db, 'alerts/a1'), { ...alert(ADMIN), createdAt: new Date() });
  });
});

const as = (uid) => env.authenticatedContext(uid).firestore();
// Reports are submitted together with the rate-limit stamp, as the app does.
const submit = (db, uid, path, data) => {
  const b = writeBatch(db);
  b.set(doc(db, path), data);
  b.update(doc(db, 'users', uid), { lastReportAt: serverTimestamp() });
  return b.commit();
};
const anon = () => env.unauthenticatedContext().firestore();

describe('users', () => {
  it('a new user can create their own profile as resident', async () => {
    await assertSucceeds(setDoc(doc(as('new-uid'), 'users/new-uid'), { role: 'resident', displayName: 'N', createdAt: serverTimestamp() }));
  });
  it('a user cannot make themselves admin on sign-up', async () => {
    await assertFails(setDoc(doc(as('new-uid'), 'users/new-uid'), { role: 'admin', displayName: 'N', createdAt: serverTimestamp() }));
  });
  it('a resident cannot promote themselves later', async () => {
    await assertFails(updateDoc(doc(as(ALICE), 'users', ALICE), { role: 'admin' }));
  });
  it('a resident can change their own district', async () => {
    await assertSucceeds(updateDoc(doc(as(ALICE), 'users', ALICE), { district: 'kota-setar' }));
  });
  it('a resident cannot read another profile', async () => {
    await assertFails(getDoc(doc(as(BOB), 'users', ALICE)));
  });
});

describe('reports', () => {
  it('a resident can submit a pending report', async () => {
    await assertSucceeds(submit(as(BOB), BOB, 'reports/new', report(BOB)));
  });
  it('signed-out users cannot submit', async () => {
    await assertFails(setDoc(doc(anon(), 'reports/new'), report(BOB)));
  });
  it('a resident cannot submit a report as someone else', async () => {
    await assertFails(submit(as(BOB), BOB, 'reports/new', report(ALICE)));
  });
  it('a resident cannot submit an already-verified report', async () => {
    await assertFails(submit(as(BOB), BOB, 'reports/new', report(BOB, { status: 'verified' })));
  });
  it('rejects unknown water levels, unknown districts and positions outside Malaysia', async () => {
    await assertFails(submit(as(BOB), BOB, 'reports/n1', report(BOB, { waterLevel: 'neck' })));
    await assertFails(submit(as(BOB), BOB, 'reports/n2', report(BOB, { district: 'atlantis' })));
    await assertFails(submit(as(BOB), BOB, 'reports/n3', report(BOB, { lat: 51.5, lng: -0.12 })));
  });
  it('rejects a client-chosen timestamp', async () => {
    await assertFails(submit(as(BOB), BOB, 'reports/n4', report(BOB, { createdAt: new Date(2020, 0, 1) })));
  });
  it('anyone can read verified reports; pending ones only by owner and admin', async () => {
    await assertSucceeds(getDoc(doc(anon(), 'reports/alice-verified')));
    await assertFails(getDoc(doc(anon(), 'reports/alice-pending')));
    await assertFails(getDoc(doc(as(BOB), 'reports/alice-pending')));
    await assertSucceeds(getDoc(doc(as(ALICE), 'reports/alice-pending')));
    await assertSucceeds(getDoc(doc(as(ADMIN), 'reports/alice-pending')));
  });
  it('the public map query (verified only) is allowed; listing pending is admin-only', async () => {
    await assertSucceeds(getDocs(query(collection(anon(), 'reports'), where('status', '==', 'verified'))));
    await assertFails(getDocs(query(collection(as(BOB), 'reports'), where('status', '==', 'pending'))));
    await assertSucceeds(getDocs(query(collection(as(ADMIN), 'reports'), where('status', '==', 'pending'))));
    await assertSucceeds(getDocs(query(collection(as(ALICE), 'reports'), where('uid', '==', ALICE))));
  });
  it('only admins can verify, and only the review fields may change', async () => {
    const review = { status: 'verified', reviewedBy: ADMIN, reviewedAt: serverTimestamp() };
    await assertFails(updateDoc(doc(as(ALICE), 'reports/alice-pending'), { ...review, reviewedBy: ALICE }));
    await assertSucceeds(updateDoc(doc(as(ADMIN), 'reports/alice-pending'), review));
    await assertFails(updateDoc(doc(as(ADMIN), 'reports/alice-verified'), { ...review, waterLevel: 'waist' }));
  });
  it('nobody can delete reports', async () => {
    await assertFails(deleteDoc(doc(as(ALICE), 'reports/alice-pending')));
    await assertFails(deleteDoc(doc(as(ADMIN), 'reports/alice-pending')));
  });
});

describe('report photos', () => {
  const photo = (uid) => ({ uid, data: 'data:image/jpeg;base64,AAAA' });
  it('the reporter can attach a photo to their own report', async () => {
    await assertSucceeds(setDoc(doc(as(ALICE), 'reportPhotos/alice-pending'), photo(ALICE)));
  });
  it('cannot attach a photo to a report by someone else', async () => {
    await assertFails(setDoc(doc(as(BOB), 'reportPhotos/alice-pending'), photo(BOB)));
  });
  it('rejects non-JPEG data and oversized photos', async () => {
    await assertFails(setDoc(doc(as(ALICE), 'reportPhotos/alice-pending'), { uid: ALICE, data: 'data:text/html;base64,AAAA' }));
    await assertFails(
      setDoc(doc(as(ALICE), 'reportPhotos/alice-pending'), { uid: ALICE, data: 'data:image/jpeg;base64,' + 'A'.repeat(400000) }),
    );
  });
  it('photos are private to the reporter and admins', async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'reportPhotos/alice-pending'), photo(ALICE)));
    await assertFails(getDoc(doc(anon(), 'reportPhotos/alice-pending')));
    await assertFails(getDoc(doc(as(BOB), 'reportPhotos/alice-pending')));
    await assertSucceeds(getDoc(doc(as(ADMIN), 'reportPhotos/alice-pending')));
  });
});

describe('alerts', () => {
  it('anyone can read alerts', async () => {
    await assertSucceeds(getDoc(doc(anon(), 'alerts/a1')));
  });
  it('only admins can publish', async () => {
    await assertFails(setDoc(doc(as(ALICE), 'alerts/x'), alert(ALICE)));
    await assertSucceeds(setDoc(doc(as(ADMIN), 'alerts/x'), alert(ADMIN)));
  });
  it('rejects bad severities and unknown districts', async () => {
    await assertFails(setDoc(doc(as(ADMIN), 'alerts/y'), alert(ADMIN, { severity: 'apocalypse' })));
    await assertFails(setDoc(doc(as(ADMIN), 'alerts/z'), alert(ADMIN, { district: 'atlantis' })));
  });
  it('admins can end an alert but not rewrite it', async () => {
    await assertSucceeds(updateDoc(doc(as(ADMIN), 'alerts/a1'), { active: false, endedAt: serverTimestamp(), endedBy: ADMIN }));
    await assertFails(updateDoc(doc(as(ADMIN), 'alerts/a1'), { title: 'changed' }));
  });
  it('clients cannot fake delivery fields', async () => {
    await assertFails(updateDoc(doc(as(ADMIN), 'alerts/a1'), { notifiedAt: serverTimestamp() }));
  });
});

describe('alert receipts', () => {
  const receipt = (uid) => ({ alertId: 'a1', uid, channel: 'realtime', receivedAtClient: Date.now(), receivedAt: serverTimestamp() });
  it('a signed-in user can log their own receipt', async () => {
    await assertSucceeds(setDoc(doc(as(BOB), 'alertReceipts/r1'), receipt(BOB)));
  });
  it('cannot log a receipt for someone else, and residents cannot read receipts', async () => {
    await assertFails(setDoc(doc(as(BOB), 'alertReceipts/r2'), receipt(ALICE)));
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'alertReceipts/r3'), { ...receipt(BOB), receivedAt: new Date() }),
    );
    await assertFails(getDoc(doc(as(BOB), 'alertReceipts/r3')));
    await assertSucceeds(getDoc(doc(as(ADMIN), 'alertReceipts/r3')));
  });
});

describe('reference data', () => {
  it('districts and relief centres are public but admin-write', async () => {
    await assertSucceeds(getDoc(doc(anon(), 'districts/kota-setar')));
    await assertFails(setDoc(doc(as(ALICE), 'reliefCentres/c1'), { name: 'x' }));
    await assertSucceeds(setDoc(doc(as(ADMIN), 'reliefCentres/c1'), { name: 'x' }));
  });
});

describe('street-level alerts, devices and stations', () => {
  it('admins can publish an alert targeted at geohash cells', async () => {
    await assertSucceeds(setDoc(doc(as(ADMIN), 'alerts/cells'), alert(ADMIN, { cells: ['w1ztbx', 'w1ztbz'], strategy: 'cell', center: { lat: 6.12, lng: 100.37 }, radiusKm: 1 })));
  });
  it('rejects too many cells and unknown strategies', async () => {
    const many = Array.from({ length: 61 }, (_, i) => `c${i}`);
    await assertFails(setDoc(doc(as(ADMIN), 'alerts/many'), alert(ADMIN, { cells: many })));
    await assertFails(setDoc(doc(as(ADMIN), 'alerts/strat'), alert(ADMIN, { strategy: 'smoke-signals' })));
  });
  it('the device registry is server-only', async () => {
    await assertFails(setDoc(doc(as(BOB), 'devices/x'), { token: 'abc', cell: 'w1ztbx' }));
    await assertFails(getDoc(doc(as(ADMIN), 'devices/x')));
  });
  it('river stations are public to read, admin to write', async () => {
    await assertSucceeds(getDoc(doc(anon(), 'stations/s1')));
    await assertFails(setDoc(doc(as(BOB), 'stationReadings/r1'), { stationId: 's1', ts: 1, levelM: 9 }));
  });
  it('a photo may carry its original EXIF block', async () => {
    await assertSucceeds(setDoc(doc(as(ALICE), 'reportPhotos/alice-pending'), { uid: ALICE, data: 'data:image/jpeg;base64,AAAA', exif: '/+EAGEV4aWYAAE1N' }));
  });
});

describe('report rate limit', () => {
  it('rejects a report without the rate-limit stamp', async () => {
    await assertFails(setDoc(doc(as(BOB), 'reports/nostamp'), report(BOB)));
  });
  it('rejects a second report within 20 seconds', async () => {
    await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'users', BOB), { lastReportAt: new Date(Date.now() - 5000) }));
    await assertFails(submit(as(BOB), BOB, 'reports/tooSoon', report(BOB)));
  });
  it('allows a report when the last one is older than 20 seconds', async () => {
    await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'users', BOB), { lastReportAt: new Date(Date.now() - 60000) }));
    await assertSucceeds(submit(as(BOB), BOB, 'reports/later', report(BOB)));
  });
  it('users cannot backdate their own stamp', async () => {
    await assertFails(updateDoc(doc(as(BOB), 'users', BOB), { lastReportAt: new Date(2020, 0, 1) }));
  });
});

describe('two-person rule for evacuation orders', () => {
  const evac = (extra = {}) => alert(ADMIN, { severity: 'evacuate', approved: false, ...extra });
  it('an evacuation order must start unapproved; other alerts approved', async () => {
    await assertFails(setDoc(doc(as(ADMIN), 'alerts/e1'), alert(ADMIN, { severity: 'evacuate', approved: true })));
    await assertSucceeds(setDoc(doc(as(ADMIN), 'alerts/e2'), evac()));
    await assertFails(setDoc(doc(as(ADMIN), 'alerts/w1'), alert(ADMIN, { approved: false })));
  });
  it('the public cannot see an unapproved order', async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'alerts/e3'), { ...evac(), createdAt: new Date() }));
    await assertFails(getDoc(doc(anon(), 'alerts/e3')));
    await assertSucceeds(getDoc(doc(as(ADMIN2), 'alerts/e3')));
    await assertSucceeds(getDocs(query(collection(anon(), 'alerts'), where('active', '==', true), where('approved', '==', true))));
    // A query that does not filter on approval must be refused, not silently include hidden orders.
    await assertFails(getDocs(query(collection(anon(), 'alerts'), where('active', '==', true))));
  });
  it('the author cannot approve their own order; another admin can, once', async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'alerts/e4'), { ...evac(), createdAt: new Date() }));
    const approval = (uid) => ({ approved: true, approvedBy: uid, approvedAt: serverTimestamp() });
    await assertFails(updateDoc(doc(as(ADMIN), 'alerts/e4'), approval(ADMIN)));
    await assertFails(updateDoc(doc(as(BOB), 'alerts/e4'), approval(BOB)));
    await assertSucceeds(updateDoc(doc(as(ADMIN2), 'alerts/e4'), approval(ADMIN2)));
  });
});
