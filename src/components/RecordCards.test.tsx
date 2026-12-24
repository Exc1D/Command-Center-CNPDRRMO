import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PopUpCard } from './Modals';
import { EvacuationCenterModal } from './EvacuationCenterModal';
import { EvacuationCenterCard } from './EvacuationCenterCard';
import { IncidentForm } from './IncidentForm';
import { useStore } from '../lib/store';
import type { EvacuationCenter, Hazard } from '../lib/db';

const api = vi.hoisted(() => ({ hazards: [] as any[], centers: [] as any[], updateHazard: vi.fn(), addHazard: vi.fn(), updateCenter: vi.fn() }));
vi.mock('../lib/api', () => ({
  HazardAPI: { updateHazard: api.updateHazard, addHazard: api.addHazard, getAllHazards: async () => api.hazards },
  EvacuationCenterAPI: { updateCenter: api.updateCenter, getAllCenters: async () => api.centers },
}));

const flood: Hazard = { id: 'f', type: 'flood', severity: 'Critical', title: 'Chest-deep flood', municipality: 'Basud', barangay: 'Angas', notes: '', geometry: { type: 'Point', coordinates: [122.985, 14.135] }, dateAdded: new Date(Date.now() - 60_000).toISOString(), version: 3, syncStatus: 'synced' };
const gym: EvacuationCenter = { id: 'g', name: 'Gym', type: 'school', capacity: 100, municipality: 'Daet', barangay: 'Bagasbas', coordinates: [122.98, 14.14], dateAdded: '2026-01-01T00:00:00Z', status: 'open', personsNow: 40, version: 2, syncStatus: 'synced' };
const open = (hazard: Hazard, authorized = true) => { useStore.getState().setHazards([hazard]); useStore.setState({ isMapAuthorized: authorized, selectedHazard: hazard }); };

beforeEach(() => {
  vi.clearAllMocks();
  useStore.setState(useStore.getInitialState());
  api.hazards = [flood]; api.centers = [gym];
  api.updateHazard.mockImplementation(async (record: Hazard) => { api.hazards = [{ ...record, version: record.version! + 1, syncStatus: 'synced' }]; });
  api.updateCenter.mockImplementation(async (record: EvacuationCenter) => { api.centers = [{ ...record, version: record.version! + 1, syncStatus: 'synced' }]; });
});
afterEach(() => vi.unstubAllGlobals());

describe('incident card', () => {
  it('steps through the open reports, worst first', async () => {
    const minor = { ...flood, id: 'm', severity: 'Minor', title: 'Puddle' };
    useStore.getState().setHazards([minor, flood]); useStore.setState({ selectedHazard: flood });
    render(<PopUpCard />);
    expect(screen.getByText(/Report 1 of 2/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next report' }));
    expect(useStore.getState().selectedHazard?.id).toBe('m');
    await userEvent.click(screen.getByRole('button', { name: 'Next report' }));
    expect(useStore.getState().selectedHazard?.id).toBe('f');
  });

  it('resolves an incident in one tap: off the map, card still open, and reversible', async () => {
    open(flood);
    render(<PopUpCard />);
    await userEvent.click(screen.getByRole('button', { name: 'Mark resolved' }));
    await screen.findByText('Resolved · was critical');
    expect(api.updateHazard).toHaveBeenCalledWith(expect.objectContaining({ id: 'f', version: 3, resolvedAt: expect.any(String) }));
    expect(api.updateHazard.mock.calls[0][0]).not.toHaveProperty('syncStatus');
    expect(useStore.getState().filteredHazards).toEqual([]);
    expect(useStore.getState().toast?.text).toBe('Incident resolved');
    await userEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    await screen.findByRole('button', { name: 'Mark resolved' });
    expect(useStore.getState().filteredHazards).toHaveLength(1);
  });

  it('does not call a queued change saved', async () => {
    api.updateHazard.mockImplementation(async (record: Hazard) => { api.hazards = [{ ...record, syncStatus: 'pending_update' }]; });
    open(flood);
    render(<PopUpCard />);
    await userEvent.click(screen.getByRole('button', { name: 'Mark resolved' }));
    await waitFor(() => expect(useStore.getState().toast?.text).toMatch(/on this device\. It will be sent/));
  });

  it('answers "who do I call" and "where can they go", without the PIN', () => {
    useStore.getState().setEvacuationCenters([gym, { ...gym, id: 'full', name: 'Full school', status: 'full' }]);
    open(flood, false);
    render(<PopUpCard />);
    expect(screen.getByRole('link')).toHaveAttribute('href', expect.stringMatching(/^tel:\d+$/));
    expect(screen.getByRole('region', { name: 'Nearest centers with space' })).toHaveTextContent(/Gym.*60 spaces/);
    expect(screen.queryByText('Full school')).not.toBeInTheDocument();
    for (const name of ['Mark resolved', 'Edit', 'Move', 'Delete report']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Share' })).toBeInTheDocument();
  });

  it('offers "Mark passable" for a closed road, and no resolve or move for the line', async () => {
    open({ ...flood, type: 'road', severity: 'Not passable', geometry: { type: 'LineString', coordinates: [[122.9, 14.1], [122.95, 14.12]] } });
    render(<PopUpCard />);
    expect(screen.queryByRole('button', { name: 'Mark resolved' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Move' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mark passable' }));
    expect(api.updateHazard).toHaveBeenCalledWith(expect.objectContaining({ severity: 'Passable' }));
  });

  it('loads the change history only when it is opened', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [{ version: 2, changedAt: '2026-12-01T00:00:00Z', changes: [{ field: 'severity', from: 'Moderate', to: 'Critical' }, { field: 'notes' }] }] });
    vi.stubGlobal('fetch', fetchMock);
    open(flood);
    render(<PopUpCard />);
    expect(fetchMock).not.toHaveBeenCalled();
    const details = screen.getByText('Changes to this report').closest('details')!;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    expect(await screen.findByText('Severity: Moderate → Critical')).toBeInTheDocument();
    expect(screen.getByText('Field notes edited')).toBeInTheDocument();
  });
});

