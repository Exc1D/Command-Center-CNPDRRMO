import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import DangerMap, { loadEvacuationCenters } from './Map';
import { centerTypeLabel } from '../lib/centerTypes';
import { useStore } from '../lib/store';
import { ec1, ec2 } from '../test/fixtures/evacuationCenters';

const getAllCenters = vi.hoisted(() => vi.fn());
vi.mock('../lib/api', () => ({
  HazardAPI: {},
  EvacuationCenterAPI: { getAllCenters },
}));

describe('evacuation center map data', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useStore.setState({ evacuationCenters: [] });
  });

  it('loads centers through the real map helper and updates the store', async () => {
    getAllCenters.mockResolvedValue([ec1, ec2]);
    expect(await loadEvacuationCenters()).toEqual([ec1, ec2]);
    expect(useStore.getState().evacuationCenters).toEqual([ec1, ec2]);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('opens the center card from a marker without a duplicate map popup', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    getAllCenters.mockResolvedValue([ec1]);
    useStore.setState({ evacuationCentersVisible: true, selectedHazard: null, selectedEvacuationCenter: null });
    const view = render(<DangerMap />);
    await waitFor(() => expect(view.container.querySelector('.evacuation-center-marker')).not.toBeNull());
    fireEvent.click(view.container.querySelector('.evacuation-center-marker')!);
    expect(useStore.getState().selectedEvacuationCenter).toEqual(ec1);
    expect(view.container.querySelector('.leaflet-popup')).toBeNull();
    view.unmount();
    useStore.setState({ evacuationCentersVisible: false, selectedEvacuationCenter: null });
  });

  it('maps known center types', () => {
    expect(centerTypeLabel('school')).toBe('School');
    expect(centerTypeLabel('unknown')).toBe('Other');
  });
});
