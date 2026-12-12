import { useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { db, dispatchByTrigger } from '../firebase.js';
import { useAuth } from '../auth.jsx';
import { useI18n } from '../i18n.jsx';
import { useDistricts } from '../data.js';
import { guessDistrict } from '@shared/geo.js';
import { compressPhoto } from '../lib/image.js';
import { extractApp1 } from '@shared/exif.js';
import { callDispatcher } from '../push.js';
import Icon from '../components/Icon.jsx';

const LEVELS = ['ankle', 'knee', 'waist'];

/** Resolves when the write reaches the server, or reports "queued" after `ms` (offline-first). */
function settle(promise, ms) {
  return Promise.race([promise.then(() => 'sent'), new Promise((r) => setTimeout(() => r('queued'), ms))]);
}

export default function ReportPage() {
  const { user, profile } = useAuth();
  const { t } = useI18n();
  const districts = useDistricts();
  const [pos, setPos] = useState(null);
  const [gpsState, setGpsState] = useState('idle');
  const [district, setDistrict] = useState('');
  const [level, setLevel] = useState('');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState(null);
  const [state, setState] = useState({ status: 'idle' });

  if (!user) {
    return (
      <div className="page narrow">
        <header className="page-head">
          <h1 className="large-title">{t('report_title')}</h1>
          <p className="lead">{t('report_lead')}</p>
        </header>
        <div className="empty glass-card">
          <span className="empty-icon"><Icon name="user" size={24} /></span>
          <strong>{t('report_signIn')}</strong>
          <Link className="btn btn-primary" to="/account">{t('nav_signIn')}</Link>
        </div>
      </div>
    );
  }

  const capture = () => {
    if (!navigator.geolocation) return setGpsState('denied');
    setGpsState('locating');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const here = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) };
        setPos(here);
        setGpsState('ok');
        if (!district) setDistrict(guessDistrict(here, districts) ?? profile?.district ?? '');
      },
      () => setGpsState('denied'),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 },
    );
  };

  const onPhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return setPhoto(null);
    try {
      // Keep the original EXIF block (GPS + capture time) for verification;
      // re-encoding the photo below strips it.
      const app1 = extractApp1(new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer()));
      const exif = app1 && app1.length < 60000 ? btoa(Array.from(app1, (b) => String.fromCharCode(b)).join('')) : null;
      setPhoto({ preview: await compressPhoto(file), exif });
    } catch (err) {
      setState({ status: 'error', message: err.message });
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!pos) return setState({ status: 'error', message: t('report_needGps') });
    setState({ status: 'sending' });
    try {
      const ref = doc(collection(db, 'reports'));
      const report = {
        uid: user.uid,
        district,
        lat: pos.lat,
        lng: pos.lng,
        accuracy: pos.accuracy,
        waterLevel: level,
        hasPhoto: Boolean(photo),
        status: 'pending',
        createdAt: serverTimestamp(),
        clientCreatedAt: Date.now(),
        ...(note.trim() ? { note: note.trim().slice(0, 500) } : {}),
      };
      // Writes go to the local cache first and sync in order when online.
      // The report and the rate-limit stamp go in one atomic batch (see firestore.rules).
      const batch = writeBatch(db);
      batch.set(ref, report);
      batch.update(doc(db, 'users', user.uid), { lastReportAt: serverTimestamp() });
      const writes = [batch.commit()];
      if (photo) writes.push(setDoc(doc(db, 'reportPhotos', ref.id), { uid: user.uid, data: photo.preview, ...(photo.exif ? { exif: photo.exif } : {}) }));
      const all = Promise.all(writes);
      all.catch((err) => console.warn('report sync failed', err));
      const outcome = navigator.onLine ? await settle(all, 10000) : 'queued';
      setState({ status: outcome });
      // Ask the server to score the report now (the periodic sweep catches it otherwise).
      if (outcome === 'sent' && !dispatchByTrigger) {
        callDispatcher('/assess', { reportId: ref.id })
          .then((res) => res.result?.decision === 'auto_verified' && setState({ status: 'auto' }))
          .catch(() => {});
      }
      setLevel('');
      setNote('');
      setPhoto(null);
    } catch (err) {
      setState({ status: 'error', message: err.message });
    }
  };

  const districtName = districts.find((d) => d.id === district)?.name;

  return (
    <div className="page narrow">
      <header className="page-head">
        <h1 className="large-title">{t('report_title')}</h1>
        <p className="lead">{t('report_lead')}</p>
      </header>

      <form onSubmit={submit} className="form-stack">
        <fieldset className="field">
          <legend className="eyebrow">{t('report_level')}</legend>
          <div className="level-picker" role="radiogroup" aria-label={t('report_level')}>
            {LEVELS.map((l) => (
              <button
                type="button"
                key={l}
                role="radio"
                aria-checked={level === l}
                className={`level level-${l}${level === l ? ' selected' : ''}`}
                onClick={() => setLevel(l)}
              >
                <span className="level-glyph" aria-hidden="true">
                  <span className="water" />
                </span>
                <span className="level-name">{t(`level_${l}`)}</span>
                <span className="level-depth">{t(`depth_${l}`)}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <div className="group glass-card">
          <button type="button" className="group-row" onClick={capture} disabled={gpsState === 'locating'}>
            <span className={`list-icon ${pos ? 'accent' : ''}`}><Icon name="locate" size={17} /></span>
            <span className="list-main">
              <strong>{pos ? t('report_gpsHere') : gpsState === 'locating' ? t('locating') : t('report_useGps')}</strong>
              <span>{pos ? t('report_gpsOk', { m: pos.accuracy }) : t('report_location')}</span>
            </span>
            {pos ? <Icon name="check" size={18} className="ok" /> : <Icon name="chevronRight" size={16} className="list-chevron" />}
          </button>
          <label className="group-row" htmlFor="district">
            <span className="list-icon"><Icon name="pin" size={17} /></span>
            <span className="list-main">
              <strong>{districtName ?? t('report_district')}</strong>
              <span>{t('report_district')}</span>
            </span>
            <select id="district" className="row-select" value={district} onChange={(e) => setDistrict(e.target.value)} required aria-label={t('report_district')}>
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
          <label className="group-row" htmlFor="photo">
            <span className="list-icon"><Icon name="camera" size={17} /></span>
            <span className="list-main">
              <strong>{photo ? t('report_photoAdded') : t('report_photo')}</strong>
              <span>{t('report_photoHint')}</span>
            </span>
            {photo ? <img className="thumb" src={photo.preview} alt="" /> : <Icon name="chevronRight" size={16} className="list-chevron" />}
            <input id="photo" className="visually-hidden" type="file" accept="image/*" capture="environment" onChange={onPhoto} />
          </label>
          <label className="group-row top" htmlFor="note">
            <span className="list-icon"><Icon name="note" size={17} /></span>
            <textarea id="note" rows={2} maxLength={500} placeholder={t('report_notePh')} value={note} onChange={(e) => setNote(e.target.value)} aria-label={t('report_note')} />
          </label>
        </div>
        {gpsState === 'denied' && <p className="form-msg error">{t('locationDenied')}</p>}

        <div className="form-foot">
          <button className="btn btn-primary btn-block btn-lg" type="submit" disabled={!level || !district || state.status === 'sending'}>
            {state.status === 'sending' ? t('report_sending') : t('report_submit')}
          </button>
          <p className="hint center">{t('report_offlineHint')}</p>
          {state.status === 'sent' && <p className="form-msg ok">{t('report_sent')}</p>}
          {state.status === 'auto' && <p className="form-msg ok">{t('report_auto')}</p>}
          {state.status === 'queued' && <p className="form-msg warn">{t('report_queued')}</p>}
          {state.status === 'error' && <p className="form-msg error">{t('error', { err: state.message })}</p>}
        </div>
      </form>
    </div>
  );
}
