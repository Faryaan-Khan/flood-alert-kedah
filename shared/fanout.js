// Alert fan-out strategies and their cloud cost.
//
//   district  one FCM topic per district          1 send, reaches the whole district
//   cell      one FCM topic per geohash-6 cell     ceil(cells/5) sends (FCM conditions take ≤5 topics)
//   device    one FCM message per device token     N sends, needs a device registry query
//   radius25  everyone within 25 km (the radius used by NADMA's MyDIMS app),
//             modelled as a device query: shown for targeting comparison only
//
// The planner returns what the cloud function must do for one alert; the cost
// model prices it. FCM itself is free; the cost is function compute,
// invocations and Firestore reads.
import { haversineKm } from './geo.js';
import { encode, ALERT_PRECISION } from './geohash.js';

export const STRATEGIES = ['district', 'cell', 'device'];
export const FCM_CONDITION_MAX_TOPICS = 5;
export const FIRESTORE_IN_MAX = 30; // values per 'in' query
export const DEVICE_BATCH = 500; // tokens handled per function invocation when fanning out per device

export const cellTopic = (cell) => `cell_${cell}`;
export const districtTopic = (district) => `district_${String(district).replace(/[^a-zA-Z0-9-_.~%]/g, '_')}`;

/** FCM v1 messages for the cell strategy: topic conditions with at most 5 topics each. */
export function cellConditions(cells) {
  const out = [];
  for (let i = 0; i < cells.length; i += FCM_CONDITION_MAX_TOPICS) {
    const group = cells.slice(i, i + FCM_CONDITION_MAX_TOPICS);
    out.push(group.length === 1 ? { topic: cellTopic(group[0]) } : { condition: group.map((c) => `'${cellTopic(c)}' in topics`).join(' || ') });
  }
  return out;
}

/**
 * Work needed to deliver one alert.
 * @param alert    { district, cells: [gh6], lat?, lng? }
 * @param devices  [{ token, lat, lng, district, cell }] (only needed to count device-strategy work)
 */
export function plan(strategy, alert, devices = []) {
  if (strategy === 'district') {
    return { strategy, fcmSends: 1, firestoreReads: 0, invocations: 1, recipients: devices.filter((d) => d.district === alert.district) };
  }
  if (strategy === 'cell') {
    const set = new Set(alert.cells);
    return {
      strategy,
      fcmSends: cellConditions(alert.cells).length,
      firestoreReads: 0,
      invocations: 1,
      recipients: devices.filter((d) => set.has(d.cell ?? encode(d.lat, d.lng, ALERT_PRECISION))),
    };
  }
  if (strategy === 'device') {
    const set = new Set(alert.cells);
    const recipients = devices.filter((d) => set.has(d.cell ?? encode(d.lat, d.lng, ALERT_PRECISION)));
    const queries = Math.ceil(alert.cells.length / FIRESTORE_IN_MAX);
    return {
      strategy,
      fcmSends: recipients.length,
      firestoreReads: Math.max(queries, recipients.length), // a query that matches nothing still costs one read
      invocations: 1 + Math.ceil(recipients.length / DEVICE_BATCH),
      recipients,
    };
  }
  if (strategy === 'radius25') {
    return {
      strategy,
      fcmSends: 1,
      firestoreReads: 0,
      invocations: 1,
      recipients: devices.filter((d) => haversineKm(d, alert) <= 25),
    };
  }
  throw new Error(`Unknown strategy ${strategy}`);
}

/** Targeting quality against the devices that are really inside the flood area. */
export function targeting(recipients, affected) {
  const aff = new Set(affected.map((d) => d.token));
  const hit = recipients.filter((d) => aff.has(d.token)).length;
  return {
    recipients: recipients.length,
    affected: aff.size,
    reached: hit,
    precision: recipients.length ? hit / recipients.length : 1,
    recall: aff.size ? hit / aff.size : 1,
    overNotified: recipients.length - hit,
  };
}

/**
 * Price of the cloud work (USD). `timing` gives compute seconds per invocation.
 * Defaults are list prices (see shared/pricing.js).
 */
export function cost(p, pricing, { cpuSecondsPerInvocation, vcpu = 1, memGiB = 0.25 }) {
  const compute = p.invocations * cpuSecondsPerInvocation;
  const usd =
    (p.invocations / 1e6) * pricing.perMillionInvocations +
    compute * vcpu * pricing.perVcpuSecond +
    compute * memGiB * pricing.perGibSecond +
    (p.firestoreReads / 1e5) * pricing.firestorePer100kReads;
  return { usd, computeSeconds: compute };
}
