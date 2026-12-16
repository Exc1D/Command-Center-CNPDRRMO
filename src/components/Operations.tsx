import { useEffect, useState } from 'react';
import { format, formatDistanceToNowStrict } from 'date-fns';
import { History } from 'lucide-react';
import { useStore, type Operator } from '../lib/store';
import { HazardAPI } from '../lib/api';
import { INCIDENT_STATUS, hazardDefinition, isIncident } from '../lib/reference';

// Phase 1 of the adoption plan: names, idle lock and the operations log (C11).

export const OPERATOR_ROLES = ['Operations', 'Planning', 'Logistics', 'Encoder'] as const;
// Decision D1: an unlocked shared workstation locks itself after this long without input.
export const IDLE_LOCK_MINUTES = 30;

export type OperationsEvent = {
  id: number; at: string; receivedAt: string; operator: string; role: string | null; signedInAs: string | null;
  recordType: string; recordId: string; recordTitle: string | null; action: string;
  changes: { field: string; from: unknown; to: unknown }[]; note: string | null;
};

const RECENT_KEY = 'recentOperators';
export function recentOperators(): Operator[] {
  try { return (JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as Operator[]).filter(item => typeof item?.name === 'string').slice(0, 6); } catch { return []; }
}
/** Remembers the name on this device and when this person's previous shift began (for the handover view). */
export function rememberOperator(operator: Operator) {
  try {
    const list = [operator, ...recentOperators().filter(item => item.name !== operator.name)].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.map(({ name, role }) => ({ name, role }))));
    const key = `shiftStart:${operator.name}`;
    const previous = localStorage.getItem(key);
    if (previous) localStorage.setItem(`previousShiftStart:${operator.name}`, previous);
    localStorage.setItem(key, new Date().toISOString());
  } catch { /* private mode: names are not remembered */ }
}
export function previousShiftStart(name?: string) {
  if (!name) return null;
  try { return localStorage.getItem(`previousShiftStart:${name}`); } catch { return null; }
}

export async function loadSession() {
  try {
    const data = await (await fetch('/api/session')).json();
    const store = useStore.getState();
    if (data.valid !== true) { if (store.isMapAuthorized) store.setMapAuthorized(false); return; }
    if (!store.isMapAuthorized) store.setMapAuthorized(true);
    store.setOperator(data.operator ?? null, data.onShift ?? []);
  } catch { /* offline: keep what the screen already knows */ }
}

export async function signOut(reason?: string) {
  const store = useStore.getState();
  try {
    const response = await fetch('/api/logout', { method: 'POST' });
    if (!response.ok) throw new Error('Could not lock operations');
    store.setMapAuthorized(false);
    if (reason) store.setSyncError(reason);
  } catch {
    store.setSyncError('Could not end the session. Try again.');
  }
}

/** Locks editing on a shared workstation after a stretch with no pointer, key or touch input. */
export function useIdleLock(minutes = IDLE_LOCK_MINUTES) {
  const authorized = useStore(state => state.isMapAuthorized);
  useEffect(() => {
    if (!authorized) return;
    let last = Date.now();
    const touch = () => { last = Date.now(); };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    events.forEach(name => window.addEventListener(name, touch, { passive: true }));
    const timer = window.setInterval(() => {
      if (Date.now() - last >= minutes * 60_000) signOut(`Editing locked after ${minutes} minutes without use. Unlock to continue.`);
    }, 30_000);
    return () => { events.forEach(name => window.removeEventListener(name, touch)); window.clearInterval(timer); };
  }, [authorized, minutes]);
}

const FIELD_LABELS: Record<string, string> = {
  severity: 'Severity', status: 'Status', title: 'Title', notes: 'Notes', type: 'Type', symbolKey: 'Symbol',
  municipality: 'Municipality', barangay: 'Barangay', geometry: 'Location', coordinates: 'Location',
  affectedPopulation: 'People affected', affectedPopulationBasis: 'Affected basis', name: 'Name', capacity: 'Capacity',
  familiesNow: 'Families now', personsNow: 'Persons now', familiesCumulative: 'Families cumulative', personsCumulative: 'Persons cumulative',
  acknowledged: 'Acknowledged', alertLevel: 'Alert status',
};
const show = (value: unknown) => value === null || value === undefined || value === '' ? 'blank' : typeof value === 'number' ? value.toLocaleString() : String(value).length > 60 ? String(value).slice(0, 57) + '…' : String(value);

export function describeChange(change: OperationsEvent['changes'][number]) {
  const label = FIELD_LABELS[change.field] ?? change.field;
  if (change.from === null && change.to === null) return `${label} moved`;
  return `${label}: ${show(change.from)} → ${show(change.to)}`;
}

