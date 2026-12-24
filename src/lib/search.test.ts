import { describe, expect, it } from 'vitest';
import { closestPlaces, layerItems, needsAttention, parseCoordinates, placeItems, reportItem, searchItems } from './search';
import type { Hazard } from './db';

const hazard = (over: Partial<Hazard>): Hazard => ({ id: 'x', type: 'flood', severity: 'Moderate', title: 'Flood', municipality: 'Daet', barangay: 'Bagasbas', notes: '', geometry: { type: 'Point', coordinates: [123, 14] }, dateAdded: '2026-12-01T00:00:00Z', ...over });
const titles = (text: string, items = placeItems) => searchItems(items, text).map(item => `${item.title}|${item.place?.municipality}`);

describe('search', () => {
  it('finds a barangay by part of its name, and by barangay plus town when the name repeats', () => {
    expect(titles('bagas')[0]).toBe('Bagasbas|Daet');
    expect(titles('san roque mercedes')).toEqual(['San Roque|Mercedes']);
    expect(titles('san isidro').length).toBeGreaterThan(1);
  });
  it('ignores case, accents and the usual short forms', () => {
    const items = [{ key: 'a', kind: 'place' as const, title: 'Santo Niño', detail: 'Barangay · Daet' }];
    for (const text of ['STO. NINO', 'sto niño', 'brgy santo nino']) expect(searchItems(items, text)).toHaveLength(1);
  });
  it('puts an exact name before longer names that contain it', () => {
    expect(titles('daet')[0]).toBe('Daet|Daet');
    expect(titles('barangay i daet')[0]).toBe('Barangay I|Daet');
  });
  it('suggests the closest place for a misspelled name', () => {
    expect(searchItems(placeItems, 'bagasbass')).toEqual([]);
    expect(closestPlaces(placeItems, 'bagazbas')[0].title).toBe('Bagasbas');
    expect(closestPlaces(placeItems, 'zzzzzzzz')).toEqual([]);
  });
  it('finds reports by title, hazard type, place and field notes, and hazard layers by name', () => {
    const items = [reportItem(hazard({ title: 'Chest-deep', notes: 'Rubber boat requested' }))];
    for (const text of ['chest', 'flood', 'bagasbas', 'rubber boat']) expect(searchItems(items, text)).toHaveLength(1);
    expect(searchItems(layerItems, 'tsunami')[0].layerId).toBe('tsunami');
  });
  it('caps each kind so reports never bury places', () => {
    const many = Array.from({ length: 30 }, (_, i) => reportItem(hazard({ id: String(i), title: `Bagasbas ${i}` })));
    const found = searchItems([...many, ...placeItems], 'bagasbas');
    expect(found.filter(item => item.kind === 'report')).toHaveLength(6);
    expect(found.some(item => item.kind === 'place')).toBe(true);
  });
  it('lists what needs attention: critical, closed roads, then severe, without resolved ones', () => {
    const list = needsAttention([
      hazard({ id: 'minor', severity: 'Minor' }), hazard({ id: 'severe', severity: 'Severe' }), hazard({ id: 'road', type: 'road', severity: 'Not passable' }),
      hazard({ id: 'done', severity: 'Critical', resolvedAt: '2026-12-02T00:00:00Z' }), hazard({ id: 'critical', severity: 'Critical' }),
    ]);
    expect(list.map(item => item.id)).toEqual(['critical', 'road', 'severe']);
  });
});

describe('parseCoordinates', () => {
  it.each([
    ['14.135, 122.985'], ['14.135 122.985'], ['122.985, 14.135'],
    ["14°08.10'N 122°59.10'E"], ['14 08.10 122 59.10'], ['14°08\'06"N 122°59\'06"E'], ['14.135N 122.985E'],
  ])('reads %s', text => {
    const point = parseCoordinates(text)!;
    expect(point.lat).toBeCloseTo(14.135, 4);
    expect(point.lng).toBeCloseTo(122.985, 4);
  });
  it.each(['', '12 5', 'Bagasbas', 'Barangay 5', '14.135', '14 75.0 122 10.0', '95.5, 200.5'])('does not mistake %j for a position', text => {
    expect(parseCoordinates(text)).toBeNull();
  });
  it('honours south and west', () => expect(parseCoordinates('14.5S 122.5W')).toEqual({ lat: -14.5, lng: -122.5 }));
});
