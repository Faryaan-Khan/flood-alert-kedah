import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { bounds } from '@shared/geohash.js';
import { themedStyle } from './style.js';
import { KEDAH, LEVEL_COLOR, SEV_COLOR } from './colors.js';

// Served from our own origin so the Content-Security-Policy can stay strict
// (worker-src 'self'), instead of the blob: worker MapLibre would create.
maplibregl.setWorkerUrl(workerUrl);

const ROUTE = { light: { main: '#0a7cff', casing: '#ffffff', alt: '#9aa1aa' }, dark: { main: '#4ea1ff', casing: '#0b0e13', alt: '#56606d' } };

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const fc = (features) => ({ type: 'FeatureCollection', features });

/** Circle polygon (~64 points) for alerts that cover a whole district. */
function circleRing(lat, lng, radiusKm) {
  const ring = [];
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * 2 * Math.PI;
    ring.push([lng + (radiusKm / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.cos(a), lat + (radiusKm / 110.574) * Math.sin(a)]);
  }
  return ring;
}

function alertFeatures(alerts, districtById) {
  const out = [];
  for (const a of alerts) {
    const props = { id: a.id, severity: a.severity };
    if (a.cells?.length) {
      for (const c of a.cells) {
        const b = bounds(c);
        out.push({
          type: 'Feature',
          properties: props,
          geometry: { type: 'Polygon', coordinates: [[[b.west, b.south], [b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south]]] },
        });
      }
    } else {
      const d = districtById[a.district];
      if (d) out.push({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [circleRing(d.lat, d.lng, 10)] } });
    }
  }
  return out;
}

const reportFeatures = (reports) =>
  reports.map((r) => ({ type: 'Feature', properties: { id: r.id, level: r.waterLevel }, geometry: { type: 'Point', coordinates: [r.lng, r.lat] } }));

const centreFeatures = (centres) =>
  centres.map((c) => ({
    type: 'Feature',
    properties: { id: c.id, name: c.name, closed: c.status === 'full' || c.status === 'closed' },
    geometry: { type: 'Point', coordinates: [c.lng, c.lat] },
  }));

// Relief centres use the same visual language as the base map's own places:
// a round category badge (green, like other civic POIs) with a bed glyph,
// and a label that gives way to other labels instead of piling up.
const CENTRE_GREEN = { light: '#0f9d58', dark: '#2fbf71' };
const CENTRE_TEXT = { light: '#0b7a43', dark: '#7fe0a8' };
const CLOSED_GREY = { light: '#8e8e93', dark: '#636366' };

function bedGlyph(ctx, cx, cy, s) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.strokeStyle = '#fff';
  ctx.fillStyle = '#fff';
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-7, -5);
  ctx.lineTo(-7, 6);
  ctx.moveTo(-7, 2.5);
  ctx.lineTo(7, 2.5);
  ctx.lineTo(7, 6);
  ctx.moveTo(7, 2.5);
  ctx.lineTo(7, -0.5);
  ctx.quadraticCurveTo(7, -2.5, 5, -2.5);
  ctx.lineTo(-1.5, -2.5);
  ctx.lineTo(-1.5, 2.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-4.2, -0.6, 1.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function badgeImage(fill, ring) {
  const r = 2; // device pixel ratio for crisp icons
  const size = 30 * r;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  ctx.shadowColor = 'rgba(0,0,0,0.28)';
  ctx.shadowBlur = 3 * r;
  ctx.shadowOffsetY = 1 * r;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 11.5 * r, 0, Math.PI * 2);
  ctx.fillStyle = ring;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 10 * r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  bedGlyph(ctx, size / 2, size / 2 + 0.5 * r, 0.82 * r);
  return { width: size, height: size, data: ctx.getImageData(0, 0, size, size).data };
}

const lineFeature = (coords, props = {}) => ({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: coords } });

