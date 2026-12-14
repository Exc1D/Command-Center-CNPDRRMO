import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DropTagModal, PinModal, PopUpCard } from './Modals';
import { ConfirmHost } from './ConfirmDialog';
import { HazardAPI } from '../lib/api';
import { useStore } from '../lib/store';

// Hoisted mock functions
const mockGetAllHazards = vi.hoisted(() => vi.fn());
const mockSyncPending = vi.hoisted(() => vi.fn());
const mockAddHazard = vi.hoisted(() => vi.fn());
const mockUpdateHazard = vi.hoisted(() => vi.fn());
const mockDeleteHazard = vi.hoisted(() => vi.fn());

// Mock the api module
vi.mock('../lib/api', () => ({
  HazardAPI: {
    getAllHazards: mockGetAllHazards,
    syncPending: mockSyncPending,
    addHazard: mockAddHazard,
    updateHazard: mockUpdateHazard,
    deleteHazard: mockDeleteHazard,
  },
}));

// Mock framer-motion
vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  },
  AnimatePresence: ({ children }: any) => children,
}));

// Mock lucide-react icons
vi.mock('lucide-react', () => ({
  AlertTriangle: () => <span data-testid="icon-alert-triangle">AlertTriangle</span>,
  X: () => <span data-testid="icon-x">X</span>,
  Trash2: () => <span data-testid="icon-trash">Trash2</span>,
  Edit3: () => <span data-testid="icon-edit">Edit3</span>,
  ShieldAlert: () => <span data-testid="icon-shield">ShieldAlert</span>,
  Check: () => <span data-testid="icon-check">Check</span>,
  Delete: () => <span data-testid="icon-delete">Delete</span>,
}));

// Mock uuid
vi.mock('uuid', () => ({
  v4: () => 'mock-uuid-1234',
}));

// Mock detectLocationFromGeometry - return a resolved promise
const mockDetectLocation = vi.fn().mockResolvedValue({
  municipality: 'Daet',
  barangay: 'Bagasbas',
});

vi.mock('../lib/utils', async importOriginal => ({
  ...(await importOriginal<typeof import('../lib/utils')>()),
  detectLocationFromGeometry: (...args: any[]) => mockDetectLocation(...args),
}));