describe('evacuation center', () => {
  it('edits the details without touching the live occupancy', async () => {
    useStore.getState().setEvacuationCenters([gym]);
    useStore.setState({ isMapAuthorized: true, selectedEvacuationCenter: gym });
    render(<><EvacuationCenterCard /><EvacuationCenterModal /></>);
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByRole('heading', { name: 'Edit center details' })).toBeInTheDocument();
    // Another station updates the count while the dialog is open.
    useStore.getState().setEvacuationCenters([{ ...gym, personsNow: 75, version: 3 }]);
    const capacity = screen.getByLabelText(/^Capacity/);
    await userEvent.clear(capacity);
    await userEvent.type(capacity, '250');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(api.updateCenter).toHaveBeenCalledWith(expect.objectContaining({ capacity: 250, name: 'Gym', personsNow: 75, version: 3 }));
  });
});

describe('report form', () => {
  const point = { type: 'Point', coordinates: [122.9851, 14.1351] };
  it('points out a likely duplicate and opens it instead', async () => {
    useStore.getState().setHazards([flood]);
    const onClose = vi.fn();
    render(<IncidentForm geometry={point} onClose={onClose} />);
    expect(screen.getByText('Already reported?')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Hazard type'), 'tsunami');
    expect(screen.queryByText('Already reported?')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Hazard type'), 'flood');
    await userEvent.click(screen.getByRole('button', { name: 'Open it' }));
    expect(onClose).toHaveBeenCalled();
    expect(useStore.getState().selectedHazard?.id).toBe('f');
  });

  it('asks before throwing away what was typed, and not when nothing was', async () => {
    const confirmMock = vi.fn().mockReturnValue(false);
    vi.stubGlobal('confirm', confirmMock);
    const onClose = vi.fn();
    render(<IncidentForm geometry={point} onClose={onClose} />);
    await userEvent.type(screen.getByLabelText(/^Incident title/), 'Flooded road');
    await userEvent.keyboard('{Escape}');
    expect(confirmMock).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.clear(screen.getByLabelText(/^Incident title/));
    await userEvent.click(screen.getByRole('button', { name: 'Close incident details' }));
    expect(confirmMock).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('still saves an edit when the reporting device had a fast clock', async () => {
    const ahead = { ...flood, dateAdded: new Date(Date.now() + 10 * 60_000).toISOString() };
    render(<IncidentForm record={ahead} geometry={ahead.geometry} onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText(/^Incident title/), '!');
    await userEvent.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(api.updateHazard).toHaveBeenCalledWith(expect.objectContaining({ dateAdded: ahead.dateAdded })));
  });

  it('keeps an earlier report time and refuses a future one', async () => {
    render(<IncidentForm geometry={point} onClose={() => {}} />);
    await userEvent.selectOptions(screen.getByLabelText('Municipality'), 'Daet');
    await userEvent.selectOptions(screen.getByLabelText('Barangay'), 'Bagasbas');
    fireEvent.change(screen.getByLabelText('Time of report'), { target: { value: '2099-01-01T08:00' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save incident' }));
    expect(screen.getByRole('alert')).toHaveTextContent('in the future');
    expect(api.addHazard).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Time of report'), { target: { value: '2026-01-02T08:30' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save incident' }));
    await waitFor(() => expect(api.addHazard).toHaveBeenCalledWith(expect.objectContaining({ dateAdded: new Date('2026-01-02T08:30').toISOString() })));
  });
});
