import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EvacuationCenterModal } from './EvacuationCenterModal';
import { EvacuationCenterAPI } from '../lib/api';
import { useStore } from '../lib/store';

// Hoisted mock functions
const mockGetAllCenters = vi.hoisted(() => vi.fn());
const mockAddCenter = vi.hoisted(() => vi.fn());

// Mock the api module
vi.mock('../lib/api', () => ({
  EvacuationCenterAPI: {
    getAllCenters: mockGetAllCenters,
    addCenter: mockAddCenter,
  },
}));

vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  },
  AnimatePresence: ({ children }: any) => children,
}));

vi.mock('lucide-react', () => ({
  X: () => <span data-testid="icon-x">X</span>,
  MapPin: () => <span data-testid="icon-mappin">MapPin</span>,
}));

vi.mock('uuid', () => ({
  v4: () => 'mock-uuid-5678',
}));

vi.mock('../lib/utils', () => ({
  detectLocationFromGeometry: () => Promise.resolve({
    municipality: 'Daet',
    barangay: 'Bagasbas',
  }),
}));

describe('EvacuationCenterModal', () => {
  const mockCoords: [number, number] = [122.9803837, 14.1337179];

  beforeEach(() => {
    vi.clearAllMocks();
    mockAddCenter.mockResolvedValue(undefined);
    mockGetAllCenters.mockResolvedValue([]);

    useStore.setState({
      isEvacuationCenterModalOpen: true,
      evacuationCenterTempCoords: mockCoords,
    });
  });

  afterEach(() => {
    cleanup();
    useStore.setState({
      isEvacuationCenterModalOpen: false,
      evacuationCenterTempCoords: null,
    });
  });

  it('renders modal when isEvacuationCenterModalOpen is true', async () => {
    render(<EvacuationCenterModal />);

    expect(screen.getByText('New Evacuation Center')).toBeInTheDocument();
    expect(screen.getByText('Add Evacuation Center')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Municipality')).toHaveValue('Daet'));
  });

  it('does not render when isEvacuationCenterModalOpen is false', () => {
    useStore.setState({ isEvacuationCenterModalOpen: false, evacuationCenterTempCoords: null });

    render(<EvacuationCenterModal />);

    expect(screen.queryByText('New Evacuation Center')).not.toBeInTheDocument();
  });

  it('renders form fields', async () => {
    render(<EvacuationCenterModal />);

    await waitFor(() => {
      expect(screen.getByPlaceholderText('e.g. San Jose Elementary School')).toBeInTheDocument();
      expect(screen.getByLabelText('Center Name')).toBeInTheDocument();
      expect(screen.getByLabelText('Type')).toBeInTheDocument();
      expect(screen.getByLabelText('Capacity (persons)')).toBeInTheDocument();
      expect(screen.getByLabelText('Municipality')).toHaveValue('Daet');
      expect(screen.getByLabelText('Barangay')).toHaveValue('Bagasbas');
    });
  });

  it('renders all center type options', async () => {
    render(<EvacuationCenterModal />);

    await waitFor(() => {
      expect(screen.getByText('School')).toBeInTheDocument();
      expect(screen.getByText('Barangay Hall')).toBeInTheDocument();
      expect(screen.getByText('Church')).toBeInTheDocument();
      expect(screen.getByText('Covered Court')).toBeInTheDocument();
      expect(screen.getByText('Other')).toBeInTheDocument();
    });
  });

  it('calls closeEvacuationCenterModal when close button clicked', async () => {
    const closeModalSpy = vi.spyOn(useStore.getState(), 'closeEvacuationCenterModal');

    render(<EvacuationCenterModal />);

    const closeButton = screen.getByTestId('icon-x').closest('button');
    if (closeButton) {
      await userEvent.click(closeButton);
    }

    expect(closeModalSpy).toHaveBeenCalled();
  });

  it('button is disabled when name is empty', async () => {
    render(<EvacuationCenterModal />);

    await waitFor(() => {
      const saveButton = screen.getByRole('button', { name: 'Name Required' });
      expect(saveButton).toBeDisabled();
    });
  });

  it('button shows Valid Capacity Required when name filled but capacity empty', async () => {
    render(<EvacuationCenterModal />);

    const nameInput = await screen.findByPlaceholderText('e.g. San Jose Elementary School');
    await userEvent.type(nameInput, 'Test Center');

    const saveButton = await screen.findByRole('button', { name: 'Valid Capacity Required' });
    expect(saveButton).toBeDisabled();
  });

  it('button shows Save Center when name and capacity are filled', async () => {
    render(<EvacuationCenterModal />);

    const nameInput = await screen.findByPlaceholderText('e.g. San Jose Elementary School');
    await userEvent.type(nameInput, 'Test Center');

    const capacityInput = await screen.findByPlaceholderText('e.g. 150');
    await userEvent.type(capacityInput, '100');

    const saveButton = await screen.findByRole('button', { name: 'Save Center' });
    expect(saveButton).toBeEnabled();
  });

  it('keeps Save disabled until a listed municipality and barangay are chosen', async () => {
    render(<EvacuationCenterModal />);
    await waitFor(() => expect(screen.getByLabelText('Barangay')).toHaveValue('Bagasbas'));
    await userEvent.type(screen.getByLabelText('Center Name'), 'Test Center');
    await userEvent.type(screen.getByLabelText('Capacity (persons)'), '100');
    await userEvent.selectOptions(screen.getByLabelText('Municipality'), 'Labo');
    expect(screen.getByRole('button', { name: 'Location Required' })).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText('Barangay'), 'Anahaw');
    expect(screen.getByRole('button', { name: 'Save Center' })).toBeEnabled();
  });

  it('shows why a save failed and keeps the entries', async () => {
    mockAddCenter.mockRejectedValue(new Error('Authorization required'));
    render(<EvacuationCenterModal />);
    await waitFor(() => expect(screen.getByLabelText('Barangay')).toHaveValue('Bagasbas'));
    await userEvent.type(screen.getByLabelText('Center Name'), 'Test Center');
    await userEvent.type(screen.getByLabelText('Capacity (persons)'), '100');
    await userEvent.click(screen.getByRole('button', { name: 'Save Center' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save the center: Authorization required');
    expect(screen.getByLabelText('Center Name')).toHaveValue('Test Center');
    expect(useStore.getState().isEvacuationCenterModalOpen).toBe(true);
  });
});
