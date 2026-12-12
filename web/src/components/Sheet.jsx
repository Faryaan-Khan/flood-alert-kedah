import { useRef, useState } from 'react';

/**
 * Bottom sheet (phones) or docked side panel (desktop).
 * `peek` is always visible; `more` slides open when expanded. Drag the
 * grabber up or down, or tap it, to toggle. Height animates with a CSS grid
 * row transition, so content of any length gets the same spring curve.
 * On phones it can also be pulled all the way down to a small resting strip
 * (just the grabber) to clear the map; pulling up, tapping the grabber or a
 * change of `wake` (a new selection or mode) brings it back.
 */
export default function Sheet({ peek, more, expanded, onExpandedChange, docked = false, wake, label, expandLabel = 'Expand', collapseLabel = 'Collapse' }) {
  const start = useRef(null);
  const sheet = useRef(null);
  const [min, setMin] = useState(false);
  const [lastWake, setLastWake] = useState(wake);
  if (wake !== lastWake) {
    setLastWake(wake);
    setMin(false);
  }
  const down = () => {
    if (expanded && more) onExpandedChange(false);
    else setMin(true);
  };
  const up = () => {
    if (min) setMin(false);
    else if (more) onExpandedChange(true);
  };

  const onPointerDown = (e) => {
    start.current = { y: e.clientY, t: performance.now() };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e) => {
    if (!start.current || !sheet.current) return;
    const dy = e.clientY - start.current.y;
    // Rubber-band follow while dragging, released on pointer up.
    const pull = min ? Math.min(0, dy) : dy;
    sheet.current.style.transform = `translateY(${pull * 0.35}px)`;
  };
  const onPointerUp = (e) => {
    if (!start.current) return;
    const dy = e.clientY - start.current.y;
    const v = dy / Math.max(1, performance.now() - start.current.t);
    start.current = null;
    if (sheet.current) sheet.current.style.transform = '';
    if (Math.abs(dy) < 6) {
      if (min) setMin(false);
      else if (more) onExpandedChange(!expanded);
      else setMin(true);
    } else if (dy < -24 || v < -0.4) up();
    else if (dy > 24 || v > 0.4) down();
  };

  return (
    <section ref={sheet} className={`sheet glass${expanded && !min ? ' expanded' : ''}${min && !docked ? ' min' : ''}${docked ? ' docked' : ''}`} aria-label={label}>
      {!docked && (
        <button
          className="grabber"
          aria-label={expanded && !min ? collapseLabel : expandLabel}
          aria-expanded={!min}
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
      <div className="sheet-body">
        <div>
          <div className="sheet-peek">{peek}</div>
          {more && (
            <div className={`sheet-more${(expanded && !min) || docked ? ' open' : ''}`}>
              <div>{more}</div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
