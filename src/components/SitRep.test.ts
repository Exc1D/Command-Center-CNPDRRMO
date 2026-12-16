import { describe, expect, it } from 'vitest';
import type { DisplacedCount, EvacuationCenter, Hazard } from '../lib/db';
import { monitorSummary } from '../lib/utils';
import { buildSitrepSnapshot } from './SitRep';

const pin = (extra: Partial<Hazard>) => ({ id: crypto.randomUUID(), type: 'flood', severity: 'Moderate', municipality: 'Daet', barangay: 'Bagasbas', notes: '', geometry: { type: 'Point', coordinates: [122.9, 14.1] }, dateAdded: '2026-12-16T01:00:00Z', ...extra }) as Hazard;
const center = (extra: Partial<EvacuationCenter>) => ({ id: crypto.randomUUID(), name: 'School', type: 'school', capacity: 100, municipality: 'Daet', barangay: 'Bagasbas', coordinates: [122.9, 14.1], dateAdded: '2026-12-16T01:00:00Z', ...extra }) as EvacuationCenter;

describe('situation report snapshot (C13)', () => {
  it('adds people inside and outside centers per municipality and lists lifelines and roads', () => {
    const hazards = [
      pin({ severity: 'Critical', title: 'Flash flood' }), pin({ status: 'resolved' }),
      pin({ type: 'lifeline', symbolKey: 'power', severity: 'Interrupted', title: 'Feeder 3' }),
      pin({ type: 'road', severity: 'Passable' }), pin({ type: 'road', severity: 'Not passable', title: 'Bagasbas Bridge' }),
    ];
    const centers = [center({ status: 'open', familiesNow: 10, personsNow: 40, familiesCumulative: 12, personsCumulative: 50 }), center({ status: 'standby' })];
    const displaced = [{ id: 'x', municipality: 'Daet', barangay: 'Bagasbas', familiesNow: 3, personsNow: 11, familiesCumulative: 3, personsCumulative: 11 } as DisplacedCount];
    const snapshot = buildSitrepSnapshot(hazards, centers, displaced, '2026-12-16T06:00:00Z');
    expect(snapshot.incidents.map(i => i.title)).toEqual(['Flash flood']);
    expect(snapshot.population).toEqual([{ municipality: 'Daet', centersOpen: 1, insideFamiliesNow: 10, insidePersonsNow: 40, insideFamiliesCum: 12, insidePersonsCum: 50, outsideFamiliesNow: 3, outsidePersonsNow: 11, outsideFamiliesCum: 3, outsidePersonsCum: 11 }]);
    expect(snapshot.lifelines).toMatchObject([{ service: 'Power', status: 'Interrupted', area: 'Feeder 3' }]);
    expect(snapshot.roads.map(r => r.name)).toEqual(['Bagasbas Bridge']);
    expect(monitorSummary(hazards, centers)).toMatchObject({ incidents: 1, lifelinesDown: 1 });
  });
});
