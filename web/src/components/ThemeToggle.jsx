import { useId } from 'react';

/**
 * Day/night button. One drawing morphs between states: the sun's rays fold
 * in and fade while its core swells and a shadow disc slides across it,
 * carving a crescent moon. Everything animates on transform/opacity only.
 */
export default function ThemeToggle({ dark, onToggle, label }) {
  const mask = `moon-${useId().replace(/:/g, '')}`;
  return (
    <button className={`pill-btn glass theme-btn${dark ? ' is-dark' : ''}`} onClick={onToggle} aria-label={label} title={label}>
      <svg className="sunmoon" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <mask id={mask}>
          <rect x="0" y="0" width="24" height="24" fill="#fff" />
          <circle className="sunmoon-shadow" cx="15.4" cy="10.6" r="8.3" fill="#000" />
        </mask>
        <circle className="sunmoon-core" cx="12" cy="12" r="9" fill="currentColor" mask={`url(#${mask})`} />
        <g className="sunmoon-rays" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M12 1.5v2M12 20.5v2M1.5 12h2M20.5 12h2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M4.6 19.4 6 18M18 6l1.4-1.4" />
        </g>
      </svg>
    </button>
  );
}
