import { useCallback, useEffect, useState } from 'react';
import { collection, getCountFromServer, query, where } from 'firebase/firestore';
import { db } from '../firebase.js';
import { useAuth } from '../auth.jsx';
import { useI18n } from '../i18n.jsx';
import { useDistricts } from '../data.js';

const STATUSES = ['pending', 'verified', 'rejected'];
const STATUS_COLOR = { pending: '#f5b83d', verified: '#30b37b', rejected: '#8e959e' };

// Aggregation (count) queries cost one read per 1,000 matching index entries,
// so the dashboard stays cheap even with many reports.
async function loadCounts(districts) {
  const pairs = districts.flatMap((d) => STATUSES.map((s) => [d.id, s]));
  const results = await Promise.all(
    pairs.map(([d, s]) =>
      getCountFromServer(query(collection(db, 'reports'), where('district', '==', d), where('status', '==', s))).then(
        (snap) => [d, s, snap.data().count],
      ),
    ),
  );
  const counts = {};
  for (const [d, s, n] of results) (counts[d] ??= { pending: 0, verified: 0, rejected: 0 })[s] = n;
  return counts;
}

export default function DashboardPage({ alerts }) {
  const { isAdmin } = useAuth();
  const { t } = useI18n();
  const districts = useDistricts();
  const [counts, setCounts] = useState(null);
  const [error, setError] = useState(null);
  const [updated, setUpdated] = useState(null);

  const refresh = useCallback(() => {
    if (!districts.length) return;
    setError(null);
    loadCounts(districts)
      .then((c) => {
        setCounts(c);
        setUpdated(new Date());
      })
      .catch(setError);
  }, [districts]);

  useEffect(() => {
    if (isAdmin) refresh();
  }, [isAdmin, refresh]);

  if (!isAdmin) return <div className="page narrow"><div className="empty glass-card"><strong>{t('admin_only')}</strong></div></div>;

  const rows = districts
    .map((d) => ({ ...d, ...(counts?.[d.id] ?? { pending: 0, verified: 0, rejected: 0 }) }))
    .map((r) => ({ ...r, total: r.pending + r.verified + r.rejected }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const max = Math.max(1, ...rows.map((r) => r.total));
  const totals = STATUSES.reduce((acc, s) => ({ ...acc, [s]: rows.reduce((n, r) => n + r[s], 0) }), {});
  const alertsBySev = ['evacuate', 'warning', 'advisory'].map((s) => [s, alerts.filter((a) => a.severity === s).length]);

  return (
    <div className="page">
      <header className="page-head row spread">
        <h1 className="large-title">{t('dash_title')}</h1>
        <div className="row">
          {updated && <span className="muted small">{updated.toLocaleTimeString()}</span>}
          <button className="btn btn-tonal btn-small" onClick={refresh}>
            {t('dash_refresh')}
          </button>
        </div>
      </header>
      {error && <p className="error">{t('error', { err: error.message })}</p>}

      <div className="stats">
        {STATUSES.map((s) => (
          <div className="stat" key={s}>
            <div className="stat-value" style={{ color: STATUS_COLOR[s] }}>
              {counts ? totals[s] : '…'}
            </div>
            <div className="stat-label">{t(`status_${s}`)}</div>
          </div>
        ))}
        <div className="stat">
          <div className="stat-value">{alerts.length}</div>
          <div className="stat-label">{t('dash_alerts')}</div>
          <div className="muted small">
            {alertsBySev
              .filter(([, n]) => n)
              .map(([s, n]) => `${n} ${t(`severity_${s}`)}`)
              .join(' · ')}
          </div>
        </div>
      </div>

      <h2 className="section-title">{t('dash_byDistrict')}</h2>
      <div className="legend-row small">
        {STATUSES.map((s) => (
          <span key={s}>
            <span className="dot" style={{ background: STATUS_COLOR[s] }} /> {t(`status_${s}`)}
          </span>
        ))}
      </div>
      <div className="table-wrap glass-card">
      <table className="bars">
        <thead>
          <tr>
            <th>{t('dash_district')}</th>
            <th />
            <th className="num">{t('dash_total')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.name}</td>
              <td className="bar-cell">
                <div className="bar" style={{ width: `${(r.total / max) * 100}%` }}>
                  {STATUSES.map((s) =>
                    r[s] ? (
                      <span key={s} style={{ flex: r[s], background: STATUS_COLOR[s] }} title={`${t(`status_${s}`)}: ${r[s]}`} />
                    ) : null,
                  )}
                </div>
              </td>
              <td className="num">{r.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
    </div>
  );
}
