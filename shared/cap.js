import { polygon } from './geohash.js';

// Common Alerting Protocol (CAP 1.2, OASIS) output.
// CAP is the format public alert aggregators and national warning systems
// exchange, so publishing verified alerts as CAP lets larger platforms pick
// them up without a custom integration.

export const SEVERITY_MAP = {
  advisory: { urgency: 'Future', severity: 'Minor', responseType: 'Monitor' },
  warning: { urgency: 'Expected', severity: 'Moderate', responseType: 'Prepare' },
  evacuate: { urgency: 'Immediate', severity: 'Severe', responseType: 'Evacuate' },
};

export function xmlEscape(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** CAP dateTime: ISO 8601 with an explicit offset and no fractional seconds. */
export function capTime(date) {
  // Malaysia Time is UTC+8 with no daylight saving.
  const local = new Date(date.getTime() + 8 * 3600 * 1000);
  return local.toISOString().replace(/\.\d{3}Z$/, '+08:00');
}

/**
 * @param alert     alert document ({ id, district, severity, title, message, createdAt, expiresAt?, active })
 * @param district  district document ({ id, name, state, lat, lng })
 * @param opts      { sender, senderName, status, web, radiusKm }
 */
export function alertToCap(alert, district, opts = {}) {
  const map = SEVERITY_MAP[alert.severity] ?? SEVERITY_MAP.advisory;
  const sent = alert.createdAt instanceof Date ? alert.createdAt : new Date(alert.createdAt);
  const radius = opts.radiusKm ?? 10;
  const areaDesc = district ? `${district.name}, ${district.state ?? 'Malaysia'}` : alert.district;
  const msgType = alert.active === false ? 'Cancel' : 'Alert';
  const expires = alert.expiresAt ? `\n    <expires>${capTime(new Date(alert.expiresAt))}</expires>` : '';
  // Street-level alerts carry their geohash cells: one CAP <polygon> per cell
  // (closed ring of "lat,lon" pairs). District-wide alerts use a circle.
  const cells = Array.isArray(alert.cells) ? alert.cells : [];
  const circle = cells.length
    ? cells.map((c) => `\n      <polygon>${polygon(c).map(([la, lo]) => `${+la.toFixed(5)},${+lo.toFixed(5)}`).join(' ')}</polygon>`).join('')
    : district && Number.isFinite(district.lat) && Number.isFinite(district.lng)
      ? `\n      <circle>${district.lat},${district.lng} ${radius}</circle>`
      : '';
  const geocode = cells.length
    ? cells.map((c) => `\n      <geocode>\n        <valueName>geohash</valueName>\n        <value>${c}</value>\n      </geocode>`).join('')
    : '';
  const web = opts.web ? `\n    <web>${xmlEscape(opts.web)}</web>` : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">
  <identifier>${xmlEscape(`${opts.sender ?? 'flood-alert-kedah'}:${alert.id}`)}</identifier>
  <sender>${xmlEscape(opts.sender ?? 'flood-alert-kedah')}</sender>
  <sent>${capTime(sent)}</sent>
  <status>${xmlEscape(opts.status ?? 'Test')}</status>
  <msgType>${msgType}</msgType>
  <scope>Public</scope>
  <info>
    <language>en-MY</language>
    <category>Met</category>
    <event>Flood</event>
    <responseType>${map.responseType}</responseType>
    <urgency>${map.urgency}</urgency>
    <severity>${map.severity}</severity>
    <certainty>Observed</certainty>
    <senderName>${xmlEscape(opts.senderName ?? 'Community Flood Alert (Kedah)')}</senderName>
    <headline>${xmlEscape(alert.title)}</headline>
    <description>${xmlEscape(alert.message)}</description>${expires}${web}
    <area>
      <areaDesc>${xmlEscape(areaDesc)}</areaDesc>${circle}${geocode}
    </area>
  </info>
</alert>
`;
}

/** Atom feed listing active alerts, each linking to its CAP document (the usual CAP feed shape). */
export function capFeed(alerts, { selfUrl, baseUrl, title = 'Community Flood Alerts (Kedah)', updated = new Date() }) {
  const entries = alerts
    .map((a) => {
      const sent = a.createdAt instanceof Date ? a.createdAt : new Date(a.createdAt);
      return `  <entry>
    <id>${xmlEscape(`${baseUrl}/cap/${a.id}.xml`)}</id>
    <title>${xmlEscape(a.title)}</title>
    <updated>${sent.toISOString()}</updated>
    <summary>${xmlEscape(a.message)}</summary>
    <link rel="alternate" type="application/cap+xml" href="${xmlEscape(`${baseUrl}/cap/${a.id}.xml`)}"/>
  </entry>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>${xmlEscape(selfUrl)}</id>
  <title>${xmlEscape(title)}</title>
  <updated>${updated.toISOString()}</updated>
  <link rel="self" href="${xmlEscape(selfUrl)}"/>
${entries}
</feed>
`;
}
