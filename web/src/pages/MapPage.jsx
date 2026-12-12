import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useCentres, useDistricts, useVerifiedReports, timeAgo } from '../data.js';
import { useI18n } from '../i18n.jsx';
import { useTheme } from '../theme.jsx';
import { rankCentres, directionsLinks } from '@shared/geo.js';
import { encode, MAP_PRECISION } from '@shared/geohash.js';
import { chooseSafeRoute, floodedCellsOnRoute } from '@shared/routing.js';
import { dispatcherUrl } from '../firebase.js';
import MapView from '../map/MapView.jsx';
import { LEVEL_COLOR, SEV_COLOR } from '../map/colors.js';
import { familySvg } from '../map/glyph.js';
import Sheet from '../components/Sheet.jsx';
import Icon from '../components/Icon.jsx';
import { useCompass } from '../lib/compass.js';
import { centreState, isOpenCentre, spacesLeft, worthSwitching } from '../lib/centres.js';
import { arrivalTime, fetchFloodDetours, fetchRoutesWithSteps, formatDistance, formatDuration, instruction, maneuverIcon, progress, promptDistances, spokenDistance } from '../lib/directions.js';

const SEV_RANK = { evacuate: 3, warning: 2, advisory: 1 };
const isOpen = isOpenCentre;

function useMediaQuery(q) {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [q]);
  return m;
}

