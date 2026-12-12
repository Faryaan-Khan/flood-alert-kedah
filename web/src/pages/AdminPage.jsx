import { useMemo, useState } from 'react';
import { addDoc, collection, doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, dispatchByTrigger } from '../firebase.js';
import { useAuth } from '../auth.jsx';
import { useI18n } from '../i18n.jsx';
import { useActiveAlerts, useDistricts, usePendingApprovals, useReviewData, timeAgo } from '../data.js';
import { rankPending, historyFrom } from '@shared/corroboration.js';
import { cellsCoveringCircle, ALERT_PRECISION } from '@shared/geohash.js';
import { callDispatcher } from '../push.js';

function PhotoButton({ reportId, label }) {
  const [src, setSrc] = useState(null);
  const [err, setErr] = useState(null);
  if (src) return <img className="photo-preview" src={src} alt="" />;
  return (
    <>
      <button
        className="btn btn-small"
        onClick={async () => {
          try {
            const s = await getDoc(doc(db, 'reportPhotos', reportId));
            if (s.exists()) setSrc(s.data().data);
            else setErr('—');
          } catch (e) {
            setErr(e.message);
          }
        }}
      >
        {label}
      </button>
      {err && <span className="muted small"> {err}</span>}
    </>
  );
}

function AlertForm({ districts, draft, onDone }) {
  const { user } = useAuth();
  const { t } = useI18n();
  const [form, setForm] = useState(draft);
  const [state, setState] = useState({ status: 'idle' });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const hasCentre = Boolean(form.center);
  const targetCells = useMemo(
    () => (hasCentre && form.target === 'cells' ? cellsCoveringCircle(form.center.lat, form.center.lng, Number(form.radiusKm) || 1, ALERT_PRECISION).slice(0, 60) : []),
    [hasCentre, form.target, form.center, form.radiusKm],
  );

  const submit = async (e) => {
    e.preventDefault();
    setState({ status: 'sending' });
    try {
      const ref = await addDoc(collection(db, 'alerts'), {
        district: form.district,
        severity: form.severity,
        title: form.title.trim(),
        message: form.message.trim(),
        active: true,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        clientCreatedAt: Date.now(),
        ...(form.reportIds?.length ? { reportIds: form.reportIds } : {}),
        ...(targetCells.length
          ? { cells: targetCells, center: form.center, radiusKm: Number(form.radiusKm) || 1, strategy: form.strategy }
          : { strategy: 'district' }),
        approved: form.severity !== 'evacuate',
      });
      if (form.severity === 'evacuate') {
        setState({ status: 'warn', message: t('admin_needsApproval') });
      } else if (dispatchByTrigger) {
        setState({ status: 'ok', message: t('admin_sentDry', { ms: '—' }) });
      } else try {
        const res = await callDispatcher('/notify', { alertId: ref.id, strategy: targetCells.length ? form.strategy : 'district' });
        setState({
          status: 'ok',
          message: res.dryRun ? t('admin_sentDry', { ms: res.timings.totalMs }) : t('admin_sent', { topic: res.topic, ms: res.timings.totalMs }),
        });
      } catch (err) {
        setState({ status: 'warn', message: t('admin_pushFailed', { err: err.message }) });
      }
      setForm({ ...draft, title: '', message: '', reportIds: [] });
      onDone?.();
    } catch (err) {
      setState({ status: 'error', message: t('error', { err: err.message }) });
    }
  };

  return (
    <form className="form" onSubmit={submit}>
      <label htmlFor="a-district">{t('report_district')}</label>
      <select id="a-district" value={form.district} onChange={set('district')} required>
        <option value="" disabled>
          —
        </option>
        {districts.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
      <label>{t('admin_target')}</label>
      <div className="row">
        <label className="inline">
          <input type="radio" checked={form.target === 'cells' && hasCentre} disabled={!hasCentre} onChange={() => setForm({ ...form, target: 'cells' })} />{' '}
          {t('admin_targetCells', { n: targetCells.length, r: form.radiusKm })}
        </label>
        <label className="inline">
          <input type="radio" checked={form.target !== 'cells' || !hasCentre} onChange={() => setForm({ ...form, target: 'district' })} />{' '}
          {t('admin_targetDistrict')}
        </label>
      </div>
      {hasCentre && form.target === 'cells' && (
        <div className="row">
          <label className="inline" htmlFor="a-radius">
            {t('admin_radius')}
          </label>
          <input id="a-radius" type="number" min="0.2" max="5" step="0.1" value={form.radiusKm} onChange={set('radiusKm')} style={{ width: '6rem' }} />
          <label className="inline" htmlFor="a-strategy">
            {t('admin_strategy')}
          </label>
          <select id="a-strategy" value={form.strategy} onChange={set('strategy')}>
            <option value="cell">cell topics</option>
            <option value="device">per device</option>
          </select>
        </div>
      )}
      <label htmlFor="a-sev">{t('admin_severity')}</label>
      <select id="a-sev" value={form.severity} onChange={set('severity')}>
        {['advisory', 'warning', 'evacuate'].map((s) => (
          <option key={s} value={s}>
            {t(`severity_${s}`)}
          </option>
        ))}
      </select>
      <label htmlFor="a-title">{t('admin_title')}</label>
      <input id="a-title" value={form.title} onChange={set('title')} maxLength={120} required />
      <label htmlFor="a-msg">{t('admin_message')}</label>
      <textarea id="a-msg" rows={3} value={form.message} onChange={set('message')} maxLength={1000} />
      <button className="btn btn-primary" disabled={state.status === 'sending'}>
        {t('admin_send')}
      </button>
      {state.message && <p className={state.status === 'ok' ? 'ok' : state.status === 'warn' ? 'warn' : 'error'}>{state.message}</p>}
    </form>
  );
}

export default function AdminPage() {
  const { user, isAdmin } = useAuth();
  const { t, lang } = useI18n();
  const districts = useDistricts();
  const { pending, recent } = useReviewData(isAdmin);
  const { rows: alerts } = useActiveAlerts();
  const { rows: awaiting } = usePendingApprovals(isAdmin);
  const [draft, setDraft] = useState({ district: '', severity: 'warning', title: '', message: '', reportIds: [], target: 'district', radiusKm: 1, strategy: 'cell', center: null });
  const [draftKey, setDraftKey] = useState(0);
  const [busy, setBusy] = useState(null);

  const name = (id) => districts.find((d) => d.id === id)?.name ?? id;

  const queue = useMemo(() => {
    const byId = new Map();
    for (const r of [...recent.rows, ...pending.rows]) byId.set(r.id, r);
    const all = [...byId.values()];
    // Server confidence (S) when the report has been scored; otherwise the in-browser corroboration score.
    return rankPending(all, historyFrom(all))
      .map((r) => ({ ...r, sortScore: r.confidence ? r.confidence.score * 100 : r.corroboration.score }))
      .sort((a, b) => b.sortScore - a.sortScore);
  }, [pending.rows, recent.rows]);
  const reviewQueue = queue.filter((r) => r.confidence?.decision !== 'low');
  const lowQueue = queue.filter((r) => r.confidence?.decision === 'low');

  if (!isAdmin) return <div className="page narrow"><div className="empty glass-card"><strong>{t('admin_only')}</strong></div></div>;

  const review = async (r, status) => {
    setBusy(r.id);
    try {
      await updateDoc(doc(db, 'reports', r.id), { status, reviewedBy: user.uid, reviewedAt: serverTimestamp() });
    } catch (e) {
      alert(e.message);
    } finally {
      setBusy(null);
    }
  };

  const draftFrom = (r) => {
    setDraft({
      district: r.district,
      severity: r.waterLevel === 'waist' ? 'evacuate' : r.waterLevel === 'knee' ? 'warning' : 'advisory',
      title: `${t(`level_${r.waterLevel}`)}-level flooding reported in ${name(r.district)}`,
      message: r.note ?? '',
      reportIds: [r.id],
      target: 'cells',
      radiusKm: 1,
      strategy: 'cell',
      center: { lat: r.lat, lng: r.lng },
    });
    setDraftKey((k) => k + 1);
  };

  const approve = async (a) => {
    try {
      await updateDoc(doc(db, 'alerts', a.id), { approved: true, approvedBy: user.uid, approvedAt: serverTimestamp() });
      if (!dispatchByTrigger) await callDispatcher('/notify', { alertId: a.id });
    } catch (e) {
      alert(e.message);
    }
  };

  const endAlert = (a) =>
    updateDoc(doc(db, 'alerts', a.id), { active: false, endedAt: serverTimestamp(), endedBy: user.uid }).catch((e) => alert(e.message));

  function ReportCard({ r }) {
    const c = r.corroboration;
    const conf = r.confidence;
    const prio = conf ? (conf.score >= 0.6 ? 'high' : conf.score >= 0.35 ? 'medium' : 'low') : c.priority;
    return (
      <li className={`card prio-${prio}`}>
        <div className="row spread">
          <strong>
            {t(`level_${r.waterLevel}`)} · {name(r.district)}
          </strong>
          <span className={`score score-${prio}`} title={conf ? 'Confidence S (0–100)' : 'Corroboration score (0–100)'}>
            {Math.round(r.sortScore)}
          </span>
        </div>
        <div className="muted small">
          {timeAgo(r.createdAt, lang)} · {r.lat.toFixed(4)}, {r.lng.toFixed(4)} (±{r.accuracy ?? '?'} m)
        </div>
        {conf ? (
          <div className="small">
            H {conf.components.h.toFixed(2)} · C {conf.components.c.toFixed(2)} · E {conf.components.e.toFixed(2)} · R {conf.components.r.toFixed(2)}
            {conf.detail?.stationBand ? ` · river: ${conf.detail.stationBand}` : ''}
            {conf.flags?.length ? ` · flags: ${conf.flags.join(', ')}` : ''}
          </div>
        ) : (
          <div className="small">
            {t('admin_corroborated', { n: c.corroborators })} · {t('admin_trust', { p: Math.round(c.trust * 100) })}
            {c.verifiedNearby ? ' · verified nearby' : ''}
          </div>
        )}
        {r.note && <p>{r.note}</p>}
        <div className="row">
          {r.hasPhoto && <PhotoButton reportId={r.id} label={t('admin_photo')} />}
          <button className="btn btn-small btn-ok" disabled={busy === r.id} onClick={() => review(r, 'verified')}>
            {t('admin_verify')}
          </button>
          <button className="btn btn-small btn-danger" disabled={busy === r.id} onClick={() => review(r, 'rejected')}>
            {t('admin_reject')}
          </button>
          <button className="btn btn-small" onClick={() => draftFrom(r)}>
            {t('admin_useReport')}
          </button>
        </div>
      </li>
    );
  }

  return (
    <div className="page admin-grid">
      <section>
        <header className="page-head">
          <h1 className="large-title">{t('admin_queue')}</h1>
          <p className="lead">{t('admin_queueHelp')}</p>
        </header>
        {pending.error && <p className="error">{t('error', { err: pending.error.message })}</p>}
        {!pending.loading && reviewQueue.length === 0 && <p className="muted">{t('admin_empty')}</p>}
        <ul className="card-list">
          {reviewQueue.map((r) => <ReportCard key={r.id} r={r} />)}
        </ul>
        {lowQueue.length > 0 && (
          <details>
            <summary className="muted">
              {t('admin_low')} ({lowQueue.length})
            </summary>
            <ul className="card-list">
              {lowQueue.map((r) => <ReportCard key={r.id} r={r} />)}
            </ul>
          </details>
        )}
      </section>

      <section>
        <h2 className="section-title">{t('admin_publish')}</h2>
        <div className="glass-card pad">
          <AlertForm key={draftKey} districts={districts} draft={draft} />
        </div>

        {awaiting.length > 0 && (
          <>
            <h2 className="section-title">{t('admin_awaiting')}</h2>
            <ul className="card-list">
              {awaiting.map((a) => (
                <li key={a.id} className="card sev-border-evacuate">
                  <strong>{a.title}</strong>
                  <div className="muted small">
                    {name(a.district)} · {timeAgo(a.createdAt, lang)}
                  </div>
                  {a.createdBy === user.uid ? (
                    <span className="muted small">{t('admin_otherAdmin')}</span>
                  ) : (
                    <button className="btn btn-small btn-danger" onClick={() => approve(a)}>
                      {t('admin_approve')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}

        <h2 className="section-title">{t('activeAlerts')}</h2>
        {alerts.length === 0 && <p className="muted">{t('noAlerts')}</p>}
        <ul className="card-list">
          {alerts.map((a) => (
            <li key={a.id} className={`card sev-border-${a.severity}`}>
              <div className="row spread">
                <span className={`pill sev-${a.severity}`}>{t(`severity_${a.severity}`)}</span>
                <span className="muted small">
                  {name(a.district)} · {timeAgo(a.createdAt, lang)}
                </span>
              </div>
              <strong>{a.title}</strong>
              <div className="muted small">
                {a.notifiedAt ? `push ${a.dryRun ? '(dry run) ' : ''}${a.dispatchMs ?? '?'} ms` : 'push not sent'}
              </div>
              <button className="btn btn-small" onClick={() => endAlert(a)}>
                {t('admin_end')}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
