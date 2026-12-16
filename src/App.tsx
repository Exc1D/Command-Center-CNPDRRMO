import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useStore } from "./lib/store";
import { MapSearch } from "./components/Search";
import { AlertStatusChip, loadAlertStatus } from "./components/AlertStatus";
import { initialWallMode, setWallMode, ShortcutsDialog, useMonitorShortcuts } from "./components/Shortcuts";
import { DisplacedAPI, EvacuationCenterAPI, HazardAPI } from "./lib/api";
import { ErrorBoundary } from "./components/ErrorBoundary";
import Sidebar from "./components/Sidebar";
import DangerMap from "./components/Map";
import { DropTagModal, PopUpCard, PinModal } from "./components/Modals";
import { EditHazardModal } from "./components/EditHazardModal";
import { EvacuationCenterModal } from "./components/EvacuationCenterModal";
import { EvacuationCenterCard } from "./components/EvacuationCenterCard";
import { PlanningOverlay, PlanningSidebar } from "./components/PlanningUI";
import { usePlanningStore } from "./lib/planningStore";
import { getCentroid, monitorSummary } from "./lib/utils";
import { MAP_CONFIG } from "./lib/constants";
import { PlanningAPI } from "./lib/planningApi";
import { AlertOctagon, ChartColumn, ChevronDown, ChevronUp, CircleHelp, ClipboardList, Clock3, CloudUpload, Construction, Filter, House, LockKeyhole, LockOpen, Map as MapIcon, PlugZap, RotateCcw, TriangleAlert, UsersRound, WifiOff, X } from "lucide-react";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { format } from "date-fns";
import { liveQuery } from "dexie";
import { HAZARD_TYPES, hazardDefinition, lifelineLabel } from "./lib/reference";
import type { Hazard } from "./lib/db";
import { loadSession, signOut, useIdleLock } from "./components/Operations";
import { AlarmChip, useCriticalNotifications } from "./components/Alerts";

const AnalyticsPanel = lazy(() => import('./components/AnalyticsPanel').then(module => ({ default: module.AnalyticsPanel })));

