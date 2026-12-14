import { useState } from 'react';
import { ChevronRight, Search, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { PLANNING_SYMBOLS, type PlanningTemplate } from '../lib/planning';
import { getPlanningSymbolIcon } from '../lib/planningIcons';
import { usePlanningStore } from '../lib/planningStore';

const SYMBOL_CATEGORIES = [...new Set(PLANNING_SYMBOLS.map(symbol => symbol.category))];

/** The Map tab's symbol chooser, with symbol size and the shared symbol templates folded underneath. */
export function SymbolPicker({
  templates,
  canManageTemplates,
  onSaveTemplate,
  onDeleteTemplate,
}: {
  templates: PlanningTemplate[];
  canManageTemplates: boolean;
  onSaveTemplate: () => void;
  onDeleteTemplate: (template: PlanningTemplate) => void;
}) {
  const { tool, symbolKey, symbolSize, setSymbolKey, setSymbolSize, setStyle } = usePlanningStore(
    useShallow(state => ({
      tool: state.tool,
      symbolKey: state.symbolKey,
      symbolSize: state.symbolSize,
      setSymbolKey: state.setSymbolKey,
      setSymbolSize: state.setSymbolSize,
      setStyle: state.setStyle,
    })),
  );
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Life Safety');
  const searching = Boolean(query.trim());
  const shown = PLANNING_SYMBOLS.filter(symbol => {
    const matchesSearch = `${symbol.label} ${symbol.category}`.toLowerCase().includes(query.toLowerCase());
    return matchesSearch && (searching || symbol.category === category);
  });
  const SelectedIcon = getPlanningSymbolIcon(symbolKey);
  const applyTemplate = (template: PlanningTemplate) => {
    setStyle({ color: template.color });
    setSymbolSize(template.size);
    setSymbolKey(template.symbolKey);
  };

  return (
    <details open={tool === 'symbol'}>
      <summary className="min-h-14 flex items-center gap-3 text-sm font-bold cursor-pointer">
        <SelectedIcon size={24} aria-hidden />
        <span className="flex-1">Symbols</span>
        <ChevronRight size={17} />
      </summary>
      <div className="pt-3">
        <div className="relative mb-3">
          <Search size={17} className="absolute left-3 top-3.5 text-on-surface/40" />
          <input
            aria-label="Search DRRM symbols"
            value={query}
            onChange={event => setQuery(event.target.value)}
            className="w-full h-12 bg-surface-container-lowest border border-outline-variant/45 pl-10 pr-3 rounded-xl text-sm"
            placeholder="Search all symbols"
          />
        </div>
        {!searching && (
          <select
            aria-label="Symbol category"
            value={category}
            onChange={event => setCategory(event.target.value)}
            className="w-full h-12 mb-3 bg-surface-container-lowest border border-outline-variant/45 px-3 rounded-xl text-sm"
          >
            {SYMBOL_CATEGORIES.map(item => (
              <option key={item}>{item}</option>
            ))}
          </select>
        )}
        <div className="grid grid-cols-2 gap-2">
          {shown.map(symbol => {
            const Icon = getPlanningSymbolIcon(symbol.key);
            const selected = symbolKey === symbol.key;
            return (
              <button
                key={symbol.key}
                aria-pressed={selected}
                onClick={() => setSymbolKey(symbol.key)}
                className={`min-h-[68px] px-3 rounded-xl border flex items-center gap-3 text-left transition-colors ${selected ? 'border-planning bg-planning text-on-planning' : 'border-outline-variant/55 bg-surface-container-lowest hover:bg-surface-container'}`}
              >
                <Icon size={24} strokeWidth={2.1} className="shrink-0" />
                <span className="text-xs font-bold leading-tight">{symbol.label}</span>
              </button>
            );
          })}
        </div>
        {shown.length === 0 && (
          <p className="py-5 text-center text-xs text-on-surface/55">No symbols match that search.</p>
        )}
        <details className="mt-3">
          <summary className="min-h-11 cursor-pointer text-xs font-semibold py-3">Size and templates</summary>
          <div className="grid grid-cols-[1fr_auto] gap-2 mt-2">
            <select
              aria-label="Symbol size"
              value={symbolSize}
              onChange={event => setSymbolSize(event.target.value as typeof symbolSize)}
              className="h-12 bg-surface-container-lowest border border-outline-variant/45 px-3 rounded-xl text-sm capitalize"
            >
              <option>small</option>
              <option>medium</option>
              <option>large</option>
            </select>
            <button
              disabled={!canManageTemplates}
              onClick={onSaveTemplate}
              className="h-12 px-4 bg-surface-container-lowest border border-outline-variant/45 rounded-xl text-xs font-bold disabled:opacity-40"
            >
              Save template
            </button>
          </div>
          {templates.length > 0 && (
            <details className="mt-3">
              <summary className="min-h-11 flex items-center text-xs font-bold cursor-pointer">
                Shared symbol templates
              </summary>
              <div className="space-y-2 mt-2">
                {templates.map(template => (
                  <div key={template.id} className="flex gap-2">
                    <button
                      onClick={() => applyTemplate(template)}
                      className="flex-1 min-h-11 px-3 bg-surface-container-lowest rounded-lg text-xs text-left truncate"
                    >
                      {template.name}
                    </button>
                    <button
                      aria-label={`Delete ${template.name}`}
                      disabled={!canManageTemplates}
                      onClick={() => onDeleteTemplate(template)}
                      className="w-11 h-11 grid place-items-center bg-error-container rounded-lg disabled:opacity-40"
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </div>
            </details>
          )}
        </details>
      </div>
    </details>
  );
}
