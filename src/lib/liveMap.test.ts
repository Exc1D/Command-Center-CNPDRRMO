import { afterEach, describe, expect, it } from 'vitest';
import type { EvacuationCenter, Hazard } from './db';
import { coveredInsets, flightSeconds } from './liveMap';
import { placeFacts } from './placeFacts';
import { pickLocation, reviewOrder, showHazard, stepOut } from './mapActions';
import { phoneNumbers, telHref } from './nearby';
import { useStore } from './store';
import { MAP_CONFIG } from './constants';

const hazard = (over: Partial<Hazard> = {}): Hazard => ({ id: 'h', type: 'flood', severity: 'Critical', title: 'Flood', municipality: 'Daet', barangay: 'Bagasbas', notes: '', geometry: { type: 'Point', coordinates: [122.985, 14.135] }, dateAdded: '2026-12-01T00:00:00Z', ...over });
const center = (over: Partial<EvacuationCenter> = {}): EvacuationCenter => ({ id: 'c', name: 'Gym', type: 'other', capacity: 100, municipality: 'Daet', barangay: 'Bagasbas', coordinates: [122.985, 14.14], dateAdded: '2026-01-01T00:00:00Z', status: 'open', personsNow: 40, ...over });
const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
afterEach(() => useStore.setState(useStore.getInitialState()));

describe('flights', () => {
  it('hops quickly and never takes longer than 1.3 s', () => {
    expect(flightSeconds(0.1, 0)).toBeLessThan(0.5);
    expect(flightSeconds(1, 3)).toBeGreaterThan(flightSeconds(0.1, 0));
    expect(flightSeconds(500, 8)).toBe(1.3);
  });
  it('leaves room for a side card, a corner card and a bottom sheet', () => {
    const desk = box(360, 60, 1440, 900);
    expect(coveredInsets(desk, [box(1056, 140, 1416, 880)])).toMatchObject({ right: 384, left: 0, bottom: 0 });
    expect(coveredInsets(desk, [box(372, 670, 692, 836)])).toMatchObject({ left: 332, right: 0 });
    const phone = box(0, 60, 390, 844);
    expect(coveredInsets(phone, [box(16, 590, 374, 755)])).toMatchObject({ bottom: 254, left: 0, right: 0 });
    expect(coveredInsets(phone, [box(8, 80, 382, 820)]).bottom).toBeLessThan(phone.height); // some map always stays
    expect(coveredInsets(phone, [box(0, 0, 0, 0)])).toMatchObject({ bottom: 0, left: 0, right: 0 });
  });
});

describe('place facts', () => {
  const hazards = [hazard(), hazard({ id: 's', severity: 'Severe', barangay: 'Camambugan' }), hazard({ id: 'done', resolvedAt: '2026-12-02T00:00:00Z' }), hazard({ id: 'gone', syncStatus: 'pending_delete' }), hazard({ id: 'r', type: 'road', severity: 'Not passable' }), hazard({ id: 'b', municipality: 'Basud', barangay: 'Angas' })];
  const centers = [center(), center({ id: 'full', status: 'full', personsNow: 90 }), center({ id: 'shut', status: 'closed' })];
  it('counts what is active in a municipality and in one barangay', () => {
    const daet = placeFacts('Daet', '', hazards, centers);
    expect(daet.urgent).toBe('critical');
    expect(daet.lines.slice(0, 3)).toEqual(['2 incidents · 1 critical · 1 severe', '1 road closed', '2 centers open · 60 spaces left']);
    expect(daet.lines[3]).toMatch(/^Population [\d,]+$/);
    expect(placeFacts('Daet', 'Camambugan', hazards, centers).lines[0]).toBe('1 incident · 1 severe');
  });
  it('says so when nothing is reported', () => expect(placeFacts('Vinzons', '', hazards, centers)).toMatchObject({ urgent: null, lines: ['No incidents', expect.any(String)] }));
});

describe('working through reports', () => {
  it('puts the worst first, then the newest, and leaves out what needs nothing', () => {
    const order = reviewOrder(
      [hazard({ id: 'minor', severity: 'Minor' }), hazard({ id: 'old' }), hazard({ id: 'new', dateAdded: '2026-12-03T00:00:00Z' }), hazard({ id: 'done', resolvedAt: '2026-12-02T00:00:00Z' })],
      [hazard({ id: 'closed', type: 'road', severity: 'Not passable' }), hazard({ id: 'clear', type: 'road', severity: 'Passable' })]);
    expect(order.map(item => item.id)).toEqual(['new', 'old', 'closed', 'minor']);
  });
  it('opens the current version of a report, not the older one an alert was holding', () => {
    useStore.getState().setHazards([hazard({ version: 5 })]);
    showHazard(hazard({ version: 2 }));
    expect(useStore.getState().selectedHazard?.version).toBe(5);
  });
  it('steps out one level at a time', () => {
    pickLocation('Daet', 'Bagasbas');
    expect(stepOut()).toBe(true);
    expect(useStore.getState()).toMatchObject({ selectedMunicipality: 'Daet', selectedBarangay: '' });
    expect(stepOut()).toBe(true);
    expect(useStore.getState()).toMatchObject({ selectedMunicipality: '', mapCenter: MAP_CONFIG.PROVINCE_CENTER, mapZoom: MAP_CONFIG.DEFAULT_ZOOM });
    expect(stepOut()).toBe(false);
  });
});

it('dials each number on its own when a barangay lists two', () => {
  expect(phoneNumbers('0948-114-5384/ 0926-392-5733').map(telHref)).toEqual(['tel:09481145384', 'tel:09263925733']);
  expect(phoneNumbers('0946-175-7918')).toEqual(['0946-175-7918']);
});