describe('DropTagModal', () => {
  const mockGeometry = {
    type: 'Polygon' as const,
    coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockAddHazard.mockResolvedValue(undefined);
    mockGetAllHazards.mockResolvedValue([]);
    mockDetectLocation.mockResolvedValue({
      municipality: 'Daet',
      barangay: 'Bagasbas',
    });

    // Open the modal with mock geometry
    useStore.setState({
      isDropTagModalOpen: true,
      dropTagTempGeometry: mockGeometry,
    });
  });

  afterEach(() => {
    cleanup();
    useStore.setState({
      isDropTagModalOpen: false,
      dropTagTempGeometry: null,
    });
  });

  it('renders modal when isDropTagModalOpen is true', async () => {
    render(<DropTagModal />);

    expect(screen.getByText('Incident Details')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Municipality')).toHaveValue('Daet'));
  });

  it('saves a monitoring pin with the hazard icon picked automatically', async () => {
    useStore.setState({ dropTagTempGeometry: { type: 'Point', coordinates: [122.98, 14.13] } });
    render(<DropTagModal />);
    expect(screen.queryByRole('combobox', { name: /^Pin symbol/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save Incident' }));
    await waitFor(() => expect(mockAddHazard).toHaveBeenCalledWith(expect.objectContaining({ symbolKey: null, title: 'Flood – Bagasbas', geometry: { type: 'Point', coordinates: [122.98, 14.13] } })));
  });

  it('does not render when isDropTagModalOpen is false', () => {
    useStore.setState({ isDropTagModalOpen: false, dropTagTempGeometry: null });

    render(<DropTagModal />);

    expect(screen.queryByText('New Hazard Mapping')).not.toBeInTheDocument();
  });

  it('displays disaster type buttons', async () => {
    render(<DropTagModal />);

    expect(screen.getByText('Flood')).toBeInTheDocument();
    expect(screen.getByText('Storm Surge')).toBeInTheDocument();
    expect(screen.getByText('Rain-Induced Landslide')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Municipality')).toHaveValue('Daet'));
  });

  it('close button is clickable', async () => {
    const closeDropTagModalSpy = vi.spyOn(useStore.getState(), 'closeDropTagModal');

    render(<DropTagModal />);

    const closeButton = screen.getByRole('button', {name:/Close incident details|Close PIN verification/});
    if (closeButton) {
      await userEvent.click(closeButton);
    }

    expect(closeDropTagModalSpy).toHaveBeenCalled();
  });
});

describe('PinModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteHazard.mockResolvedValue(undefined);
    mockGetAllHazards.mockResolvedValue([]);

    useStore.setState({
      isPinModalOpen: true,
      pinActionType: 'unlock',
    });
  });

  afterEach(() => {
    cleanup();
    useStore.setState({
      isPinModalOpen: false,
      pinActionType: null,
    });
  });

  it('renders modal when isPinModalOpen is true', () => {
    render(<PinModal />);

    expect(screen.getByText('Enter PIN')).toBeInTheDocument();
  });

  it('does not render when isPinModalOpen is false', () => {
    useStore.setState({ isPinModalOpen: false });

    render(<PinModal />);

    expect(screen.queryByText('Enter PIN')).not.toBeInTheDocument();
  });

  it('keypad buttons are present', () => {
    render(<PinModal />);

    // Check all number buttons are present
    for (let i = 0; i <= 9; i++) {
      expect(screen.getByRole('button', { name: String(i) })).toBeInTheDocument();
    }
  });

  it('close button calls closePinModal', async () => {
    const closePinModalSpy = vi.spyOn(useStore.getState(), 'closePinModal');

    render(<PinModal />);

    const closeButton = screen.getByRole('button', {name:/Close incident details|Close PIN verification/});
    if (closeButton) {
      await userEvent.click(closeButton);
    }

    expect(closePinModalSpy).toHaveBeenCalled();
  });

  it('says so when the PIN is wrong', async () => {
    const originalFetch = global.fetch;
    global.fetch = vi.fn().mockResolvedValue({ status: 401, json: async () => ({ valid: false }) }) as any;
    try {
      render(<PinModal />);
      for (const digit of '1234') await userEvent.click(screen.getByRole('button', { name: digit }));
      expect(await screen.findByText('Wrong PIN. Try again.')).toBeInTheDocument();
    } finally { global.fetch = originalFetch; }
  });

  it('stops taking digits once the server locks out further attempts', async () => {
    const originalFetch = global.fetch;
    global.fetch = vi.fn().mockResolvedValue({ status: 429, json: async () => ({ error: 'Too many attempts. Try again later.' }) }) as any;
    try {
      render(<PinModal />);
      for (const digit of '1234') await userEvent.click(screen.getByRole('button', { name: digit }));
      expect(await screen.findByText('Too many attempts. Wait 15 minutes, then try again.')).toBeInTheDocument();
      expect(screen.queryByText('Wrong PIN. Try again.')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: '1' })).toBeDisabled();
      expect(global.fetch).toHaveBeenCalledTimes(1);
    } finally { global.fetch = originalFetch; }
  });

  it('explains a malformed PIN instead of calling it wrong', async () => {
    const originalFetch = global.fetch;
    global.fetch = vi.fn().mockResolvedValue({ status: 400, json: async () => ({ error: 'Invalid PIN format' }) }) as any;
    try {
      render(<PinModal />);
      for (const digit of '1234') await userEvent.click(screen.getByRole('button', { name: digit }));
      expect(await screen.findByText('Enter exactly 4 digits.')).toBeInTheDocument();
    } finally { global.fetch = originalFetch; }
  });

  it('shows the PIN was accepted before unlocking', async () => {
    const originalFetch = global.fetch;
    global.fetch = vi.fn().mockResolvedValue({ json: async () => ({ valid: true }) }) as any;
    useStore.setState({ pinActionType: 'unlock', isMapAuthorized: false });
    try {
      render(<PinModal />);
      expect(screen.getByText('Opens by itself after the 4th digit')).toBeInTheDocument();
      for (const digit of '0000') await userEvent.click(screen.getByRole('button', { name: digit }));
      expect(await screen.findByText('PIN accepted')).toBeInTheDocument();
      await waitFor(() => expect(useStore.getState().isMapAuthorized).toBe(true));
    } finally { global.fetch = originalFetch; }
  });
});

