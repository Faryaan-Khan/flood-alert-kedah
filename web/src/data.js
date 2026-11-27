import { useEffect, useState } from 'react';
import { collection, getDocs, onSnapshot, orderBy, query, where, limit, Timestamp } from 'firebase/firestore';
import { db } from './firebase.js';

const withId = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

// Reference data changes rarely: load once per session and share it, which
// keeps Firestore reads low (the free plan allows 50k reads/day).
const onceCache = new Map();
function useOnce(name) {
  const [rows, setRows] = useState(() => onceCache.get(name)?.value ?? []);
  useEffect(() => {
    let alive = true;
    if (!onceCache.has(name)) {
      const p = getDocs(collection(db, name)).then(withId);
      onceCache.set(name, { promise: p });
      p.then((v) => onceCache.set(name, { promise: p, value: v })).catch(() => onceCache.delete(name));
    }
    onceCache
      .get(name)
      ?.promise.then((v) => alive && setRows(v))
      .catch((e) => console.warn(name, e));
    return () => {
      alive = false;
    };
  }, [name]);
  return rows;
}

export const useDistricts = () => useOnce('districts');
export const useCentres = () => useOnce('reliefCentres');

function useLive(makeQuery, deps) {
  const [state, setState] = useState({ rows: [], loading: true, error: null });
  useEffect(() => {
    const q = makeQuery();
    if (!q) {
      setState({ rows: [], loading: false, error: null });
      return undefined;
    }
    return onSnapshot(
      q,
      (s) => setState({ rows: withId(s), loading: false, error: null, fromCache: s.metadata.fromCache }),
      (error) => setState({ rows: [], loading: false, error }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

export const useActiveAlerts = () =>
  useLive(
    () => query(collection(db, 'alerts'), where('active', '==', true), where('approved', '==', true), orderBy('createdAt', 'desc'), limit(50)),
    [],
  );

/** Admin: evacuation orders waiting for a second admin's approval. */
export const usePendingApprovals = (enabled) =>
  useLive(
    () => (enabled ? query(collection(db, 'alerts'), where('active', '==', true), where('approved', '==', false), orderBy('createdAt', 'desc'), limit(20)) : null),
    [enabled],
  );

/** Verified reports from the last `hours` hours, for the public map. */
export function useVerifiedReports(hours = 24) {
  const [since] = useState(() => Timestamp.fromMillis(Date.now() - hours * 3600_000));
  return useLive(
    () =>
      query(
        collection(db, 'reports'),
        where('status', '==', 'verified'),
        where('createdAt', '>=', since),
        orderBy('createdAt', 'desc'),
        limit(500),
      ),
    [since],
  );
}

export const useMyReports = (uid) =>
  useLive(() => (uid ? query(collection(db, 'reports'), where('uid', '==', uid), orderBy('createdAt', 'desc'), limit(50)) : null), [uid]);

/**
 * Admin view: pending reports plus recently reviewed ones (needed to score
 * corroboration and each reporter's track record).
 */
export function useReviewData(enabled, hours = 72) {
  const [since] = useState(() => Timestamp.fromMillis(Date.now() - hours * 3600_000));
  const pending = useLive(
    () => (enabled ? query(collection(db, 'reports'), where('status', '==', 'pending'), orderBy('createdAt', 'desc'), limit(300)) : null),
    [enabled],
  );
  const recent = useLive(
    () => (enabled ? query(collection(db, 'reports'), where('createdAt', '>=', since), orderBy('createdAt', 'desc'), limit(1000)) : null),
    [enabled, since],
  );
  return { pending, recent };
}

export const ts = (v) => (v?.toMillis ? v.toMillis() : typeof v === 'number' ? v : v instanceof Date ? v.getTime() : null);

export function timeAgo(v, lang = 'en') {
  const ms = ts(v);
  if (ms == null) return lang === 'ms' ? 'baru' : 'just now';
  const rtf = new Intl.RelativeTimeFormat(lang === 'ms' ? 'ms' : 'en', { numeric: 'auto' });
  const diff = (ms - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  return rtf.format(Math.round(diff / 86400), 'day');
}
