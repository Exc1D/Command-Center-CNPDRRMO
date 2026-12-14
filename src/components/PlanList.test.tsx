import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PlanBrowser, PlanStartScreen } from './PlanList';
import { PlanImportExport } from './PlanImportExport';
import { createPlanningScenario } from '../lib/planning';

afterEach(cleanup);

const plan = (name: string, extra: object = {}) => ({ ...createPlanningScenario(name), ...extra });

it('filters saved plans by status and search text', async () => {
  const onOpen = vi.fn();
  const plans = [
    plan('Coastal draft'),
    plan('Inland published', { publishedRevision: 2 }),
    plan('Old archive', { archivedAt: '2026-01-01T00:00:00Z' }),
  ];
  render(<PlanBrowser plans={plans} onOpen={onOpen} />);
  await userEvent.click(screen.getByText('Open another plan'));
  expect(screen.getByRole('button', { name: /Coastal draft/ })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Inland published/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'published' }));
  expect(screen.getByRole('button', { name: /Inland published/ })).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Search scenarios'), 'coastal');
  expect(screen.getByText('No plans in this view')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'draft' }));
  await userEvent.click(screen.getByRole('button', { name: /Coastal draft/ }));
  expect(onOpen).toHaveBeenCalledWith(plans[0]);
});

it('offers the PIN and resumes the latest plan from the start screen', async () => {
  const onUnlock = vi.fn();
  const onOpen = vi.fn();
  const plans = [plan('Typhoon response')];
  render(
    <PlanStartScreen
      plans={plans}
      loading={false}
      authorized={false}
      onUnlock={onUnlock}
      onNew={vi.fn()}
      onOpen={onOpen}
    />,
  );
  expect(screen.getByRole('button', { name: 'New plan' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Enter operations PIN to edit plans' }));
  await userEvent.click(screen.getByRole('button', { name: /Resume active plan/ }));
  expect(onUnlock).toHaveBeenCalled();
  expect(onOpen).toHaveBeenCalledWith(plans[0]);
});

it('hands the chosen plan file over and lets the same file be chosen again', async () => {
  const onImportPlan = vi.fn();
  const view = render(<PlanImportExport onExportPlan={vi.fn()} onImportPlan={onImportPlan} onExportMap={vi.fn()} />);
  const input = view.container.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(['{}'], 'plan.cnplan', { type: 'application/json' });
  await userEvent.upload(input, file);
  expect(onImportPlan).toHaveBeenCalledWith(file);
  expect(input.value).toBe('');
});
