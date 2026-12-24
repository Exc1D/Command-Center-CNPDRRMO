import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FindDialog } from './FindDialog';
import { useStore } from '../lib/store';
import { usePlanningStore } from '../lib/planningStore';
import type { Hazard } from '../lib/db';

const flood: Hazard = { id: 'f', type: 'flood', severity: 'Critical', title: 'Chest-deep flood', municipality: 'Daet', barangay: 'Bagasbas', notes: '', geometry: { type: 'Point', coordinates: [122.985, 14.135] }, dateAdded: '2026-12-01T00:00:00Z' };

beforeEach(() => {
  useStore.setState({ ...useStore.getInitialState(), isSearchOpen: true });
  usePlanningStore.setState({ isPlanningMode: false });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ features: [{ geometry: { type: 'Point', coordinates: [122.95, 14.11] }, properties: { Name: 'Provincial Hospital', SubCategor: 'Hospital', Category: 'Health', Municipali: 'Daet' } }] }) }));
});
afterEach(() => vi.unstubAllGlobals());

describe('FindDialog', () => {
  it('opens on what needs attention, before anything is typed', () => {
    useStore.getState().setHazards([flood, { ...flood, id: 'minor', severity: 'Minor', title: 'Puddle' }]);
    render(<FindDialog />);
    expect(screen.getAllByRole('option').map(option => option.textContent)).toEqual([expect.stringContaining('Chest-deep flood')]);
  });

  it('goes to a barangay with the keyboard alone, even when a report there also matches', async () => {
    useStore.getState().setHazards([flood]);
    render(<FindDialog />);
    await userEvent.type(screen.getByRole('combobox'), 'bagasbas{Enter}');
    expect(useStore.getState()).toMatchObject({ selectedMunicipality: 'Daet', selectedBarangay: 'Bagasbas', isSearchOpen: false });
  });

  it('moves the active option with the arrow keys and announces it', async () => {
    render(<FindDialog />);
    const box = screen.getByRole('combobox');
    await userEvent.type(box, 'san isidro{ArrowDown}');
    const second = screen.getAllByRole('option')[1];
    expect(second).toHaveAttribute('aria-selected', 'true');
    expect(box).toHaveAttribute('aria-activedescendant', second.id);
  });

  it('opens a report even when filters are hiding it, so its card always has a pin', async () => {
    useStore.getState().setHazards([flood]);
    useStore.getState().setLocationFilter('Labo', '');
    useStore.getState().setFilters(['tsunami']);
    useStore.getState().toggleIncidents();
    render(<FindDialog />);
    await userEvent.type(screen.getByRole('combobox'), 'chest{Enter}');
    const state = useStore.getState();
    expect(state.selectedHazard?.id).toBe('f');
    expect(state.incidentsVisible).toBe(true);
    expect(state.filteredHazards.map(item => item.id)).toEqual(['f']);
  });

  it('drops a point for pasted coordinates and for a facility', async () => {
    const view = render(<FindDialog />);
    await userEvent.type(screen.getByRole('combobox'), '14.135, 122.985{Enter}');
    expect(useStore.getState().mapPoint).toMatchObject({ lat: 14.135, lng: 122.985 });
    view.unmount();
    useStore.setState({ isSearchOpen: true });
    render(<FindDialog />);
    await userEvent.type(screen.getByRole('combobox'), 'provincial hosp');
    await userEvent.click(await screen.findByRole('option', { name: /Provincial Hospital/ }));
    expect(useStore.getState().mapPoint).toMatchObject({ label: 'Provincial Hospital', lat: 14.11 });
  });

  it('suggests the nearest spelling, and says so when nothing is close', async () => {
    render(<FindDialog />);
    await userEvent.type(screen.getByRole('combobox'), 'bagazbas');
    expect(screen.getByRole('status')).toHaveTextContent('Nothing matches “bagazbas”.');
    expect(within(screen.getByRole('group', { name: 'Did you mean' })).getByRole('option', { name: /Bagasbas/ })).toBeInTheDocument();
  });

  it('only moves the map in Planning, where filters belong to the plan', async () => {
    usePlanningStore.setState({ isPlanningMode: true });
    render(<FindDialog />);
    await userEvent.type(screen.getByRole('combobox'), 'tsunami');
    expect(screen.queryByRole('group', { name: 'Hazard zones' })).not.toBeInTheDocument();
    await userEvent.clear(screen.getByRole('combobox'));
    await userEvent.type(screen.getByRole('combobox'), 'bagasbas{Enter}');
    expect(useStore.getState()).toMatchObject({ selectedMunicipality: '', mapZoom: 14 });
  });

  it('closes on Escape', async () => {
    render(<FindDialog />);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
