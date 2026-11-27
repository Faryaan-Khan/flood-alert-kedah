import { useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { db, pushConfigured, useEmulators } from '../firebase.js';
import { useAuth } from '../auth.jsx';
import { useI18n } from '../i18n.jsx';
import { useDistricts } from '../data.js';
import { enablePush } from '../push.js';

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
      <h1>{mode === 'signIn' ? t('acct_signIn') : t('acct_signUp')}</h1>
      <form className="form" onSubmit={submit}>
        {mode === 'signUp' && (
          <>
            <label htmlFor="name">{t('acct_name')}</label>
            <input id="name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </>
        )}
        <label htmlFor="email">{t('acct_email')}</label>
        <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        <label htmlFor="password">{t('acct_password')}</label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
          minLength={6}
          required
        />
        <button className="btn btn-primary" disabled={busy}>
          {mode === 'signIn' ? t('acct_signIn') : t('acct_signUp')}
        </button>
        {!useEmulators && (
          <button type="button" className="btn" onClick={() => signInWithGoogle().catch((e) => setError(e.code ?? e.message))}>
            {t('acct_google')}
          </button>
        )}
        <button type="button" className="link" onClick={() => setMode(mode === 'signIn' ? 'signUp' : 'signIn')}>
          {mode === 'signIn' ? t('acct_noAccount') : t('acct_haveAccount')}
        </button>
        {error && <p className="error">{t('error', { err: error })}</p>}
        {useEmulators && <p className="muted small">Emulator demo accounts: run <code>npm run seed</code>.</p>}
      </form>
    </div>
  );
}

export default function AccountPage() {
  const { user, profile, loading } = useAuth();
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

  return (
    <div className="page narrow">
      <h1>{t('acct_title')}</h1>
      <p>
        <strong>{profile?.displayName}</strong> · {user.email}
        <br />
        <span className="muted small">
          {t('acct_role')}: {profile?.role ?? '…'}
        </span>
      </p>
      <div className="form">
        <label htmlFor="my-district">{t('acct_myDistrict')}</label>
        <select id="my-district" value={current} onChange={(e) => setDistrict(e.target.value)}>
          <option value="" disabled>
            —
          </option>
          {districts.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <label htmlFor="lang">{t('acct_language')}</label>
        <select id="lang" value={lang} onChange={(e) => setLang(e.target.value)}>
          <option value="en">English</option>
          <option value="ms">Bahasa Melayu</option>
        </select>
        <button className="btn btn-primary" onClick={save} disabled={!current}>
          {t('save')}
        </button>

        <h2>{t('acct_push')}</h2>
        {pushConfigured ? (
          <button className="btn" onClick={push} disabled={!current}>
            {t('acct_pushOn')}
          </button>
        ) : (
          <p className="muted small">{t('acct_pushUnavailable')}</p>
        )}
        {msg && <p className={msg.ok ? 'ok' : 'error'}>{msg.text}</p>}
      </div>
    </div>
  );
}
