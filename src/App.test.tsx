import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { HazardAPI } from './lib/api';
import { useStore } from './lib/store';
import { usePlanningStore } from './lib/planningStore';
import { PlanningAPI } from './lib/planningApi';
import { createPlanningScenario } from './lib/planning';

// Hoisted mock functions - must be declared before vi.mock()
const mockGetAllHazards = vi.hoisted(() => vi.fn());
const mockSyncPending = vi.hoisted(() => vi.fn());
const mockAddHazard = vi.hoisted(() => vi.fn());
const mockUpdateHazard = vi.hoisted(() => vi.fn());
const mockDeleteHazard = vi.hoisted(() => vi.fn());
const mockGetAllCenters = vi.hoisted(() => vi.fn());
const mockSyncCenters = vi.hoisted(() => vi.fn());
const mockSavePlan = vi.hoisted(() => vi.fn());

// Mock the api module
vi.mock('./lib/api', () => ({
  HazardAPI: {
    getAllHazards: mockGetAllHazards,
    syncPending: mockSyncPending,
    addHazard: mockAddHazard,
    updateHazard: mockUpdateHazard,
    deleteHazard: mockDeleteHazard,
  },
  EvacuationCenterAPI: {
    getAllCenters: mockGetAllCenters,
    syncPending: mockSyncCenters,
  },
}));

// Mock framer-motion
vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  },
  AnimatePresence: ({ children }: any) => children,
}));

// Mock lucide-react with all icons used in App and child components
vi.mock('lucide-react', async () => {
  const actual = await import('lucide-react');
  return {
    ...actual,
    BarChart2: () => <span data-testid="icon-bar-chart">BarChart2</span>,
    X: () => <span data-testid="icon-x">X</span>,
    Table: () => <span data-testid="icon-table">Table</span>,
    Trash2: () => <span data-testid="icon-trash">Trash2</span>,
    Edit3: () => <span data-testid="icon-edit">Edit3</span>,
    AlertTriangle: () => <span data-testid="icon-alert">AlertTriangle</span>,
    ShieldAlert: () => <span data-testid="icon-shield">ShieldAlert</span>,
  };
});

// Mock Map component (requires leaflet which is hard to test)
vi.mock('./components/Map', () => ({
  default: () => <div data-testid="danger-map">Map</div>,
}));

// Mock Sidebar
vi.mock('./components/Sidebar', () => ({
  default: () => <div data-testid="sidebar">Sidebar</div>,
}));

vi.mock('./components/PlanningUI', () => ({
  PlanningSidebar: () => <div data-testid="planning-sidebar">PlanningSidebar</div>,
  PlanningOverlay: () => <div>PlanningOverlay</div>,
  saveCurrentPlanningScenario: () => mockSavePlan(),
}));

// Mock ErrorBoundary
vi.mock('./components/ErrorBoundary', () => ({
  ErrorBoundary: ({ children }: any) => children,
}));

// Mock AnalyticsPanel
vi.mock('./components/AnalyticsPanel', () => ({
  AnalyticsPanel: () => <div data-testid="analytics-panel">AnalyticsPanel</div>,
}));

