import { useCallback, useEffect, useRef, useState } from 'react';

// Phone compass heading (degrees from north) for the "torch" beam on the
// you-are-here dot. iPhone needs a one-time permission asked from a tap, so
// `enable()` must be called inside a click handler.
export function useCompass() {
  const [heading, setHeading] = useState(null);
  // Android and desktop Chrome need no prompt; iPhone waits for enable().
  const [on, setOn] = useState(() => typeof window.DeviceOrientationEvent?.requestPermission !== 'function');
  const last = useRef({ h: null, t: 0 });

  const enable = useCallback(() => {
    const D = window.DeviceOrientationEvent;
    if (!D) return;
    if (typeof D.requestPermission === 'function') {
      D.requestPermission()
        .then((r) => r === 'granted' && setOn(true))
        .catch(() => {});
    } else {
      setOn(true);
    }
  }, []);

  useEffect(() => {
    if (!on) return undefined;
    const handle = (e) => {
      let h = null;
      if (Number.isFinite(e.webkitCompassHeading)) h = e.webkitCompassHeading;
      else if (e.absolute && Number.isFinite(e.alpha)) h = (360 - e.alpha) % 360;
      if (h == null) return;
      h += screen.orientation?.angle ?? 0;
      h = ((h % 360) + 360) % 360;
      const now = performance.now();
      const prev = last.current;
      // Smooth and throttle: ~12 updates a second, only for visible turns.
      if (prev.h != null) {
        const d = ((h - prev.h + 540) % 360) - 180;
        if (Math.abs(d) < 2 || now - prev.t < 80) return;
        h = (prev.h + d * 0.6 + 360) % 360;
      }
      last.current = { h, t: now };
      setHeading(Math.round(h));
    };
    const evt = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
    window.addEventListener(evt, handle);
    return () => window.removeEventListener(evt, handle);
  }, [on]);

  return { heading, enable };
}