export default function App() {
  const {
    setHazards,
    setEvacuationCenters,
    setMapAuthorized,
    isMapAuthorized,
    isAnalyticsOpen,
    setAnalyticsOpen,
    syncState,
    clearSyncError,
  } = useStore();
  // Phones open on the map; the layers panel would otherwise cover most of it.
  const [sidebarOpen,setSidebarOpen] = useState(() => window.matchMedia?.('(min-width: 768px)').matches ?? true);
  const planning = usePlanningStore();
  const [guideOpen, setGuideOpen] = useState(() => !readFlag(GUIDE_SEEN_KEY));
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const wallMode = useStore(state => state.wallMode);
  useEffect(() => { if (initialWallMode()) setWallMode(true); }, []);
  const toggleSidebar = useCallback(() => setSidebarOpen(open => !open), []);
  const openShortcuts = useCallback(() => setShortcutsOpen(true), []);
  // Until the first load finishes, an empty map means "not known yet", not "nothing is happening" (C4).
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { document.title = planning.isPlanningMode ? 'Response Planning CNPDRRMO' : 'Interactive Map CNPDRRMO'; }, [planning.isPlanningMode]);

  // Planning saves count as unsent the moment they are written, not at the next poll (C4).
  useEffect(() => {
    const sub = liveQuery(() => PlanningAPI.countPending()).subscribe({
      next: count => useStore.getState().setPendingPlanningChanges(count),
      error: () => { /* storage unavailable: nothing to count */ },
    });
    return () => sub.unsubscribe();
  }, []);

  useEffect(() => { void loadSession(); }, []);
  // A shared workstation left unlocked locks itself (decision D1).
  useIdleLock();
  useCriticalNotifications();
  useMonitorShortcuts({ enabled: !planning.isPlanningMode && !guideOpen && !shortcutsOpen, toggleSidebar, openHelp: openShortcuts });

  useEffect(() => {
    const refresh = async () => {
      try {
        if (isMapAuthorized) {
          // Keeps "on shift" current and notices a session that expired on the server.
          void loadSession();
          await HazardAPI.syncPending();
          await EvacuationCenterAPI.syncPending();
          await DisplacedAPI.syncPending();
          try { await PlanningAPI.syncPending(usePlanningStore.getState().sessionId); } catch { /* cached drafts remain available */ }
        }
        // Counted after the sync attempt, so the header shows what is still only on this device.
        void loadAlertStatus();
        const [hazards, centers, displaced] = await Promise.all([HazardAPI.getAllHazards(), EvacuationCenterAPI.getAllCenters(), DisplacedAPI.getAll()]);
        setHazards(hazards);
        setEvacuationCenters(centers);
        useStore.getState().setDisplaced(displaced);
      } catch (error) {
        console.error("Failed to refresh operational data:", error);
      } finally {
        setLoaded(true);
      }
    };
    refresh();

    // ponytail: every open screen polls every 15 s while visible; move to server-sent events if hosting leaves serverless.
    const refreshIfVisible = () => { if (!document.hidden) refresh(); };
    const timer = window.setInterval(refreshIfVisible, 15_000);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [isMapAuthorized, setEvacuationCenters, setHazards]);

  return (
    <div data-mode={planning.isPlanningMode ? "planning" : "monitor"} data-wall={wallMode && !planning.isPlanningMode ? "true" : undefined} className="app-shell w-full h-screen bg-surface text-on-surface font-sans overflow-hidden flex flex-col relative">
      {/* Sync Error Banner */}
      {syncState.lastSyncError && (
        <div role="alert" className="sync-error">
          <TriangleAlert size={18} aria-hidden="true" className="shrink-0" />
          <span className="flex-1 text-sm font-medium">
            {syncState.lastSyncError}
          </span>
          <button
            onClick={clearSyncError}
            aria-label="Dismiss sync error"
            className="sync-error-close"
          >
            <X size={16} />
          </button>
        </div>
      )}

      <header className="app-header h-[64px] shrink-0 flex items-center gap-4 px-5 z-[900] relative">
        <div className="flex items-center gap-3 min-w-0 shrink-0">
          <div className="relative w-10 h-10 shrink-0 flex items-center justify-center bg-white rounded-[10px] overflow-hidden ring-[0.5px] ring-black/10">
            <img
              src="/PDRRMO.jpg"
              alt="PDRRMO Logo"
              className="w-10 h-10 object-contain bg-surface-container-lowest"
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.style.display = "none";
                e.currentTarget.parentElement?.classList.add("fallback-logo");
              }}
            />
            <span className="absolute inset-0 flex items-center justify-center font-display font-bold text-[10px] text-center leading-none text-tertiary [.fallback-logo_&]:flex hidden">
              PDRRMO
              <br />
              CN
            </span>
          </div>
          {/* The workspace switch names the mode, so the title stays the same in both (C5: say it once, C9: one mode marker). */}
          <div className="min-w-0 brand-text">
            <h1 className="brand-title">Command Center</h1>
            <p className="brand-subtitle">Camarines Norte PDRRMO</p>
          </div>
        </div>
        {/* Review: Planning is its own page (/planning). The switch shows both workspaces and marks the current one. */}
        <nav aria-label="Workspace" className="mode-switch">
          <a
            href="/"
            aria-label="Interactive map"
            aria-current={planning.isPlanningMode ? undefined : 'page'}
            onClick={event => {
              if (!planning.isPlanningMode) { event.preventDefault(); return; }
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; // new tab/window: this page stays, so keep its lock and unsaved-changes guard.
              if (planning.dirty && !confirm('Discard unsaved planning changes?')) { event.preventDefault(); return; }
              usePlanningStore.setState({ dirty: false }); // already confirmed; skip the second beforeunload prompt.
              const scenario = planning.history?.present;
              if (scenario && planning.lockAcquired) // keepalive lets the release finish after the page navigates away.
              fetch(`/api/planning/scenarios/${scenario.id}/lock`, { method: 'DELETE', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: planning.sessionId }) }).catch(() => {});
            }}
          >
            <MapIcon size={16} aria-hidden="true" /><span aria-hidden="true" className="label-long">Interactive map</span><span aria-hidden="true" className="label-short">Map</span>
          </a>
          <a
            href="/planning"
            aria-label="Planning"
            aria-current={planning.isPlanningMode ? 'page' : undefined}
            onClick={event => { if (planning.isPlanningMode) event.preventDefault(); }}
          >
            <ClipboardList size={16} aria-hidden="true" /><span aria-hidden="true">Planning</span>
          </a>
        </nav>
        {!planning.isPlanningMode && <div className="header-search max-2xl:hidden"><MapSearch /></div>}
        <div className="header-actions flex items-center gap-2 ml-auto">
          {!planning.isPlanningMode && <span className="max-sm:hidden"><AlertStatusChip /></span>}
          {!planning.isPlanningMode && <span className="max-sm:hidden relative"><AlarmChip /></span>}
          <SystemStatus />
          <HeaderClock />
          <span className="header-divider max-md:hidden" aria-hidden="true" />
          {!planning.isPlanningMode && !wallMode && <EditingChip />}
          {!planning.isPlanningMode && wallMode && <button className="nav-text-button" onClick={() => setWallMode(false)}>Exit wall display</button>}
          {!planning.isPlanningMode && <button
            onClick={() => setAnalyticsOpen(!isAnalyticsOpen)}
            aria-label="View Analytics"
            aria-pressed={isAnalyticsOpen}
            title="Analytics"
            className="nav-text-button inline-flex items-center gap-1.5"
          >
            <ChartColumn size={18} aria-hidden="true" /><span className="max-sm:hidden">Analytics</span>
          </button>}
          {/* Help sits apart from the main navigation, in the top-right corner where people expect it. */}
          <button onClick={() => setGuideOpen(true)} aria-label="How to use this app" title="How to use this app" className="nav-text-button inline-flex items-center gap-1.5">
            <CircleHelp size={18} aria-hidden="true" /><span className="max-lg:hidden">Help</span>
          </button>
        </div>
      </header>

      <main className="flex-1 min-h-0 flex overflow-hidden relative">
        <div className="sidebar-rail" data-open={sidebarOpen} data-planning={planning.isPlanningMode}>
          <div id="map-sidebar" className="sidebar-panel" aria-hidden={!sidebarOpen} inert={!sidebarOpen}>
            <ErrorBoundary fallback={<div className="h-full flex items-center justify-center bg-surface-container text-tertiary">Sidebar failed</div>}>
              {planning.isPlanningMode ? <PlanningSidebar /> : <Sidebar />}
            </ErrorBoundary>
          </div>
          {/* Phones: the panel floats over the map; tapping the dimmed map closes it (C8: a large, forgiving target). */}
          {sidebarOpen && <button type="button" tabIndex={-1} aria-hidden="true" className="sidebar-scrim" onClick={() => setSidebarOpen(false)} />}
          <button
            className="sidebar-toggle"
            aria-label={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
            title={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
            aria-controls="map-sidebar"
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen(open => !open)}
          >
            {sidebarOpen ? <PanelLeftClose size={20} aria-hidden="true" /> : <PanelLeftOpen size={20} aria-hidden="true" />}
          </button>
        </div>
        <section className="flex-1 min-w-0 relative bg-surface flex items-center justify-center overflow-hidden">
          <ErrorBoundary
            fallback={
              <div className="absolute inset-0 flex items-center justify-center bg-surface text-tertiary">
                Map failed
              </div>
            }
          >
          <DangerMap />
          </ErrorBoundary>
          {!planning.isPlanningMode && <MonitorSummary loaded={loaded} />}
          {!planning.isPlanningMode && !isMapAuthorized && (
            <button onClick={() => useStore.getState().openPinModal('unlock')} className="unlock-cta absolute bottom-12 sm:bottom-6 left-1/2 -translate-x-1/2 z-[450] flex items-center gap-2 whitespace-nowrap">
              <LockKeyhole size={16} aria-hidden="true" /> Unlock to add reports
            </button>
          )}
          <PopUpCard />
          <ErrorBoundary
            fallback={
              <div className="absolute inset-0 flex items-center justify-center bg-surface text-tertiary">
                Analytics failed
              </div>
            }
          >
          {isAnalyticsOpen && <Suspense fallback={null}><AnalyticsPanel /></Suspense>}
          </ErrorBoundary>
          {planning.isPlanningMode && <PlanningOverlay />}
        </section>
      </main>

      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}
      {guideOpen && <QuickGuide onClose={() => { writeFlag(GUIDE_SEEN_KEY, true); setGuideOpen(false); }} />}
      <DropTagModal />
      <PinModal />
      <EditHazardModal />
      <EvacuationCenterModal />
      <EvacuationCenterCard />
    </div>
  );
}

