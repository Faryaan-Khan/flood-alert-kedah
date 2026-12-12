import { useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { db, pushConfigured, useEmulators } from '../firebase.js';
import { useAuth } from '../auth.jsx';
import { useI18n } from '../i18n.jsx';
import { useDistricts } from '../data.js';
import { enablePush } from '../push.js';
import { Link } from 'react-router-dom';
import { useTheme } from '../theme.jsx';
import Icon from '../components/Icon.jsx';

function SignInForm() {
  const { signIn, signUp, signInWithGoogle } = useAuth();
  const { t } = useI18n();
  const [mode, setMode] = useState('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'signIn') await signIn(email, password);
      else await signUp(email, password, name);
    } catch (err) {
      setError(err.code ?? err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page narrow">
      <header className="page-head">
        <h1 className="large-title">{mode === 'signIn' ? t('acct_signIn') : t('acct_signUp')}</h1>
        <p className="lead">{t('acct_lead')}</p>
      </header>
      <form className="form-stack" onSubmit={submit}>
        <div className="group glass-card">
          {mode === 'signUp' && (
            <label className="field-row" htmlFor="name">
              <span>{t('acct_name')}</span>
              <input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </label>
          )}
          <label className="field-row" htmlFor="email">
            <span>{t('acct_email')}</span>
            <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </label>
          <label className="field-row" htmlFor="password">
            <span>{t('acct_password')}</span>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
              minLength={6}
              required
            />
          </label>
        </div>
        <button className="btn btn-primary btn-block btn-lg" disabled={busy}>
          {mode === 'signIn' ? t('acct_signIn') : t('acct_signUp')}
        </button>
        {!useEmulators && (
          <button type="button" className="btn btn-tonal btn-block btn-lg" onClick={() => signInWithGoogle().catch((e) => setError(e.code ?? e.message))}>
            {t('acct_google')}
          </button>
        )}
        <button type="button" className="link-btn center" onClick={() => setMode(mode === 'signIn' ? 'signUp' : 'signIn')}>
          {mode === 'signIn' ? t('acct_noAccount') : t('acct_haveAccount')}
        </button>
        {error && <p className="form-msg error">{t('error', { err: error })}</p>}
        {useEmulators && <p className="hint center">Emulator demo accounts: run <code>npm run seed</code>.</p>}
      </form>
    </div>
  );
}

export default function AccountPage() {
  const { user, profile, loading, isAdmin, signOut } = useAuth();
  const { pref, setPref } = useTheme();
  const { t, lang, setLang } = useI18n();
  const districts = useDistricts();
  const [district, setDistrict] = useState(null);
  const [msg, setMsg] = useState(null);

  if (loading) return null;
  if (!user) return <SignInForm />;

  const current = district ?? profile?.district ?? '';
  const districtName = districts.find((d) => d.id === current)?.name ?? current;

  const save = async () => {
    setMsg(null);
    try {
      await updateDoc(doc(db, 'users', user.uid), { district: current, lang });
      setMsg({ ok: true, text: t('saved') });
    } catch (e) {
      setMsg({ ok: false, text: t('error', { err: e.message }) });
    }
  };

  const push = async () => {
    setMsg(null);
    try {
      await enablePush(current, localStorage.getItem('pushDistrict'));
      await updateDoc(doc(db, 'users', user.uid), { district: current });
      setMsg({ ok: true, text: t('acct_pushEnabled', { d: districtName }) });
    } catch (e) {
      setMsg({ ok: false, text: t('error', { err: e.message }) });
    }
  };

  const initials = (profile?.displayName || user.email || '?').trim().slice(0, 1).toUpperCase();

  return (
    <div className="page narrow">
      <header className="page-head">
        <h1 className="large-title">{t('acct_title')}</h1>
      </header>

      <div className="profile glass-card">
        <span className="avatar" aria-hidden="true">{initials}</span>
        <span className="list-main">
          <strong>{profile?.displayName}</strong>
          <span>{user.email}</span>
        </span>
        <span className={`chip role-${profile?.role ?? 'resident'}`}>{profile?.role ?? '…'}</span>
      </div>

      <div className="eyebrow section-label">{t('acct_alerts')}</div>
      <div className="group glass-card">
        <label className="group-row" htmlFor="my-district">
          <span className="list-icon"><Icon name="pin" size={17} /></span>
          <span className="list-main">
            <strong>{districtName || '—'}</strong>
            <span>{t('acct_myDistrict')}</span>
          </span>
          <select id="my-district" className="row-select" value={current} onChange={(e) => setDistrict(e.target.value)} aria-label={t('acct_myDistrict')}>
            <option value="" disabled>
              —
            </option>
            {districts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <Icon name="chevronDown" size={16} className="list-chevron" />
        </label>
        {pushConfigured ? (
          <button className="group-row" onClick={push} disabled={!current}>
            <span className="list-icon accent"><Icon name="bell" size={17} /></span>
            <span className="list-main">
              <strong>{t('acct_pushOn')}</strong>
              <span>{t('acct_push')}</span>
            </span>
            <Icon name="chevronRight" size={16} className="list-chevron" />
          </button>
        ) : (
          <div className="group-row static">
            <span className="list-icon"><Icon name="bell" size={17} /></span>
            <span className="list-main">
              <strong>{t('acct_push')}</strong>
              <span>{t('acct_pushUnavailable')}</span>
            </span>
          </div>
        )}
      </div>

      <div className="eyebrow section-label">{t('acct_display')}</div>
      <div className="group glass-card">
        <div className="group-row static">
          <span className="list-icon"><Icon name="globe" size={17} /></span>
          <span className="list-main"><strong>{t('acct_language')}</strong></span>
          <div className="segmented small" role="radiogroup" aria-label={t('acct_language')}>
            {[['en', 'English'], ['ms', 'Bahasa Melayu']].map(([v, label]) => (
              <button key={v} type="button" role="radio" aria-checked={lang === v} className={lang === v ? 'on' : ''} onClick={() => setLang(v)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="group-row static">
          <span className="list-icon"><Icon name="auto" size={17} /></span>
          <span className="list-main"><strong>{t('appearance')}</strong></span>
          <div className="segmented small" role="radiogroup" aria-label={t('appearance')}>
            {['auto', 'light', 'dark'].map((v) => (
              <button key={v} type="button" role="radio" aria-checked={pref === v} className={pref === v ? 'on' : ''} onClick={() => setPref(v)}>
                {t(`appearance_${v}`)}
              </button>
            ))}
          </div>
        </div>
      </div>
      <button className="btn btn-primary btn-block" onClick={save} disabled={!current}>
        {t('save')}
      </button>
      {msg && <p className={`form-msg ${msg.ok ? 'ok' : 'error'}`}>{msg.text}</p>}

      {isAdmin && (
        <>
          <div className="eyebrow section-label">{t('acct_adminTools')}</div>
          <div className="group glass-card">
            <Link className="group-row" to="/admin">
              <span className="list-icon"><Icon name="shield" size={17} /></span>
              <span className="list-main"><strong>{t('nav_admin')}</strong><span>{t('admin_queue')}</span></span>
              <Icon name="chevronRight" size={16} className="list-chevron" />
            </Link>
            <Link className="group-row" to="/dashboard">
              <span className="list-icon"><Icon name="chart" size={17} /></span>
              <span className="list-main"><strong>{t('nav_dashboard')}</strong><span>{t('dash_byDistrict')}</span></span>
              <Icon name="chevronRight" size={16} className="list-chevron" />
            </Link>
          </div>
        </>
      )}

      <div className="group glass-card spaced">
        <button className="group-row danger" onClick={signOut}>
          <span className="list-icon"><Icon name="signOut" size={17} /></span>
          <span className="list-main"><strong>{t('signOut')}</strong></span>
        </button>
      </div>
    </div>
  );
}
