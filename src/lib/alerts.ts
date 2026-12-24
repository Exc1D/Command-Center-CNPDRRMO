import type { Hazard } from './db';
import { isIncident, SEVERITY_STYLE } from './reference';

export type ReportAlert = { hazard: Hazard; reason: 'new' | 'raised' };

const rank = (hazard: Hazard) => hazard.resolvedAt ? 0 : isIncident(hazard) ? SEVERITY_STYLE[hazard.severity]?.rank ?? 0 : hazard.type === 'road' && hazard.severity === 'Not passable' ? 3 : 0;
const ALERT_RANK = SEVERITY_STYLE.Severe.rank;

// Reports saved on this screen: the person who typed them does not need to be told about them.
const own = new Set<string>();
export const noteOwnReport = (id: string) => { own.add(id); };

/** Severe, critical and road-closed reports that arrived or got worse since the last refresh, worst first. */
export function reportAlerts(before: Hazard[], after: Hazard[]): ReportAlert[] {
  const known = new Map(before.map(hazard => [hazard.id, hazard]));
  return after.flatMap((hazard): ReportAlert[] => {
    if (rank(hazard) < ALERT_RANK || hazard.syncStatus?.startsWith('pending')) return [];
    const earlier = known.get(hazard.id);
    if (!earlier) return own.has(hazard.id) ? [] : [{ hazard, reason: 'new' }];
    return rank(hazard) > rank(earlier) ? [{ hazard, reason: 'raised' }] : [];
  }).sort((a, b) => rank(b.hazard) - rank(a.hazard));
}