function addOverlays(map, theme) {
  const c = ROUTE[theme] ?? ROUTE.light;
  const empty = fc([]);
  for (const id of ['alerts', 'reports', 'alts', 'route', 'centres']) if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: empty });
  const sev = ['match', ['get', 'severity'], 'evacuate', SEV_COLOR.evacuate, 'warning', SEV_COLOR.warning, SEV_COLOR.advisory];
  // Draw under the place labels so street and town names stay readable.
  const before = map.getLayer('label_other') ? 'label_other' : undefined;
  map.addLayer({ id: 'alert-fill', type: 'fill', source: 'alerts', paint: { 'fill-color': sev, 'fill-opacity': 0.2, 'fill-antialias': false } }, before);
  map.addLayer({ id: 'alts-casing', type: 'line', source: 'alts', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.casing, 'line-width': 9 } }, before);
  map.addLayer({ id: 'alts-line', type: 'line', source: 'alts', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.alt, 'line-width': 5.5 } }, before);
  map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.casing, 'line-width': 11 } }, before);
  map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.main, 'line-width': 7 } }, before);
  // Verified reports: a dot coloured by water depth (red waist, orange knee,
  // amber ankle) with a soft lighter ring of the same hue, like the "you" glow.
  const lvl = ['match', ['get', 'level'], 'waist', LEVEL_COLOR.waist, 'knee', LEVEL_COLOR.knee, LEVEL_COLOR.ankle];
  map.addLayer({ id: 'report-halo', type: 'circle', source: 'reports', paint: { 'circle-color': lvl, 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 7, 15, 12.5], 'circle-opacity': theme === 'dark' ? 0.3 : 0.24 } });
  map.addLayer({
    id: 'report-dot',
    type: 'circle',
    source: 'reports',
    paint: {
      'circle-color': lvl,
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 4, 15, 7],
      'circle-stroke-color': theme === 'dark' ? '#0b0e13' : '#ffffff',
      'circle-stroke-width': 1.5,
    },
  });
  // Outline contrasts with the map: black on the day map, white on the night map.
  const ring = theme === 'dark' ? '#ffffff' : '#0b0d12';
  for (const [name, fill] of [['centre-open', CENTRE_GREEN[theme]], ['centre-closed', CLOSED_GREY[theme]]]) {
    if (!map.hasImage(name)) map.addImage(name, badgeImage(fill, ring), { pixelRatio: 2 });
  }
  map.addLayer({
    id: 'centres',
    type: 'symbol',
    source: 'centres',
    layout: {
      'icon-image': ['case', ['get', 'closed'], 'centre-closed', 'centre-open'],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 8, 0.62, 13, 1],
      'icon-allow-overlap': true,
      'symbol-sort-key': ['case', ['get', 'closed'], 1, 0],
      'text-field': ['step', ['zoom'], '', 11.5, ['get', 'name']],
      'text-font': ['Noto Sans Bold'],
      'text-size': 12,
      'text-max-width': 9,
      'text-optional': true,
      'text-variable-anchor': ['left', 'right', 'top'],
      'text-radial-offset': 1.25,
    },
    paint: {
      'text-color': ['case', ['get', 'closed'], CLOSED_GREY[theme], CENTRE_TEXT[theme]],
      'text-halo-color': theme === 'dark' ? 'rgba(11,14,19,0.92)' : 'rgba(255,255,255,0.95)',
      'text-halo-width': 1.4,
    },
  });
}

function el(className, html = '') {
  const d = document.createElement('div');
  d.className = className;
  d.innerHTML = html;
  return d;
}

const BED = '<svg width="20" height="20" viewBox="-10 -10 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M-7-5V6M-7 2.5H7V6M7 2.5V-.5Q7-2.5 5-2.5H-1.5V2.5"/><circle cx="-4.2" cy="-.6" r="1.9" fill="currentColor" stroke="none"/></svg>';

/**
 * The interactive map. Imperative MapLibre underneath; React only passes data
 * and camera requests down. Data changes update GeoJSON sources in place, so
 * nothing flickers when Firestore pushes a new report or alert.
 */
