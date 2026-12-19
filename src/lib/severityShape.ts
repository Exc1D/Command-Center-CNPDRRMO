import { INK } from './palette';

// Severity reads by shape as well as colour (WCAG 1.4.1, C3). Drawn as SVG, not font glyphs:
// ◆ ▲ were in none of the bundled faces and fell back to whatever symbol font the device had.
export type SeverityLevel = 'Critical' | 'Severe' | 'Moderate' | 'Minor';
export const SEVERITY_SHAPE: Record<SeverityLevel, { label: string; color: string }> = {
  Critical: { label: 'diamond', color: INK.danger },
  Severe: { label: 'triangle', color: INK.warn },
  Moderate: { label: 'square', color: INK.caution },
  Minor: { label: 'open circle', color: INK.minor },
};

const PATHS: Record<SeverityLevel, string> = {
  Critical: '<path d="M8 1.2 14.8 8 8 14.8 1.2 8Z"/>',
  Severe: '<path d="M8 1.6 15 14H1Z"/>',
  Moderate: '<rect x="2.4" y="2.4" width="11.2" height="11.2" rx="1.2"/>',
  Minor: '<circle cx="8" cy="8" r="5.2" fill="none" stroke-width="2.2"/>',
};

// `halo` draws a paper-coloured outline so the badge stays legible on top of a marker or a hazard fill.
export function severityShapeSvg(level: string, size = 16, halo = false) {
  const key = (level in PATHS ? level : 'Minor') as SeverityLevel;
  const color = `var(--status-${key.toLowerCase()}, ${SEVERITY_SHAPE[key].color})`;
  const outline = halo ? ` stroke="var(--card, #fbfaf6)" stroke-width="2.4" paint-order="stroke" stroke-linejoin="round"` : '';
  const body = key === 'Minor' ? PATHS.Minor.replace('fill="none"', `fill="none" stroke="${color}"`) : PATHS[key];
  return `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="${color}"${key === 'Minor' ? '' : outline} aria-hidden="true" focusable="false">${body}</svg>`;
}

// Road status badges follow road-sign convention: a no-entry bar for closed, a caution bar for limited.
export function roadBadgeSvg(status: string, size = 16) {
  if (status === 'Not passable') return `<svg viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="7" fill="var(--status-critical, ${INK.danger})" stroke="var(--card, #fbfaf6)" stroke-width="1.5"/><rect x="3.5" y="6.6" width="9" height="2.8" rx="0.6" fill="#fff"/></svg>`;
  if (status === 'Limited access') return `<svg viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="7" fill="var(--status-moderate, ${INK.caution})" stroke="var(--card, #fbfaf6)" stroke-width="1.5"/><rect x="3.5" y="6.8" width="3.6" height="2.4" rx="0.5" fill="#fff"/><rect x="8.9" y="6.8" width="3.6" height="2.4" rx="0.5" fill="#fff"/></svg>`;
  return '';
}
