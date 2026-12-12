// Live state of a relief centre. A centre is full when its manager marks it
// so or when the live head count reaches capacity; full or closed centres are
// never auto-picked as "nearest" or routed to unless the user chooses them.
export function centreState(c) {
  if (!c) return 'closed';
  if (c.status === 'closed') return 'closed';
  if (c.status === 'full') return 'full';
  if (Number.isFinite(c.capacity) && Number.isFinite(c.occupancy) && c.occupancy >= c.capacity) return 'full';
  return 'open';
}

export const isOpenCentre = (c) => centreState(c) === 'open';

/** Spaces left, or null when the centre reports no live head count. */
export function spacesLeft(c) {
  if (!Number.isFinite(c?.capacity) || !Number.isFinite(c?.occupancy)) return null;
  return Math.max(0, c.capacity - c.occupancy);
}

// Only nudge toward a nearer centre when it is clearly worth the switch:
// at least 1 km and 20% closer than the one the user picked.
export function worthSwitching(picked, nearest) {
  if (!picked || !nearest || picked.id === nearest.id) return false;
  const saved = (picked.distanceKm ?? 0) - (nearest.distanceKm ?? 0);
  return saved >= 1 && saved >= 0.2 * (picked.distanceKm ?? 0);
}
