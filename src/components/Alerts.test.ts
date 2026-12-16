import { describe, expect, it } from 'vitest';
import type { Hazard } from '../lib/db';
import { alarmQueue, groupByMunicipality, isBurst } from './Alerts';

const now = Date.parse('2026-12-16T08:00:00Z');
const make = (id: number, severity: string, extra: Partial<Hazard> = {}) => ({
  id: String(id), type: 'flood', severity, title: `Report ${id}`, municipality: id % 2 ? 'Daet' : 'Labo', barangay: '', notes: '',
  geometry: { type: 'Point', coordinates: [122.9, 14.1] }, dateAdded: new Date(now - id * 60_000).toISOString(), ...extra,
}) as unknown as Hazard;

describe('alarm queue (C12)', () => {
  it('holds only unacknowledged severe and critical incidents, worst then newest first', () => {
    const queue = alarmQueue([make(1, 'Severe'), make(2, 'Critical'), make(3, 'Moderate'), make(4, 'Critical', { acknowledgedAt: 'x' }), make(5, 'Critical', { type: 'road' })]);
    expect(queue.map(h => h.id)).toEqual(['2', '1']);
  });

  it('calls more than 10 new alarms in 10 minutes a burst and groups them by municipality', () => {
    const eleven = Array.from({ length: 11 }, (_, i) => make(i, 'Critical'));
    expect(isBurst(eleven, now)).toBe(true);
    expect(isBurst(eleven.slice(0, 10), now)).toBe(false);
    expect(groupByMunicipality(eleven).map(([town, list]) => [town, list.length])).toEqual([['Labo', 6], ['Daet', 5]]);
  });
});