describe('App', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAllHazards.mockResolvedValue([]);
    mockSyncPending.mockResolvedValue(undefined);
    mockGetAllCenters.mockResolvedValue([]);
    mockSyncCenters.mockResolvedValue(undefined);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ json: async () => ({ valid: false }) }));

    // Reset store to default state
    useStore.setState({
      hazards: [],
      filteredHazards: [],
      isAnalyticsOpen: false,
      syncState: { isSyncing: false, lastSyncError: null },
    });
    usePlanningStore.setState(usePlanningStore.getInitialState());
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  describe('fetchHazards on mount', () => {
    it('loads public data and syncs pending centers after restoring a session', async () => {
      const hazards = [{ id: '1', type: 'flood', severity: 'Moderate' }];
      mockGetAllHazards.mockResolvedValue(hazards);
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ json: async () => ({ valid: true }) }));

      // Spy on the API method
      const spy = vi.spyOn(HazardAPI, 'getAllHazards');

      render(<App />);

      await waitFor(() => {
        expect(spy).toHaveBeenCalled();
        expect(mockSyncCenters).toHaveBeenCalled();
        expect(mockGetAllCenters).toHaveBeenCalled();
      });
    });

    it('renders App header when fetchHazards succeeds', async () => {
      const hazards = [{ id: '1', type: 'flood', severity: 'Moderate' }];
      mockGetAllHazards.mockResolvedValue(hazards);

      render(<App />);

      // Verify the header is rendered
      expect(screen.getByText('Command Center')).toBeInTheDocument();
      await waitFor(() => expect(mockGetAllCenters).toHaveBeenCalled());
    });

    it('renders App when fetchHazards fails (error is caught internally)', async () => {
      mockGetAllHazards.mockRejectedValue(new Error('Network error'));

      // Suppress console.error for this test
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      render(<App />);

      // App should still render (error is caught internally)
      await waitFor(() => {
        expect(screen.getByText('Command Center')).toBeInTheDocument();
      });

      consoleSpy.mockRestore();
    });
  });

  describe('online event listener', () => {
    it('online event listener is registered on mount', async () => {
      mockGetAllHazards.mockResolvedValue([]);

      const addSpy = vi.spyOn(window, 'addEventListener');

      render(<App />);

      await waitFor(() => {
        // Check that 'online' listener was registered (not 'offline')
        expect(addSpy).toHaveBeenCalledWith('online', expect.any(Function));
      });
    });

    it('refreshes after reconnecting without decorative connection labels', async () => {
      render(<App />);
      await waitFor(() => expect(mockGetAllHazards).toHaveBeenCalled());
      mockGetAllHazards.mockClear();
      act(() => window.dispatchEvent(new Event('offline')));
      act(() => window.dispatchEvent(new Event('online')));
      await waitFor(() => expect(mockGetAllHazards).toHaveBeenCalled());
      expect(screen.queryByText(/Online, cache ready|Offline, changes queued|Syncing operational data/)).not.toBeInTheDocument();
    });
  });

  it('opens on the interactive map and links to Planning on its own page', () => {
    render(<App />);
    expect(screen.getByTestId('sidebar')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Planning' })).toHaveAttribute('href', '/planning');
    expect(screen.getByRole('button', { name: 'View Analytics' })).toBeInTheDocument();
  });

  it('shows only planning on the planning page and keeps an unsaved plan when leaving is canceled', async () => {
    usePlanningStore.getState().enter();
    usePlanningStore.getState().newBoard();
    usePlanningStore.getState().edit(plan => ({ ...plan, notes: 'Keep this draft' }));
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(false));
    render(<App />);
    expect(screen.getByTestId('planning-sidebar')).toBeInTheDocument();
    expect(screen.queryByTestId('sidebar')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View Analytics' })).toBeInTheDocument();
    const back = screen.getByRole('link', { name: 'Interactive map' });
    expect(back).toHaveAttribute('href', '/');
    await userEvent.click(back);
    expect(confirm).toHaveBeenCalledWith('Discard unsaved planning changes?');
    expect(usePlanningStore.getState().history?.present.notes).toBe('Keep this draft');
  });

  describe('editing chip on the planning page', () => {
    const openPlan = (state: Partial<ReturnType<typeof usePlanningStore.getState>>) => {
      usePlanningStore.getState().enter();
      usePlanningStore.getState().load(createPlanningScenario('Typhoon Ada'));
      usePlanningStore.setState(state);
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ valid: true }) }));
      useStore.setState({ isMapAuthorized: true });
    };
    afterEach(() => { useStore.setState({ isMapAuthorized: false }); vi.restoreAllMocks(); });

    it('says view only before the PIN', () => {
      usePlanningStore.getState().enter();
      useStore.setState({ isMapAuthorized: false });
      render(<App />);
      expect(screen.getByRole('button', { name: 'View only. Unlock editing' })).toBeInTheDocument();
    });

    it('does not claim editing is on while another planner holds the plan, and offers to take over', async () => {
      const acquire = vi.spyOn(PlanningAPI, 'acquireLock').mockResolvedValue({ sessionId: 's', expiresAt: 0 });
      openPlan({ lockAcquired: false });
      render(<App />);
      await userEvent.click(screen.getByRole('button', { name: 'Plan read-only. Take over editing' }));
      expect(acquire).toHaveBeenCalled();
      expect(await screen.findByRole('button', { name: 'Editing on. Lock editing' })).toBeInTheDocument();
    });

    it('keeps unsaved work: locking stops when the save is declined or fails', async () => {
      const release = vi.spyOn(PlanningAPI, 'releaseLock').mockResolvedValue(undefined);
      openPlan({ lockAcquired: true, dirty: true });
      vi.stubGlobal('confirm', vi.fn().mockReturnValueOnce(false).mockReturnValue(true));
      render(<App />);
      const chip = screen.getByRole('button', { name: 'Editing on. Lock editing' });
      await userEvent.click(chip);
      expect(mockSavePlan).not.toHaveBeenCalled();
      await userEvent.click(chip); // agreed, but the save leaves the plan dirty
      expect(mockSavePlan).toHaveBeenCalledOnce();
      expect(release).not.toHaveBeenCalled();
      expect(useStore.getState().isMapAuthorized).toBe(true);
    });

    it('releases the plan for other planners when locking', async () => {
      const release = vi.spyOn(PlanningAPI, 'releaseLock').mockResolvedValue(undefined);
      openPlan({ lockAcquired: true, dirty: false });
      render(<App />);
      await userEvent.click(screen.getByRole('button', { name: 'Editing on. Lock editing' }));
      await waitFor(() => expect(useStore.getState().isMapAuthorized).toBe(false));
      expect(release).toHaveBeenCalledOnce();
      expect(usePlanningStore.getState().lockAcquired).toBe(false);
    });
  });

  it('collapses and keeps the sidebar mounted for reopening', async () => {
    render(<App />);
    const sidebar = screen.getByTestId('sidebar');
    const panel = sidebar.parentElement!;
    const toggle = screen.getByRole('button', { name: 'Collapse sidebar' });
    expect(screen.getByRole('banner')).not.toContainElement(toggle);
    await userEvent.click(toggle);
    expect(panel).toHaveAttribute('aria-hidden', 'true');
    expect(panel).toHaveAttribute('inert');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    expect(panel).toHaveAttribute('aria-hidden', 'false');
    expect(panel).not.toHaveAttribute('inert');
    expect(screen.getByTestId('sidebar')).toBe(sidebar);
  });

  describe('Analytics toggle', () => {
    it('analytics button exists and toggles state', async () => {
      mockGetAllHazards.mockResolvedValue([]);

      render(<App />);

      const analyticsButton = screen.getByRole('button', { name: /view analytics/i });
      expect(analyticsButton).toBeInTheDocument();

      await userEvent.click(analyticsButton);

      const state = useStore.getState();
      expect(state.isAnalyticsOpen).toBe(true);
    });
  });

  describe('situation awareness cues', () => {
    const flood = (severity: string, id = severity) => ({ id, type: 'flood', severity, title: 'Flood', municipality: 'Daet', barangay: 'Bagasbas', notes: '', geometry: { type: 'Point', coordinates: [123, 14] }, dateAdded: '2026-12-01T00:00:00Z' });

    it('colors only abnormal summary tiles and names the critical count', async () => {
      mockGetAllHazards.mockResolvedValue([flood('Critical'), flood('Minor')]);
      render(<App />);
      const tile = await screen.findByRole('button', { name: /Incidents logged/ });
      await waitFor(() => expect(tile).toHaveAttribute('data-tone', 'alert'));
      expect(tile).toHaveTextContent(/(^|\D)1 critical/);
      expect(screen.getByRole('button', { name: /Evacuees inside now/ })).toHaveAttribute('data-tone', 'normal');
    });

    it('says reports are loading instead of showing a false all-clear', async () => {
      mockGetAllHazards.mockResolvedValue([flood('Minor')]);
      render(<App />);
      expect(screen.getByText('Loading reports…')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Incidents logged/ })).not.toBeInTheDocument();
      await screen.findByRole('button', { name: /^Incidents logged: 1,/ });
      expect(screen.queryByText('Loading reports…')).not.toBeInTheDocument();
    });

    it('keeps normal summary tiles to one line', async () => {
      mockGetAllHazards.mockResolvedValue([flood('Minor')]);
      render(<App />);
      const tile = await screen.findByRole('button', { name: /^Incidents logged: 1,/ });
      expect(tile).toHaveAttribute('data-tone', 'normal');
      expect(tile.querySelector('.summary-detail')).toBeNull();
      expect(tile).toHaveTextContent(/^1incident$/);
    });

    it('says when the map is filtered and resets it in one tap', async () => {
      render(<App />);
      expect(screen.queryByRole('status', { name: 'Active map filters' })).not.toBeInTheDocument();
      act(() => { useStore.getState().setLocationFilter('Daet', ''); useStore.getState().setFilters(['flood']); });
      const bar = screen.getByRole('status', { name: 'Active map filters' });
      expect(bar).toHaveTextContent('Daet · Flood only');
      await userEvent.click(screen.getByRole('button', { name: 'Show all' }));
      expect(useStore.getState().selectedMunicipality).toBe('');
      expect(screen.queryByRole('status', { name: 'Active map filters' })).not.toBeInTheDocument();
    });

    it('stays silent while online and speaks up when offline', async () => {
      const view = render(<App />);
      // Exception-only: nothing at all while online and in sync.
      expect(view.container.querySelector('.system-status')).toBeNull();
      const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      act(() => window.dispatchEvent(new Event('offline')));
      expect(screen.getByText('Offline · showing saved data')).toBeInTheDocument();
      online.mockRestore();
    });

    it('counts planning drafts that are only on this device', async () => {
      const count = vi.spyOn(PlanningAPI, 'countPending').mockResolvedValue(2);
      act(() => useStore.setState({ pendingPlanningChanges: 0, isMapAuthorized: false }));
      render(<App />);
      expect(await screen.findByText('2 changes not sent yet')).toBeInTheDocument();
      count.mockRestore();
      act(() => useStore.setState({ pendingPlanningChanges: 0 }));
    });

    it('puts a stale picture ahead of unsent changes', async () => {
      render(<App />);
      const old = Date.now() - 5 * 60_000;
      act(() => useStore.setState({ pendingPlanningChanges: 1, isMapAuthorized: false, feedFetchedAt: { '/api/hazards': old }, lastServerFetchAt: old }));
      const status = screen.getByText(/^Not updated since/).closest('.system-status')!;
      expect(status).toHaveTextContent(/1 change not sent yet$/);
      act(() => useStore.setState({ pendingPlanningChanges: 0 }));
    });

    it('names the feed that has gone quiet', async () => {
      render(<App />);
      const old = Date.now() - 5 * 60_000;
      act(() => useStore.setState({ pendingPlanningChanges: 0, feedFetchedAt: { '/api/hazards': Date.now(), '/api/evacuation-centers': old }, lastServerFetchAt: old }));
      expect(screen.getByText(/^Evacuation centers not updated since/)).toBeInTheDocument();
    });

    it('shows the editing state in the header and opens the PIN to unlock', async () => {
      render(<App />);
      await userEvent.click(screen.getByRole('button', { name: 'View only. Unlock editing' }));
      expect(useStore.getState()).toMatchObject({ isPinModalOpen: true, pinActionType: 'unlock' });
    });
  });

  describe('operator shortcuts and alerts', () => {
    const report = (over = {}) => ({ id: 'r1', type: 'flood', severity: 'Critical', title: 'Chest-deep flood', municipality: 'Daet', barangay: 'Bagasbas', notes: '', geometry: { type: 'Point', coordinates: [123, 14] }, dateAdded: '2026-12-01T00:00:00Z', ...over });
    beforeEach(() => { localStorage.setItem('guideSeen', '1'); useStore.setState(useStore.getInitialState()); });
    afterEach(() => { localStorage.clear(); history.replaceState(null, '', '/'); });

    it('opens Find with /, but not while someone is typing', async () => {
      render(<App />);
      await userEvent.keyboard('/');
      expect(screen.getByRole('dialog', { name: 'Find' })).toBeInTheDocument();
      await userEvent.type(screen.getByRole('combobox'), '/');
      expect(screen.getByRole('combobox')).toHaveValue('/');
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('dialog', { name: 'Find' })).not.toBeInTheDocument();
    });

    it('closes one layer at a time with Escape', async () => {
      mockGetAllHazards.mockResolvedValue([report()]);
      render(<App />);
      await waitFor(() => expect(useStore.getState().hazards).toHaveLength(1));
      act(() => { useStore.getState().setAnalyticsOpen(true); useStore.getState().setSelectedHazard(report() as any); });
      await userEvent.keyboard('{Escape}');
      expect(useStore.getState()).toMatchObject({ selectedHazard: null, isAnalyticsOpen: true });
      await userEvent.keyboard('{Escape}');
      expect(useStore.getState().isAnalyticsOpen).toBe(false);
    });

    it('announces an urgent report from another station, and keeps it up until it is handled', async () => {
      mockGetAllHazards.mockResolvedValue([report()]);
      render(<App />);
      await waitFor(() => expect(useStore.getState().hazards).toHaveLength(1));
      // The first load is the starting picture, not news.
      expect(screen.getByRole('alert')).toBeEmptyDOMElement();
      mockGetAllHazards.mockResolvedValue([report(), report({ id: 'r2', title: 'Family trapped' }), report({ id: 'r3', title: 'Puddle', severity: 'Minor' })]);
      act(() => { window.dispatchEvent(new Event('online')); });
      const alert = await screen.findByRole('button', { name: /New critical report: Family trapped/ });
      expect(screen.queryByText(/Puddle/)).not.toBeInTheDocument();
      await userEvent.click(alert);
      expect(useStore.getState().selectedHazard?.id).toBe('r2');
      expect(screen.queryByRole('button', { name: /New critical report/ })).not.toBeInTheDocument();
    });

    it('opens the report a shared link points to and tidies the address', async () => {
      history.replaceState(null, '', '/?report=r1');
      mockGetAllHazards.mockResolvedValue([report()]);
      render(<App />);
      await waitFor(() => expect(useStore.getState().selectedHazard?.id).toBe('r1'));
      expect(location.search).toBe('');
    });

    it('keeps a shared link until the reports have loaded', async () => {
      history.replaceState(null, '', '/?report=r1');
      render(<App />);
      await waitFor(() => expect(mockGetAllHazards).toHaveBeenCalled());
      expect(location.search).toBe('?report=r1');
    });
  });
});
