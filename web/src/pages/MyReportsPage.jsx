import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { useI18n } from '../i18n.jsx';
import { useDistricts, useMyReports, timeAgo } from '../data.js';
import { LEVEL_COLOR } from '../map/colors.js';
import Icon from '../components/Icon.jsx';

export default function MyReportsPage() {
  const { user } = useAuth();
  const { t, lang } = useI18n();
  const districts = useDistricts();
  const { rows, loading, error } = useMyReports(user?.uid);
  const name = (id) => districts.find((d) => d.id === id)?.name ?? id;

  if (!user)
    return (
      <div className="page narrow">
        <header className="page-head">
          <h1 className="large-title">{t('nav_myReports')}</h1>
        </header>
        <div className="empty glass-card">
          <Link className="btn btn-primary" to="/account">{t('nav_signIn')}</Link>
        </div>
      </div>
    );

  return (
    <div className="page narrow">
      <header className="page-head">
        <h1 className="large-title">{t('nav_myReports')}</h1>
        <p className="lead">{t('my_lead')}</p>
      </header>
      {error && <p className="form-msg error">{t('error', { err: error.message })}</p>}
      {loading && <div className="skeleton-row"><span /><span /></div>}
      {!loading && rows.length === 0 && (
        <div className="empty glass-card">
          <span className="empty-icon"><Icon name="report" size={24} /></span>
          <strong>{t('my_empty')}</strong>
          <Link className="btn btn-tonal" to="/report">{t('nav_report')}</Link>
        </div>
      )}
      <ul className="group glass-card">
        {rows.map((r) => (
          <li key={r.id} className="group-row static">
            <span className="level-dot" style={{ '--c': LEVEL_COLOR[r.waterLevel] }} aria-hidden="true" />
            <span className="list-main">
              <strong>
                {t(`level_${r.waterLevel}`)} · {name(r.district)}
              </strong>
              <span>{timeAgo(r.createdAt ?? r.clientCreatedAt, lang)}{r.note ? ` · ${r.note}` : ''}</span>
            </span>
            <span className={`chip status-${r.status}`}>{t(`status_${r.status}`)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