it('uses a population estimate without treating unknown population as zero and preserves the calculation notes',async()=>{
  vi.clearAllMocks();
  mockAddHazard.mockResolvedValue(undefined);mockGetAllHazards.mockResolvedValue([]);
  const originalFetch=global.fetch;
  global.fetch=vi.fn().mockResolvedValue({ok:true,json:async()=>({matchedRecords:3,populationSum:9,missingPopulationRecords:1,duplicateIdRecords:1,method:'Population points within 500 m radius',calculatedAt:'2026-09-21T00:00:00Z',coverageNote:'Incomplete source data',unavailableMunicipalities:['Santa Elena']})});
  useStore.setState({...useStore.getInitialState(),isDropTagModalOpen:true,dropTagTempGeometry:{type:'Point',coordinates:[122.98,14.13]}});
  try {
    render(<DropTagModal/>);
    expect(screen.getByLabelText('Affected Population')).toHaveValue(null);
    await userEvent.selectOptions(screen.getByLabelText('Municipality'),'Daet');
    await userEvent.selectOptions(screen.getByLabelText('Barangay'),'Bagasbas');
    expect(screen.getByRole('button',{name:'Calculate population exposure'})).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Analysis radius (metres)'),'500');
    await userEvent.click(screen.getByRole('button',{name:'Calculate population exposure'}));
    await userEvent.click(await screen.findByRole('button',{name:'Use as provisional estimate'}));
    expect(screen.getByLabelText('Affected Population')).toHaveValue(9);
    await userEvent.click(screen.getByRole('button',{name:'Save Incident'}));
    await waitFor(()=>expect(mockAddHazard).toHaveBeenCalledWith(expect.objectContaining({affectedPopulation:9,affectedPopulationBasis:'population_estimate',notes:expect.stringContaining('500 m radius')})));
  }finally{global.fetch=originalFetch;cleanup();}
});

describe('PopUpCard delete', () => {
  const hazard = { id: 'test-hazard-id', type: 'flood', severity: 'Moderate', title: 'Flooding at Bagasbas', municipality: 'Daet', barangay: 'Bagasbas', notes: '', geometry: { type: 'Point', coordinates: [122.98, 14.13] }, dateAdded: '2026-01-01T00:00:00Z' };
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeleteHazard.mockResolvedValue(undefined);
    mockGetAllHazards.mockResolvedValue([]);
    useStore.setState({ ...useStore.getInitialState(), isMapAuthorized: true, selectedHazard: hazard as any });
  });
  afterEach(() => { cleanup(); useStore.setState(useStore.getInitialState()); });

  it('asks for confirmation in the app instead of the PIN keypad, then deletes', async () => {
    render(<><PopUpCard /><ConfirmHost /><PinModal /></>);
    await userEvent.click(screen.getByRole('button', { name: /Delete report/ }));
    expect(screen.queryByText('Enter PIN')).not.toBeInTheDocument();
    const dialog = screen.getByRole('dialog', { name: 'Delete this report?' });
    expect(dialog).toHaveTextContent('Flooding at Bagasbas');
    expect(mockDeleteHazard).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete report' }));
    await waitFor(() => expect(mockDeleteHazard).toHaveBeenCalledWith('test-hazard-id'));
    await waitFor(() => expect(useStore.getState().selectedHazard).toBeNull());
  });

  it('keeps the report when the confirmation is cancelled and reports a failed delete', async () => {
    render(<><PopUpCard /><ConfirmHost /></>);
    await userEvent.click(screen.getByRole('button', { name: /Delete report/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(mockDeleteHazard).not.toHaveBeenCalled();
    mockDeleteHazard.mockRejectedValue(new Error('offline'));
    await userEvent.click(screen.getByRole('button', { name: /Delete report/ }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete report' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not delete this report. Try again.');
    expect(useStore.getState().selectedHazard?.id).toBe('test-hazard-id');
  });
});