const SUMMARY_HIDDEN_KEY = 'summaryHidden';
const GUIDE_SEEN_KEY = 'guideSeen';
const readFlag = (key: string) => { try { return localStorage.getItem(key) === '1'; } catch { return false; } };
const writeFlag = (key: string, on: boolean) => { try { on ? localStorage.setItem(key, '1') : localStorage.removeItem(key); } catch { /* private mode: preference lasts this visit only */ } };

// Ticks so clocks and "how old is this" labels stay current without each component owning a timer.
function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), intervalMs); return () => window.clearInterval(timer); }, [intervalMs]);
  return now;
}

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

// Wall displays need the time beside the picture (Endsley: comprehension depends on when).
function HeaderClock() {
  const now = useNow(15_000);
  return <time dateTime={new Date(now).toISOString()} className="header-clock max-md:hidden">{format(now, "EEE d MMM")}<strong>{format(now, 'HH:mm')}</strong></time>;
}

const STALE_AFTER_MS = 2 * 60_000;
const FEED_LABELS: Record<string, string> = { '/api/hazards': 'Reports', '/api/evacuation-centers': 'Evacuation centers' };
const isPending = (status?: string) => Boolean(status?.startsWith('pending'));

// Exception-only status (ISA-101): silent while data is live and saved; speaks up when it is not.
function SystemStatus() {
  const online = useOnline();
  const now = useNow(15_000);
  const lastFetch = useStore(state => state.lastServerFetchAt);
  const feeds = useStore(state => state.feedFetchedAt);
  const authorized = useStore(state => state.isMapAuthorized);
  const pending = useStore(state => state.hazards.filter(h => isPending(h.syncStatus)).length + state.evacuationCenters.filter(c => isPending(c.syncStatus)).length + state.displaced.filter(d => isPending(d.syncStatus)).length + state.pendingPlanningChanges);
  // Name the feed that has gone quiet, so "not updated" points at the right part of the picture.
  const stalest = Object.entries(feeds).sort(([, a], [, b]) => a - b)[0]?.[0];
  const stalePrefix = Object.keys(feeds).length > 1 && stalest ? `${FEED_LABELS[stalest] ?? 'Data'} not updated` : 'Not updated';
  const changes = `${pending} ${pending === 1 ? 'change' : 'changes'}`;
  let content: [typeof WifiOff, string, string] | null = null;
  let kind = '';
  // The detail says how old the picture is (C10) and what happens to unsent work (C4).
  const since = lastFetch ? `Last update ${format(lastFetch, 'HH:mm')}` : 'Reports on screen may be out of date';
  if (!online) { kind = 'offline'; content = [WifiOff, 'Offline · showing saved data', pending ? `${since} · ${changes} will send when the connection returns` : since]; }
  // Sync runs only while editing is unlocked, so say so instead of implying it is under way.
  // A stale picture outranks unsent changes: acting on old reports is the bigger risk (C10), and the
  // unsent count still rides along in the detail.
  else if (lastFetch && now - lastFetch > STALE_AFTER_MS) content = [Clock3, `${stalePrefix} since ${format(lastFetch, 'HH:mm')}`, pending ? `The server has not answered recently · ${changes} not sent yet` : 'The server has not answered recently; the map may be out of date'];
  else if (pending) content = authorized ? [CloudUpload, `${changes} waiting to sync`, 'Saved on this device; sending to the server'] : [CloudUpload, `${changes} not sent yet`, 'Saved on this device; unlock editing to send them'];
  return <div role="status" aria-live="polite" className="contents">
    {content && (() => { const [Icon, text, hint] = content; return <span className="system-status" data-kind={kind || undefined} title={hint}><Icon size={16} aria-hidden="true" /><span className="system-status-text"><span>{text}</span><small>{hint}</small></span></span>; })()}
  </div>;
}

