import { ReferenceControls } from './ReferenceControls';
import { SymbolOptions } from './SymbolOptions';
import { PlanningProperties } from './PlanningProperties';
import { PlanBrowser, PlanStartScreen } from './PlanList';
import { SymbolPicker } from './SymbolPicker';
import { PlanImportExport } from './PlanImportExport';
import { askConfirm, askText } from './ConfirmDialog';
import { useOnlineStatus } from '../lib/useOnlineStatus';
import { usePlanCanEdit } from '../lib/usePlanCanEdit';
import { downloadBlob } from '../lib/download';
import { useProvinceBoundary } from '../lib/provinceBoundary';
import { useEffect, useEffectEvent, useState } from 'react';
import {
  Archive,
  BoxSelect,
  CheckCircle2,
  Circle,
  ChevronRight,
  Eraser,
  Hand,
  Lock,
  Layers3,
  MapPin,
  MousePointer2,
  Pencil,
  Pentagon,
  Redo2,
  Save,
  Send,
  Square,
  Trash2,
  Type,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { format } from 'date-fns';
import { resolveModernColors } from '../lib/resolveModernColors';
import { PlanningAPI } from '../lib/planningApi';
import {
  exportScenario,
  getSymbolTotals,
  importPlanningFile,
  PLANNING_SYMBOLS,
  validateForPublish,
  type PlanningLayer,
  type PlanningScenario,
  type PlanningTemplate,
} from '../lib/planning';
import { canApplyPlanningHistory, usePlanningStore, type PlanningTool } from '../lib/planningStore';
import { useStore } from '../lib/store';
import { useShallow } from 'zustand/react/shallow';
import { getPlanningSymbolIcon } from '../lib/planningIcons';

const TOOL_BUTTONS: Array<{ tool: PlanningTool; label: string; shortcut: string; icon: typeof MousePointer2 }> = [
  { tool: 'select', label: 'Select', shortcut: 'V', icon: MousePointer2 },
  { tool: 'box-select', label: 'Box select', shortcut: 'B', icon: BoxSelect },
  { tool: 'pan', label: 'Pan', shortcut: 'H', icon: Hand },
  { tool: 'freehand', label: 'Freehand', shortcut: 'P', icon: Pencil },
  { tool: 'line', label: 'Route / line', shortcut: 'L', icon: Send },
  { tool: 'polygon', label: 'Polygon', shortcut: 'G', icon: Pentagon },
  { tool: 'rectangle', label: 'Rectangle', shortcut: 'R', icon: Square },
  { tool: 'circle', label: 'Circle', shortcut: 'C', icon: Circle },
  { tool: 'text', label: 'Text', shortcut: 'T', icon: Type },
  { tool: 'symbol', label: 'Symbol', shortcut: 'I', icon: MapPin },
  { tool: 'eraser', label: 'Eraser', shortcut: 'E', icon: Eraser },
];

const PRIMARY_TOOL_BUTTONS = [
  { tool: 'select', label: 'Select', icon: MousePointer2 },
  { tool: 'line', label: 'Draw', icon: Pencil },
  { tool: 'symbol', label: 'Symbol', icon: MapPin },
  { tool: 'text', label: 'Note', icon: Type },
] as const;

const DRAW_TOOLS = TOOL_BUTTONS.filter(item => ['freehand', 'line', 'polygon', 'rectangle', 'circle', 'eraser'].includes(item.tool));
const DRAW_TOOL_SET = new Set<PlanningTool>(DRAW_TOOLS.map(item => item.tool));

function localDateTime(iso?: string) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

// Store actions never change identity; effects call them through the store instead of listing them as dependencies.
const planningActions = () => usePlanningStore.getState();

const confirmDiscard = () => askConfirm({ title: 'Discard unsaved changes?', message: 'The edits you have not saved will be lost.', confirmLabel: 'Discard changes', cancelLabel: 'Keep editing', tone: 'danger' });

async function refreshScenarios() {
  usePlanningStore.getState().setScenarios(await PlanningAPI.list(useStore.getState().isMapAuthorized));
}

export async function saveCurrentPlanningScenario() {
  const state = usePlanningStore.getState();
  const scenario = state.history?.present;
  if (!scenario) return;
  if (!scenario.name.trim()) {
    state.setMessage('Scenario name is required');
    return;
  }
  if (navigator.onLine && !state.temporary && !state.lockAcquired) return state.setMessage('Acquire the editing lock before saving');
  try {
  const operational = useStore.getState();
  const document = { ...scenario, mapState: {
      center: operational.mapCenter,
      zoom: operational.mapZoom,
      baseMap: operational.baseMap || 'street',
      activeFilters: operational.activeFilters,
      susceptibilityFilters: operational.activeSusceptibilityFilters,
    evacuationCentersVisible: operational.evacuationCentersVisible,
    referenceLayers: operational.referenceLayers,
    elementLayers: operational.elementLayers,
    incidentsVisible: operational.incidentsVisible,
    selectedMunicipality: operational.selectedMunicipality,
    selectedBarangay: operational.selectedBarangay,
  } };
    state.setMessage('Saving plan...');
    const result = state.temporary
      ? { scenario: await PlanningAPI.create(document), conflicted: false }
      : await PlanningAPI.save(document, state.sessionId);
    state.markSaved(result.scenario);
    state.setMessage(result.conflicted ? 'Conflict preserved as a separate draft' : 'Scenario saved');
    if (navigator.onLine) {
      try {
        await PlanningAPI.acquireLock(result.scenario.id, state.sessionId);
        state.setLockAcquired(true);
      } catch {
        state.setLockAcquired(false);
      }
    }
    await refreshScenarios();
  } catch (error) {
    state.setMessage(error instanceof Error ? error.message : 'Could not save scenario');
  }
}

async function exportMap(scenario: PlanningScenario, type: 'png' | 'pdf') {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const map = document.querySelector('.leaflet-container') as HTMLElement | null;
  if (!map) throw new Error('Map is not ready');
  const canvas = await html2canvas(map, { useCORS: true, scale: 2, onclone: resolveModernColors });
  const safeName = scenario.name.replace(/[^a-z0-9-_]+/gi, '-');
  if (type === 'png') {
    canvas.toBlob(blob => blob && downloadBlob(blob, `${safeName}.png`), 'image/png');
    return;
  }
  const pdf = new jsPDF('landscape', 'mm', 'a4');
  const totals = getSymbolTotals(scenario.objects);
  pdf.setFontSize(16);
  pdf.text(scenario.name, 10, 10);
  pdf.setFontSize(8);
  const validity = scenario.validFrom || scenario.validUntil ? `Valid: ${scenario.validFrom ?? '—'} to ${scenario.validUntil ?? '—'}` : 'No validity period';
  pdf.text(`${validity}  •  Generated ${format(new Date(), 'yyyy-MM-dd HH:mm')}  •  ${scenario.classification ?? 'Unclassified'}`, 10, 15);
  pdf.text('N ↑', 278, 15);
  pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 10, 20, 277, 165);
  pdf.setFontSize(7);
  pdf.text(`Legend: ${totals.map(total => `${PLANNING_SYMBOLS.find(symbol => symbol.key === total.symbolKey)?.label ?? total.symbolKey} × ${total.quantity}`).join('  •  ') || 'Labeled objects appear on the map'}  •  Scale shown on map`, 10, 192, { maxWidth: 277 });
  pdf.save(`${safeName}.pdf`);
}

