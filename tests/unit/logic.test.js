import { describe, expect, it } from 'vitest';
import { haversineKm, rankCentres, guessDistrict, directionsLinks } from '../../web/src/lib/geo.js';
import { scoreReport, rankPending, historyFrom, trustOf, neighboursOf } from '../../web/src/lib/corroboration.js';
import { alertToCap, capFeed, capTime, xmlEscape } from '../../worker/src/cap.js';
import { topicFor } from '../../worker/src/index.js';
import { districts } from '../../scripts/data/kedah.js';

const T = Date.UTC(2026, 10, 27, 2, 0, 0);
const r = (id, uid, lat, lng, extra = {}) => ({
  id,
  uid,
  lat,
  lng,
  waterLevel: 'knee',
  status: 'pending',
  hasPhoto: false,
  createdAt: T,
  ...extra,
});

describe('geo', () => {
  it('haversine: Alor Setar to Sungai Petani is about 55 km', () => {
    const km = haversineKm({ lat: 6.121, lng: 100.368 }, { lat: 5.647, lng: 100.488 });
    expect(km).toBeGreaterThan(50);
    expect(km).toBeLessThan(57);
  });
  it('ranks open centres first, then by distance', () => {
    const me = { lat: 6.12, lng: 100.37 };
    const ranked = rankCentres(me, [
      { id: 'far', lat: 6.3, lng: 100.4, status: 'open' },
      { id: 'near-full', lat: 6.121, lng: 100.371, status: 'full' },
      { id: 'near', lat: 6.13, lng: 100.38, status: 'open' },
    ]);
    expect(ranked.map((c) => c.id)).toEqual(['near', 'far', 'near-full']);
  });
  it('guesses the district from GPS', () => {
    expect(guessDistrict({ lat: 5.65, lng: 100.49 }, districts)).toBe('kuala-muda');
    expect(guessDistrict({ lat: 6.32, lng: 99.86 }, districts)).toBe('langkawi');
  });
  it('builds navigation links', () => {
    expect(directionsLinks({ lat: 6.1, lng: 100.3 }).waze).toContain('ll=6.1,100.3');
  });
});

describe('crowd corroboration', () => {
  it('a lone report from a new user scores low (trust 0.5 only)', () => {
    const s = scoreReport(r('a', 'u1', 6.12, 100.37), [r('a', 'u1', 6.12, 100.37)]);
    expect(s.corroborators).toBe(0);
    expect(s.score).toBe(10);
    expect(s.priority).toBe('low');
  });

  it('independent nearby reports raise the score, with diminishing returns', () => {
    const base = r('a', 'u1', 6.12, 100.37);
    const one = [base, r('b', 'u2', 6.121, 100.371)];
    const four = [...one, r('c', 'u3', 6.122, 100.369), r('d', 'u4', 6.119, 100.372), r('e', 'u5', 6.12, 100.368)];
    const s1 = scoreReport(base, one).score;
    const s4 = scoreReport(base, four).score;
    expect(s1).toBeGreaterThan(10);
    expect(s4).toBeGreaterThan(s1);
    expect(s4).toBeLessThanOrEqual(100);
    expect(scoreReport(base, four).priority).toBe('high');
  });

  it('ignores the reporter repeating themselves, far-away, old and rejected reports', () => {
    const base = r('a', 'u1', 6.12, 100.37);
    const all = [
      base,
      r('self', 'u1', 6.1201, 100.3701),
      r('far', 'u2', 6.2, 100.37),
      r('old', 'u3', 6.12, 100.37, { createdAt: T - 4 * 3600_000 }),
      r('rej', 'u4', 6.12, 100.37, { status: 'rejected' }),
    ];
    expect(neighboursOf(base, all)).toHaveLength(0);
  });

  it('counts each neighbour once even if they report several times', () => {
    const base = r('a', 'u1', 6.12, 100.37);
    const all = [base, r('b1', 'u2', 6.12, 100.37), r('b2', 'u2', 6.1201, 100.3701)];
    expect(scoreReport(base, all).corroborators).toBe(1);
  });

  it('disagreeing water levels count for less', () => {
    const base = r('a', 'u1', 6.12, 100.37, { waterLevel: 'ankle' });
    const agree = scoreReport(base, [base, r('b', 'u2', 6.12, 100.37, { waterLevel: 'knee' })]);
    const disagree = scoreReport(base, [base, r('b', 'u2', 6.12, 100.37, { waterLevel: 'waist' })]);
    expect(agree.agreement).toBe(1);
    expect(disagree.agreement).toBe(0);
    expect(agree.score).toBeGreaterThan(disagree.score);
  });

  it('reporter trust follows their review history', () => {
    const history = historyFrom([
      r('1', 'good', 0, 0, { status: 'verified' }),
      r('2', 'good', 0, 0, { status: 'verified' }),
      r('3', 'bad', 0, 0, { status: 'rejected' }),
      r('4', 'bad', 0, 0, { status: 'rejected' }),
    ]);
    expect(trustOf('good', history)).toBeCloseTo(0.75);
    expect(trustOf('bad', history)).toBeCloseTo(0.25);
    expect(trustOf('new', history)).toBe(0.5);
  });

  it('accepts Firestore Timestamp-like and Date values', () => {
    const ts = { toMillis: () => T };
    const base = r('a', 'u1', 6.12, 100.37, { createdAt: ts });
    const s = scoreReport(base, [base, r('b', 'u2', 6.12, 100.37, { createdAt: new Date(T + 60_000) })]);
    expect(s.corroborators).toBe(1);
  });

  it('ranks the corroborated cluster above an isolated report', () => {
    const all = [
      r('lone', 'u9', 5.68, 100.91, { waterLevel: 'waist' }),
      r('c1', 'u1', 6.12, 100.37),
      r('c2', 'u2', 6.121, 100.371),
      r('c3', 'u3', 6.122, 100.369),
    ];
    const ranked = rankPending(all);
    expect(ranked.at(-1).id).toBe('lone');
    expect(ranked[0].corroboration.corroborators).toBe(2);
  });
});

