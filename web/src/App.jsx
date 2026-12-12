import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import { useI18n } from './i18n.jsx';
import { useTheme } from './theme.jsx';
import { useActiveAlerts, useDistricts, ts } from './data.js';
import { flushStoredReceipts, listenForegroundPush, logReceipt } from './push.js';
import { useEmulators } from './firebase.js';
import MapPage from './pages/MapPage.jsx';
import Icon from './components/Icon.jsx';
import ThemeToggle from './components/ThemeToggle.jsx';

// The map is the home screen and stays mounted underneath every other page,
// so switching tabs never reloads it. Other pages load on demand to keep the
// first load small on mobile data.
const AlertsPage = lazy(() => import('./pages/AlertsPage.jsx'));
const ReportPage = lazy(() => import('./pages/ReportPage.jsx'));
const MyReportsPage = lazy(() => import('./pages/MyReportsPage.jsx'));
const AdminPage = lazy(() => import('./pages/AdminPage.jsx'));
const DashboardPage = lazy(() => import('./pages/DashboardPage.jsx'));
const AccountPage = lazy(() => import('./pages/AccountPage.jsx'));

const PAGES = ['/alerts', '/report', '/my-reports', '/admin', '/dashboard', '/account'];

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
 * Shows a banner for alerts that arrive while the app is open (Firestore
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
      navigator.vibrate?.([30, 60, 30]);
      if (user && a.createdBy !== user.uid) logReceipt(a.id, 'realtime');
    }
  }, [alerts, user]);
  const close = useCallback(() => setToast(null), []);
  return [toast, close];
}

