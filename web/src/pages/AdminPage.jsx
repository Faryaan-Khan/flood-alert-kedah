import { useMemo, useState } from 'react';
import { addDoc, collection, doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase.js';
import { useAuth } from '../auth.jsx';
import { useI18n } from '../i18n.jsx';
import { useActiveAlerts, useDistricts, useReviewData, timeAgo } from '../data.js';
import { rankPending, historyFrom } from '../lib/corroboration.js';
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
      });
      try {
        const res = await callDispatcher('/notify', { alertId: ref.id });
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
  const [draft, setDraft] = useState({ district: '', severity: 'warning', title: '', message: '', reportIds: [] });
  const [draftKey, setDraftKey] = useState(0);
  const [busy, setBusy] = useState(null);

  const name = (id) => districts.find((d) => d.id === id)?.name ?? id;

  const queue = useMemo(() => {
    const byId = new Map();
    for (const r of [...recent.rows, ...pending.rows]) byId.set(r.id, r);
    const all = [...byId.values()];
    return rankPending(all, historyFrom(all));
  }, [pending.rows, recent.rows]);

  if (!isAdmin) return <div className="page narrow"><p>{t('admin_only')}</p></div>;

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
    });
    setDraftKey((k) => k + 1);
  };

  const endAlert = (a) =>
    updateDoc(doc(db, 'alerts', a.id), { active: false, endedAt: serverTimestamp(), endedBy: user.uid }).catch((e) => alert(e.message));

  return (
    <div className="page admin-grid">
      <section>
        <h1>{t('admin_queue')}</h1>
        <p className="muted small">{t('admin_queueHelp')}</p>
        {pending.error && <p className="error">{t('error', { err: pending.error.message })}</p>}
        {!pending.loading && queue.length === 0 && <p className="muted">{t('admin_empty')}</p>}
        <ul className="card-list">
          {queue.map((r) => {
            const c = r.corroboration;
            return (
              <li key={r.id} className={`card prio-${c.priority}`}>
                <div className="row spread">
                  <strong>
                    {t(`level_${r.waterLevel}`)} · {name(r.district)}
                  </strong>
                  <span className={`score score-${c.priority}`} title="Corroboration score (0–100)">
                    {c.score}
                  </span>
                </div>
                <div className="muted small">
                  {timeAgo(r.createdAt, lang)} · {r.lat.toFixed(4)}, {r.lng.toFixed(4)} (±{r.accuracy ?? '?'} m)
                </div>
                <div className="small">
                  {t('admin_corroborated', { n: c.corroborators })} · {t('admin_trust', { p: Math.round(c.trust * 100) })}
                  {c.verifiedNearby ? ' · ✓ verified nearby' : ''}
                </div>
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
          })}
        </ul>
      </section>

      <section>
        <h2>{t('admin_publish')}</h2>
        <AlertForm key={draftKey} districts={districts} draft={draft} />

        <h2>{t('activeAlerts')}</h2>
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
