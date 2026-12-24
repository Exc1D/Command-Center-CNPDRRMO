import type { EvacuationCenter, Hazard } from './db';
import profiles from './barangayProfiles.json';
import { isIncident } from './reference';

const same = (a = '', b = '') => a.trim().toLowerCase() === b.trim().toLowerCase();
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** What is going on in a place, in the words an operator would use, for the label under the pointer. */
export function placeFacts(municipality: string, barangay: string, hazards: Hazard[], centers: EvacuationCenter[]) {
  const here = (record: { municipality?: string; barangay?: string; syncStatus?: string }) =>
    record.syncStatus !== 'pending_delete' && same(record.municipality, municipality) && (!barangay || same(record.barangay, barangay));
  const incidents = hazards.filter(hazard => here(hazard) && isIncident(hazard) && !hazard.resolvedAt);
  const critical = incidents.filter(hazard => hazard.severity === 'Critical').length;
  const severe = incidents.filter(hazard => hazard.severity === 'Severe').length;
  const closed = hazards.filter(hazard => here(hazard) && hazard.type === 'road' && hazard.severity === 'Not passable').length;
  const open = centers.filter(center => here(center) && ['open', 'full'].includes(center.status ?? ''));
  const spaces = open.reduce((sum, center) => sum + (center.status === 'full' ? 0 : Math.max(0, center.capacity - (center.personsNow ?? 0))), 0);
  const population = profiles.filter(profile => same(profile.municipality, municipality) && (!barangay || same(profile.barangay, barangay))).reduce((sum, profile) => sum + profile.population, 0);
  return {
    urgent: critical > 0 ? 'critical' as const : severe > 0 || closed > 0 ? 'severe' as const : null,
    lines: [
      incidents.length ? [count(incidents.length, 'incident'), critical && `${critical} critical`, severe && `${severe} severe`].filter(Boolean).join(' · ') : 'No incidents',
      closed ? `${count(closed, 'road')} closed` : '',
      open.length ? `${count(open.length, 'center')} open · ${count(spaces, 'space')} left` : '',
      population ? `Population ${population.toLocaleString()}` : '',
    ].filter(Boolean),
  };
}