async function toggleEditing() {
  const s = useStore.getState();
  if (!s.isMapAuthorized) { s.openPinModal('unlock'); return; }
  await signOut();
}

// Edit state is always visible in the header (clear mode boundaries), and names who is signed in (C9, C11).
function EditingChip() {
  const on = useStore(state => state.isMapAuthorized);
  const operator = useStore(state => state.operator);
  const others = useStore(state => state.onShift.filter(person => person.name !== state.operator?.name).length);
  const who = operator ? `${operator.name}${operator.role ? `, ${operator.role}` : ''}` : 'unnamed operator';
  const shift = others ? ` ${others} other${others === 1 ? '' : 's'} on shift.` : '';
  return <button onClick={toggleEditing} data-on={on} className="edit-chip" title={on ? `Signed in as ${who}.${shift} Tap to sign out and lock editing` : 'Sign in to edit'} aria-label={on ? `Editing as ${who}.${shift} Sign out and lock editing` : 'View only. Sign in to edit'}>
    {on ? <LockOpen size={16} aria-hidden="true" /> : <LockKeyhole size={16} aria-hidden="true" />}
    <span className="max-sm:hidden edit-chip-name">{on ? operator?.name ?? 'Editing on' : 'View only'}</span>
    {on && others > 0 && <small className="max-lg:hidden">+{others} on shift</small>}
  </button>;
}