export function PlanningSidebar() {
  const planning = usePlanningStore(useShallow(state => ({ history: state.history, dirty: state.dirty, lockAcquired: state.lockAcquired, message: state.message, scenarios: state.scenarios, sessionId: state.sessionId, style: state.style, symbolKey: state.symbolKey, symbolSize: state.symbolSize, temporary: state.temporary, edit: state.edit, load: state.load, newBoard: state.newBoard, setLockAcquired: state.setLockAcquired, setMessage: state.setMessage })));
  const operational = useStore(useShallow(state => ({ isMapAuthorized: state.isMapAuthorized, openPinModal: state.openPinModal, applyPlanningMapState: state.applyPlanningMapState })));
  const [sidebarTab, setSidebarTab] = useState<'brief' | 'map' | 'review'>('brief');
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [templates, setTemplates] = useState<PlanningTemplate[]>([]);
  const province = useProvinceBoundary();
  const online = useOnlineStatus();
  const canEdit = usePlanCanEdit();
  const isMapAuthorized = operational.isMapAuthorized;
  const scenario = planning.history?.present;

  useEffect(() => {
    const { setMessage } = planningActions();
    refreshScenarios().catch(() => setMessage('Saved plans could not be loaded')).finally(() => setLoadingPlans(false));
    PlanningAPI.templates(isMapAuthorized).then(setTemplates).catch(() => setMessage('Shared templates could not be loaded'));
  }, [isMapAuthorized]);

  const reportError = (fallback: string) => (error: unknown) => planning.setMessage(error instanceof Error ? error.message : fallback);
  const unlock = () => operational.openPinModal('unlock');

  const openScenario = async (next: PlanningScenario) => {
    if (planning.dirty && !await confirmDiscard()) return;
    planning.load(next);
    setSidebarTab('brief');
    operational.applyPlanningMapState(next.mapState);
    if (operational.isMapAuthorized && navigator.onLine) {
      try {
        await PlanningAPI.acquireLock(next.id, planning.sessionId);
        planning.setLockAcquired(true);
      } catch (error) {
        const locked = (error as { response?: { status?: number } }).response?.status === 409;
        if (locked && await askConfirm({ title: 'Another planner is editing this plan', message: 'Taking over the edit lock can discard their unsaved work. Choose “View only” to open it read-only with their live preview.', confirmLabel: 'Take over editing', cancelLabel: 'View only', tone: 'danger' })) {
          try { await PlanningAPI.acquireLock(next.id, planning.sessionId, true); planning.setLockAcquired(true); }
          catch { planning.setMessage('Could not take over the edit lock'); }
        } else planning.setMessage(locked ? 'Opened read-only with the live preview' : 'Opened offline without an edit lock');
      }
    }
  };

  const startNewPlan = async () => {
    if (planning.dirty && !await confirmDiscard()) return;
    planning.newBoard();
    setSidebarTab('brief');
  };

  const saveTemplate = async () => {
    const name = await askText({ title: 'Save symbol template', message: 'Saves the current symbol, color and size so every planner can reuse them.', confirmLabel: 'Save template', field: { label: 'Template name', placeholder: 'Example: Rescue team staging' } });
    if (!name) return;
    const { symbolKey, style, symbolSize } = planningActions();
    const template: PlanningTemplate = { id: crypto.randomUUID(), name, symbolKey, color: style.color, size: symbolSize, updatedAt: new Date().toISOString() };
    try {
      await PlanningAPI.saveTemplate(template);
      setTemplates(await PlanningAPI.templates(true));
    } catch (error) { reportError('Could not save template')(error); }
  };

  const deleteTemplate = async (template: PlanningTemplate) => {
    if (!await askConfirm({ title: 'Delete this template?', message: `“${template.name}” will be removed for every planner.`, confirmLabel: 'Delete template', tone: 'danger' })) return;
    try {
      await PlanningAPI.deleteTemplate(template.id);
      setTemplates(await PlanningAPI.templates(true));
    } catch (error) { reportError('Could not delete template')(error); }
  };

  if (!scenario) return <PlanStartScreen plans={planning.scenarios} loading={loadingPlans} authorized={isMapAuthorized} onUnlock={unlock} onNew={planning.newBoard} onOpen={openScenario} />;

  const updateMetadata = (change: Partial<PlanningScenario>) => planning.edit(current => ({ ...current, ...change }));
  const setLayerFlag = (layer: PlanningLayer, flag: 'visible' | 'locked', value: boolean) =>
    planning.edit(current => ({ ...current, layers: { ...current.layers, [layer]: { ...current.layers[layer], [flag]: value } } }));

  // Starts the next event from this plan: a new unsaved draft with the same map work but no dates.
  const duplicatePlan = () => {
    planning.load({ ...structuredClone(scenario), id: crypto.randomUUID(), name: `Copy of ${scenario.name}`.slice(0, 120), draftVersion: 0, archivedAt: undefined, validFrom: undefined, validUntil: undefined, updatedAt: new Date().toISOString() }, true);
    planning.setMessage('Copied as a new draft. Set its start and end times, then save.');
    setSidebarTab('brief');
  };

  const exportPlanFile = () => downloadBlob(new Blob([exportScenario(scenario, templates)], { type: 'application/json' }), `${scenario.name.replace(/\W+/g, '-')}.cnplan`);

  const exportMapImage = (type: 'png' | 'pdf') => {
    const label = type === 'png' ? 'Map PNG' : 'Briefing PDF';
    exportMap(scenario, type).catch(error => { console.warn(`${label} export failed`, error); planning.setMessage(`${label} export failed. Try again.`); });
  };

  const importPlan = async (file: File) => {
    try {
      if (!province) throw new Error('Province boundary is still loading');
      const imported = importPlanningFile(await file.text(), province);
      planning.load(imported.scenario, true);
      setSidebarTab('brief');
      if (isMapAuthorized) {
        await Promise.all(imported.templates.map(template => PlanningAPI.saveTemplate(template)));
        setTemplates(await PlanningAPI.templates(true));
      } else setTemplates(current => [...new Map([...current, ...imported.templates].map(template => [template.id, template])).values()]);
      const count = imported.templates.length;
      planning.setMessage(`Imported as a new draft${count ? ` with ${count} template${count === 1 ? '' : 's'}` : ''}`);
    } catch (error) { reportError('The plan file is not valid')(error); }
  };

  const toggleArchive = async () => {
    if (!scenario.archivedAt && !await askConfirm({ title: 'Archive this plan?', message: 'It moves to the Archived list. You can restore it later.', confirmLabel: 'Archive plan' })) return;
    planning.edit(current => ({ ...current, archivedAt: current.archivedAt ? undefined : new Date().toISOString() }));
    await saveCurrentPlanningScenario();
  };

  const deletePlan = async () => {
    const typed = await askText({ title: 'Delete this plan permanently?', message: 'Every draft and published revision of this plan is removed. This cannot be undone.', confirmLabel: 'Delete plan', tone: 'danger', field: { label: `Type “${scenario.name}” to confirm`, mustEqual: scenario.name } });
    if (typed === null) return;
    try {
      await PlanningAPI.remove(scenario, planning.sessionId);
      planning.newBoard();
      setSidebarTab('brief');
      await refreshScenarios();
    } catch (error) { reportError('The plan could not be deleted')(error); }
  };

  const validation = validateForPublish(scenario);
  const unlabeledObjects = scenario.objects.filter(object => object.kind !== 'text' && !object.label?.trim()).length;
  const resourceTotal = getSymbolTotals(scenario.objects).reduce((total, item) => total + item.quantity, 0);
  const readiness = [
    { label: 'Plan name', tab: 'brief' as const, complete: Boolean(scenario.name.trim() && scenario.name !== 'Untitled Plan') },
    { label: 'Objective', tab: 'brief' as const, complete: Boolean(scenario.notes.trim()) },
    { label: 'Operational period', tab: 'brief' as const, complete: Boolean(scenario.validFrom && scenario.validUntil) },
    { label: 'Mapped items', tab: 'map' as const, complete: scenario.objects.length > 0 },
    { label: 'Classification', tab: 'brief' as const, complete: Boolean(scenario.classification) },
  ];
  const canPublish = !planning.temporary && canEdit && online && !planning.dirty && validation.errors.length === 0;
  const publishBlockers = [
    ...(!operational.isMapAuthorized ? ['Enter the operations PIN to edit this plan'] : []),
    ...(operational.isMapAuthorized && !planning.temporary && !planning.lockAcquired && online ? ['Acquire the editing lock before publishing'] : []),
    ...(!online ? ['Reconnect before publishing'] : []),
    ...(planning.dirty ? ['Save the latest changes before publishing'] : []),
    ...validation.errors,
  ];

  const publish = async () => {
    if (!canPublish || publishing) return;
    if (validation.warnings.length && !await askConfirm({ title: 'Publish with warnings?', message: validation.warnings.join('\n'), confirmLabel: 'Publish anyway', cancelLabel: 'Go back' })) return;
    setPublishing(true);
    try {
      const published = await PlanningAPI.publish(scenario.id, planning.sessionId);
      planning.setMessage(`Revision ${published.revision} published. The approved plan is available on the operational map.`);
      await refreshScenarios();
    } catch (error) {
      reportError('The plan could not be published')(error);
    } finally { setPublishing(false); }
  };

  return (
    <aside className="planning-sidebar w-[392px] h-full bg-surface-container-low flex flex-col z-[55] border-r border-outline-variant/40">
      <div className="p-5 pb-4 border-b border-outline-variant/35">
        <div className="flex items-start justify-between gap-4 mb-4 pr-12">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-planning mb-1">Operational plan</p>
            <h2 className="text-xl font-display font-extrabold tracking-tight truncate max-w-56">{scenario.name || 'Untitled Plan'}</h2>
          </div>
          <div className="flex shrink-0 -mr-2">
          {/* Starts the next event from this plan: a new unsaved draft with the same map work but no dates. */}
          <button className="min-h-11 px-2.5 rounded-lg text-xs font-semibold text-on-surface/65 hover:bg-surface-container hover:text-on-surface" onClick={duplicatePlan}>Duplicate</button>
          <button className="min-h-11 px-2.5 rounded-lg text-xs font-semibold text-on-surface/65 hover:bg-surface-container hover:text-on-surface" onClick={startNewPlan}>New</button>
          </div>
        </div>

        {!operational.isMapAuthorized && <button onClick={unlock} className="w-full min-h-12 px-4 rounded-xl bg-planning-container text-on-planning-container text-sm font-bold mb-3">Enter operations PIN to edit this plan</button>}

        <div className="grid grid-cols-3 gap-1.5 mt-4" role="tablist" aria-label="Planning panel">
          {([['brief', '1 Brief'], ['map', '2 Map'], ['review', '3 Review']] as const).map(([tab, label]) => <button key={tab} type="button" role="tab" aria-selected={sidebarTab === tab} onClick={() => setSidebarTab(tab)} className={`h-11 rounded-lg text-xs font-bold transition-colors ${sidebarTab === tab ? 'bg-on-surface text-surface-container-lowest' : 'bg-surface-container text-on-surface/70 hover:bg-surface-container-high'}`}>{label}</button>)}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 custom-scrollbar">
        {sidebarTab === 'brief' && <div className="space-y-5">
          <section>
            <label className="block text-xs font-semibold mb-4" htmlFor="scenario-name">Plan name<input id="scenario-name" disabled={!canEdit} value={scenario.name} maxLength={120} onChange={event => updateMetadata({ name: event.target.value })} className="mt-1.5 w-full h-12 bg-surface-container-lowest border border-outline-variant/50 px-3 rounded-xl text-base font-semibold" placeholder="Example: Pre-emptive evacuation, District 2" /></label>
            <label className="block text-xs font-semibold mb-4">Operational objective<textarea disabled={!canEdit} value={scenario.notes} maxLength={4000} onChange={event => updateMetadata({ notes: event.target.value })} className="mt-1.5 w-full bg-surface-container-lowest border border-outline-variant/45 p-3 rounded-xl text-sm resize-none font-normal" rows={3} placeholder="Evacuate coastal residents to designated centers" /></label>
            <label className="block text-xs font-semibold mb-4">Starts<input disabled={!canEdit} aria-label="Valid from" type="datetime-local" value={localDateTime(scenario.validFrom)} onChange={event => updateMetadata({ validFrom: event.target.value ? new Date(event.target.value).toISOString() : undefined })} className="mt-1.5 w-full h-12 bg-surface-container-lowest border border-outline-variant/45 px-3 rounded-xl text-sm font-normal" /></label>
            <label className="block text-xs font-semibold mb-4">Ends<input disabled={!canEdit} aria-label="Valid until" type="datetime-local" value={localDateTime(scenario.validUntil)} onChange={event => updateMetadata({ validUntil: event.target.value ? new Date(event.target.value).toISOString() : undefined })} className="mt-1.5 w-full h-12 bg-surface-container-lowest border border-outline-variant/45 px-3 rounded-xl text-sm font-normal" /></label>
            <label className="block text-xs font-semibold">Information classification<select disabled={!canEdit} aria-label="Classification" value={scenario.classification ?? ''} onChange={event => updateMetadata({ classification: event.target.value ? event.target.value as PlanningScenario['classification'] : undefined })} className="mt-1.5 w-full h-12 bg-surface-container-lowest border border-outline-variant/45 px-3 rounded-xl text-sm font-normal">
              <option value="">Choose classification</option><option>Internal</option><option>Restricted</option><option>Public</option>
            </select></label>
          </section>

          <PlanBrowser plans={planning.scenarios} currentId={planning.temporary ? undefined : scenario.id} onOpen={openScenario} />
        </div>}

        {sidebarTab === 'map' && <div className="space-y-6">
          <SymbolPicker templates={templates} canManageTemplates={isMapAuthorized} onSaveTemplate={saveTemplate} onDeleteTemplate={deleteTemplate} />

          <details className="border-t border-outline-variant/35 pt-3">
            <summary className="min-h-12 flex items-center justify-between text-sm font-bold cursor-pointer"><span className="flex items-center gap-2"><Layers3 size={17} /> Map reference and layers</span><ChevronRight size={17} /></summary>
            <div className="pt-3 space-y-4">
              <ReferenceControls />
              <div className="space-y-2">
                {(Object.keys(scenario.layers) as PlanningLayer[]).map(layer => (
                  <div key={layer} className="min-h-14 flex items-center gap-3 bg-surface-container-lowest border border-outline-variant/35 rounded-xl px-3 text-sm">
                    <input className="w-5 h-5" disabled={!canEdit} aria-label={`Show ${layer}`} type="checkbox" checked={scenario.layers[layer].visible} onChange={event => setLayerFlag(layer, 'visible', event.target.checked)} />
                    <span className="flex-1 capitalize font-semibold">{layer}</span>
                    <label className="min-h-11 flex items-center gap-2 px-2 text-xs">
                      <input className="w-5 h-5" disabled={!canEdit} aria-label={`Lock ${layer}`} type="checkbox" checked={scenario.layers[layer].locked} onChange={event => setLayerFlag(layer, 'locked', event.target.checked)} />
                      <Lock size={15} /> Lock
                    </label>
                  </div>
                ))}
              </div>

            </div>
          </details>
        </div>}

        {sidebarTab === 'review' && <div className="space-y-6">
          <section>
            <h3 className="text-base font-bold mb-4">Ready to publish</h3>
            <div className="divide-y divide-outline-variant/35 border-y border-outline-variant/35">{readiness.map(item => <button key={item.label} onClick={() => setSidebarTab(item.tab)} className="w-full min-h-12 flex items-center gap-3 py-2 text-sm text-left hover:bg-surface-container">{item.complete ? <CheckCircle2 size={20} aria-hidden className="text-success" /> : <Circle size={20} aria-hidden className="text-on-surface/40" />}<span className="flex-1">{item.label}<span className="sr-only">{item.complete ? ', complete' : ', missing'}</span></span><ChevronRight size={16} aria-hidden /></button>)}</div>
            {publishBlockers.length > 0 && <div className="mt-4 p-3 rounded-xl bg-planning-container text-on-planning-container"><p className="text-xs font-bold mb-1">Complete before publishing</p><ul className="text-xs leading-relaxed list-disc pl-4">{publishBlockers.map(error => <li key={error}>{error}</li>)}</ul></div>}
            {unlabeledObjects > 0 && <p className="mt-3 text-xs leading-relaxed text-on-surface/60">{unlabeledObjects} mapped {unlabeledObjects === 1 ? 'item needs' : 'items need'} an assignment label before handoff.</p>}
          </section>

          <section className="border-t border-outline-variant/35 pt-5">
            <h3 className="text-sm font-bold mb-3">Plan summary</h3>
            <dl className="space-y-3 text-sm">
              {([
                ['Mapped actions', scenario.objects.length],
                ['Resource quantity', resourceTotal],
                ['Draft version', scenario.draftVersion],
                ['Last saved', planning.temporary ? 'Not saved' : format(new Date(scenario.updatedAt), 'MMM d, HH:mm')],
              ] as const).map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4"><dt className="text-on-surface/55">{label}</dt><dd className="font-bold">{value}</dd></div>
              ))}
            </dl>
          </section>

          <PlanImportExport onExportPlan={exportPlanFile} onImportPlan={importPlan} onExportMap={exportMapImage} />

          {!planning.temporary && <section className="grid grid-cols-2 gap-2 border-t border-outline-variant/35 pt-5">
            <button disabled={!canEdit} onClick={toggleArchive} className="h-12 bg-surface-container-lowest border border-outline-variant/40 rounded-xl text-xs font-bold disabled:opacity-40"><Archive size={15} className="inline mr-2" />{scenario.archivedAt ? 'Restore plan' : 'Archive plan'}</button>
            <button disabled={!canEdit} onClick={deletePlan} className="h-12 bg-error-container text-on-error-container rounded-xl text-xs font-bold disabled:opacity-40"><Trash2 size={15} className="inline mr-2" />Delete plan</button>
          </section>}
        </div>}
      </div>

      <div className="p-4 border-t border-outline-variant/35 bg-surface-container-low space-y-3">
        {planning.message && <button aria-live="polite" onClick={() => planning.setMessage(null)} className="w-full min-h-11 text-left text-xs px-3 py-2 bg-planning-container text-on-planning-container rounded-xl flex items-center justify-between gap-3">{planning.message}<X size={16} className="shrink-0" /></button>}
        <div className="grid grid-cols-2 gap-2">
          <button disabled={!canEdit} onClick={saveCurrentPlanningScenario} className="h-13 bg-tertiary text-on-tertiary rounded-xl text-sm font-bold disabled:opacity-40"><Save size={18} className="inline mr-2" />Save plan</button>
          {sidebarTab === 'brief' && <button onClick={() => setSidebarTab('map')} className="h-13 btn-planning text-sm font-bold">Map response <ChevronRight size={18} className="inline ml-1" /></button>}
          {sidebarTab === 'map' && <button onClick={() => setSidebarTab('review')} className="h-13 btn-planning text-sm font-bold">Review plan <ChevronRight size={18} className="inline ml-1" /></button>}
          {sidebarTab === 'review' && <button disabled={!canPublish || publishing} onClick={publish} aria-label="Publish plan" title={publishBlockers[0] ?? 'Publish plan'} className="h-13 btn-planning text-sm font-bold disabled:opacity-40"><Upload size={18} className="inline mr-2" />{publishing ? 'Publishing...' : 'Publish plan'}</button>}
        </div>
      </div>
    </aside>
  );
}

