import { useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { format } from 'date-fns';
import type { PlanningScenario } from '../lib/planning';

export type SavedPlan = PlanningScenario & { publishedRevision?: number | null };

/** The Plans screen shown before a plan is open: resume the latest plan, start a new one or pick a recent one. */
export function PlanStartScreen({
  plans,
  loading,
  authorized,
  onUnlock,
  onNew,
  onOpen,
}: {
  plans: SavedPlan[];
  loading: boolean;
  authorized: boolean;
  onUnlock: () => void;
  onNew: () => void;
  onOpen: (plan: SavedPlan) => void;
}) {
  const recent = plans.filter(item => !item.archivedAt).slice(0, 3);
  return (
    <aside className="planning-sidebar w-[420px] h-full bg-surface-container-low flex flex-col z-[55] border-r border-outline-variant/40">
      <div className="p-7 border-b border-outline-variant/35">
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-planning mb-2 min-h-6 pr-12">
          Operational planning
        </p>
        <h2 className="text-2xl font-display font-extrabold tracking-tight">Plans</h2>
      </div>
      <div className="flex-1 overflow-y-auto p-7 custom-scrollbar">
        {!authorized && (
          <button
            onClick={onUnlock}
            className="w-full min-h-14 px-4 rounded-xl bg-planning-container text-on-planning-container text-sm font-bold mb-5"
          >
            Enter operations PIN to edit plans
          </button>
        )}
        {recent[0] && (
          <button
            onClick={() => onOpen(recent[0])}
            className="w-full min-h-20 p-4 text-left rounded-xl bg-planning text-on-planning mb-3"
          >
            <span className="block text-xs font-bold opacity-80 mb-1">Resume active plan</span>
            <span className="block text-base font-extrabold truncate">{recent[0].name}</span>
            <span className="block text-xs opacity-75 mt-1">
              Updated {format(new Date(recent[0].updatedAt), 'MMM d, HH:mm')}
            </span>
          </button>
        )}
        <button
          disabled={!authorized}
          onClick={onNew}
          className="w-full min-h-14 px-4 rounded-xl border border-outline-variant/60 bg-surface-container-lowest text-sm font-bold disabled:opacity-45"
        >
          New plan
        </button>

        <div className="mt-7">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold">Recent plans</h3>
            <span className="text-xs text-on-surface/50">{plans.length}</span>
          </div>
          {loading && <p className="text-xs text-on-surface/55 py-4">Loading plans...</p>}
          {!loading && recent.length === 0 && <p className="text-xs text-on-surface/55 py-4">No saved plans yet.</p>}
          <div className="space-y-2">
            {recent.slice(1).map(item => (
              <button
                key={item.id}
                onClick={() => onOpen(item)}
                className="w-full min-h-14 px-3 py-2 text-left rounded-xl border border-outline-variant/40 bg-surface-container-lowest"
              >
                <span className="block text-sm font-bold truncate">{item.name}</span>
                <span className="text-[11px] text-on-surface/55">Draft version {item.draftVersion}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}

type PlanStatus = 'draft' | 'published' | 'archived';

const inStatus = (plan: SavedPlan, status: PlanStatus) => {
  if (status === 'archived') return Boolean(plan.archivedAt);
  if (status === 'published') return !plan.archivedAt && Boolean(plan.publishedRevision);
  return !plan.archivedAt && !plan.publishedRevision;
};

/** "Open another plan": search saved plans and filter them by draft, published or archived. */
export function PlanBrowser({
  plans,
  currentId,
  onOpen,
}: {
  plans: SavedPlan[];
  /** The open saved plan, highlighted in the list; undefined for a new unsaved plan. */
  currentId?: string;
  onOpen: (plan: SavedPlan) => void;
}) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<PlanStatus>('draft');
  const shown = plans.filter(item => item.name.toLowerCase().includes(query.toLowerCase()) && inStatus(item, status));
  return (
    <details className="border-t border-outline-variant/35 pt-3">
      <summary className="min-h-12 flex items-center justify-between text-sm font-bold cursor-pointer">
        Open another plan <ChevronRight size={17} />
      </summary>
      <div className="pt-2">
        <div className="relative mb-3">
          <Search size={17} className="absolute left-3 top-3.5 text-on-surface/40" />
          <input
            aria-label="Search scenarios"
            value={query}
            onChange={event => setQuery(event.target.value)}
            className="w-full h-12 pl-10 pr-3 rounded-xl border border-outline-variant/45 bg-surface-container-lowest text-sm"
            placeholder="Search plans"
          />
        </div>
        <div className="grid grid-cols-3 gap-1.5 mb-3">
          {(['draft', 'published', 'archived'] as const).map(item => (
            <button
              key={item}
              aria-pressed={status === item}
              onClick={() => setStatus(item)}
              className={`h-11 rounded-lg text-[11px] capitalize font-bold ${status === item ? 'bg-on-surface text-surface-container-lowest' : 'bg-surface-container-lowest text-on-surface/65'}`}
            >
              {item}
            </button>
          ))}
        </div>
        <div className="max-h-52 overflow-y-auto space-y-2">
          {shown.length === 0 && <p className="py-5 text-center text-xs text-on-surface/50">No plans in this view</p>}
          {shown.map(item => (
            <button
              key={item.id}
              onClick={() => onOpen(item)}
              className={`w-full min-h-14 text-left px-3 py-2 rounded-xl border text-sm ${item.id === currentId ? 'border-planning bg-planning-container text-on-planning-container font-bold' : 'border-outline-variant/35 bg-surface-container-lowest'}`}
            >
              <span className="block truncate">{item.name}</span>
              <span className="text-[11px] opacity-60">
                Draft {item.draftVersion}
                {item.publishedRevision ? `, published ${item.publishedRevision}` : ''}
              </span>
            </button>
          ))}
        </div>
      </div>
    </details>
  );
}
