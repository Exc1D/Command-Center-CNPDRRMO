import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';
import { useStore } from '../lib/store';
import type { Hazard } from '../lib/db';
import { useMonitorShortcuts } from './Shortcuts';

describe('Monitor keyboard shortcuts (G14)', () => {
  afterEach(() => useStore.setState({ isAnalyticsOpen: false, wallMode: false, hazards: [], selectedHazard: null }));

  it('opens analytics, toggles wall display and jumps to the next new critical report, but not while typing', () => {
    const toggleSidebar = vi.fn(), openHelp = vi.fn();
    const critical = { id: 'c1', type: 'flood', severity: 'Critical', title: 'Flash flood', notes: '', geometry: { type: 'Point', coordinates: [122.9, 14.1] }, dateAdded: '2026-12-16T01:00:00Z' } as Hazard;
    useStore.setState({ hazards: [critical] });
    renderHook(() => useMonitorShortcuts({ enabled: true, toggleSidebar, openHelp }));
    fireEvent.keyDown(window, { key: 'a' });
    expect(useStore.getState().isAnalyticsOpen).toBe(true);
    fireEvent.keyDown(window, { key: 'w' });
    expect(useStore.getState().wallMode).toBe(true);
    fireEvent.keyDown(window, { key: 'n' });
    expect(useStore.getState().selectedHazard?.id).toBe('c1');
    fireEvent.keyDown(window, { key: '?' });
    expect(openHelp).toHaveBeenCalled();
    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: 'l' });
    expect(toggleSidebar).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'l' });
    expect(toggleSidebar).toHaveBeenCalledTimes(1);
  });
});
