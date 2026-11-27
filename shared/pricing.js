// List prices used by the cost model (USD, pay-as-you-go, before free tiers).
// Checked 27 Nov 2026 against Google's public pricing pages for request-based
// Cloud Run functions (Tier 1) and Firestore Standard edition. Regional prices
// differ (asia-southeast1 can be higher than Tier 1); re-check before quoting
// absolute costs. Relative comparisons between strategies do not depend on it.
export const PRICING = Object.freeze({
  source: 'cloud.google.com/run/pricing (Tier 1, request-based); cloud.google.com/firestore/pricing (Standard)',
  checked: '2026-11-27',
  perMillionInvocations: 0.4,
  perVcpuSecond: 0.000024,
  perGibSecond: 0.0000025,
  firestorePer100kReads: 0.03,
  firestorePer100kWrites: 0.09,
  fcm: 0, // Firebase Cloud Messaging is free
});
