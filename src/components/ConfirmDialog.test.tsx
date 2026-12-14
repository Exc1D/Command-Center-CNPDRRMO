import { afterEach, expect, it } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmHost, askConfirm, askText } from './ConfirmDialog';

afterEach(cleanup);

it('resolves true only from the confirm button and false from Cancel or Esc', async () => {
  render(<ConfirmHost />);
  let answer!: Promise<boolean>;
  act(() => {
    answer = askConfirm({
      title: 'Delete center?',
      message: 'Cannot be undone.',
      confirmLabel: 'Delete center',
      tone: 'danger',
    });
  });
  const dialog = screen.getByRole('dialog', { name: 'Delete center?' });
  expect(dialog).toHaveTextContent('Cannot be undone.');
  // The safe choice has focus, so a stray Enter does not delete.
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Delete center' }));
  await expect(answer).resolves.toBe(true);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  act(() => {
    answer = askConfirm({ title: 'Discard?', confirmLabel: 'Discard', cancelLabel: 'Keep editing' });
  });
  await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
  await expect(answer).resolves.toBe(false);

  act(() => {
    answer = askConfirm({ title: 'Discard?', confirmLabel: 'Discard' });
  });
  await userEvent.keyboard('{Escape}');
  await expect(answer).resolves.toBe(false);
});

it('collects trimmed text and keeps confirm disabled until something is typed', async () => {
  render(<ConfirmHost />);
  let answer!: Promise<string | null>;
  act(() => {
    answer = askText({
      title: 'Save symbol template',
      confirmLabel: 'Save template',
      field: { label: 'Template name' },
    });
  });
  const save = screen.getByRole('button', { name: 'Save template' });
  expect(save).toBeDisabled();
  expect(screen.getByLabelText('Template name')).toHaveFocus();
  await userEvent.type(screen.getByLabelText('Template name'), '  Rescue staging  {Enter}');
  await expect(answer).resolves.toBe('Rescue staging');
});

it('requires the exact name for type-to-confirm deletes', async () => {
  render(<ConfirmHost />);
  let answer!: Promise<string | null>;
  act(() => {
    answer = askText({
      title: 'Delete plan?',
      confirmLabel: 'Delete plan',
      tone: 'danger',
      field: { label: 'Type “Typhoon Ofel” to confirm', mustEqual: 'Typhoon Ofel' },
    });
  });
  const field = screen.getByLabelText('Type “Typhoon Ofel” to confirm');
  await userEvent.type(field, 'typhoon ofel');
  expect(screen.getByRole('button', { name: 'Delete plan' })).toBeDisabled();
  await userEvent.clear(field);
  await userEvent.type(field, 'Typhoon Ofel');
  await userEvent.click(screen.getByRole('button', { name: 'Delete plan' }));
  await expect(answer).resolves.toBe('Typhoon Ofel');
});

it('treats an unanswered question as cancelled when a newer one replaces it', async () => {
  render(<ConfirmHost />);
  let first!: Promise<boolean>;
  act(() => {
    first = askConfirm({ title: 'First', confirmLabel: 'Yes' });
  });
  act(() => {
    void askConfirm({ title: 'Second', confirmLabel: 'Yes' });
  });
  await expect(first).resolves.toBe(false);
  expect(screen.getByRole('dialog', { name: 'Second' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
});
