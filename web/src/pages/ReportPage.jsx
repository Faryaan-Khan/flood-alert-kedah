import { useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase.js';
import { useAuth } from '../auth.jsx';
import { useI18n } from '../i18n.jsx';
import { useDistricts } from '../data.js';
import { guessDistrict } from '../lib/geo.js';
import { compressPhoto } from '../lib/image.js';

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
        <h1>{t('report_title')}</h1>
        <p>
          <Link to="/account">{t('report_signIn')}</Link>
        </p>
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
      setPhoto({ preview: await compressPhoto(file) });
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
      const writes = [setDoc(ref, report)];
      if (photo) writes.push(setDoc(doc(db, 'reportPhotos', ref.id), { uid: user.uid, data: photo.preview }));
      const all = Promise.all(writes);
      all.catch((err) => console.warn('report sync failed', err));
      const outcome = navigator.onLine ? await settle(all, 10000) : 'queued';
      setState({ status: outcome });
      setLevel('');
      setNote('');
      setPhoto(null);
    } catch (err) {
      setState({ status: 'error', message: err.message });
    }
  };

  return (
    <div className="page narrow">
      <h1>{t('report_title')}</h1>
      <p className="muted">{t('report_intro')}</p>

      <form onSubmit={submit} className="form">
        <label>{t('report_location')}</label>
        <div className="row">
          <button type="button" className="btn" onClick={capture} disabled={gpsState === 'locating'}>
            {gpsState === 'locating' ? t('locating') : t('report_useGps')}
          </button>
          {pos && <span className="ok">{t('report_gpsOk', { m: pos.accuracy })}</span>}
        </div>
        {gpsState === 'denied' && <p className="error">{t('locationDenied')}</p>}

        <label htmlFor="district">{t('report_district')}</label>
        <select id="district" value={district} onChange={(e) => setDistrict(e.target.value)} required>
          <option value="" disabled>
            —
          </option>
          {districts.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>

        <label>{t('report_level')}</label>
        <div className="level-picker" role="radiogroup">
          {LEVELS.map((l) => (
            <button
              type="button"
              key={l}
              role="radio"
              aria-checked={level === l}
              className={`level level-${l} ${level === l ? 'selected' : ''}`}
              onClick={() => setLevel(l)}
            >
              <span className="level-fig" aria-hidden="true">
                <span className="water" />
              </span>
              {t(`level_${l}`)}
            </button>
          ))}
        </div>

        <label htmlFor="photo">{t('report_photo')}</label>
        <input id="photo" type="file" accept="image/*" capture="environment" onChange={onPhoto} />
        {photo && <img className="photo-preview" src={photo.preview} alt="" />}

        <label htmlFor="note">{t('report_note')}</label>
        <textarea id="note" rows={3} maxLength={500} placeholder={t('report_notePh')} value={note} onChange={(e) => setNote(e.target.value)} />

        <button className="btn btn-primary" type="submit" disabled={!level || !district || state.status === 'sending'}>
          {state.status === 'sending' ? t('report_sending') : t('report_submit')}
        </button>

        {state.status === 'sent' && <p className="ok">{t('report_sent')}</p>}
        {state.status === 'queued' && <p className="warn">{t('report_queued')}</p>}
        {state.status === 'error' && <p className="error">{t('error', { err: state.message })}</p>}
      </form>
    </div>
  );
}