export function describeEvent(event: OperationsEvent) {
  const what = event.action === 'created' ? 'Added' : event.action === 'deleted' ? 'Deleted' : event.action === 'acknowledged' ? 'Acknowledged' : event.action === 'issued' ? 'Issued'
    : event.changes.length ? event.changes.map(describeChange).join(' · ') : 'Saved with no field changes';
  return what;
}

function EventRow({ event, showRecord }: { event: OperationsEvent; showRecord?: boolean }) {
  const at = new Date(event.at);
  const late = new Date(event.receivedAt).getTime() - at.getTime() > 5 * 60_000;
  return (
    <li className="event-row">
      <time dateTime={event.at} title={format(at, 'd MMM yyyy HH:mm')}>{format(at, 'HH:mm')}<small>{formatDistanceToNowStrict(at, { addSuffix: true })}</small></time>
      <div className="min-w-0">
        {showRecord && event.recordTitle && <p className="event-record">{event.recordTitle}</p>}
        <p className="event-what">{describeEvent(event)}</p>
        {event.note && <p className="event-note">“{event.note}”</p>}
        <p className="event-who">{event.operator}{event.role ? ` · ${event.role}` : ''}{late ? ' · made offline, sent later' : ''}</p>
      </div>
    </li>
  );
}

async function fetchEvents(query: string): Promise<OperationsEvent[]> {
  const response = await fetch(`/api/events?${query}`);
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}

/** The change history of one record, on its card (C11). */
export function RecordHistory({ recordId, version }: { recordId: string; version?: number }) {
  const authorized = useStore(state => state.isMapAuthorized);
  const [events, setEvents] = useState<OperationsEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!authorized || !open) return;
    let live = true;
    setFailed(false);
    fetchEvents(`record=${encodeURIComponent(recordId)}&limit=20`).then(list => { if (live) setEvents(list); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [authorized, open, recordId, version]);
  if (!authorized) return <p className="text-xs text-on-surface/70 flex items-center gap-1.5"><History size={14} aria-hidden="true" />Unlock editing to see who changed this and when.</p>;
  return (
    <details className="record-history" open={open} onToggle={event => setOpen((event.target as HTMLDetailsElement).open)}>
      <summary><History size={16} aria-hidden="true" />History{events ? ` (${events.length}${events.length === 20 ? '+' : ''})` : ''}</summary>
      {failed ? <p className="text-sm text-on-surface/70 py-2">History is unavailable offline. It will load when the connection returns.</p>
        : !events ? <p className="text-sm text-on-surface/70 py-2">Loading…</p>
        : events.length ? <ol className="event-list">{events.map(event => <EventRow key={event.id} event={event} />)}</ol>
        : <p className="text-sm text-on-surface/70 py-2">No changes recorded yet. Changes made before names were added are not in the log.</p>}
    </details>
  );
}

const RANGES = [
  { id: 'shift', label: 'Since my last shift' },
  { id: '12h', label: 'Last 12 hours' },
  { id: '24h', label: 'Last 24 hours' },
  { id: 'all', label: 'Latest 200' },
] as const;

/** The whole operation's log, newest first, with the shift handover views (C10, C11). */
export function OperationsLog() {
  const authorized = useStore(state => state.isMapAuthorized);
  const operator = useStore(state => state.operator);
  const onShift = useStore(state => state.onShift);
  const previous = previousShiftStart(operator?.name);
  const [range, setRange] = useState<typeof RANGES[number]['id']>(previous ? 'shift' : '12h');
  const [events, setEvents] = useState<OperationsEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!authorized) return;
    const since = range === 'shift' ? previous : range === '12h' ? new Date(Date.now() - 12 * 3600e3).toISOString() : range === '24h' ? new Date(Date.now() - 24 * 3600e3).toISOString() : null;
    let live = true;
    setEvents(null); setFailed(false);
    fetchEvents(since ? `since=${encodeURIComponent(since)}&limit=200` : 'limit=200').then(list => { if (live) setEvents(list); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [authorized, range, previous]);
  return (
    <section aria-labelledby="operations-log-heading" className="space-y-3">
      <div>
        <h3 id="operations-log-heading" className="font-bold text-lg">Operations log</h3>
        <p className="text-sm text-on-surface/70">Every change, who made it and when. Use it to hand over a shift.</p>
      </div>
      {!authorized ? <p className="text-sm text-on-surface/70">Unlock editing to see the log.</p> : <>
        {onShift.length > 0 && <p className="text-sm"><strong>On shift now:</strong> {onShift.map(person => `${person.name}${person.role ? ` (${person.role})` : ''}`).join(', ')}</p>}
        <div role="radiogroup" aria-label="Log time range" className="segmented-row">
          {RANGES.filter(item => item.id !== 'shift' || previous).map(item => (
            <button key={item.id} role="radio" aria-checked={range === item.id} onClick={() => setRange(item.id)} className="segmented-option">{item.label}</button>
          ))}
        </div>
        {range === 'shift' && previous && <p className="text-xs text-on-surface/70">Changes since your previous sign-in on this device, {format(new Date(previous), 'd MMM HH:mm')}.</p>}
        {failed ? <p className="text-sm text-on-surface/70">The log is unavailable offline.</p>
          : !events ? <p className="text-sm text-on-surface/70">Loading…</p>
          : events.length ? <>{range === 'shift' && <HandoverSummary events={events} />}<ol className="event-list">{events.map(event => <EventRow key={event.id} event={event} showRecord />)}</ol></>
          : <p className="text-sm text-on-surface/70">No changes in this period.</p>}
      </>}
    </section>
  );
}

