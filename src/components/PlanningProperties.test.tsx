import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PlanningProperties } from './PlanningProperties';
import { createPlanningScenario, DEFAULT_PLANNING_STYLE, type PlanningObject } from '../lib/planning';
import { usePlanningStore } from '../lib/planningStore';

afterEach(() => {
  cleanup();
  usePlanningStore.setState(usePlanningStore.getInitialState());
});

const place = (objects: PlanningObject[]) => {
  const scenario = createPlanningScenario('Properties');
  scenario.objects = objects;
  usePlanningStore.getState().load(scenario, true);
  usePlanningStore.getState().select([objects[0].id]);
};
const base = { layer: 'symbols' as const, style: { ...DEFAULT_PLANNING_STYLE }, locked: false };

it('labels every symbol control and keeps targets large', () => {
  place([
    {
      ...base,
      id: 'a',
      kind: 'symbol',
      coordinates: [[122.9, 14.1]],
      order: 0,
      symbolKey: 'evacuation-center',
      quantity: 2,
    },
  ]);
  render(<PlanningProperties canEdit />);
  for (const name of ['Symbol type', 'Label', 'Color', 'Width', 'Quantity', 'Notes', 'Symbol size', 'Locked']) {
    expect(screen.getByLabelText(name)).toBeInTheDocument();
  }
  for (const button of screen.getAllByRole('button')) expect(button.className).toMatch(/min-h-12|h-12/);
});

it('labels line controls and moves objects to the front or back of the stack', async () => {
  place([
    {
      ...base,
      id: 'route',
      kind: 'line',
      layer: 'drawings',
      coordinates: [
        [122.9, 14.1],
        [123, 14.2],
      ],
      order: 1,
    },
    {
      ...base,
      id: 'other',
      kind: 'line',
      layer: 'drawings',
      coordinates: [
        [122.9, 14.1],
        [123, 14.2],
      ],
      order: 5,
    },
  ]);
  render(<PlanningProperties canEdit />);
  expect(screen.getByLabelText('Line style')).toBeInTheDocument();
  expect(screen.getByLabelText('Arrows')).toBeInTheDocument();
  expect(screen.getByLabelText('Pin measurement')).toBeInTheDocument();
  const order = () => usePlanningStore.getState().history!.present.objects.find(object => object.id === 'route')!.order;
  await userEvent.click(screen.getByRole('button', { name: 'Bring to front' }));
  expect(order()).toBe(6);
  await userEvent.click(screen.getByRole('button', { name: 'Send to back' }));
  expect(order()).toBe(4);
});

it('labels text controls', () => {
  place([{ ...base, id: 't', kind: 'text', layer: 'labels', coordinates: [[122.9, 14.1]], order: 0, text: 'Staging' }]);
  render(<PlanningProperties canEdit />);
  expect(screen.getByLabelText('Text')).toHaveValue('Staging');
  expect(screen.getByLabelText('Text size')).toBeInTheDocument();
  expect(screen.getByLabelText('Bold')).toBeInTheDocument();
});
