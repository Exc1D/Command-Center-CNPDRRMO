import { afterEach, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { ConnectionStatus } from './ConnectionStatus';
import { useStore } from '../lib/store';
import type { Hazard } from '../lib/db';
import { ec1 } from '../test/fixtures/evacuationCenters';

const setOnline = (online: boolean) =>
  act(() => {
    Object.defineProperty(navigator, 'onLine', { value: online, configurable: true, writable: true });
    window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  });

afterEach(() => {
  cleanup();
  setOnline(true);
  useStore.setState(useStore.getInitialState());
});

it('follows the connection and counts queued records', () => {
  const pending = {
    id: 'h1',
    type: 'flood',
    severity: 'Minor',
    notes: '',
    geometry: { type: 'Point', coordinates: [123, 14] },
    dateAdded: '2026-01-01T00:00:00Z',
    syncStatus: 'pending_add',
  } as Hazard;
  useStore.setState({
    hazards: [pending, { ...pending, id: 'h2', syncStatus: 'synced' }],
    evacuationCenters: [{ ...ec1, syncStatus: 'pending_update' }],
  });
  render(<ConnectionStatus />);
  expect(screen.getByRole('status')).toHaveTextContent('Online · 2 not synced');
  setOnline(false);
  expect(screen.getByRole('status')).toHaveTextContent('Offline · 2 queued');
  setOnline(true);
  act(() => useStore.getState().setSyncState({ isSyncing: true, lastSyncError: null }));
  expect(screen.getByRole('status')).toHaveTextContent('Syncing…');
  act(() => {
    useStore.getState().setSyncState({ isSyncing: false, lastSyncError: null });
    useStore.setState({ hazards: [{ ...pending, syncStatus: 'synced' }], evacuationCenters: [] });
  });
  expect(screen.getByRole('status')).toHaveTextContent('Online · Synced');
});
