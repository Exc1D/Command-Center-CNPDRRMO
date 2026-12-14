import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SyncConflictActions } from './SyncConflictActions';

afterEach(cleanup);

it('reports a failed resolution instead of failing silently', async () => {
  const onKeepServer = vi.fn().mockRejectedValue(new Error('offline'));
  const onApplyLocal = vi.fn().mockResolvedValue(undefined);
  render(<SyncConflictActions canApplyLocal onKeepServer={onKeepServer} onApplyLocal={onApplyLocal} />);
  await userEvent.click(screen.getByRole('button', { name: 'Keep server' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not keep the server version. Try again.');
  await userEvent.click(screen.getByRole('button', { name: 'Apply local' }));
  expect(onApplyLocal).toHaveBeenCalledOnce();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('needs editing unlocked to apply the local version', () => {
  render(<SyncConflictActions canApplyLocal={false} onKeepServer={vi.fn()} onApplyLocal={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'Apply local' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Keep server' })).toBeEnabled();
});
