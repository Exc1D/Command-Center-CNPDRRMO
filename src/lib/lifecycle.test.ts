import { describe, expect, it } from 'vitest';
import { filterIncidents } from './reference';
import { findPossibleDuplicate, monitorSummary } from './utils';
import type { Hazard } from './db';

const base = { municipality: 'Daet', barangay: 'Bagasbas', notes: '', dateAdded: '2026-12-16T00:00:00Z', geometry: { type: 'Point', coordinates: [122.98, 14.134] } };
const flood = (id: string, status: Hazard['status'], severity = 'Critical', coordinates = [122.98, 14.134]): Hazard =>
  ({ ...base, id, type: 'flood', severity, status, geometry: { type: 'Point', coordinates } });

describe('incident lifecycle (C11)', () => {
  const records = [flood('a', 'reported'), flood('b', 'active', 'Severe'), flood('c', 'resolved')];

  it('keeps resolved incidents off the map unless asked for', () => {
    expect(filterIncidents(records, ['flood']).map(h => h.id)).toEqual(['a', 'b']);
    expect(filterIncidents(records, ['flood'], '', '', true).map(h => h.id)).toEqual(['a', 'b', 'c']);
  });

  it('counts only open incidents in the summary strip and names unconfirmed ones', () => {
    expect(monitorSummary(records, [])).toMatchObject({ incidents: 2, critical: 1, severe: 1, unverified: 1 });
  });

  it('treats records without a status as active, as the migration does', () => {
    expect(filterIncidents([flood('d', undefined)], ['flood'])).toHaveLength(1);
  });
});

describe('possible duplicate reports (G17)', () => {
  it('finds an open report of the same type within 500 m', () => {
    const match = findPossibleDuplicate({ type: 'flood', geometry: { type: 'Point', coordinates: [122.982, 14.135] } }, [flood('near', 'active'), flood('far', 'active', 'Minor', [123.1, 14.2])]);
    expect(match?.record.id).toBe('near');
    expect(match!.km).toBeLessThan(0.5);
  });

  it('ignores resolved reports, other types and roads', () => {
    const point = { type: 'Point', coordinates: [122.98, 14.134] };
    expect(findPossibleDuplicate({ type: 'flood', geometry: point }, [flood('old', 'resolved')])).toBeNull();
    expect(findPossibleDuplicate({ type: 'tsunami', geometry: point }, [flood('x', 'active')])).toBeNull();
    expect(findPossibleDuplicate({ type: 'road', geometry: point }, [flood('x', 'active')])).toBeNull();
  });
});
