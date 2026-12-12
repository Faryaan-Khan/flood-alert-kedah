// Relief-centre (PPS) glyph: a family under one roof. One drawing, used on
// the map badges (canvas), the selected pin and the legend (SVG), so every
// place shows the same icon. Coordinates are in a 24x24 box.
const PATHS = ['M3 10 12 3l9 7', 'M6 20v-2.5a3 3 0 0 1 6 0V20', 'M12.5 20v-1.5a2.5 2.5 0 0 1 5 0V20'];
const HEADS = [
  [9, 11.5, 1.9],
  [15, 12.6, 1.5],
];

export function familySvg(size = 20, stroke = 2) {
  const p = PATHS.map((d) => `<path d="${d}"/>`).join('');
  const c = HEADS.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('');
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}${c}</svg>`;
}

/** Draws the glyph in white, centred on (cx, cy), `size` px across. */
export function drawFamily(ctx, cx, cy, size, stroke = 2) {
  const k = size / 24;
  ctx.save();
  ctx.translate(cx - 12 * k, cy - 12 * k);
  ctx.scale(k, k);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = stroke;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const d of PATHS) ctx.stroke(new Path2D(d));
  for (const [x, y, r] of HEADS) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}