type Tone = 'normal' | 'warn' | 'alert';

function MonitorSummary({ loaded }: { loaded: boolean }) {
  const hazards = useStore(state => state.hazards);
  const centers = useStore(state => state.evacuationCenters);
  const [hidden, setHidden] = useState(() => readFlag(SUMMARY_HIDDEN_KEY));
  const lastFetch = useStore(state => state.lastServerFetchAt);
  const [mountedAt] = useState(() => Date.now());
  const now = useNow(5_000);
  const [roadIndex, setRoadIndex] = useState(0);
  const summary = monitorSummary(hazards, centers);
  const toggle = () => setHidden(value => { writeFlag(SUMMARY_HIDDEN_KEY, !value); return !value; });

  const showCenters = () => { const s = useStore.getState(); if (!s.evacuationCentersVisible) s.toggleEvacuationCenters(); };
  const cycle = (match: (h: Hazard) => boolean) => () => {
    const closed = hazards.filter(h => match(h) && getCentroid(h.geometry));
    if (!closed.length) return;
    const road = closed[roadIndex % closed.length];
    const point = getCentroid(road.geometry)!;
    useStore.getState().flyTo([point.lat, point.lng], MAP_CONFIG.BARANGAY_ZOOM);
    useStore.getState().setSelectedHazard(road);
    setRoadIndex(index => index + 1);
  };
  const nextClosedRoad = cycle(h => h.type === 'road' && h.severity === 'Not passable');
  const nextLifelineOut = cycle(h => h.type === 'lifeline' && h.severity !== 'Restored');
  const lifelinesOut = hazards.filter(h => h.type === 'lifeline' && h.severity !== 'Restored');
  const servicesOut = [...new Set(lifelinesOut.map(h => lifelineLabel(h.symbolKey).toLowerCase()))].join(', ');
  const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
  const incidentDetail = [summary.critical && `${summary.critical} critical`, summary.severe && `${summary.severe} severe`, summary.unverified && `${summary.unverified} unconfirmed`].filter(Boolean).join(' · ')
    || (summary.incidents ? 'None critical or severe' : 'None reported');
  // Tone only rises above normal for an abnormal state, so a red tile always means "look here".
  // Each tile reads as one line ("7 incidents"); the detail line appears only when the tile is abnormal.
  const items: { label: string; short: string; value: string; detail: string; hint: string; tone: Tone; Icon: typeof House; onClick: () => void }[] = [
    { label: 'Open incidents', short: summary.incidents === 1 ? 'open incident' : 'open incidents', value: summary.incidents.toLocaleString(), detail: incidentDetail, hint: 'Open analytics', tone: summary.critical ? 'alert' : summary.severe ? 'warn' : 'normal', Icon: summary.critical ? AlertOctagon : TriangleAlert, onClick: () => useStore.getState().setAnalyticsOpen(true) },
    { label: 'Roads not passable', short: summary.roadsClosed === 1 ? 'road closed' : 'roads closed', value: summary.roadsClosed.toLocaleString(), detail: summary.roadsLimited ? `${summary.roadsLimited} limited access` : summary.roadsClosed ? 'Tap to show the next one' : 'None reported', hint: summary.roadsClosed ? 'Show next closed road on the map' : 'No closed roads', tone: summary.roadsClosed ? 'alert' : summary.roadsLimited ? 'warn' : 'normal', Icon: Construction, onClick: nextClosedRoad },
    // Exception-only (G6): the lifeline tile appears only while a service is out.
    ...(summary.lifelinesDown ? [{ label: 'Lifelines out', short: summary.lifelinesDown === 1 ? 'lifeline out' : 'lifelines out', value: summary.lifelinesDown.toLocaleString(), detail: servicesOut, hint: 'Show the next lifeline that is out', tone: (lifelinesOut.some(h => h.severity === 'Interrupted') ? 'alert' : 'warn') as Tone, Icon: PlugZap, onClick: nextLifelineOut }] : []),
    { label: 'Centers open', short: 'centers open', value: `${summary.openCenters}/${summary.totalCenters}`, detail: summary.fullCenters ? `${summary.fullCenters} full` : summary.openCenters ? 'Space available' : 'None open', hint: 'Show evacuation centers on the map', tone: summary.fullCenters ? 'warn' : 'normal', Icon: House, onClick: showCenters },
    { label: 'Evacuees inside now', short: summary.personsNow === 1 ? 'evacuee' : 'evacuees', value: summary.personsNow.toLocaleString(), detail: `${plural(summary.personsNow, 'person')}, ${summary.familiesNow.toLocaleString()} ${summary.familiesNow === 1 ? 'family' : 'families'}`, hint: 'Show evacuation centers on the map', tone: 'normal', Icon: UsersRound, onClick: showCenters },
  ];

  // No reports and no answer from the server yet: the counts are unknown, so never show zeros (C4).
  if (!lastFetch && !hazards.length && !centers.length) {
    const failed = loaded, slow = now - mountedAt > 20_000;
    return (
      <div className="map-overlay-stack">
        <div role="status" className="summary-strip summary-loading" data-tone={failed || slow ? 'warn' : undefined}>
          {failed ? <><WifiOff size={16} aria-hidden="true" />Can’t reach the server · retrying every 15 s</>
            : <><span className="loading-dot" aria-hidden="true" />{slow ? 'Still waiting for the server…' : 'Loading reports…'}</>}
        </div>
        <FilterBar />
      </div>
    );
  }
  if (hidden) return (
    <div className="map-overlay-stack">
      <button onClick={toggle} aria-expanded={false} className="summary-chip flex items-center gap-1.5 self-start">
        <ChevronDown size={16} aria-hidden="true" /> Show summary
      </button>
      <FilterBar />
    </div>
  );
  return (
    <div className="map-overlay-stack">
      <div className="sm:hidden self-start flex gap-2 pointer-events-auto"><AlertStatusChip /><AlarmChip /></div>
      <section aria-label="Province summary" className="summary-strip">
        {items.map(({ label, short, value, detail, hint, tone, Icon, onClick }) => (
          <button key={label} onClick={onClick} title={`${label}: ${value}. ${detail}. ${hint}`} aria-label={`${label}: ${value}, ${detail}`} data-tone={tone} className="summary-card text-left">
            <span className="summary-icon" aria-hidden="true"><Icon size={16} /></span>
            <span className="min-w-0" aria-hidden="true">
              <span className="summary-line"><span className="summary-value">{value}</span>{short}</span>
              {tone !== 'normal' && <span className="summary-detail">{detail}</span>}
            </span>
          </button>
        ))}
        <button onClick={toggle} aria-expanded={true} aria-label="Hide summary" title="Hide summary" className="summary-hide">
          <ChevronUp size={16} aria-hidden="true" />
        </button>
      </section>
      <FilterBar />
    </div>
  );
}

