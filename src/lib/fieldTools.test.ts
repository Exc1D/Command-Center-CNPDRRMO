import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EvacuationCenter, Hazard } from './db';
import { barangayContact, distanceText, likelyDuplicate, nearestCenters } from './nearby';
import { noteOwnReport, reportAlerts } from './alerts';
import { centersCsv, hazardsCsv, toCsv } from './csv';
import { centerText, hazardText } from './share';
import { rememberMapView, restoreMapView } from './mapView';
import { useStore } from './store';

const now = Date.now();
const hazard = (over: Partial<Hazard> = {}): Hazard => ({ id: 'h', type: 'flood', severity: 'Critical', title: 'Flood', municipality: 'Daet', barangay: 'Bagasbas', notes: '', geometry: { type: 'Point', coordinates: [122.985, 14.135] }, dateAdded: new Date(now - 60_000).toISOString(), ...over });
const center = (over: Partial<EvacuationCenter> = {}): EvacuationCenter => ({ id: 'c', name: 'Gym', type: 'other', capacity: 100, municipality: 'Daet', barangay: 'Bagasbas', coordinates: [122.985, 14.14], dateAdded: '2026-01-01T00:00:00Z', status: 'open', personsNow: 40, ...over });
afterEach(() => { localStorage.clear(); useStore.setState(useStore.getInitialState()); });

describe('nearest centers', () => {
  it('lists the closest centers that still have room', () => {
    const found = nearestCenters({ lat: 14.135, lng: 122.985 }, [
      center({ id: 'far', coordinates: [122.8, 14.1] }), center({ id: 'near' }), center({ id: 'full', status: 'full' }), center({ id: 'closed', status: 'closed' }),
      center({ id: 'packed', personsNow: 100 }), center({ id: 'standby', status: 'standby', personsNow: 0, coordinates: [122.985, 14.15] }), center({ id: 'gone', syncStatus: 'pending_delete' }),
    ]);
    expect(found.map(entry => entry.center.id)).toEqual(['near', 'standby', 'far']);
    expect(found[0]).toMatchObject({ spaces: 60, open: true });
    expect(found[1].open).toBe(false);
  });
  it('writes short distances in metres', () => { expect(distanceText(0.2)).toBe('200 m'); expect(distanceText(3.44)).toBe('3.4 km'); });
  it('knows the barangay captain on file', () => {
    expect(barangayContact('Basud', 'Angas')?.captain).toBeTruthy();
    expect(barangayContact('Basud', 'Nowhere')).toBeNull();
  });
});

describe('likely duplicates', () => {
  const at = { type: 'Point', coordinates: [122.986, 14.135] };
  it('spots the same hazard nearby within a day', () => expect(likelyDuplicate(at, 'flood', [hazard()], now)?.hazard.id).toBe('h'));
  it.each([['another hazard', { type: 'erosion' }], ['a resolved one', { resolvedAt: '2026-01-01T00:00:00Z' }], ['an old one', { dateAdded: new Date(now - 3 * 86_400_000).toISOString() }], ['a distant one', { geometry: { type: 'Point', coordinates: [122.9, 14.1] } }]])('ignores %s', (_label, over) => {
    expect(likelyDuplicate(at, 'flood', [hazard(over as Partial<Hazard>)], now)).toBeNull();
  });
});

describe('report alerts', () => {
  it('announces urgent arrivals and escalations, worst first, and stays quiet about the rest', () => {
    const before = [hazard({ id: 'grew', severity: 'Moderate' }), hazard({ id: 'same' }), hazard({ id: 'eased' })];
    const after = [
      hazard({ id: 'road', type: 'road', severity: 'Not passable' }), hazard({ id: 'grew', severity: 'Critical' }), hazard({ id: 'same' }), hazard({ id: 'eased', severity: 'Minor' }),
      hazard({ id: 'routine', severity: 'Moderate' }), hazard({ id: 'over', resolvedAt: '2026-01-01T00:00:00Z' }), hazard({ id: 'mine-queued', syncStatus: 'pending_add' }),
    ];
    expect(reportAlerts(before, after).map(alert => [alert.hazard.id, alert.reason])).toEqual([['grew', 'raised'], ['road', 'new']]);
  });
  it('does not announce a report typed on this screen', () => {
    noteOwnReport('typed-here');
    expect(reportAlerts([], [hazard({ id: 'typed-here' })])).toEqual([]);
  });
});

