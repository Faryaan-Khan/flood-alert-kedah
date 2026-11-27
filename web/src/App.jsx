import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import { useI18n } from './i18n.jsx';
import { useActiveAlerts, useDistricts, ts } from './data.js';
import { flushStoredReceipts, listenForegroundPush, logReceipt } from './push.js';
import { useEmulators } from './firebase.js';
import MapPage from './pages/MapPage.jsx';

// The map is the landing page; the rest load on demand to keep first load small on mobile data.
const ReportPage = lazy(() => import('./pages/ReportPage.jsx'));
const MyReportsPage = lazy(() => import('./pages/MyReportsPage.jsx'));
const AdminPage = lazy(() => import('./pages/AdminPage.jsx'));
const DashboardPage = lazy(() => import('./pages/DashboardPage.jsx'));
const AccountPage = lazy(() => import('./pages/AccountPage.jsx'));

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/**
 * Shows a toast for alerts that arrive while the app is open (Firestore
 * real-time listener, free and works on the emulators too) and logs a
 * delivery receipt for the latency measurements.
 */
function useNewAlertToasts(alerts, user) {
  const [toast, setToast] = useState(null);
  const mountedAt = useRef(Date.now());
  const seen = useRef(new Set());
  useEffect(() => {
    for (const a of alerts) {
      if (seen.current.has(a.id)) continue;
      const created = ts(a.createdAt);
      // Only alerts published after the app opened are "new" (null = just written locally).
      if (created !== null && created < mountedAt.current - 5000) {
        seen.current.add(a.id);
        continue;
      }
      seen.current.add(a.id);
      setToast(a);
      if (user && a.createdBy !== user.uid) logReceipt(a.id, 'realtime');
    }
  }, [alerts, user]);
  return [toast, () => setToast(null)];
}

export default function App() {
  const { user, profile, isAdmin, signOut } = useAuth();
  const { t, lang, setLang } = useI18n();
  const online = useOnline();
  const { rows: alerts } = useActiveAlerts();
  const districts = useDistricts();
  const [toast, closeToast] = useNewAlertToasts(alerts, user);

  useEffect(() => {
    if (!user) return undefined;
    flushStoredReceipts();
    let unsub = () => {};
    listenForegroundPush().then((u) => (unsub = u));
    return () => unsub();
  }, [user]);

  const districtName = (id) => districts.find((d) => d.id === id)?.name ?? id;

  return (
    <div className="app">
      <header className="topbar">
        <NavLink to="/" className="brand">
          <img src="/favicon.svg" alt="" width="28" height="28" />
          <span>{t('appName')}</span>
        </NavLink>
        <nav>
          <NavLink to="/" end>
            {t('nav_map')}
          </NavLink>
          <NavLink to="/report">{t('nav_report')}</NavLink>
          {user && <NavLink to="/my-reports">{t('nav_myReports')}</NavLink>}
          {isAdmin && <NavLink to="/admin">{t('nav_admin')}</NavLink>}
          {isAdmin && <NavLink to="/dashboard">{t('nav_dashboard')}</NavLink>}
          <NavLink to="/account">{user ? t('nav_account') : t('nav_signIn')}</NavLink>
        </nav>
        <div className="topbar-right">
          <button className="link" onClick={() => setLang(lang === 'en' ? 'ms' : 'en')} aria-label={t('acct_language')}>
            {lang === 'en' ? 'BM' : 'EN'}
          </button>
          {user && (
            <button className="link" onClick={signOut} title={profile?.displayName}>
              {t('signOut')}
            </button>
          )}
        </div>
      </header>

      {useEmulators && <div className="banner banner-dev">Local emulator mode: demo data only.</div>}
      {!online && <div className="banner banner-offline">{t('offline')}</div>}

      {toast && (
        <div className={`toast sev-${toast.severity}`} role="alert">
          <strong>
            {t('newAlert')} · {t(`severity_${toast.severity}`)} · {districtName(toast.district)}
          </strong>
          <div>{toast.title}</div>
          <button className="link" onClick={closeToast}>
            ×
          </button>
        </div>
      )}

      <main>
        <Suspense fallback={<div className="page muted">…</div>}>
        <Routes>
          <Route path="/" element={<MapPage alerts={alerts} />} />
          <Route path="/report" element={<ReportPage />} />
          <Route path="/my-reports" element={<MyReportsPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/dashboard" element={<DashboardPage alerts={alerts} />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="*" element={<MapPage alerts={alerts} />} />
        </Routes>
        </Suspense>
      </main>
      <footer className="footer">
        <span>{t('tagline')}</span>
      </footer>
    </div>
  );
}