// A filtered map must never pass for the whole province (Nielsen #1, Roth & Harrower): name each filter, reset in one tap.
function FilterBar() {
  const s = useStore();
  const allTypes = HAZARD_TYPES.map(t => t.id);
  const shown = s.activeFilters.filter(id => allTypes.includes(id));
  const parts: string[] = [];
  if (s.selectedMunicipality) parts.push(s.selectedBarangay ? `${s.selectedBarangay}, ${s.selectedMunicipality}` : s.selectedMunicipality);
  if (!s.incidentsVisible) parts.push('Incidents hidden');
  else if (s.showResolved) parts.push('Including resolved incidents');
  else if (shown.length === 0) parts.push('No incident types');
  else if (shown.length === 1) parts.push(`${hazardDefinition(shown[0])?.label ?? shown[0]} only`);
  else if (shown.length < allTypes.length) parts.push(`${shown.length} of ${allTypes.length} incident types`);
  if (s.referenceLayers.includes('flood') && s.activeSusceptibilityFilters.length) parts.push(`Flood: ${s.activeSusceptibilityFilters.join(', ')}`);
  if (!parts.length) return null;
  const reset = () => {
    useStore.setState({ incidentsVisible: true, activeSusceptibilityFilters: [] });
    s.setShowResolved(false);
    s.setFilters([...s.activeFilters.filter(id => !allTypes.includes(id)), ...allTypes]);
    s.setLocationFilter('', '');
    s.flyTo(MAP_CONFIG.PROVINCE_CENTER, MAP_CONFIG.DEFAULT_ZOOM);
  };
  return <div className="filter-bar" role="status" aria-label="Active map filters">
    <Filter size={15} aria-hidden="true" />
    <span><strong>Filtered view:</strong> {parts.join(' · ')}</span>
    <button onClick={reset} className="filter-reset"><RotateCcw size={14} aria-hidden="true" />Show all</button>
  </div>;
}

