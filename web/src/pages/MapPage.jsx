import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MapContainer, TileLayer, CircleMarker, Circle, Rectangle, Polyline, Popup, useMap } from 'react-leaflet';
import { useCentres, useDistricts, useVerifiedReports, timeAgo } from '../data.js';
import { useI18n } from '../i18n.jsx';
import { rankCentres, directionsLinks } from '@shared/geo.js';
import { bounds, encode, MAP_PRECISION } from '@shared/geohash.js';
import { chooseSafeRoute, fetchRoutes } from '@shared/routing.js';
import { dispatcherUrl } from '../firebase.js';

const KEDAH = [5.95, 100.55];
const LEVEL_COLOR = { ankle: '#f2b705', knee: '#f27405', waist: '#d62828' };
const SEV_COLOR = { advisory: '#f2b705', warning: '#f27405', evacuate: '#d62828' };

function FlyTo({ target }) {
  const map = useMap();
  useEffect(() => {
    if (target) map.flyTo([target.lat, target.lng], target.zoom ?? 13, { duration: 0.8 });
  }, [target, map]);
  return null;
}

export default function MapPage({ alerts }) {
  const { t, lang } = useI18n();
  const districts = useDistricts();
  const centres = useCentres();
  const { rows: reports } = useVerifiedReports(24);
  const [me, setMe] = useState(null);
  const [locState, setLocState] = useState('idle');
  const [target, setTarget] = useState(null);
  const [route, setRoute] = useState(null);
  const floodedCells = useMemo(() => new Set(reports.map((r) => r.gh7 ?? encode(r.lat, r.lng, MAP_PRECISION))), [reports]);

  // Shortest route to one of the two nearest open centres that avoids every
  // ~150 m cell with a verified flood report.
  const safeRoute = async () => {
    if (!me) return;
    setRoute({ loading: true });
    try {
      const open = ranked.filter((c) => c.status !== 'full' && c.status !== 'closed').slice(0, 2);
      const candidates = (await Promise.all(open.map((c) => fetchRoutes(me, c).catch(() => [])))).flat();
      const best = chooseSafeRoute(candidates, floodedCells);
      setRoute(best ? { ...best, avoided: floodedCells.size } : { error: true });
    } catch {
      setRoute({ error: true });
    }
  };
  const [params] = useSearchParams();

  const districtById = useMemo(() => Object.fromEntries(districts.map((d) => [d.id, d])), [districts]);
  const ranked = useMemo(() => (me ? rankCentres(me, centres).slice(0, 3) : []), [me, centres]);

  // Opening a push notification lands on /?alert=<id>: zoom to that district.
  const focusAlertId = params.get('alert');
  useEffect(() => {
    const a = alerts.find((x) => x.id === focusAlertId);
    const d = a && districtById[a.district];
    if (d) setTarget({ lat: d.lat, lng: d.lng, zoom: 11 });
  }, [focusAlertId, alerts, districtById]);

  const locate = () => {
    if (!navigator.geolocation) return setLocState('denied');
    setLocState('locating');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const here = { lat: p.coords.latitude, lng: p.coords.longitude };
        setMe(here);
        setLocState('ok');
        setTarget({ ...here, zoom: 12 });
      },
      () => setLocState('denied'),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  };

  return (
    <div className="map-layout">
      <aside className="panel">
        <section>
          <h2>{t('activeAlerts')}</h2>
          {alerts.length === 0 && <p className="muted">{t('noAlerts')}</p>}
          <ul className="alert-list">
            {alerts.map((a) => {
              const d = districtById[a.district];
              return (
                <li
                  key={a.id}
                  className={`alert-item sev-${a.severity} ${a.id === focusAlertId ? 'focused' : ''}`}
                  onClick={() => d && setTarget({ lat: d.lat, lng: d.lng, zoom: 11 })}
                >
                  <div className="alert-head">
                    <span className={`pill sev-${a.severity}`}>{t(`severity_${a.severity}`)}</span>
                    <span>{d?.name ?? a.district}</span>
                    <span className="muted small">{timeAgo(a.createdAt, lang)}</span>
                  </div>
                  <strong>{a.title}</strong>
                  {a.message && <p>{a.message}</p>}
                </li>
              );
            })}
          </ul>
        </section>

        <section>
          <h2>{t('nearestCentre')}</h2>
          <button className="btn" onClick={locate} disabled={locState === 'locating'}>
            {locState === 'locating' ? t('locating') : t('findNearest')}
          </button>
          {locState === 'denied' && <p className="error">{t('locationDenied')}</p>}
          {me && ranked.length > 0 && (
            <button className="btn btn-primary" onClick={safeRoute} disabled={route?.loading} style={{ marginTop: '0.5rem' }}>
              {t('safeRoute')}
            </button>
          )}
          {route?.route && (
            <p className={route.blocked ? 'warn small' : 'ok small'}>
              {route.route.centre.name}: {t('routeVia', { km: (route.route.distanceM / 1000).toFixed(1), min: Math.round(route.route.durationS / 60) })}
              <br />
              {route.blocked ? t('routeBlocked') : t('routeSafe', { n: route.avoided })}
            </p>
          )}
          {route?.error && <p className="error small">{t('error', { err: 'routing' })}</p>}
          <ol className="centre-list">
            {ranked.map((c) => {
              const links = directionsLinks(c);
              return (
                <li key={c.id}>
                  <strong>{c.name}</strong>
                  <div className="muted small">
                    {t('kmAway', { km: c.distanceKm.toFixed(1) })} · {t('capacity', { n: c.capacity })}
                    {c.status && c.status !== 'open' ? ` · ${c.status}` : ''}
                  </div>
                  {c.sample && <div className="tag-sample">{t('sampleData')}</div>}
                  <div className="row">
                    <a className="btn btn-small" href={links.google} target="_blank" rel="noreferrer">
                      Google Maps
                    </a>
                    <a className="btn btn-small" href={links.waze} target="_blank" rel="noreferrer">
                      Waze
                    </a>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        <section className="legend">
          <div>
            <span className="dot" style={{ background: LEVEL_COLOR.knee }} /> {t('legend_verified')}
          </div>
          <div>
            <span className="dot" style={{ background: '#0b5cad' }} /> {t('legend_centre')}
          </div>
          <div>
            <span className="dot" style={{ background: '#2a9d8f' }} /> {t('legend_you')}
          </div>
          <a className="small" href={`${dispatcherUrl}/cap.xml`} target="_blank" rel="noreferrer">
            {t('openFeed')}
          </a>
        </section>
      </aside>

      <div className="map-wrap">
        <MapContainer center={KEDAH} zoom={9} className="map" scrollWheelZoom>
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <FlyTo target={target} />

          {alerts.flatMap((a) =>
            (a.cells ?? []).map((c) => {
              const b = bounds(c);
              return (
                <Rectangle
                  key={`${a.id}-${c}`}
                  bounds={[
                    [b.south, b.west],
                    [b.north, b.east],
                  ]}
                  pathOptions={{ color: SEV_COLOR[a.severity], weight: 1, fillOpacity: 0.25 }}
                >
                  <Popup>
                    <strong>{a.title}</strong>
                    <br />
                    {t(`severity_${a.severity}`)}
                  </Popup>
                </Rectangle>
              );
            }),
          )}
          {route?.route && (
            <Polyline
              positions={route.route.coords.map(([lng, lat]) => [lat, lng])}
              pathOptions={{ color: route.blocked ? '#c0392b' : '#0b5cad', weight: 5, opacity: 0.85 }}
            />
          )}

          {alerts.map((a) => {
            const d = districtById[a.district];
            if (!d || a.cells?.length) return null;
            return (
              <Circle
                key={a.id}
                center={[d.lat, d.lng]}
                radius={10000}
                pathOptions={{ color: SEV_COLOR[a.severity], fillOpacity: 0.12, weight: 2 }}
              >
                <Popup>
                  <strong>{a.title}</strong>
                  <br />
                  {t(`severity_${a.severity}`)} · {d.name}
                </Popup>
              </Circle>
            );
          })}

          {centres.map((c) => (
            <CircleMarker
              key={c.id}
              center={[c.lat, c.lng]}
              radius={7}
              pathOptions={{ color: '#ffffff', weight: 2, fillColor: '#0b5cad', fillOpacity: 1 }}
            >
              <Popup>
                <strong>{c.name}</strong>
                <br />
                {t('capacity', { n: c.capacity })}
                {c.sample && (
                  <>
                    <br />
                    <em>{t('sampleData')}</em>
                  </>
                )}
              </Popup>
            </CircleMarker>
          ))}

          {reports.map((r) => (
            <CircleMarker
              key={r.id}
              center={[r.lat, r.lng]}
              radius={8}
              pathOptions={{ color: '#ffffff', weight: 1, fillColor: LEVEL_COLOR[r.waterLevel], fillOpacity: 0.9 }}
            >
              <Popup>
                {t(`level_${r.waterLevel}`)} · {timeAgo(r.createdAt, lang)}
                {r.note && (
                  <>
                    <br />
                    {r.note}
                  </>
                )}
              </Popup>
            </CircleMarker>
          ))}

          {me && <CircleMarker center={[me.lat, me.lng]} radius={8} pathOptions={{ color: '#fff', weight: 3, fillColor: '#2a9d8f', fillOpacity: 1 }} />}
        </MapContainer>
      </div>
    </div>
  );
}
