import { createContext, useContext, useEffect, useState } from 'react';
import { isNight, msUntilNextSunEvent } from './lib/sun.js';

// Appearance: 'auto' follows the sun in Kedah (dark after sunset) unless the
// phone itself is in dark mode; 'light' and 'dark' pin it.
const ThemeContext = createContext(null);
const THEME_COLOR = { light: '#f4f2ee', dark: '#07090d' };

function systemDark() {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

export function ThemeProvider({ children }) {
  const [pref, setPref] = useState(() => localStorage.getItem('appearance') || 'auto');
  const [tick, setTick] = useState(0);

  // Re-evaluate at the next sunrise or sunset and when the OS setting changes.
  useEffect(() => {
    const id = setTimeout(() => setTick((n) => n + 1), Math.min(msUntilNextSunEvent(), 6 * 3600000));
    return () => clearTimeout(id);
  }, [tick]);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const on = () => setTick((n) => n + 1);
    mq?.addEventListener?.('change', on);
    return () => mq?.removeEventListener?.('change', on);
  }, []);

  const theme = pref === 'auto' ? (systemDark() || isNight() ? 'dark' : 'light') : pref;

  useEffect(() => {
    localStorage.setItem('appearance', pref);
  }, [pref]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  }, [theme]);

  return <ThemeContext.Provider value={{ theme, pref, setPref }}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
