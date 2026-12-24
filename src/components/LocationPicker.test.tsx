import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MapContainer, useMap } from 'react-leaflet';
import L from 'leaflet';
import { LocationPicker } from './LocationPicker';
import { NearestCenters } from './NearestCenters';
import { PinLinks, WholeShapesWhileZooming } from './MapMotion';
import { useStore } from '../lib/store';

// Leaflet draws no paths unless the browser says it can; jsdom has SVG elements but not this method.
vi.hoisted(() => { (SVGSVGElement.prototype as any).createSVGRect = () => ({}); });

const square = (name: string, x: number, y: number, size: number) => ({ type: 'Feature', properties: { ADM3_EN: name }, geometry: { type: 'Polygon', coordinates: [[[x, y], [x + size, y], [x + size, y + size], [x, y + size], [x, y]]] } });
let map: L.Map;
const Capture = () => { map = useMap(); return null; };
const at = L.latLng(14.05, 122.95);
const fire = (type: string, detail = 1) => act(() => { map.fire(type, { latlng: at, containerPoint: L.point(300, 300), originalEvent: { target: map.getContainer(), detail } } as any); });
const lit = (name: string) => document.querySelectorAll(`.${name}`).length;

beforeEach(() => {
  useStore.setState(useStore.getInitialState());
  vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, json: async () => ({ type: 'FeatureCollection', features: String(url).includes('/boundaries.geojson') ? [square('Daet', 122.9, 14, 0.1)] : [] }) })));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function show(interactive = true) {
  const view = render(<MapContainer center={[14.05, 122.95]} zoom={12} style={{ width: 600, height: 600 }}><Capture /><LocationPicker interactive={interactive} /><PinLinks /></MapContainer>);
  await waitFor(() => expect(view.container.querySelectorAll('.leaflet-locations-pane path').length).toBeGreaterThan(0));
  vi.useFakeTimers();
  return view;
}

it('lights the place under the pointer and says what is going on there', async () => {
  await show();
  useStore.setState({ hazards: [{ id: 'f', type: 'flood', severity: 'Critical', title: '<b>x</b>', municipality: 'Daet', barangay: 'Bagasbas', notes: '', geometry: { type: 'Point', coordinates: [122.95, 14.05] }, dateAdded: '2026-12-01T00:00:00Z' }] });
  fire('mousemove');
  expect(lit('place-hover')).toBe(1);
  expect(document.querySelector('.map-label')).toHaveTextContent('Daet1 incident · 1 critical');
  fire('mouseout');
  expect(lit('place-hover')).toBe(0);
});

it('answers a click at once, then picks the place and dims the rest', async () => {
  await show();
  fire('click');
  expect(lit('place-press')).toBe(1);
  expect(lit('map-ripple')).toBe(1);
  expect(useStore.getState().selectedMunicipality).toBe('');
  act(() => { vi.advanceTimersByTime(240); });
  expect(useStore.getState().selectedMunicipality).toBe('Daet');
  expect(lit('place-spotlight')).toBe(1);
  act(() => { vi.advanceTimersByTime(400); });
  expect(lit('place-press')).toBe(0);
});

it('treats a fast and a slow double-click as a zoom, not a pick', async () => {
  await show();
  fire('click'); fire('click', 2); fire('dblclick', 2);
  act(() => { vi.advanceTimersByTime(600); });
  expect(useStore.getState().selectedMunicipality).toBe('');
  fire('click');
  act(() => { vi.advanceTimersByTime(300); });
  expect(useStore.getState().selectedMunicipality).toBe('Daet');
  fire('click', 2); fire('dblclick', 2);
  act(() => { vi.advanceTimersByTime(600); });
  expect(useStore.getState().selectedMunicipality).toBe('');
});

it('stays out of the way in Planning', async () => {
  await show(false);
  fire('mousemove'); fire('click');
  act(() => { useStore.getState().setLocationFilter('Daet', ''); vi.advanceTimersByTime(600); });
  expect(lit('place-hover') + lit('place-press') + lit('place-spotlight')).toBe(0);
});

it('draws a line to the shelter pointed at in a card', async () => {
  useStore.setState({ evacuationCenters: [{ id: 'g', name: 'Gym', type: 'school', capacity: 100, municipality: 'Daet', barangay: 'Bagasbas', coordinates: [122.96, 14.05], dateAdded: '2026-01-01T00:00:00Z', status: 'open', personsNow: 40 }] });
  await show();
  const card = render(<NearestCenters from={{ lat: 14.05, lng: 122.95 }} />);
  const row = screen.getByRole('button', { name: /Gym/ });
  fireEvent.mouseEnter(row);
  expect(lit('map-link')).toBe(1);
  expect(document.querySelector('.map-link-label')).toHaveTextContent('1.1 km');
  fireEvent.mouseLeave(row);
  expect(lit('map-link')).toBe(0);
  fireEvent.focus(row);
  act(() => card.unmount());
  expect(lit('map-link')).toBe(0);
});

it('keeps outlines whole while zooming out', async () => {
  const size = vi.spyOn(L.Map.prototype, 'getSize').mockImplementation(() => L.point(600, 600));
  const view = render(<MapContainer center={[14.05, 122.95]} zoom={13} style={{ width: 600, height: 600 }}><Capture /><LocationPicker /><WholeShapesWhileZooming /></MapContainer>);
  await waitFor(() => expect(view.container.querySelectorAll('.leaflet-locations-pane path').length).toBeGreaterThan(0));
  const renderer = (map as any)._paneRenderers.locations;
  const reset = vi.spyOn(renderer, '_reset');
  const glide = (zoom: number) => act(() => { (map as any)._move(map.getCenter(), zoom, { flyTo: true }); });
  glide(12.6);
  expect(reset).not.toHaveBeenCalled(); // still inside the drawn margin
  glide(12);
  expect(reset).toHaveBeenCalledTimes(1);
  expect(renderer._zoom).toBe(12);
  glide(13);
  expect(reset).toHaveBeenCalledTimes(1);
  size.mockRestore();
});

it('brings a hidden shelter into view only when the pointer rests on it', async () => {
  const size = vi.spyOn(L.Map.prototype, 'getSize').mockImplementation(() => L.point(600, 600));
  await show();
  const fly = vi.spyOn(map, 'flyTo').mockImplementation(() => map);
  const link = (lng: number) => act(() => useStore.getState().setMapLink({ from: { lat: 14.05, lng: 122.95 }, to: { lat: 14.05, lng }, centerId: 'g', km: 1 }));
  link(123.5); act(() => { vi.advanceTimersByTime(200); }); act(() => useStore.getState().setMapLink(null)); act(() => { vi.advanceTimersByTime(500); });
  expect(fly).not.toHaveBeenCalled(); // swept past
  link(122.96); act(() => { vi.advanceTimersByTime(500); });
  expect(fly).not.toHaveBeenCalled(); // already visible
  link(123.5); act(() => { vi.advanceTimersByTime(500); });
  expect(fly).toHaveBeenCalledTimes(1);
  expect(fly.mock.calls[0][1]).toBeLessThan(12);
  size.mockRestore();
});