export default function MapView({
  theme,
  alerts = [],
  districtById = {},
  reports = [],
  centres = [],
  me = null,
  route = null,
  alternatives = [],
  selectedCentreId = null,
  camera = null,
  padding = { top: 0, bottom: 0, left: 0, right: 0 },
  navigating = false,
  onSelectCentre,
  onSelectAlert,
  onSelectReport,
  onUserGesture,
  sampleLabel = '',
  failedText = 'Map unavailable',
}) {
  const box = useRef(null);
  const mapRef = useRef(null);
  const [ready, setReady] = useState(0); // bumps on every style load
  const [failed, setFailed] = useState(false);
  const markers = useRef({ selected: null, me: null, bubbles: [] });
  const handlers = useRef({});
  useLayoutEffect(() => {
    handlers.current = { onSelectCentre, onSelectAlert, onSelectReport, onUserGesture };
  });

  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    let map;
    themedStyle(theme)
      .then((style) => {
        if (cancelled) return;
        map = new maplibregl.Map({
          container: box.current,
          style,
          center: [KEDAH.lng, KEDAH.lat],
          zoom: 8.6,
          maxPitch: 60,
          attributionControl: { compact: true },
          fadeDuration: 200,
        });
        map.__theme = theme;
        mapRef.current = map;
        map.on('style.load', () => {
          addOverlays(map, map.__theme);
          setReady((n) => n + 1);
        });
        const click = (layer, key) =>
          map.on('click', layer, (e) => {
            // A tap on a centre or report inside an alert zone is about that pin.
            if (layer === 'alert-fill' && map.queryRenderedFeatures(e.point, { layers: ['centres', 'report-dot'] }).length) return;
            const id = e.features?.[0]?.properties?.id;
            if (id) handlers.current[key]?.(id);
          });
        click('alert-fill', 'onSelectAlert');
        click('report-dot', 'onSelectReport');
        click('centres', 'onSelectCentre');
        for (const l of ['alert-fill', 'report-dot', 'centres']) {
          map.on('mouseenter', l, () => (map.getCanvas().style.cursor = 'pointer'));
          map.on('mouseleave', l, () => (map.getCanvas().style.cursor = ''));
        }
        map.on('dragstart', () => handlers.current.onUserGesture?.());
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Theme change: swap the base style; overlays are re-added on style.load.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || map.__theme === theme) return;
    map.__theme = theme;
    themedStyle(theme).then((style) => mapRef.current === map && map.setStyle(style));
  }, [theme, ready]);

  // Data → sources.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    map.getSource('alerts')?.setData(fc(alertFeatures(alerts, districtById)));
  }, [alerts, districtById, ready]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    map.getSource('reports')?.setData(fc(reportFeatures(reports)));
  }, [reports, ready]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    map.getSource('route')?.setData(fc(route ? [lineFeature(route.coords)] : []));
    map.getSource('alts')?.setData(fc(alternatives.map((r) => lineFeature(r.coords))));
  }, [route, alternatives, ready]);

  // Slow "breathing" on alert zones so they read as live, not static paint.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || reduceMotion() || !alerts.length) return undefined;
    let raf;
    const start = performance.now();
    // Softer on the night map, where the same opacity reads much heavier.
    const [low, amp] = theme === 'dark' ? [0.1, 0.08] : [0.13, 0.1];
    let last = -1;
    const loop = (t) => {
      const k = (Math.sin(((t - start) / 1600) * Math.PI) + 1) / 2;
      const v = Math.round((low + amp * k) * 200) / 200;
      // Only repaint when the value visibly changes, to spare phone batteries.
      if (v !== last && map.getLayer('alert-fill')) {
        map.setPaintProperty('alert-fill', 'fill-opacity', v);
        last = v;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [alerts.length, ready, theme]);

  // Relief centres: a symbol layer like the map's own places, plus one large
  // dropped pin for the selected centre (the way Apple and Google Maps do it).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    map.getSource('centres')?.setData(fc(centreFeatures(centres.filter((c) => c.id !== selectedCentreId))));
    const sel = centres.find((c) => c.id === selectedCentreId);
    const cur = markers.current.selected;
    if (cur && (!sel || cur.__id !== sel.id)) {
      cur.remove();
      markers.current.selected = null;
    }
    if (sel && !markers.current.selected) {
      const closed = sel.status === 'full' || sel.status === 'closed';
      const node = el(`centre-sel${closed ? ' closed' : ''}`, `<span class="pin-drop">${BED}</span><span class="centre-label"></span>`);
      node.querySelector('.centre-label').textContent = sel.name;
      node.setAttribute('aria-label', sel.name + (sel.sample ? ` (${sampleLabel})` : ''));
      const m = new maplibregl.Marker({ element: node, anchor: 'bottom' }).setLngLat([sel.lng, sel.lat]).addTo(map);
      m.__id = sel.id;
      markers.current.selected = m;
    }
  }, [centres, selectedCentreId, ready, sampleLabel]);

  // You-are-here dot with accuracy ring and heading.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (!me) {
      markers.current.me?.remove();
      markers.current.me = null;
      return;
    }
    if (!markers.current.me) {
      const node = el('me-marker', '<span class="me-pulse"></span><span class="me-heading"></span><span class="me-dot"></span>');
      markers.current.me = new maplibregl.Marker({ element: node, rotationAlignment: 'map', pitchAlignment: 'viewport' }).setLngLat([me.lng, me.lat]).addTo(map);
    }
    markers.current.me.setLngLat([me.lng, me.lat]);
    const node = markers.current.me.getElement();
    node.classList.toggle('has-heading', Number.isFinite(me.heading));
    if (Number.isFinite(me.heading)) node.style.setProperty('--heading', `${me.heading}deg`);
  }, [me, ready]);

  // Time bubbles on the chosen route and each alternative, like a sat-nav preview.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    for (const b of markers.current.bubbles) b.remove();
    markers.current.bubbles = [];
    if (navigating) return;
    const add = (r, main) => {
      if (!r?.coords?.length) return;
      const mid = r.coords[Math.floor(r.coords.length * (main ? 0.45 : 0.55))];
      const node = el(`route-bubble${main ? ' main' : ''}${r.flooded?.length ? ' flooded' : ''}`);
      const strong = document.createElement('strong');
      strong.textContent = `${Math.max(1, Math.round(r.durationS / 60))} min`;
      node.append(strong);
      if (r.bubbleNote) {
        const s = document.createElement('span');
        s.textContent = r.bubbleNote;
        node.append(s);
      }
      markers.current.bubbles.push(new maplibregl.Marker({ element: node, anchor: 'bottom-left' }).setLngLat(mid).addTo(map));
    };
    alternatives.forEach((r) => add(r, false));
    add(route, true);
  }, [route, alternatives, navigating, ready]);

  // Camera requests. A fit is re-run if the floating UI settles to a new size
  // within a moment of the request (the sheet and alert card animate in), so
  // the route always lands in the clear part of the screen.
  const camAt = useRef({ camera: null, t: 0 });
  const padKey = `${padding.top}|${padding.bottom}|${padding.left}|${padding.right}`;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !camera) return;
    const fresh = camAt.current.camera !== camera;
    if (fresh) camAt.current = { camera, t: performance.now() };
    else if (!camera.fit || performance.now() - camAt.current.t > 1500) return;
    const opts = { padding, duration: reduceMotion() ? 0 : camera.duration ?? 900, essential: true };
    if (camera.fit?.length) {
      const b = camera.fit.reduce((acc, [lng, lat]) => acc.extend([lng, lat]), new maplibregl.LngLatBounds(camera.fit[0], camera.fit[0]));
      // Shrink the padding if the screen is too small for it, rather than not moving.
      let pad = padding;
      for (let i = 0; i < 3 && !map.cameraForBounds(b, { padding: pad }); i++) {
        pad = { top: pad.top / 2, bottom: pad.bottom / 2, left: pad.left / 2, right: pad.right / 2 };
      }
      map.fitBounds(b, { ...opts, padding: pad, maxZoom: camera.maxZoom ?? 15, bearing: 0, pitch: 0 });
    } else if (camera.follow && me) {
      map.easeTo({ ...opts, center: [me.lng, me.lat], zoom: 16.5, pitch: 55, bearing: Number.isFinite(me.heading) ? me.heading : map.getBearing(), duration: camera.duration ?? 800 });
    } else if (camera.center) {
      map.flyTo({ ...opts, center: [camera.center.lng, camera.center.lat], zoom: camera.zoom ?? 13, bearing: 0, pitch: camera.pitch ?? 0, curve: 1.3, speed: 1.4 });
    }
    // camera objects are created fresh per request
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera, ready, padKey]);

  // Keep following the traveller while navigating.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !navigating || !me) return;
    map.easeTo({ center: [me.lng, me.lat], bearing: Number.isFinite(me.heading) ? me.heading : map.getBearing(), pitch: 55, zoom: Math.max(map.getZoom(), 16), padding, duration: 900, easing: (t) => t });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, navigating]);

  return (
    <div className="map-canvas" ref={box}>
      {failed && <div className="map-failed">{failedText}</div>}
    </div>
  );
}