describe('CAP output', () => {
  const district = { id: 'kota-setar', name: 'Kota Setar', state: 'Kedah', lat: 6.121, lng: 100.368 };
  const alert = {
    id: 'abc123',
    district: 'kota-setar',
    severity: 'evacuate',
    title: 'Evacuate <now> & go to PPS',
    message: 'Water at waist level',
    createdAt: new Date(Date.UTC(2026, 10, 27, 2, 0, 0)),
    active: true,
  };

  it('formats times in Malaysia time with an explicit offset', () => {
    expect(capTime(new Date(Date.UTC(2026, 10, 27, 2, 0, 0)))).toBe('2026-11-27T10:00:00+08:00');
  });
  it('escapes XML', () => {
    expect(xmlEscape(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&apos;&amp;&apos;&lt;/a&gt;');
  });
  it('produces a CAP 1.2 alert with mapped urgency/severity and an area circle', () => {
    const xml = alertToCap(alert, district, { status: 'Test' });
    expect(xml).toContain('xmlns="urn:oasis:names:tc:emergency:cap:1.2"');
    expect(xml).toContain('<status>Test</status>');
    expect(xml).toContain('<msgType>Alert</msgType>');
    expect(xml).toContain('<urgency>Immediate</urgency>');
    expect(xml).toContain('<severity>Severe</severity>');
    expect(xml).toContain('<responseType>Evacuate</responseType>');
    expect(xml).toContain('<circle>6.121,100.368 10</circle>');
    expect(xml).toContain('Evacuate &lt;now&gt; &amp; go to PPS');
    expect(xml).toContain('<sent>2026-11-27T10:00:00+08:00</sent>');
  });
  it('marks an ended alert as a cancellation', () => {
    expect(alertToCap({ ...alert, active: false }, district)).toContain('<msgType>Cancel</msgType>');
  });
  it('builds an Atom feed linking each CAP document', () => {
    const feed = capFeed([alert], { selfUrl: 'https://x.test/cap.xml', baseUrl: 'https://x.test' });
    expect(feed).toContain('<link rel="alternate" type="application/cap+xml" href="https://x.test/cap/abc123.xml"/>');
  });
});

describe('push topics', () => {
  it('maps districts to valid FCM topic names', () => {
    expect(topicFor('kota-setar')).toBe('district_kota-setar');
    expect(topicFor('a b/c')).toBe('district_a_b_c');
  });
});
