import { useNavigate } from 'react-router-dom';
import { useDistricts, timeAgo } from '../data.js';
import { useI18n } from '../i18n.jsx';
import { dispatcherUrl } from '../firebase.js';
import Icon from '../components/Icon.jsx';

const SEV_RANK = { evacuate: 3, warning: 2, advisory: 1 };

export default function AlertsPage({ alerts }) {
  const { t, lang } = useI18n();
  const districts = useDistricts();
  const navigate = useNavigate();
  const name = (id) => districts.find((d) => d.id === id)?.name ?? id;
  const sorted = [...alerts].sort((a, b) => (SEV_RANK[b.severity] ?? 0) - (SEV_RANK[a.severity] ?? 0));

  return (
    <div className="page narrow">
      <header className="page-head">
        <h1 className="large-title">{t('activeAlerts')}</h1>
        <p className="lead">{t('alerts_lead')}</p>
      </header>

      {sorted.length === 0 ? (
        <div className="empty glass-card">
          <span className="empty-icon ok"><Icon name="check" size={26} stroke={2.2} /></span>
          <strong>{t('noAlerts')}</strong>
          <p>{t('noAlertsSub')}</p>
        </div>
      ) : (
        <ul className="stack">
          {sorted.map((a, i) => (
            <li key={a.id} className="enter" style={{ '--i': i }}>
              <button className={`alert-row glass-card sev-${a.severity}`} onClick={() => navigate(`/?alert=${a.id}`)}>
                <div className="alert-card-head">
                  <span className={`chip sev-${a.severity}`}>{t(`severity_${a.severity}`)}</span>
                  <span>{name(a.district)} · {timeAgo(a.createdAt, lang)}</span>
                </div>
                <strong>{a.title}</strong>
                {a.message && <p>{a.message}</p>}
                <span className="row-cta">
                  <Icon name="map" size={15} /> {t('showOnMap')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <a className="row-link glass-card" href={`${dispatcherUrl}/cap.xml`} target="_blank" rel="noreferrer">
        <Icon name="feed" size={19} />
        <span>
          <strong>{t('openFeed')}</strong>
          <small>{t('feedSub')}</small>
        </span>
        <Icon name="external" size={15} />
      </a>
    </div>
  );
}
