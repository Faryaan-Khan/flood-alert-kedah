import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { useI18n } from '../i18n.jsx';
import { useDistricts, useMyReports, timeAgo } from '../data.js';

export default function MyReportsPage() {
  const { user } = useAuth();
  const { t, lang } = useI18n();
  const districts = useDistricts();
  const { rows, loading, error } = useMyReports(user?.uid);
  const name = (id) => districts.find((d) => d.id === id)?.name ?? id;

  if (!user) return <div className="page narrow"><Link to="/account">{t('nav_signIn')}</Link></div>;

  return (
    <div className="page narrow">
      <h1>{t('nav_myReports')}</h1>
      {error && <p className="error">{t('error', { err: error.message })}</p>}
      {!loading && rows.length === 0 && <p className="muted">{t('my_empty')}</p>}
      <ul className="card-list">
        {rows.map((r) => (
          <li key={r.id} className="card">
            <div className="row spread">
              <strong>
                {t(`level_${r.waterLevel}`)} · {name(r.district)}
              </strong>
              <span className={`pill status-${r.status}`}>{t(`status_${r.status}`)}</span>
            </div>
            <div className="muted small">{timeAgo(r.createdAt ?? r.clientCreatedAt, lang)}</div>
            {r.note && <p>{r.note}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}