export function PlanningOverlay() {
  const planning = usePlanningStore(useShallow(state => ({ history: state.history, dirty: state.dirty, temporary: state.temporary, lockAcquired: state.lockAcquired, sessionId: state.sessionId, tool: state.tool, style: state.style, symbolKey: state.symbolKey, smoothing: state.smoothing, eraserSize: state.eraserSize, undo: state.undo, redo: state.redo, setTool: state.setTool, setStyle: state.setStyle, setSmoothing: state.setSmoothing, setEraserSize: state.setEraserSize, setSymbolKey: state.setSymbolKey })));
  const [drawMenuOpen, setDrawMenuOpen] = useState(false);
  const online = useOnlineStatus();
  const scenario = planning.history?.present;
  const canEdit = usePlanCanEdit();
  const canUndo = Boolean(scenario && canApplyPlanningHistory(scenario, planning.history?.past.at(-1)));
  const canRedo = Boolean(scenario && canApplyPlanningHistory(scenario, planning.history?.future[0]));

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!usePlanningStore.getState().dirty) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, []);

  // Shortcuts read the latest edit rights through an effect event, so the listener is attached once.
  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    const { redo, undo, setTool, removeObjects, selectedIds } = planningActions();
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); if (canEdit) saveCurrentPlanningScenario(); return; }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); if (canEdit && (event.shiftKey ? canRedo : canUndo)) { if (event.shiftKey) redo(); else undo(); } return; }
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable="true"]'))) return;
    if (event.key === 'Escape') setTool('select');
    const tool = TOOL_BUTTONS.find(item => item.shortcut.toLowerCase() === event.key.toLowerCase())?.tool;
    if (tool && (canEdit || tool === 'pan' || tool === 'select')) setTool(tool);
    if (canEdit && (event.key === 'Delete' || event.key === 'Backspace')) removeObjects(selectedIds);
  });
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => onShortcut(event);
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);

  const scenarioId = scenario?.id;
  const { temporary, lockAcquired, dirty, sessionId } = planning;

  useEffect(() => {
    if (!scenarioId || temporary || lockAcquired) return;
    return PlanningAPI.subscribe(scenarioId, event => {
      if (['snapshot', 'preview', 'saved'].includes(event.type)) planningActions().showPreview(JSON.parse(event.data));
      if (event.type === 'deleted') planningActions().newBoard();
    });
  }, [scenarioId, temporary, lockAcquired]);

  useEffect(() => {
    if (!scenario || !dirty || !lockAcquired || !online) return;
    const timer = setTimeout(() => PlanningAPI.preview(scenario, sessionId).catch(() => planningActions().setLockAcquired(false)), 500);
    return () => clearTimeout(timer);
  }, [scenario, dirty, lockAcquired, sessionId, online]);

  useEffect(() => {
    if (!scenarioId || !lockAcquired || !online) return;
    const timer = setInterval(() => PlanningAPI.acquireLock(scenarioId, sessionId).catch(() => planningActions().setLockAcquired(false)), 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, [scenarioId, lockAcquired, sessionId, online]);

  if (!scenario) return null;

  const drawActive = DRAW_TOOL_SET.has(planning.tool);
  const SelectedSymbolIcon = getPlanningSymbolIcon(planning.symbolKey);

  return (
    <>
      {/* A quiet status label: it should be readable when looked for, not compete with the map. */}
      <div role="status" className="planning-mode-status absolute top-4 left-4 z-[700] bg-surface-container-lowest/70 backdrop-blur-sm text-on-surface/70 rounded-full px-2.5 h-7 flex items-center gap-1.5 text-[11px] font-medium">
        <span className={`w-1.5 h-1.5 rounded-full ${planning.dirty ? 'bg-planning' : planning.temporary ? 'bg-on-surface/40' : canEdit ? 'bg-success' : 'bg-tertiary'}`} />
        {planning.dirty ? 'Changes need saving' : planning.temporary ? 'New plan, not saved' : canEdit ? 'Saved plan' : 'Live view only'}
      </div>
      {planning.tool === 'symbol' && <div className="absolute bottom-[104px] left-1/2 -translate-x-1/2 z-[699] w-[520px] max-w-[calc(100%-2rem)] bg-surface-container-lowest border border-outline-variant/45 rounded-2xl shadow-panel p-4">
        <div className="flex items-center gap-3">
          <SelectedSymbolIcon size={28} aria-hidden className="shrink-0 text-planning" />
          <label className="flex-1 min-w-0 text-xs font-bold">Symbol
            <select aria-label="Planning symbol" disabled={!canEdit || scenario.layers.symbols.locked} value={planning.symbolKey} onChange={event => planning.setSymbolKey(event.target.value)} className="block w-full min-h-12 mt-1 bg-surface-container border border-outline-variant/45 px-3 rounded-xl text-sm font-semibold disabled:opacity-40"><SymbolOptions /></select>
          </label>
        </div>
        <p className="text-xs text-on-surface/65 mt-3">Click the map to place. Esc to cancel.</p>
      </div>}
      {planning.tool !== 'symbol' && (drawMenuOpen || drawActive) && <div className="absolute bottom-[104px] left-1/2 -translate-x-1/2 z-[699] bg-surface-container-lowest border border-outline-variant/45 rounded-2xl shadow-panel p-3 max-w-[calc(100%-2rem)]">
        <div className="flex items-center gap-2 overflow-x-auto planning-tool-dock">
          {DRAW_TOOLS.map(({ tool, label, shortcut, icon: Icon }) => {
            const eraserLocked = tool === 'eraser' && Object.values(scenario.layers).every(item => item.locked);
            return <button key={tool} disabled={!canEdit || scenario.layers.drawings.locked || eraserLocked} title={`${label} (${shortcut})`} onClick={() => planning.setTool(tool)} className={`min-w-[76px] h-12 px-2 rounded-xl flex items-center justify-center gap-2 shrink-0 text-xs font-bold disabled:opacity-30 transition-colors ${planning.tool === tool ? 'bg-planning text-on-planning' : 'bg-surface-container hover:bg-surface-container-high'}`}><Icon size={18} /><span>{label}</span></button>;
          })}
          <span className="w-px h-9 bg-outline-variant/50 mx-1 shrink-0" />
          {planning.tool !== 'eraser' && <><input aria-label="Drawing color" title="Drawing color" type="color" value={planning.style.color} onChange={event => planning.setStyle({ color: event.target.value })} className="w-12 h-12 p-2 bg-surface-container rounded-xl shrink-0" /><select aria-label="Line style" value={planning.style.lineStyle} onChange={event => planning.setStyle({ lineStyle: event.target.value as typeof planning.style.lineStyle })} className="h-12 text-xs font-semibold bg-surface-container rounded-xl px-3 shrink-0"><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select><select aria-label="Line width" value={planning.style.width} onChange={event => planning.setStyle({ width: Number(event.target.value) })} className="h-12 text-xs font-semibold bg-surface-container rounded-xl px-3 shrink-0"><option value="2">Thin</option><option value="3">Medium</option><option value="6">Thick</option></select></>}
          {planning.tool === 'freehand' && <select aria-label="Smoothing" value={planning.smoothing} onChange={event => planning.setSmoothing(event.target.value as typeof planning.smoothing)} className="h-12 text-xs font-semibold bg-surface-container rounded-xl px-3 shrink-0"><option value="off">No smoothing</option><option value="low">Low smoothing</option><option value="high">High smoothing</option></select>}
          {planning.tool === 'eraser' && <select aria-label="Eraser size" value={planning.eraserSize} onChange={event => planning.setEraserSize(event.target.value as typeof planning.eraserSize)} className="h-12 text-xs font-semibold bg-surface-container rounded-xl px-3 shrink-0"><option value="small">Small eraser</option><option value="medium">Medium eraser</option><option value="large">Large eraser</option></select>}
        </div>
      </div>}
      <div className="planning-tool-dock absolute bottom-5 left-1/2 -translate-x-1/2 z-[700] bg-surface-container-lowest border border-outline-variant/45 rounded-2xl shadow-panel p-2 flex gap-1.5 max-w-[calc(100%-2rem)] overflow-x-auto">
        {PRIMARY_TOOL_BUTTONS.map(({ tool, label, icon: Icon }) => {
          const layer: PlanningLayer | null = tool === 'symbol' ? 'symbols' : tool === 'text' ? 'labels' : tool === 'line' ? 'drawings' : null;
          const active = tool === 'line' ? drawActive : planning.tool === tool;
          return <button key={tool} disabled={(!canEdit && tool !== 'select') || Boolean(layer && scenario.layers[layer].locked)} onClick={() => {
            if (tool === 'line') { setDrawMenuOpen(true); planning.setTool('line'); }
            else { setDrawMenuOpen(false); planning.setTool(tool); }
          }} aria-pressed={active} className={`min-w-[88px] h-[62px] px-3 rounded-xl flex items-center gap-3 shrink-0 text-left disabled:opacity-30 transition-colors ${active ? 'bg-planning text-on-planning' : 'hover:bg-surface-container text-on-surface/75'}`}><Icon size={21} className="shrink-0" /><span className="text-xs font-extrabold">{label}</span></button>;
        })}
        <span className="w-px bg-outline-variant/50 mx-1 shrink-0" />
        <button title="Undo (Ctrl/Cmd+Z)" disabled={!canEdit || !canUndo} onClick={planning.undo} className="w-[52px] h-[62px] rounded-xl flex flex-col gap-1 items-center justify-center shrink-0 disabled:opacity-30 hover:bg-surface-container"><Undo2 size={20} /><span className="text-[10px] font-bold">Undo</span></button>
        <button title="Redo (Ctrl/Cmd+Shift+Z)" disabled={!canEdit || !canRedo} onClick={planning.redo} className="w-[52px] h-[62px] rounded-xl flex flex-col gap-1 items-center justify-center shrink-0 disabled:opacity-30 hover:bg-surface-container"><Redo2 size={20} /><span className="text-[10px] font-bold">Redo</span></button>
      </div>
      <PlanningProperties canEdit={canEdit} />
    </>
  );
}
