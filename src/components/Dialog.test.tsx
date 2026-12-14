import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { Dialog } from './Dialog';
import { IncidentForm } from './IncidentForm';
import { PinModal } from './Modals';
import { EvacuationCenterModal } from './EvacuationCenterModal';
import { useStore } from '../lib/store';

vi.mock('../lib/utils', async importOriginal => ({
  ...(await importOriginal<typeof import('../lib/utils')>()),
  detectLocationFromGeometry: vi.fn().mockResolvedValue(null),
}));

afterEach(() => {
  cleanup();
  useStore.setState(useStore.getInitialState());
});

function Opener() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open it</button>
      {open && (
        <Dialog onClose={() => setOpen(false)} labelledBy="t">
          <h2 id="t">Title</h2>
          <input aria-label="First" data-autofocus />
        </Dialog>
      )}
    </>
  );
}

it('opens as a labelled modal, focuses the marked field, closes on Esc and returns focus to the opener', async () => {
  render(<Opener />);
  await userEvent.click(screen.getByRole('button', { name: 'Open it' }));
  expect(screen.getByRole('dialog', { name: 'Title' })).toHaveAttribute('open');
  expect(screen.getByLabelText('First')).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Open it' })).toHaveFocus();
});

it('keeps Esc from reaching shortcuts on the page behind', async () => {
  const behind = vi.fn();
  window.addEventListener('keydown', behind);
  try {
    render(<Opener />);
    await userEvent.click(screen.getByRole('button', { name: 'Open it' }));
    await userEvent.keyboard('{Escape}');
    expect(behind).not.toHaveBeenCalledWith(expect.objectContaining({ key: 'Escape' }));
  } finally {
    window.removeEventListener('keydown', behind);
  }
});

it('closes the incident form with Esc', async () => {
  const onClose = vi.fn();
  render(<IncidentForm geometry={{ type: 'Point', coordinates: [122.95, 14.11] }} onClose={onClose} />);
  expect(screen.getByRole('dialog', { name: 'Incident Details' })).toBeInTheDocument();
  await userEvent.keyboard('{Escape}');
  expect(onClose).toHaveBeenCalled();
});

it('closes the evacuation center form with Esc', async () => {
  useStore.setState({ isEvacuationCenterModalOpen: true, evacuationCenterTempCoords: [122.95, 14.11] });
  render(<EvacuationCenterModal />);
  expect(screen.getByRole('dialog', { name: 'Add Evacuation Center' })).toBeInTheDocument();
  await userEvent.keyboard('{Escape}');
  expect(useStore.getState().isEvacuationCenterModalOpen).toBe(false);
});

it('closes the PIN keypad with Esc and still takes typed digits', async () => {
  global.fetch = vi.fn().mockResolvedValue({ status: 401, json: async () => ({ valid: false }) }) as typeof fetch;
  useStore.setState({ isPinModalOpen: true, pinActionType: 'unlock' });
  render(<PinModal />);
  expect(screen.getByRole('dialog', { name: 'Enter PIN' })).toBeInTheDocument();
  await userEvent.keyboard('12');
  expect(screen.getByRole('button', { name: 'Remove last PIN digit' })).toBeEnabled();
  await userEvent.keyboard('{Escape}');
  expect(useStore.getState().isPinModalOpen).toBe(false);
});