/** G10: what changed while you were away, in one line, before the full list. Open alarms and lifelines come from the live picture. */
export function HandoverSummary({ events }: { events: OperationsEvent[] }) {
  const hazards = useStore(state => state.hazards);
  const count = (action: string, type?: string) => events.filter(e => e.action === action && (!type || e.recordType === type)).length;
  const parts = [
    [count('created', 'hazards'), 'new report'], [count('updated', 'hazards'), 'report update'], [count('acknowledged'), 'acknowledgement'],
    [count('updated', 'evacuation_centers') + count('created', 'evacuation_centers'), 'evacuation center change'], [count('issued'), 'situation report'], [count('alert_status'), 'alert status change'],
  ].filter(([n]) => Number(n) > 0).map(([n, word]) => `${n} ${word}${n === 1 ? '' : 's'}`);
  const waiting = hazards.filter(h => isIncident(h) && ['Critical', 'Severe'].includes(h.severity) && !h.acknowledgedAt && h.syncStatus !== 'pending_delete').length;
  const out = hazards.filter(h => h.type === 'lifeline' && h.severity !== 'Restored').length;
  return (
    <div className="handover-summary" role="note" aria-label="Handover summary">
      <p><strong>While you were away:</strong> {parts.length ? parts.join(', ') : 'no changes'}.</p>
      {(waiting > 0 || out > 0) && <p><strong>Still needs attention:</strong> {[waiting && `${waiting} severe or critical report${waiting === 1 ? '' : 's'} not acknowledged`, out && `${out} lifeline${out === 1 ? '' : 's'} out`].filter(Boolean).join(', ')}.</p>}
    </div>
  );
}

// Decision D3: incidents that predate the lifecycle became Active. This list lets staff close the old ones
// deliberately instead of the system resolving anything on its own.
export const REVIEW_AFTER_DAYS = 30;
export function ReviewOldIncidents() {
  const authorized = useStore(state => state.isMapAuthorized);
  const hazards = useStore(state => state.hazards);
  const [busy, setBusy] = useState<string | null>(null);
  const cutoff = Date.now() - REVIEW_AFTER_DAYS * 86400e3;
  const old = hazards.filter(h => isIncident(h) && h.status !== 'resolved' && h.syncStatus !== 'pending_delete' && new Date(h.dateAdded).getTime() < cutoff)
    .sort((a, b) => a.dateAdded.localeCompare(b.dateAdded));
  if (!old.length) return null;
  const resolve = async (id: string) => {
    const record = useStore.getState().hazards.find(h => h.id === id);
    if (!record) return;
    setBusy(id);
    try {
      await HazardAPI.updateHazard({ ...record, status: 'resolved', statusUpdatedAt: new Date().toISOString(), changeNote: 'Closed in old-incident review' });
      useStore.getState().setHazards(await HazardAPI.getAllHazards());
    } catch { /* the shared sync banner reports failures */ }
    setBusy(null);
  };
  return (
    <section aria-labelledby="review-heading" className="space-y-3">
      <div>
        <h3 id="review-heading" className="font-bold text-lg">Review old incidents</h3>
        <p className="text-sm text-on-surface/70">{old.length} open incident{old.length === 1 ? ' is' : 's are'} more than {REVIEW_AFTER_DAYS} days old. Resolve the ones that are over, so the map shows only what is happening now.</p>
      </div>
      <ul className="space-y-1">{old.map(h => <li key={h.id} className="flex items-center justify-between gap-3 rounded-xl border border-outline-variant/60 p-2">
        <span className="min-w-0"><strong>{h.title || hazardDefinition(h.type)?.label}</strong><span className="block text-sm text-on-surface/70">{INCIDENT_STATUS[h.status ?? 'active'].label} · {[h.barangay, h.municipality].filter(Boolean).join(', ')} · {formatDistanceToNowStrict(new Date(h.dateAdded), { addSuffix: true })}</span></span>
        {authorized ? <button className="card-action px-3 shrink-0" disabled={busy === h.id} onClick={() => resolve(h.id)}>{busy === h.id ? 'Saving…' : 'Resolve'}</button> : null}
      </li>)}</ul>
      {!authorized && <p className="text-sm text-on-surface/70">Sign in to resolve them.</p>}
    </section>
  );
}