function TabBar({ user, isAdmin, alertCount, t }) {
  const tabs = [
    { to: '/', icon: 'map', label: t('nav_map'), end: true },
    { to: '/alerts', icon: 'bell', label: t('nav_alerts'), badge: alertCount },
    { to: '/report', icon: 'report', label: t('nav_report') },
    ...(user ? [{ to: '/my-reports', icon: 'list', label: t('nav_myReports') }] : []),
    { to: '/account', icon: 'user', label: t('nav_profile') },
  ];
  const adminTabs = isAdmin
    ? [
        { to: '/admin', icon: 'shield', label: t('nav_admin'), desktopOnly: true },
        { to: '/dashboard', icon: 'chart', label: t('nav_dashboard'), desktopOnly: true },
      ]
    : [];
  const navRef = useRef(null);
  const blobRef = useRef(null);
  const last = useRef(null);
  const { pathname } = useLocation();
  // The selected tab sits on a glass lens that glides to the next tab like a
  // water drop: it stretches toward the target, squashes, then settles.
  useLayoutEffect(() => {
    const nav = navRef.current;
    const blob = blobRef.current;
    if (!nav || !blob) return undefined;
    const place = (animate) => {
      const a = nav.querySelector('a.active');
      if (!a || !a.offsetWidth) {
        blob.style.opacity = '0';
        last.current = null;
        return;
      }
      const to = { x: a.offsetLeft, w: a.offsetWidth };
      const from = last.current;
      blob.style.opacity = '1';
      blob.style.width = `${to.w}px`;
      blob.style.transform = `translateX(${to.x}px)`;
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (animate && from && Math.abs(from.x - to.x) > 1 && !still) {
        const dx = Math.abs(to.x - from.x);
        const midW = (from.w + to.w) / 2 + dx * 0.5;
        const midX = Math.min(from.x, to.x) + dx * 0.25;
        blob.animate(
          [
            { transform: `translateX(${from.x}px) scale(1, 1)`, width: `${from.w}px` },
            { transform: `translateX(${midX}px) scale(1, 0.9)`, width: `${midW}px`, offset: 0.45 },
            { transform: `translateX(${to.x}px) scale(1.02, 0.98)`, width: `${to.w}px`, offset: 0.82 },
            { transform: `translateX(${to.x}px) scale(1, 1)`, width: `${to.w}px` },
          ],
          { duration: 720, easing: 'cubic-bezier(.45,.05,.2,1)' },
        );
      }
      last.current = to;
    };
    place(true);
    const ro = new ResizeObserver(() => place(false));
    ro.observe(nav);
    return () => ro.disconnect();
  }, [pathname, user, isAdmin]);
  return (
    <nav ref={navRef} className="tabbar glass" aria-label={t('nav_main')}>
      <span ref={blobRef} className="tab-blob" aria-hidden="true" />
      {[...tabs, ...adminTabs].map((tab) => (
        <NavLink key={tab.to} to={tab.to} end={tab.end} className={tab.desktopOnly ? 'desktop-only' : undefined}>
          <span className="tab-icon">
            <Icon name={tab.icon} size={21} />
            {tab.badge ? <span className="badge">{tab.badge > 9 ? '9+' : tab.badge}</span> : null}
          </span>
          <span className="tab-label">{tab.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export default function App() {
  const { user, isAdmin } = useAuth();
  const { t, lang, setLang } = useI18n();
  const { theme, setPref } = useTheme();
  const online = useOnline();
  const { rows: alerts } = useActiveAlerts();
  const districts = useDistricts();
  const [toast, closeToast] = useNewAlertToasts(alerts, user);
  const location = useLocation();
  const onMap = !PAGES.includes(location.pathname.replace(/\/$/, ''));

  useEffect(() => {
    if (!user) return undefined;
    flushStoredReceipts();
    let unsub = () => {};
    listenForegroundPush().then((u) => (unsub = u));
    return () => unsub();
  }, [user]);

  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(closeToast, 9000);
    return () => clearTimeout(id);
  }, [toast, closeToast]);

  const districtName = (id) => districts.find((d) => d.id === id)?.name ?? id;

  const bannerCount = (useEmulators ? 1 : 0) + (online ? 0 : 1);

  return (
    <div className={`app${onMap ? ' on-map' : ''}`} style={{ '--banners': bannerCount }}>
      <header className="topbar">
        <NavLink to="/" className="brand" aria-label={t('appName')}>
          <img src="/favicon.svg" alt="" width="30" height="30" />
          <span>{t('appName')}</span>
        </NavLink>
        <div className="topbar-right">
          <ThemeToggle dark={theme === 'dark'} onToggle={() => setPref(theme === 'dark' ? 'light' : 'dark')} label={theme === 'dark' ? t('theme_toLight') : t('theme_toDark')} />
          <button className="pill-btn glass" onClick={() => setLang(lang === 'en' ? 'ms' : 'en')} aria-label={t('acct_language')}>
            {lang === 'en' ? 'BM' : 'EN'}
          </button>
        </div>
      </header>

      <div className="banners">
        {useEmulators && <div className="banner banner-dev">Local emulator mode: demo data only.</div>}
        {!online && (
          <div className="banner banner-offline">
            <Icon name="wifiOff" size={16} />
            {t('offline')}
          </div>
        )}
      </div>

      {toast && (
        <div className={`toast glass sev-${toast.severity}`} role="alert">
          <span className={`chip sev-${toast.severity}`}>{t(`severity_${toast.severity}`)}</span>
          <div className="toast-body">
            <span className="toast-meta">
              {t('newAlert')} · {districtName(toast.district)}
            </span>
            <strong>{toast.title}</strong>
          </div>
          <button className="icon-btn ghost" onClick={closeToast} aria-label={t('close')}>
            <Icon name="close" size={16} />
          </button>
        </div>
      )}

      <MapPage alerts={alerts} active={onMap} />

      <main className={`page-layer${onMap ? '' : ' open'}`} aria-hidden={onMap}>
        <Suspense fallback={<div className="page"><div className="skeleton-row"><span /><span /></div></div>}>
          <Routes location={location}>
            <Route path="/" element={null} />
            <Route path="/alerts" element={<AlertsPage alerts={alerts} />} />
            <Route path="/report" element={<ReportPage />} />
            <Route path="/my-reports" element={<MyReportsPage />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="/dashboard" element={<DashboardPage alerts={alerts} />} />
            <Route path="/account" element={<AccountPage />} />
            <Route path="*" element={null} />
          </Routes>
        </Suspense>
      </main>

      <TabBar user={user} isAdmin={isAdmin} alertCount={alerts.length} t={t} />
    </div>
  );
}
