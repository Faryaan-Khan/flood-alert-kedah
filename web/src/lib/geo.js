const EARTH_RADIUS_KM = 6371;
const toRad = (deg) => (deg * Math.PI) / 180;

/** Great-circle distance between two {lat, lng} points in kilometres. */
export function haversineKm(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Relief centres sorted by distance from `from`, closest first.
 * Centres that are full or closed are pushed to the end so residents are not
 * sent to a centre that cannot take them.
 */
export function rankCentres(from, centres) {
  return centres
    .map((c) => ({ ...c, distanceKm: haversineKm(from, c) }))
    .sort((a, b) => {
      const aOpen = a.status !== 'full' && a.status !== 'closed';
      const bOpen = b.status !== 'full' && b.status !== 'closed';
      if (aOpen !== bOpen) return aOpen ? -1 : 1;
      return a.distanceKm - b.distanceKm;
    });
}

export function nearestCentre(from, centres) {
  return rankCentres(from, centres)[0] ?? null;
}

/** Turn-by-turn links that open the user's own navigation app (no API key needed). */
export function directionsLinks(to) {
  return {
    google: `https://www.google.com/maps/dir/?api=1&destination=${to.lat},${to.lng}`,
    waze: `https://waze.com/ul?ll=${to.lat},${to.lng}&navigate=yes`,
  };
}

/** The district whose centre point is closest, used to pre-fill the report form from GPS. */
export function guessDistrict(from, districts) {
  let best = null;
  for (const d of districts) {
    const km = haversineKm(from, { lat: d.lat, lng: d.lng });
    if (!best || km < best.km) best = { id: d.id, km };
  }
  return best?.id ?? null;
}
