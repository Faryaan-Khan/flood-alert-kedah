import { useEffect, useRef, useState } from 'react';

/**
 * Bottom sheet (phones) or docked side panel (desktop).
 * `peek` is always visible; `more` slides open when expanded. Drag the
 * grabber up or down, or tap it, to toggle. Height animates with a CSS grid
 * row transition, so content of any length gets the same spring curve.
 * On phones it can also be pulled all the way down to a small resting strip
 * (just the grabber) to clear the map; pulling up, tapping the grabber or a
 * change of `wake` (a new selection or mode) brings it back.
 * On touch screens the whole sheet is the handle, like Apple Maps: it follows
 * your finger and settles by distance and flick speed. When expanded, the
 * list scrolls first and the sheet only moves once you pull down at the top.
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

  const state = useRef({});
  useEffect(() => {
    state.current = { expanded, min, more: Boolean(more), up, down };
  });
  const lastPointer = useRef('mouse');

  useEffect(() => {
    const el = sheet.current;
    if (!el || docked) return undefined;
    let g = null;
    const onStart = (e) => {
      if (e.touches.length !== 1) return;
      const y = e.touches[0].clientY;
      g = { y0: y, y, t: performance.now(), v: 0, dragging: false };
    };
    const onMove = (e) => {
      if (!g) return;
      const y = e.touches[0].clientY;
      const now = performance.now();
      const dy = y - g.y0;
      if (!g.dragging) {
        if (Math.abs(dy) < 8) return;
        const { expanded: ex } = state.current;
        // Expanded: let the list scroll unless pulling down from its top.
        if (ex && !(dy > 0 && el.scrollTop <= 0)) {
          g = null;
          return;
        }
        g.dragging = true;
        g.y0 = y;
        el.style.transition = 'none';
      }
      e.preventDefault();
      g.v = (y - g.y) / Math.max(1, now - g.t);
      g.y = y;
      g.t = now;
      const d = y - g.y0;
      const { expanded: ex, min: mn, more: mo } = state.current;
      const canGrow = mn || (!ex && mo);
      const pull = d > 0 ? (mn ? d * 0.2 : d) : d * (canGrow ? 0.55 : 0.15);
      el.style.transform = `translateY(${pull}px)`;
    };
    const onEnd = () => {
      if (!g) return;
      const was = g;
      g = null;
      if (!was.dragging) return;
      const d = was.y - was.y0;
      el.style.transition = '';
      el.style.transform = '';
      if (d < -40 || was.v < -0.35) state.current.up();
      else if (d > 60 || was.v > 0.35) state.current.down();
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, [docked]);

  const toggle = () => {
    if (min) setMin(false);
    else if (more) onExpandedChange(!expanded);
    else setMin(true);
  };
  const onPointerDown = (e) => {
    lastPointer.current = e.pointerType;
    if (e.pointerType === 'touch') return; // touch drags are handled on the whole sheet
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
    if (Math.abs(dy) < 6) toggle();
    else if (dy < -24 || v < -0.4) up();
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
          onClick={() => lastPointer.current === 'touch' && toggle()}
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