const GUIDE_STEPS = [
  ['Monitor: see what is happening', 'The map shows incidents, closed roads, lifelines and evacuation centers. A red ring with ◆ is critical, orange with ▲ is severe. The strip at the top stays grey until something needs attention. A new severe or critical report pulses and waits in the header until someone acknowledges it.'],
  ['Report: add to the picture', 'Tap “View only” at the top right, give your name and role, and enter the PIN. Then use the pin buttons on the left edge of the map to add incidents, evacuation centers, road or lifeline status. Every change is logged under your name.'],
  ['Planning: build a response', 'Switch to Planning at the top of the screen to draft a response plan on its own page. Work through the three tabs in order: 1 Brief, 2 Map, 3 Review.'],
  ['Analytics: report and hand over', 'Analytics gives the situation overview, the alert status, people outside centers, numbered situation reports and the operations log for handover. Press / to search, ? for keyboard shortcuts, and tap Help to see this guide again.'],
];

function QuickGuide({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [title, body] = GUIDE_STEPS[step];
  const last = step === GUIDE_STEPS.length - 1;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="backdrop-in fixed inset-0 z-[1500] flex items-center justify-center bg-on-surface/20 backdrop-blur-sm p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="guide-title" className="sheet-in w-full max-w-sm rounded-2xl p-6 bg-surface-container-lowest shadow-ambient text-on-surface space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-on-surface/70">Quick guide · {step + 1} of {GUIDE_STEPS.length}</p>
          <div className="flex gap-1.5" aria-hidden="true">{GUIDE_STEPS.map((_, i) => <span key={i} className={`h-1.5 rounded-full transition-all duration-300 ${i === step ? 'w-5 bg-tertiary' : 'w-1.5 bg-on-surface/20'}`} />)}</div>
        </div>
        <h2 id="guide-title" className="text-lg font-bold">{title}</h2>
        <p className="text-sm leading-relaxed">{body}</p>
        <div className="flex items-center justify-between gap-2 pt-2">
          <button onClick={onClose} className="nav-text-button">Skip</button>
          <div className="flex gap-2">
            {step > 0 && <button onClick={() => setStep(step - 1)} className="nav-text-button">Back</button>}
            <button autoFocus onClick={() => last ? onClose() : setStep(step + 1)} className="btn-primary min-h-10 px-5 rounded-full">{last ? 'Got it' : 'Next'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
