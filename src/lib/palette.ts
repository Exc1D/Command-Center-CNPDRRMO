// One small set of status inks for everything drawn inside the chart frame (docs/ux-criteria.md, C2).
// Red means danger to life and nothing else; every other state is quieter. CSS mirrors these as
// --status-* custom properties so the night palette can swap them (see index.css).
export const INK = {
  danger: '#a8121a',   // critical incident, road not passable
  warn: '#b5540a',     // severe incident, centre full or at capacity (4.75:1 on card)
  caution: '#8f6200',  // moderate incident, limited road, centre nearly full (5.1:1 on card)
  minor: '#5b636c',    // minor incident, standby (ink-3)
  ok: '#2f7d4f',       // open centre, passable road
  muted: '#8b9198',    // closed centre, retired records
  neutral: '#4b5563',  // normal states in tables: grey, with words and icons carrying meaning
  action: '#0f5a8a',   // sea blue: selection and buttons, never a status
  overprint: '#9b1c66',// planning magenta: proposed, not real
  ink: '#16202a',
} as const;

// Night palette for the same roles, picked for at least 4.5:1 on the night card (#18212a).
export const NIGHT_INK: Record<keyof typeof INK, string> = {
  danger: '#f0656a', warn: '#f0a050', caution: '#d8b55a', minor: '#9aa3ab', ok: '#6cc28f',
  muted: '#7d858d', neutral: '#9aa3ab', action: '#6fb3e0', overprint: '#e07ab4', ink: '#e6e1d6',
};

// The same roles as CSS custom properties, for anything styled through CSS (inline styles, divIcon HTML):
// they follow the day/night palette with no re-render.
export const CSS_INK = {
  danger: 'var(--status-critical)', warn: 'var(--status-severe)', caution: 'var(--status-moderate)',
  minor: 'var(--status-minor)', ok: 'var(--status-ok)', muted: 'var(--status-muted)', neutral: 'var(--ink-3)',
} as const;

// Map outlines are SVG paths, which take concrete colours, so they switch with the theme in code.
export const MAP_INK = {
  day: { outline: '#16202a', outlineSoft: '#5b636c', picked: '#0f5a8a', mask: '#123f5c', maskOpacity: 0.26, dot: '#16202a', dotRing: '#fbfaf6' },
  night: { outline: '#c9c3b6', outlineSoft: '#6c747c', picked: '#6fb3e0', mask: '#0a2a44', maskOpacity: 0.7, dot: '#e6e1d6', dotRing: '#18212a' },
} as const;

// Inline map styles and SVG need a concrete colour, so they read the live theme rather than a constant.
export function statusInk(role: keyof typeof INK) {
  if (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'night') return NIGHT_INK[role];
  return INK[role];
}
