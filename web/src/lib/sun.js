// Sunrise and sunset (NOAA simplified algorithm), accurate to a few minutes,
// which is all the day/night map switch needs.
const rad = Math.PI / 180;

function sunEvent(date, lat, lng, rising) {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const day = Math.floor((date.getTime() - start) / 86400000);
  const lngHour = lng / 15;
  const t = day + ((rising ? 6 : 18) - lngHour) / 24;
  const M = 0.9856 * t - 3.289;
  let L = M + 1.916 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 282.634;
  L = (L + 360) % 360;
  let RA = Math.atan(0.91764 * Math.tan(L * rad)) / rad;
  RA = (RA + 360) % 360;
  RA = (RA + Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90) / 15;
  const sinDec = 0.39782 * Math.sin(L * rad);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH = (Math.cos(90.833 * rad) - sinDec * Math.sin(lat * rad)) / (cosDec * Math.cos(lat * rad));
  if (cosH > 1 || cosH < -1) return null;
  const H = (rising ? 360 - Math.acos(cosH) / rad : Math.acos(cosH) / rad) / 15;
  const T = H + RA - 0.06571 * t - 6.622;
  const UT = (((T - lngHour) % 24) + 24) % 24;
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  return new Date(d.getTime() + UT * 3600000);
}

/** True between sunset and sunrise at the given place (defaults to Kedah). */
export function isNight(now = new Date(), lat = 6.1, lng = 100.37) {
  const rise = sunEvent(now, lat, lng, true);
  const set = sunEvent(now, lat, lng, false);
  if (!rise || !set) return false;
  // In UTC+8 the sunrise/sunset pair can straddle the UTC date line; compare by time of day.
  const tod = (d) => ((d.getTime() % 86400000) + 86400000) % 86400000;
  const n = tod(now), r = tod(rise), s = tod(set);
  return r < s ? n < r || n >= s : n >= s && n < r;
}

/** Milliseconds until the next sunrise or sunset, so the theme can flip on time. */
export function msUntilNextSunEvent(now = new Date(), lat = 6.1, lng = 100.37) {
  const candidates = [];
  for (const offset of [0, 1]) {
    const day = new Date(now.getTime() + offset * 86400000);
    for (const rising of [true, false]) {
      const e = sunEvent(day, lat, lng, rising);
      if (e && e.getTime() > now.getTime()) candidates.push(e.getTime() - now.getTime());
    }
  }
  return candidates.length ? Math.min(...candidates) + 1000 : 3600000;
}