describe('exports', () => {
  it('quotes cells and defuses text that Excel would run as a formula', () => {
    expect(toCsv([['a,b', 'say "hi"', '=HYPERLINK("x")', -5, null]])).toBe('"a,b","say ""hi""","\'=HYPERLINK(""x"")",-5,');
  });
  it('keeps unknown affected counts blank rather than zero', () => {
    const [, unknown, zero] = hazardsCsv([hazard(), hazard({ affectedPopulation: 0 })]).split('\r\n').map(row => row.split(','));
    expect(unknown[6]).toBe(''); expect(zero[6]).toBe('0'); expect(zero[7]).toBe('Reported');
  });
  it('writes remaining spaces for centers', () => expect(centersCsv([center()])).toContain('Gym,other,Open,Daet,Bagasbas,100,40,0,60'));
});

describe('shared text', () => {
  it('says what, where, how many and when, with a link back', () => {
    const text = hazardText(hazard({ affectedPopulation: 640, notes: 'Boat requested' }));
    expect(text).toContain('CRITICAL - Flood\nFlood\nBagasbas, Daet, Camarines Norte\nPeople affected: 640');
    expect(text).toContain("Position: 14°08.10'N 122°59.10'E (14.13500, 122.98500)");
    expect(text).toContain('Notes: Boat requested');
    expect(text).toMatch(/\/\?report=h$/);
  });
  it('marks resolved reports and unknown counts', () => {
    const text = hazardText(hazard({ resolvedAt: '2026-12-01T00:00:00Z' }));
    expect(text).toMatch(/^RESOLVED - Flood/); expect(text).toContain('People affected: not reported');
  });
  it('gives spaces left for a center', () => expect(centerText(center())).toContain('Capacity: 100 (60 spaces left)'));
});

describe('remembered view', () => {
  it('brings back the basemap and layers but never a filter or a hidden layer of reports', () => {
    const stop = rememberMapView();
    useStore.getState().setBaseMap('satellite');
    useStore.setState({ referenceLayers: ['flood'], elementLayers: ['rivers', 'population'] });
    useStore.getState().toggleIncidents();
    useStore.getState().setLocationFilter('Daet', '');
    stop();
    useStore.setState(useStore.getInitialState());
    restoreMapView();
    expect(useStore.getState()).toMatchObject({ baseMap: 'satellite', referenceLayers: ['flood'], elementLayers: ['rivers'], incidentsVisible: true, selectedMunicipality: '' });
  });
  it('ignores damaged or outdated storage', () => {
    localStorage.setItem('mapView', '{"baseMap":"mars","referenceLayers":["gone"],"elementLayers":7}');
    restoreMapView();
    expect(useStore.getState()).toMatchObject({ baseMap: '', referenceLayers: [], elementLayers: [] });
    localStorage.setItem('mapView', '{broken');
    expect(restoreMapView).not.toThrow();
  });
});

describe('resolved incidents in the store', () => {
  it('leave the map until asked for, and an unchanged refresh keeps the same arrays', () => {
    const done = hazard({ id: 'done', resolvedAt: '2026-12-01T00:00:00Z' });
    useStore.getState().setHazards([hazard(), done]);
    const { hazards, filteredHazards } = useStore.getState();
    expect(filteredHazards.map(item => item.id)).toEqual(['h']);
    useStore.getState().setHazards([hazard(), { ...done }]);
    expect(useStore.getState().hazards).toBe(hazards);
    expect(useStore.getState().filteredHazards).toBe(filteredHazards);
    useStore.getState().toggleShowResolved();
    expect(useStore.getState().filteredHazards).toHaveLength(2);
    useStore.getState().setLocationFilter('Daet', '');
    expect(useStore.getState().filteredHazards).toHaveLength(2);
  });
});
