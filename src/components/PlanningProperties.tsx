import { useId, type ReactNode } from 'react';
import { Lock, Unlock, X } from 'lucide-react';
import { SymbolOptions } from './SymbolOptions';
import { usePlanningStore } from '../lib/planningStore';
import type { PlanningObject } from '../lib/planning';

// Stylus-first: every control is at least 48px tall and has its own visible label.
const fieldClass =
  'block w-full min-h-12 mt-1 bg-surface-container border border-outline-variant/45 px-3 rounded-xl text-sm font-normal disabled:opacity-40';
const labelClass = 'block text-xs font-semibold mb-3';
const checkClass = 'min-h-12 flex items-center gap-3 text-sm font-semibold';
const buttonClass = 'min-h-12 px-3 bg-surface-container rounded-xl text-sm font-semibold disabled:opacity-30';

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className={labelClass}>
      <label htmlFor={id}>{label}</label>
      {children(id)}
    </div>
  );
}

export function PlanningProperties({ canEdit }: { canEdit: boolean }) {
  const scenario = usePlanningStore(state => state.history?.present);
  const selectedIds = usePlanningStore(state => state.selectedIds);
  const { updateObject, select, addObject, removeObjects } = usePlanningStore.getState();
  const selected = scenario?.objects.filter(object => selectedIds.includes(object.id)) ?? [];
  const object = selected.length === 1 ? selected[0] : null;
  if (!scenario || !object) return null;
  const canToggleLock = canEdit && !scenario.layers[object.layer].locked;
  const editable = canToggleLock && !object.locked;
  const update = (change: Partial<PlanningObject>) => updateObject(object.id, change);
  const style = (change: Partial<PlanningObject['style']>) => update({ style: { ...object.style, ...change } });
  const orders = scenario.objects.map(item => item.order);

  return (
    <div className="planning-properties absolute right-4 top-4 z-[650] w-[320px] bg-surface-container-lowest border border-outline-variant/45 rounded-2xl shadow-panel p-5 max-h-[calc(100%-7rem)] overflow-y-auto">
      <div className="flex justify-between items-center mb-4">
        <div>
          <p className="text-xs font-semibold text-tertiary mb-1">Plan contents</p>
          <h3 className="text-base font-bold">Object properties</h3>
        </div>
        <button
          className="w-12 h-12 grid place-items-center rounded-xl hover:bg-surface-container"
          aria-label="Close object properties"
          onClick={() => select([])}
        >
          <X size={20} />
        </button>
      </div>

      {object.kind === 'symbol' && (
        <Field label="Symbol type">
          {id => (
            <select
              id={id}
              disabled={!editable}
              value={object.symbolKey}
              onChange={event => update({ symbolKey: event.target.value })}
              className={fieldClass}
            >
              <SymbolOptions />
            </select>
          )}
        </Field>
      )}
      <Field label="Label">
        {id => (
          <input
            id={id}
            disabled={!editable}
            value={object.label ?? ''}
            onChange={event => update({ label: event.target.value })}
            className={fieldClass}
          />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Color">
          {id => (
            <input
              id={id}
              disabled={!editable}
              type="color"
              value={object.style.color}
              onChange={event => style({ color: event.target.value })}
              className={`${fieldClass} p-1.5`}
            />
          )}
        </Field>
        <Field label="Width">
          {id => (
            <select
              id={id}
              disabled={!editable}
              value={object.style.width}
              onChange={event => style({ width: Number(event.target.value) })}
              className={fieldClass}
            >
              <option value="2">Thin</option>
              <option value="3">Medium</option>
              <option value="6">Thick</option>
            </select>
          )}
        </Field>
      </div>
      {!['symbol', 'text'].includes(object.kind) && (
        <Field label="Line style">
          {id => (
            <select
              id={id}
              disabled={!editable}
              value={object.style.lineStyle}
              onChange={event => style({ lineStyle: event.target.value as PlanningObject['style']['lineStyle'] })}
              className={fieldClass}
            >
              <option value="solid">Solid</option>
              <option value="dashed">Dashed</option>
              <option value="dotted">Dotted</option>
            </select>
          )}
        </Field>
      )}
      {['polygon', 'rectangle', 'circle'].includes(object.kind) && (
        <Field label="Fill opacity">
          {id => (
            <input
              id={id}
              disabled={!editable}
              type="range"
              min="0"
              max="0.8"
              step="0.1"
              value={object.style.fillOpacity}
              onChange={event => style({ fillOpacity: Number(event.target.value) })}
              className="block w-full h-12 disabled:opacity-40"
            />
          )}
        </Field>
      )}
      {object.kind === 'text' && (
        <>
          <Field label="Text">
            {id => (
              <textarea
                id={id}
                disabled={!editable}
                value={object.text ?? ''}
                onChange={event => update({ text: event.target.value })}
                className={`${fieldClass} py-2`}
                rows={3}
              />
            )}
          </Field>
          <Field label="Text size">
            {id => (
              <select
                id={id}
                disabled={!editable}
                value={object.textSize ?? 'medium'}
                onChange={event => update({ textSize: event.target.value as PlanningObject['textSize'] })}
                className={`${fieldClass} capitalize`}
              >
                <option>small</option>
                <option>medium</option>
                <option>large</option>
              </select>
            )}
          </Field>
          <div className="grid grid-cols-2 gap-3 mb-3">
            <label className={checkClass}>
              <input
                className="w-5 h-5"
                disabled={!editable}
                type="checkbox"
                checked={Boolean(object.bold)}
                onChange={event => update({ bold: event.target.checked })}
              />
              Bold
            </label>
            <label className={checkClass}>
              <input
                className="w-5 h-5"
                disabled={!editable}
                type="checkbox"
                checked={Boolean(object.textBackground)}
                onChange={event => update({ textBackground: event.target.checked })}
              />
              Background
            </label>
          </div>
        </>
      )}
      {object.kind === 'symbol' && (
        <>
          <Field label="Quantity">
            {id => (
              <input
                id={id}
                disabled={!editable}
                type="number"
                min={1}
                inputMode="numeric"
                value={object.quantity ?? 1}
                onChange={event => update({ quantity: Math.max(1, Number(event.target.value)) })}
                className={fieldClass}
              />
            )}
          </Field>
          <Field label="Notes">
            {id => (
              <textarea
                id={id}
                disabled={!editable}
                value={object.notes ?? ''}
                onChange={event => update({ notes: event.target.value })}
                className={`${fieldClass} py-2`}
                rows={3}
              />
            )}
          </Field>
          <Field label="Symbol size">
            {id => (
              <select
                id={id}
                disabled={!editable}
                value={object.symbolSize ?? 'medium'}
                onChange={event => update({ symbolSize: event.target.value as PlanningObject['symbolSize'] })}
                className={`${fieldClass} capitalize`}
              >
                <option>small</option>
                <option>medium</option>
                <option>large</option>
              </select>
            )}
          </Field>
        </>
      )}
      {object.kind === 'line' && (
        <Field label="Arrows">
          {id => (
            <select
              id={id}
              disabled={!editable}
              value={object.arrows ?? 'end'}
              onChange={event => update({ arrows: event.target.value as PlanningObject['arrows'] })}
              className={fieldClass}
            >
              <option value="none">No arrows</option>
              <option value="end">End arrow</option>
              <option value="both">Both ends</option>
            </select>
          )}
        </Field>
      )}
      {['line', 'freehand', 'polygon', 'rectangle', 'circle'].includes(object.kind) && (
        <label className={checkClass}>
          <input
            className="w-5 h-5"
            disabled={!editable}
            type="checkbox"
            checked={Boolean(object.measurementPinned)}
            onChange={event => update({ measurementPinned: event.target.checked })}
          />
          Pin measurement
        </label>
      )}
      <label className={`${checkClass} mb-3`}>
        <input
          className="w-5 h-5"
          disabled={!canToggleLock}
          type="checkbox"
          checked={object.locked}
          onChange={event => update({ locked: event.target.checked })}
        />
        {object.locked ? <Lock size={16} aria-hidden /> : <Unlock size={16} aria-hidden />} Locked
      </label>
      <div className="grid grid-cols-2 gap-2 mb-2">
        <button disabled={!editable} onClick={() => update({ order: Math.max(...orders) + 1 })} className={buttonClass}>
          Bring to front
        </button>
        <button disabled={!editable} onClick={() => update({ order: Math.min(...orders) - 1 })} className={buttonClass}>
          Send to back
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button
          disabled={!editable}
          onClick={() =>
            addObject({ ...structuredClone(object), id: crypto.randomUUID(), order: scenario.objects.length })
          }
          className={buttonClass}
        >
          Duplicate
        </button>
        <button
          disabled={!editable}
          onClick={() => removeObjects([object.id])}
          className={`${buttonClass} bg-error-container text-on-error-container`}
        >
          Delete
        </button>
      </div>
    </div>
  );
}
