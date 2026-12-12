import { createContext, useContext, useEffect, useState } from 'react';
import { isNight, msUntilNextSunEvent } from './lib/sun.js';

// Appearance: 'auto' follows the sun in Kedah (light by day, dark after
// sunset). The sun/moon button or the Light/Dark setting overrides it for the
// rest of the visit only (sessionStorage), so the next visit starts on Auto.
const ThemeContext = createContext(null);
const THEME_COLOR = { light: '#f4f2ee', dark: '#07090d' };

const KEY = 'appearance';
function readPref() {
  try {
    return sessionStorage.getItem(KEY) || 'auto';
  } catch {
    return 'auto';
  }
}

export function ThemeProvider({ children }) {
  const [pref, setPref] = useState(readPref);
  const [tick, setTick] = useState(0);

  // Re-evaluate at the next sunrise or sunset.
  useEffect(() => {
    const id = setTimeout(() => setTick((n) => n + 1), Math.min(msUntilNextSunEvent(), 6 * 3600000));
    return () => clearTimeout(id);
  }, [tick]);
  const theme = pref === 'auto' ? (isNight() ? 'dark' : 'light') : pref;

  useEffect(() => {
    try {
      localStorage.removeItem(KEY); // older builds kept it forever
      if (pref === 'auto') sessionStorage.removeItem(KEY);
      else sessionStorage.setItem(KEY, pref);
    } catch {
      /* private mode: the choice just lasts until reload */
    }
  }, [pref]);
  useEffect(() => {
    const root = document.documentElement;
    // Cross-fade colours when the theme flips, not on first paint.
    if (root.dataset.theme && root.dataset.theme !== theme) {
      root.classList.add('theme-fade');
      setTimeout(() => root.classList.remove('theme-fade'), 450);
    }
    root.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  }, [theme]);

  return <ThemeContext.Provider value={{ theme, pref, setPref }}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