/** Speaks turn instructions with the browser's built-in voice (no network). */
function useVoice(lang) {
  const [muted, setMuted] = useState(() => localStorage.getItem('navMuted') === '1');
  useEffect(() => localStorage.setItem('navMuted', muted ? '1' : '0'), [muted]);
  const say = useCallback(
    (text) => {
      if (muted || !('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang === 'ms' ? 'ms-MY' : 'en-GB';
      u.rate = 1.02;
      window.speechSynthesis.speak(u);
    },
    [muted, lang],
  );
  return { muted, setMuted, say };
}

function SeverityChip({ severity, t }) {
  return <span className={`chip sev-${severity}`}>{t(`severity_${severity}`)}</span>;
}

// Hand-off to other navigation apps. Grab opens its booking screen with the
// centre as drop-off; Apple Maps is offered on iPhone and iPad only.
function appLinks(c) {
  const base = directionsLinks(c);
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const name = encodeURIComponent(c.name ?? '');
  return [
    { id: 'google', label: 'Google Maps', href: base.google },
    {
      id: 'waze',
      label: 'Waze',
      href: base.waze,
      app: `waze://?ll=${c.lat},${c.lng}&navigate=yes`,
      web: base.waze,
      store: { ios: 'https://apps.apple.com/app/id323229106', android: 'https://play.google.com/store/apps/details?id=com.waze' },
    },
    ...(ios ? [{ id: 'apple', label: 'Apple Maps', href: `https://maps.apple.com/?daddr=${c.lat},${c.lng}&dirflg=d` }] : []),
    {
      id: 'grab',
      label: 'Grab',
      href: `grab://open?screenType=BOOKING&dropOffLatitude=${c.lat}&dropOffLongitude=${c.lng}&dropOffAddress=${name}`,
      app: `grab://open?screenType=BOOKING&dropOffLatitude=${c.lat}&dropOffLongitude=${c.lng}&dropOffAddress=${name}`,
      store: { ios: 'https://apps.apple.com/app/id647268330', android: 'https://play.google.com/store/apps/details?id=com.grabtaxi.passenger' },
    },
  ];
}

// Browsers only show the "Allow location?" prompt until someone says no; after
// that only the browser's own settings can turn it back on, so we show how.
function LocationHelp({ state, t, onRetry }) {
  if (!['denied', 'unavailable', 'timeout'].includes(state)) return null;
  const ua = navigator.userAgent;
  const platform = /iPhone|iPad|iPod/.test(ua) ? 'ios' : /Android/.test(ua) ? 'android' : 'desktop';
  const steps = state === 'denied' ? t(`loc_steps_${platform}`) : state === 'unavailable' ? t('loc_unavailable') : t('loc_timeout');
  return (
    <div className="loc-help" role="alert">
      <strong>{state === 'denied' ? t('loc_blockedTitle') : t('loc_offTitle')}</strong>
      <p>{steps}</p>
      <button className="btn btn-tonal btn-small" onClick={onRetry}>
        <Icon name="refresh" size={15} />
        {t('loc_tryAgain')}
      </button>
    </div>
  );
}

function LayersPanel({ onClose, t }) {
  const { pref, setPref } = useTheme();
  return (
    <div className="popover glass" role="dialog" aria-label={t('map_layers')}>
      <div className="popover-head">
        <strong>{t('map_layers')}</strong>
        <button className="icon-btn ghost" onClick={onClose} aria-label={t('close')}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="eyebrow">{t('appearance')}</div>
      <div className="segmented" role="radiogroup" aria-label={t('appearance')}>
        {[
          ['auto', 'auto', t('appearance_auto')],
          ['light', 'sun', t('appearance_light')],
          ['dark', 'moon', t('appearance_dark')],
        ].map(([v, icon, label]) => (
          <button key={v} role="radio" aria-checked={pref === v} className={pref === v ? 'on' : ''} onClick={() => setPref(v)}>
            <Icon name={icon} size={15} />
            {label}
          </button>
        ))}
      </div>
      <p className="hint">{t('appearance_autoHint')}</p>
      <div className="eyebrow">{t('legend')}</div>
      <ul className="legend-list">
        <li className="legend-wide">
          {t('legend_zone')}
          <span className="legend-levels">
            {['evacuate', 'warning', 'advisory'].map((s) => (
              <span key={s}>
                <span className="swatch zone" style={{ '--c': SEV_COLOR[s] }} />
                {t(`severity_${s}`)}
              </span>
            ))}
          </span>
        </li>
        <li className="legend-wide">
          {t('legend_verified')}
          <span className="legend-levels">
            {['waist', 'knee', 'ankle'].map((l) => (
              <span key={l}>
                <span className="swatch dot glow" style={{ '--c': LEVEL_COLOR[l] }} />
                {t(`level_${l}`)}
              </span>
            ))}
          </span>
        </li>
        <li>
          <span className="swatch pin" dangerouslySetInnerHTML={{ __html: familySvg(13, 2.4) }} />
          {t('legend_centre')}
        </li>
        <li><span className="swatch me" />{t('legend_you')}</li>
      </ul>
      <a className="row-link" href={`${dispatcherUrl}/cap.xml`} target="_blank" rel="noreferrer">
        <Icon name="feed" size={18} />
        <span>{t('openFeed')}</span>
        <Icon name="external" size={15} />
      </a>
    </div>
  );
}

export default function MapPage({ alerts, active = true }) {
  const { t, lang } = useI18n();
  const { theme } = useTheme();
  const desktop = useMediaQuery('(min-width: 900px)');
  const districts = useDistricts();
  const centres = useCentres();
  const { rows: reports } = useVerifiedReports(24);
  const [params] = useSearchParams();

  const [me, setMe] = useState(null);
  const [locState, setLocState] = useState('idle');
  const [camera, setCamera] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  // True once the user chose a centre themselves: their choice then wins.
  const [picked, setPicked] = useState(false);
  const [mode, setMode] = useState('browse'); // browse | preview | nav
  const [plan, setPlan] = useState(null); // { route, alternatives, blocked } | { loading } | { error }
  const [expanded, setExpanded] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [reportPopup, setReportPopup] = useState(null);
  // A ferry crossing or a full centre needs a deliberate yes before Start.
  const [confirmStart, setConfirmStart] = useState(false);
  // Shown when an app link did not open (app not installed).
  const [missingApp, setMissingApp] = useState(null);
  // Plan a route as soon as this centre becomes the selection.
  const [planFor, setPlanFor] = useState(null);
  const watchId = useRef(null);
  const lastGoodFix = useRef(null);
  const lastSpoken = useRef(-1);
  const voice = useVoice(lang);
  const compass = useCompass();
  // Your real driving speed, smoothed, so arrival times adapt to actual
  // conditions (slow traffic, rain) the way Waze's do.
  const [speedAvg, setSpeedAvg] = useState({ v: null, n: 0 });

  const districtById = useMemo(() => Object.fromEntries(districts.map((d) => [d.id, d])), [districts]);
  const floodedCells = useMemo(() => new Set(reports.map((r) => r.gh7 ?? encode(r.lat, r.lng, MAP_PRECISION))), [reports]);
  // Open centres first (live head count included), then by distance.
  const ranked = useMemo(() => (me ? rankCentres(me, centres).sort((a, b) => Number(isOpen(b)) - Number(isOpen(a))) : []), [me, centres]);
  const nearestOpen = ranked.find(isOpen) ?? null;
  const selected = useMemo(() => ranked.find((c) => c.id === selectedId) ?? centres.find((c) => c.id === selectedId) ?? ranked[0] ?? null, [ranked, centres, selectedId]);
  const topAlert = useMemo(() => [...alerts].sort((a, b) => (SEV_RANK[b.severity] ?? 0) - (SEV_RANK[a.severity] ?? 0))[0] ?? null, [alerts]);

  // Space the map keeps clear for the floating UI (measured live), so fitted
  // routes and the user's dot are never hidden under a card or the sheet.
  const screenRef = useRef(null);
  const [chrome, setChrome] = useState({ top: 200, bottom: 330, h: 844 });
  useLayoutEffect(() => {
    const root = screenRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => {
      const top = root.querySelector('.map-top > :first-child');
      const sheet = root.querySelector('.sheet');
      const h = window.innerHeight;
      const t = Math.round(top ? top.getBoundingClientRect().bottom : 80);
      const b = Math.round(sheet ? h - sheet.getBoundingClientRect().top : 120);
      if (sheet) root.style.setProperty('--sheet-h', `${b}px`);
      setChrome((c) => (Math.abs(c.top - t) < 6 && Math.abs(c.bottom - b) < 6 && c.h === h ? c : { top: t, bottom: b, h }));
    };
    const ro = new ResizeObserver(measure);
    root.querySelectorAll('.map-top, .sheet').forEach((n) => ro.observe(n));
    window.addEventListener('resize', measure);
    measure();
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [mode, desktop]);
  const padding = useMemo(() => {
    if (desktop) return mode === 'nav' ? { top: 420, bottom: 60, left: 480, right: 180 } : { top: 140, bottom: 60, left: 480, right: 180 };
    // Extra room on top for the dropped pin, which stands above its point.
    let top = chrome.top + 64;
    let bottom = chrome.bottom + 32;
    // Always leave at least 160px of map in view, even on short screens.
    const spare = chrome.h - top - bottom - 160;
    if (spare < 0) {
      top = Math.max(20, top + spare / 2);
      bottom = Math.max(20, bottom + spare / 2);
    }
    // Driving: put you in the lower part of the screen so you see what is
    // ahead, the way Waze and Google Maps do.
    if (mode === 'nav') top += Math.max(0, (chrome.h - top - bottom) * 0.45);
    return { top, bottom, left: 40, right: 96 };
  }, [desktop, chrome, mode]);

  // Opening a push notification lands on /?alert=<id>: zoom to that alert.
  const focusAlertId = params.get('alert');
  useEffect(() => {
    const a = alerts.find((x) => x.id === focusAlertId);
    if (!a) return;
    const c = a.center ?? districtById[a.district];
    if (c) setCamera({ center: c, zoom: a.cells?.length ? 13 : 11 });
  }, [focusAlertId, alerts, districtById]);

  // Live location: one watch runs from the moment location is allowed, so the
  // blue dot follows you while browsing and while navigating.
  const startWatch = useCallback(() => {
    if (watchId.current != null || !navigator.geolocation) return;
    watchId.current = navigator.geolocation.watchPosition(
      (p) => {
        // Phone GPS in a browser wanders between buildings. Drop a poor fix
        // when a good one arrived moments ago, so the dot does not jump.
        const acc = p.coords.accuracy;
        const now = Date.now();
        const good = lastGoodFix.current;
        if (Number.isFinite(acc) && acc > 40 && good && now - good.t < 15000 && good.acc < 25) return;
        if (Number.isFinite(acc) && acc <= 25) lastGoodFix.current = { t: now, acc };
        setMe({ lat: p.coords.latitude, lng: p.coords.longitude, heading: p.coords.heading, speed: p.coords.speed, accuracy: acc });
        const v = p.coords.speed;
        if (Number.isFinite(v) && v >= 0) setSpeedAvg((a) => ({ v: a.v == null ? v : a.v * 0.92 + v * 0.08, n: a.n + 1 }));
      },
      (err) => {
        if (err.code !== 1) return; // keep watching through brief signal loss
        navigator.geolocation.clearWatch(watchId.current);
        watchId.current = null;
        setLocState('denied');
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    );
  }, []);

  const locate = useCallback(
    (opts = {}) => {
      if (!navigator.geolocation) return setLocState('unavailable');
      setLocState('locating');
      // This call is what makes the phone show its "Allow location?" prompt.
      navigator.geolocation.getCurrentPosition(
        (p) => {
          const here = { lat: p.coords.latitude, lng: p.coords.longitude, heading: p.coords.heading, speed: p.coords.speed };
          setMe(here);
          setLocState('ok');
          startWatch();
          if (opts.quiet) return;
          // Frame you and the nearest open centre together.
          const nearest = rankCentres(here, centres)[0];
          setCamera(nearest ? { fit: [[here.lng, here.lat], [nearest.lng, nearest.lat]], maxZoom: 15 } : { center: here, zoom: 13.5 });
        },
        (err) => setLocState(err.code === 1 ? 'denied' : err.code === 2 ? 'unavailable' : 'timeout'),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
      );
    },
    [centres, startWatch],
  );

  // If location is already allowed, show the live dot straight away. If the
  // person turns it on in settings while the app is open, pick it up at once.
  const locateRef = useRef(locate);
  useLayoutEffect(() => {
    locateRef.current = locate;
  }, [locate]);
  useEffect(() => {
    let status;
    const onChange = () => status?.state === 'granted' && locateRef.current({ quiet: true });
    navigator.permissions
      ?.query({ name: 'geolocation' })
      .then((st) => {
        status = st;
        if (st.state === 'granted') locateRef.current({ quiet: true });
        st.addEventListener?.('change', onChange);
      })
      .catch(() => {});
    return () => status?.removeEventListener?.('change', onChange);
  }, []);

  const flyToAlert = (a) => {
    const c = a.center ?? districtById[a.district];
    if (c) setCamera({ center: c, zoom: a.cells?.length ? 13.5 : 11 });
  };

  // Plan routes to the selected centre (and the next nearest open one), then
  // let the shared safe-routing rule pick the best that avoids flooded cells.
  const planRoute = useCallback(async (opts = {}) => {
    const keepNav = opts.keepNav === true;
    if (!me || !selected) return;
    if (!keepNav) {
      setPlan({ loading: true });
      setMode('preview');
    }
    try {
      // A centre the user picked is the only destination. Otherwise compare the
      // two nearest open centres and let the safe-routing rule choose.
      const targets = picked || !isOpen(selected) ? [selected] : [selected, ...ranked.filter((c) => c.id !== selected.id && isOpen(c)).slice(0, 1)];
      const candidates = (await Promise.all(targets.map((c) => fetchRoutesWithSteps(me, c).catch(() => [])))).flat();
      let best = chooseSafeRoute(candidates, floodedCells);
      if (!best) return setPlan({ error: true });
      // Every route crosses a flood: look for a dry detour around it.
      if (best.blocked) {
        const detours = await fetchFloodDetours(me, best.route.centre, best.floodedCells);
        if (detours.length) {
          candidates.push(...detours);
          best = chooseSafeRoute(candidates, floodedCells);
        }
      }
      const alternatives = candidates
        .filter((r) => r !== best.route && r.coords !== best.route.coords)
        .map((r) => ({ ...r, flooded: floodedCellsOnRoute(r.coords, floodedCells) }))
        .sort((a, b) => a.durationS - b.durationS)
        .slice(0, 2)
        .map((r) => ({ ...r, bubbleNote: r.flooded.length ? t('route_flooded') : r.centre.id !== best.route.centre.id ? r.centre.name : '' }));
      const route = { ...best.route, bubbleNote: best.blocked ? t('route_caution') : t('route_safest') };
      setPlan({ route, alternatives, blocked: best.blocked, avoided: floodedCells.size });
      setSelectedId(route.centre.id);
      if (keepNav) {
        // Rerouted while driving: stay in navigation and announce it.
        lastSpoken.current = -1;
        voice.say(t('rerouting'));
        setCamera({ follow: true, duration: 600 });
      } else {
        setCamera({ fit: [[me.lng, me.lat], ...route.coords, ...alternatives.flatMap((a) => a.coords)] });
      }
    } catch {
      if (!keepNav) setPlan({ error: true });
    }
  }, [me, selected, picked, ranked, floodedCells, t, voice]);

  const chooseAlternative = (alt) => {
    if (!plan?.route) return;
    const others = [plan.route, ...plan.alternatives.filter((a) => a !== alt)].map((r) => ({ ...r, flooded: r.flooded ?? floodedCellsOnRoute(r.coords, floodedCells) }));
    setPlan({ ...plan, route: { ...alt, bubbleNote: alt.flooded?.length ? t('route_caution') : '' }, alternatives: others.map((r) => ({ ...r, bubbleNote: r.flooded.length ? t('route_flooded') : '' })), blocked: Boolean(alt.flooded?.length) });
  };

  const startNav = () => {
    if (!plan?.route) return;
    setMode('nav');
    setExpanded(false);
    lastSpoken.current = -1;
    setSpeedAvg({ v: null, n: 0 });
    startWatch();
    setCamera({ follow: true, duration: 1200 });
  };

  const endNav = useCallback(() => {
    window.speechSynthesis?.cancel();
    setMode('browse');
    setPlan(null);
    if (me) setCamera({ center: me, zoom: 14 });
  }, [me]);

  useEffect(() => () => watchId.current != null && navigator.geolocation.clearWatch(watchId.current), []);

  // Your actual driving speed, smoothed, so the arrival time adapts to real
  // conditions (slow traffic, rain) the way Waze's does, not only the map's
  // typical road speeds.
  const nav = useMemo(() => {
    if (mode !== 'nav' || !plan?.route) return null;
    const p = progress(plan.route, me);
    const a = speedAvg;
    // After ~30 GPS fixes, blend typical speed with how fast you are really going.
    if (p && a.n > 30 && a.v > 0.5 && p.remainingS > 0) {
      const typical = p.remainingM / p.remainingS;
      const blended = typical * 0.5 + a.v * 0.5;
      return { ...p, remainingS: p.remainingM / Math.max(1, blended) };
    }
    return p;
  }, [mode, plan, me, speedAvg]);

  // Speak each manoeuvre like Waze: an early prompt with a rounded distance
  // and a "now" prompt just before the turn, timed by your speed.
  useEffect(() => {
    if (!nav) return;
    const st = lastSpoken.current;
    const step = nav.stepIndex;
    const said = st && st.step === step ? { ...st } : { step, early: false, now: false };
    const speed = Number.isFinite(me?.speed) && me.speed > 0 ? me.speed : speedAvg.v;
    const { early, now } = promptDistances(speed);
    const text = instruction(nav.next, lang, plan.route.centre.name);
    if (!said.now && nav.toNextM <= now) {
      voice.say(text);
      said.early = true;
      said.now = true;
    } else if (!said.early && (nav.toNextM <= early || st === -1)) {
      voice.say(`${spokenDistance(nav.toNextM, lang)}, ${text}`);
      said.early = true;
    }
    lastSpoken.current = said;
  }, [nav, voice, lang, plan, me, speedAvg]);

  // While navigating, draw only the road ahead and, when you are clearly on
  // the route, sit the dot on it instead of wandering into buildings.
  const navRoute = useMemo(() => (nav?.ahead && plan?.route ? { ...plan.route, coords: nav.ahead } : null), [nav, plan]);
  const shownMe = useMemo(() => {
    if (!me || !nav?.snapped) return me;
    const snapWithin = Math.max(20, Math.min(35, (me.accuracy ?? 15) + 10));
    return nav.offRouteM <= snapWithin ? { ...me, lat: nav.snapped.lat, lng: nav.snapped.lng } : me;
  }, [me, nav]);

  // While driving, re-check the route against the live flood reports.
  const floodAhead = useMemo(() => mode === 'nav' && Boolean(plan?.route) && floodedCellsOnRoute(nav?.ahead ?? plan.route.coords, floodedCells).length > 0, [mode, plan, nav, floodedCells]);

  // Like Waze: reroute by itself when a flood is reported on the route ahead
  // or when you leave the route, at most every 20 seconds.
  const planRef = useRef(planRoute);
  useLayoutEffect(() => {
    planRef.current = planRoute;
  }, [planRoute]);
  const lastReroute = useRef(0);
  const offSince = useRef(0);
  useEffect(() => {
    if (mode !== 'nav' || !nav) return;
    const now = Date.now();
    // Off the line by more than 40 m (plus GPS error) for 4 seconds.
    const limit = 40 + Math.min(30, me?.accuracy ?? 0);
    if (Number.isFinite(nav.offRouteM) && nav.offRouteM > limit) offSince.current ||= now;
    else offSince.current = 0;
    const reroute = () => {
      const t = Date.now();
      if (t - lastReroute.current < 12000) return;
      lastReroute.current = t;
      planRef.current({ keepNav: true });
    };
    if (floodAhead) return reroute();
    if (!offSince.current) return undefined;
    // GPS may not send a new fix while you stand still, so check again once
    // the 4 seconds are up instead of waiting for the next position.
    const wait = 4000 - (now - offSince.current);
    if (wait <= 0) return reroute();
    const id = setTimeout(reroute, wait);
    return () => clearTimeout(id);
  }, [mode, nav, floodAhead, me]);

  useEffect(() => {
    if (!planFor || selected?.id !== planFor) return;
    setPlanFor(null);
    planRoute();
  }, [planFor, selected, planRoute]);

  const ferryRoute = Boolean(plan?.route?.ferries?.length);
  const fullTarget = Boolean(plan?.route && !isOpen(plan.route.centre));
  const needsConfirm = ferryRoute || fullTarget;
  const altCentre = nearestOpen && plan?.route && nearestOpen.id !== plan.route.centre.id ? nearestOpen : null;

  // Try the installed app first. If the page is still in front after a
  // moment, the app is not there: offer the store or the web version.
  const openApp = (e, a) => {
    if (!a.app) return;
    e.preventDefault();
    let left = false;
    const away = () => {
      if (document.visibilityState === 'hidden') left = true;
    };
    const blur = () => (left = true);
    document.addEventListener('visibilitychange', away);
    window.addEventListener('pagehide', blur);
    window.addEventListener('blur', blur);
    window.location.href = a.app;
    setTimeout(() => {
      document.removeEventListener('visibilitychange', away);
      window.removeEventListener('pagehide', blur);
      window.removeEventListener('blur', blur);
      if (!left) setMissingApp(a);
    }, 1600);
  };

  const openReport = (id) => {
    const r = reports.find((x) => x.id === id);
    if (r) setReportPopup(r);
  };


  // ---------- Sheet content per mode ----------
  let peek;
  let more = null;
  if (mode === 'browse') {
    const picks = selectedId ? centres.find((c) => c.id === selectedId) : null;
    if (!me && picks) {
      // A centre tapped before sharing location: show it, and ask for location
      // only to draw the route.
      peek = (
        <div className="sheet-section">
          <div className="eyebrow">{t('reliefCentre')}</div>
          <h2 className="sheet-title">{picks.name}</h2>
          {picks.sample && <span className="tag-sample">{t('sampleData')}</span>}
          <div className="stat-row">
            {spacesLeft(picks) != null ? (
              <div><strong>{spacesLeft(picks)}<small> / {picks.capacity}</small></strong><span>{t('spacesLeft')}</span></div>
            ) : (
              <div><strong>{picks.capacity ?? '—'}</strong><span>{t('capacityLabel')}</span></div>
            )}
            <div><strong className={isOpen(picks) ? 'pos' : 'neg'}>{isOpen(picks) ? t('status_open') : t(`centre_${centreState(picks)}`)}</strong><span>{t('statusLabel')}</span></div>
          </div>
          {!isOpen(picks) && (
            <div className="safety bad">
              <Icon name="warning" size={17} />
              <span>{t(centreState(picks) === 'full' ? 'centreFullNotice' : 'centreClosedNotice')}</span>
            </div>
          )}
          <button className="btn btn-primary btn-block" onClick={() => (compass.enable(), locate())} disabled={locState === 'locating'}>
            <Icon name="locate" size={18} />
            {locState === 'locating' ? t('locating') : t('shareForRoute')}
          </button>
          <LocationHelp state={locState} t={t} onRetry={() => locate()} />
          <div className="open-in" aria-label={t('openIn')}>
            <span className="open-in-label">{t('openIn')}</span>
            {appLinks(picks).map((a) => (
              <a key={a.id} className={`app-chip app-${a.id}`} href={a.href} target={a.href.startsWith('http') ? '_blank' : undefined} rel="noreferrer" onClick={(e) => openApp(e, a)}>
                {a.label}
              </a>
            ))}
          </div>
          <p className="hint open-in-hint">{t('grabPickupHint')}</p>
        </div>
      );
    } else if (!me) {
      peek = (
        <div className="sheet-section">
          <div className="eyebrow">{t('nearestSafePlace')}</div>
          <h2 className="sheet-title">{t('findSafePlace')}</h2>
          <p className="sheet-sub">{t('findSafePlaceSub')}</p>
          <button className="btn btn-primary btn-block" onClick={() => (compass.enable(), setSelectedId(null), setPicked(false), locate())} disabled={locState === 'locating'}>
            <Icon name="locate" size={18} />
            {locState === 'locating' ? t('locating') : t('findNearest')}
          </button>
          <LocationHelp state={locState} t={t} onRetry={() => locate()} />
        </div>
      );
    } else if (selected) {
      peek = (
        <div className="sheet-section">
          <div className="eyebrow">{selected.id === nearestOpen?.id ? t('nearestSafePlace') : t('reliefCentre')}</div>
          <h2 className="sheet-title">{selected.name}</h2>
          {selected.sample && <span className="tag-sample">{t('sampleData')}</span>}
          <div className="stat-row">
            <div><strong>{selected.distanceKm != null ? `${selected.distanceKm.toFixed(1)} km` : '—'}</strong><span>{t('distance')}</span></div>
            {spacesLeft(selected) != null ? (
              <div><strong>{spacesLeft(selected)}<small> / {selected.capacity}</small></strong><span>{t('spacesLeft')}</span></div>
            ) : (
              <div><strong>{selected.capacity ?? '—'}</strong><span>{t('capacityLabel')}</span></div>
            )}
            <div><strong className={isOpen(selected) ? 'pos' : 'neg'}>{isOpen(selected) ? t('status_open') : t(`centre_${centreState(selected)}`)}</strong><span>{t('statusLabel')}</span></div>
          </div>
          {!isOpen(selected) && (
            <div className="safety bad">
              <Icon name="warning" size={17} />
              <span>{t(centreState(selected) === 'full' ? 'centreFullNotice' : 'centreClosedNotice')}</span>
            </div>
          )}
          {picked && worthSwitching(selected, nearestOpen) && (
            <div className="safety tip">
              <Icon name="route" size={17} />
              <span>{t('closerHint', { name: nearestOpen.name, km: (selected.distanceKm - nearestOpen.distanceKm).toFixed(1) })}</span>
              <button className="link-btn" onClick={() => (setSelectedId(nearestOpen.id), setCamera({ center: nearestOpen, zoom: 14 }))}>{t('switchCentre')}</button>
            </div>
          )}
          <button className="btn btn-primary btn-block" onClick={planRoute}>
            <Icon name="route" size={18} />
            {t('safeRoute')}
          </button>
          <div className="open-in" aria-label={t('openIn')}>
            <span className="open-in-label">{t('openIn')}</span>
            {appLinks(selected).map((a) => (
              <a key={a.id} className={`app-chip app-${a.id}`} href={a.href} target={a.href.startsWith('http') ? '_blank' : undefined} rel="noreferrer" onClick={(e) => openApp(e, a)}>
                {a.label}
              </a>
            ))}
          </div>
          <p className="hint open-in-hint">{t('grabPickupHint')}</p>
        </div>
      );
      more = (
        <div className="sheet-section">
          <div className="eyebrow">{t('otherCentres')}</div>
          <ul className="list">
            {ranked.filter((c) => c.id !== selected.id).slice(0, 4).map((c) => (
              <li key={c.id}>
                <button className={`list-row${isOpen(c) ? '' : ' is-full'}`} onClick={() => (setSelectedId(c.id), setPicked(true), setCamera({ center: c, zoom: 14 }))}>
                  <span className={`list-icon ${isOpen(c) ? 'ok' : 'muted'}`} dangerouslySetInnerHTML={{ __html: familySvg(18, 2) }} />
                  <span className="list-main">
                    <strong>{c.name}</strong>
                    <span>{t('kmAway', { km: c.distanceKm.toFixed(1) })} · {spacesLeft(c) != null ? t('spaces', { n: spacesLeft(c) }) : t('capacity', { n: c.capacity })}{!isOpen(c) ? ` · ${t(`centre_${centreState(c)}`)}` : ''}</span>
                  </span>
                  <Icon name="chevronRight" size={16} className="list-chevron" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      );
    } else {
      peek = (
        <div className="sheet-section">
          <div className="eyebrow">{t('nearestSafePlace')}</div>
          <p className="sheet-sub">{t('noCentres')}</p>
        </div>
      );
    }
  } else if (mode === 'preview') {
    peek = (
      <div className="sheet-section">
        <div className="sheet-head-row">
          <div className="eyebrow">{t('routeTo', { name: plan?.route?.centre.name ?? selected?.name ?? '' })}</div>
          <button className="icon-btn ghost" onClick={endNav} aria-label={t('close')}>
            <Icon name="close" size={16} />
          </button>
        </div>
        {plan?.loading && <div className="skeleton-row"><span /><span /></div>}
        {plan?.error && <p className="form-msg error">{t('routeError')}</p>}
        {plan?.route && (
          <>
            <div className="eta">
              <strong className={plan.blocked ? 'warn' : 'pos'}>{formatDuration(plan.route.durationS, lang)}</strong>
              <span>{formatDistance(plan.route.distanceM)} · {t('arrive', { time: arrivalTime(plan.route.durationS, lang) })}</span>
            </div>
            <div className={`safety ${plan.blocked ? 'bad' : 'good'}`}>
              <Icon name={plan.blocked ? 'warning' : 'shield'} size={17} />
              <span>{plan.blocked ? t('routeBlocked') : plan.avoided ? t('routeSafe', { n: plan.avoided }) : t('routeClear')}</span>
            </div>
            {plan.route.ferries?.length > 0 && (
              <div className="safety bad">
                <Icon name="warning" size={17} />
                <span>{t('ferryNotice')}</span>
                {nearestOpen && nearestOpen.id !== plan.route.centre.id && (
                  <button className="link-btn" onClick={() => (endNav(), setSelectedId(nearestOpen.id), setPicked(true), setCamera({ center: nearestOpen, zoom: 14 }))}>{t('switchCentre')}</button>
                )}
              </div>
            )}
            <div className="btn-row">
              <button className="btn btn-primary grow" onClick={() => (compass.enable(), needsConfirm ? setConfirmStart(true) : startNav())}>{t('startNav')}</button>
              <button className="btn btn-tonal" onClick={endNav}>{t('cancel')}</button>
            </div>
          </>
        )}
      </div>
    );
    if (plan?.alternatives?.length) {
      more = (
        <div className="sheet-section">
          <div className="eyebrow">{t('otherRoutes')}</div>
          <ul className="list">
            {plan.alternatives.map((r, i) => (
              <li key={i}>
                <button className="list-row" onClick={() => chooseAlternative(r)}>
                  <span className={`list-icon ${r.flooded?.length ? 'bad' : ''}`}><Icon name={r.flooded?.length ? 'warning' : 'route'} size={18} /></span>
                  <span className="list-main">
                    <strong>{formatDuration(r.durationS, lang)} · {formatDistance(r.distanceM)}</strong>
                    <span>{r.centre.name}{r.flooded?.length ? ` · ${t('route_floodedN', { n: r.flooded.length })}` : ''}</span>
                  </span>
                  <Icon name="chevronRight" size={16} className="list-chevron" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      );
    }
  } else if (mode === 'nav' && plan?.route) {
    const remainingS = nav?.remainingS ?? plan.route.durationS;
    peek = (
      <div className="sheet-section">
        <div className="nav-eta">
          <div className="eta">
            <strong className="pos">{formatDuration(remainingS, lang)}</strong>
            <span>{formatDistance(nav?.remainingM ?? plan.route.distanceM)} · {t('arrive', { time: arrivalTime(remainingS, lang) })}</span>
          </div>
          <button className="end-btn" onClick={endNav}>{t('endNav')}</button>
        </div>
        <div className={`safety ${floodAhead ? 'bad' : 'good'}`}>
          <Icon name={floodAhead ? 'warning' : 'shield'} size={17} />
          <span>{floodAhead ? t('floodAhead') : t('routeWatching')}</span>
          {floodAhead && <button className="link-btn" onClick={() => planRoute({ keepNav: true })}>{t('reroute')}</button>}
        </div>
      </div>
    );
    more = (
      <div className="sheet-section">
        <div className="eyebrow">{t('steps')}</div>
        <ol className="steps">
          {plan.route.steps.slice(nav?.stepIndex ?? 0).map((s, i) => (
            <li key={i}>
              <Icon name={maneuverIcon(s)} size={20} stroke={2.2} />
              <span>{instruction(s, lang, plan.route.centre.name)}</span>
              <em>{formatDistance(s.distanceM)}</em>
            </li>
          ))}
        </ol>
      </div>
    );
  }

  return (
    <div ref={screenRef} className={`map-screen mode-${mode}${active ? '' : ' inactive'}`}>
      <MapView
        theme={theme}
        alerts={alerts}
        districtById={districtById}
        reports={reports}
        centres={centres}
        me={shownMe}
        heading={Number.isFinite(compass.heading) ? compass.heading : me?.heading}
        route={mode === 'nav' && nav?.ahead ? navRoute : mode !== 'browse' ? plan?.route : null}
        alternatives={mode === 'preview' ? plan?.alternatives ?? [] : []}
        selectedCentreId={selectedId || mode !== 'browse' ? selected?.id : null}
        camera={camera}
        padding={padding}
        navigating={mode === 'nav'}
        onSelectCentre={(id) => {
          setSelectedId(id);
          setPicked(true);
          setExpanded(false);
          if (mode !== 'nav') setMode('browse');
        }}
        onMapTap={() => {
          if (mode === 'browse' && selectedId) {
            setSelectedId(null);
            setPicked(false);
          }
        }}
        onSelectAlert={(id) => {
          const a = alerts.find((x) => x.id === id);
          if (a) flyToAlert(a);
        }}
        onSelectReport={openReport}
        sampleLabel={t('sampleData')}
        failedText={t('mapFailed')}
      />

      {/* Top: turn banner while navigating, otherwise the most urgent alert. */}
      <div className="map-top">
        {mode === 'nav' && nav ? (
          <div className="turn-banner" aria-live="polite">
            <div className="turn-main">
              <Icon name={maneuverIcon(nav.next)} size={40} stroke={2.6} />
              <div>
                <strong>{formatDistance(nav.toNextM)}</strong>
                <span>{instruction(nav.next, lang, plan.route.centre.name)}</span>
              </div>
            </div>
            {nav.then && (
              <div className="turn-then">
                {t('then')} <Icon name={maneuverIcon(nav.then)} size={15} stroke={2.4} /> {nav.then.name || instruction(nav.then, lang, plan.route.centre.name)}
              </div>
            )}
          </div>
        ) : (
          mode !== 'nav' && (
            <>
              {topAlert ? (
                <button className={`alert-card glass sev-${topAlert.severity}${me ? ' compact' : ''}`} onClick={() => flyToAlert(topAlert)}>
                  <div className="alert-card-head">
                    <SeverityChip severity={topAlert.severity} t={t} />
                    <span>{districtById[topAlert.district]?.name ?? topAlert.district} · {timeAgo(topAlert.createdAt, lang)}</span>
                  </div>
                  <strong>{topAlert.title}</strong>
                  {topAlert.message && <p>{topAlert.message}</p>}
                  {alerts.length > 1 && (
                    <Link to="/alerts" className="alert-more" onClick={(e) => e.stopPropagation()}>
                      {t('moreAlerts', { n: alerts.length - 1 })} <Icon name="chevronRight" size={14} />
                    </Link>
                  )}
                </button>
              ) : (
                <div className="calm-chip glass">
                  <span className="calm-dot" />
                  {t('noAlertsShort')}
                </div>
              )}
            </>
          )
        )}
        {/* Floating map controls. */}
        <div className="map-controls glass">
          {mode === 'nav' ? (
            <button className="icon-btn" onClick={() => voice.setMuted(!voice.muted)} aria-label={voice.muted ? t('voiceOn') : t('voiceOff')} aria-pressed={!voice.muted}>
              <Icon name={voice.muted ? 'mute' : 'sound'} size={19} />
            </button>
          ) : (
            <button className="icon-btn" onClick={() => setLayersOpen((o) => !o)} aria-label={t('map_layers')} aria-expanded={layersOpen}>
              <Icon name="layers" size={19} />
            </button>
          )}
          <span className="divider" />
          <button
            className="icon-btn accent"
            onClick={() => (compass.enable(), mode === 'nav' ? setCamera({ follow: true }) : me ? setCamera({ center: me, zoom: 15 }) : locate())}
            aria-label={t('showMyLocation')}
          >
            <Icon name="locate" size={18} />
          </button>
        </div>
        {layersOpen && <LayersPanel onClose={() => setLayersOpen(false)} t={t} />}
      </div>

      {missingApp && (
        <div className="confirm-scrim" onClick={() => setMissingApp(null)}>
          <div className="confirm-card glass" role="alertdialog" aria-modal="true" aria-labelledby="app-title" onClick={(e) => e.stopPropagation()}>
            <span className={`confirm-icon app-badge app-${missingApp.id}`}>{missingApp.label[0]}</span>
            <h3 id="app-title">{t('appMissingTitle', { app: missingApp.label })}</h3>
            <p>{missingApp.web ? t('appMissingBodyWeb', { app: missingApp.label }) : t('appMissingBody', { app: missingApp.label })}</p>
            <a className="btn btn-primary btn-block" href={/Android/.test(navigator.userAgent) ? missingApp.store.android : missingApp.store.ios} target="_blank" rel="noreferrer" onClick={() => setMissingApp(null)}>
              {t('getApp', { app: missingApp.label })}
            </a>
            {missingApp.web && (
              <a className="btn btn-tonal btn-block" href={missingApp.web} target="_blank" rel="noreferrer" onClick={() => setMissingApp(null)}>
                {t('useWeb', { app: missingApp.label })}
              </a>
            )}
            <button className="link-btn" onClick={() => setMissingApp(null)}>{t('cancel')}</button>
          </div>
        </div>
      )}
      {confirmStart && plan?.route && (
        <div className="confirm-scrim" onClick={() => setConfirmStart(false)}>
          <div className="confirm-card glass" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" onClick={(e) => e.stopPropagation()}>
            <span className="confirm-icon"><Icon name="warning" size={22} /></span>
            <h3 id="confirm-title">{ferryRoute ? t('ferryConfirmTitle') : t('fullConfirmTitle')}</h3>
            <p>{ferryRoute ? t('ferryConfirmBody') : t('centreFullNotice')}</p>
            {altCentre && (
              <button className="btn btn-primary btn-block" onClick={() => (setConfirmStart(false), setSelectedId(altCentre.id), setPicked(true), setPlanFor(altCentre.id))}>
                <span className="confirm-go">
                  <span>{t('goToClosest')}</span>
                  <small>{altCentre.name.replace(/^SAMPLE Relief Centre /, '')} · {altCentre.distanceKm.toFixed(1)} km</small>
                </span>
              </button>
            )}
            <button className="btn btn-tonal btn-block" onClick={() => (setConfirmStart(false), startNav())}>
              {ferryRoute ? t('continueFerry') : t('continueAnyway')}
            </button>
            <button className="link-btn" onClick={() => setConfirmStart(false)}>{t('cancel')}</button>
          </div>
        </div>
      )}
      {reportPopup && (
        <div className="report-pop glass" role="dialog" aria-label={t('legend_verified')}>
          <span className="chip" style={{ '--chip': LEVEL_COLOR[reportPopup.waterLevel] }}>{t(`level_${reportPopup.waterLevel}`)}</span>
          <span className="muted">{timeAgo(reportPopup.createdAt, lang)}</span>
          {reportPopup.note && <p>{reportPopup.note}</p>}
          <button className="icon-btn ghost" onClick={() => setReportPopup(null)} aria-label={t('close')}>
            <Icon name="close" size={15} />
          </button>
        </div>
      )}

      <Sheet expanded={expanded} onExpandedChange={setExpanded} wake={`${selectedId ?? ''}|${mode}`} peek={peek} more={more} docked={desktop} label={t('nearestSafePlace')} expandLabel={t('expand')} collapseLabel={t('collapse')} />
    </div>
  );
}
