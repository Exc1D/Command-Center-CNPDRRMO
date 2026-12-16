import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from '../lib/store';
import type { Hazard } from '../lib/db';
import { searchEverything } from './Search';

describe('map search (G11)', () => {
  beforeEach(() => {
    useStore.setState({
      hazards: [{ id: 'h1', type: 'flood', severity: 'Severe', title: 'Bagasbas flooding', municipality: 'Daet', barangay: 'Bagasbas', notes: '', geometry: { type: 'Point', coordinates: [122.98, 14.13] }, dateAdded: '2026-12-16T01:00:00Z' } as Hazard],
      evacuationCenters: [],
    });
  });

  it('finds barangays and reports, ignoring case and accents, places first', () => {
    const results = searchEverything('BAGASBAS');
    expect(results[0]).toMatchObject({ label: 'Bagasbas', detail: 'Barangay, Daet' });
    expect(results.some(r => r.label === 'Bagasbas flooding')).toBe(true);
    expect(searchEverything('b')).toEqual([]);
  });

  it('selecting a barangay filters the map to it', () => {
    searchEverything('bagasbas')[0].go();
    expect(useStore.getState()).toMatchObject({ selectedMunicipality: 'Daet', selectedBarangay: 'Bagasbas' });
  });
});
