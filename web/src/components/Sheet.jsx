import { useRef } from 'react';

/**
 * Bottom sheet (phones) or docked side panel (desktop).
 * `peek` is always visible; `more` slides open when expanded. Drag the
 * grabber up or down, or tap it, to toggle. Height animates with a CSS grid
 * row transition, so content of any length gets the same spring curve.
 */
export default function Sheet({ peek, more, expanded, onExpandedChange, docked = false, label, expandLabel = 'Expand', collapseLabel = 'Collapse' }) {
  const start = useRef(null);
  const sheet = useRef(null);

  const onPointerDown = (e) => {
    start.current = { y: e.clientY, t: performance.now() };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e) => {
    if (!start.current || !sheet.current) return;
    const dy = e.clientY - start.current.y;
    // Rubber-band follow while dragging, released on pointer up.
    const pull = expanded ? Math.max(0, dy) : Math.min(0, dy);
    sheet.current.style.transform = `translateY(${pull * 0.35}px)`;
  };
  const onPointerUp = (e) => {
    if (!start.current) return;
    const dy = e.clientY - start.current.y;
    const v = dy / Math.max(1, performance.now() - start.current.t);
    start.current = null;
    if (sheet.current) sheet.current.style.transform = '';
    if (Math.abs(dy) < 6) onExpandedChange(!expanded);
    else if (dy < -24 || v < -0.4) onExpandedChange(true);
    else if (dy > 24 || v > 0.4) onExpandedChange(false);
  };

  return (
    <section ref={sheet} className={`sheet glass${expanded ? ' expanded' : ''}${docked ? ' docked' : ''}`} aria-label={label}>
      {!docked && more && (
        <button
          className="grabber"
          aria-label={expanded ? collapseLabel : expandLabel}
          aria-expanded={expanded}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            start.current = null;
            if (sheet.current) sheet.current.style.transform = '';
          }}
        >
          <span />
        </button>
      )}
      {!docked && !more && <div className="grabber-space" />}
      <div className="sheet-peek">{peek}</div>
      {more && (
        <div className={`sheet-more${expanded || docked ? ' open' : ''}`}>
          <div>{more}</div>
        </div>
      )}
    </section>
  );
}
