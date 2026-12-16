import { useEffect, useRef, useState } from 'react';
import { formatDistanceToNowStrict } from 'date-fns';
import { AlertOctagon, Crosshair, TriangleAlert, X } from 'lucide-react';
import { useStore } from '../lib/store';
import { HazardAPI, acknowledgeHazard } from '../lib/api';
import type { Hazard } from '../lib/db';
import { hazardDefinition, isIncident, SEVERITY_STYLE } from '../lib/reference';
import { getCentroid } from '../lib/utils';
import { MAP_CONFIG } from '../lib/constants';

// Phase 3 of the adoption plan: new Severe and Critical reports wait until someone acknowledges them (C12, ISA-18.2).

export const ALARM_SEVERITIES = ['Critical', 'Severe'];
// EEMUA 191 calls more than 10 alarms in 10 minutes a burst; then the list groups by municipality.
export const BURST_COUNT = 10;
export const BURST_WINDOW_MS = 10 * 60_000;
const OPT_IN_KEY = 'ackAlertsOptIn';

/** Unacknowledged Severe and Critical incidents, worst and newest first. A resolved one still waits (ISA-18.2). */
export function alarmQueue(hazards: Hazard[]) {
  return hazards
    .filter(h => isIncident(h) && ALARM_SEVERITIES.includes(h.severity) && !h.acknowledgedAt && h.syncStatus !== 'pending_delete')
    .sort((a, b) => (SEVERITY_STYLE[b.severity]?.rank ?? 0) - (SEVERITY_STYLE[a.severity]?.rank ?? 0) || b.dateAdded.localeCompare(a.dateAdded));
}

export function isBurst(queue: Hazard[], now = Date.now()) {
  return queue.filter(h => now - new Date(h.dateAdded).getTime() <= BURST_WINDOW_MS).length > BURST_COUNT;
}

export function groupByMunicipality(queue: Hazard[]) {
  const groups = new Map<string, Hazard[]>();
  for (const h of queue) groups.set(h.municipality || 'Location unknown', [...(groups.get(h.municipality || 'Location unknown') ?? []), h]);
  return [...groups.entries()];
}

const readOptIn = () => { try { return localStorage.getItem(OPT_IN_KEY) === '1'; } catch { return false; } };

function beep() {
  try {
    const audio = new AudioContext();
    const tone = audio.createOscillator(), gain = audio.createGain();
    tone.frequency.value = 880; gain.gain.value = 0.08;
    tone.connect(gain).connect(audio.destination);
    tone.start(); tone.stop(audio.currentTime + 0.25);
    tone.onended = () => audio.close();
  } catch { /* no audio on this device */ }
}

/** Sound and a system notification for a new Critical report, only when opted in and the tab is hidden. */
export function useCriticalNotifications() {
  const hazards = useStore(state => state.hazards);
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    const critical = alarmQueue(hazards).filter(h => h.severity === 'Critical');
    if (known.current === null) { if (hazards.length) known.current = new Set(critical.map(h => h.id)); return; }
    const fresh = critical.filter(h => !known.current!.has(h.id));
    fresh.forEach(h => known.current!.add(h.id));
    if (!fresh.length || !readOptIn() || !document.hidden) return;
    beep();
    if ('Notification' in window && Notification.permission === 'granted') {
      const first = fresh[0];
      new Notification(fresh.length === 1 ? `Critical: ${first.title || hazardDefinition(first.type)?.label}` : `${fresh.length} new critical reports`, {
        body: [first.barangay, first.municipality].filter(Boolean).join(', '), tag: 'cnpdrrmo-critical',
      });
    }
  }, [hazards]);
}

export function AckButton({ hazard, compact }: { hazard: Hazard; compact?: boolean }) {
  const authorized = useStore(state => state.isMapAuthorized);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const online = navigator.onLine;
  const ack = async () => {
    setBusy(true); setError('');
    try {
      await acknowledgeHazard(hazard.id);
      useStore.getState().setHazards(await HazardAPI.getAllHazards());
    } catch { setError('Could not acknowledge. Try again.'); }
    setBusy(false);
  };
  const reason = !authorized ? 'Sign in to acknowledge' : !online ? 'Reconnect to acknowledge' : '';
  return <>
    <button type="button" onClick={ack} disabled={busy || Boolean(reason)} title={reason || 'Acknowledge for the whole room'} className={compact ? 'ack-button' : 'card-action'}>
      {busy ? 'Saving…' : 'Acknowledge'}
    </button>
    {error && <span role="alert" className="text-xs text-primary">{error}</span>}
  </>;
}

export function showOnMap(hazard: Hazard) {
  const point = getCentroid(hazard.geometry);
  if (point) useStore.getState().flyTo([point.lat, point.lng], MAP_CONFIG.BARANGAY_ZOOM);
  useStore.getState().setSelectedHazard(hazard);
}

function QueueItem({ hazard }: { hazard: Hazard }) {
  const style = SEVERITY_STYLE[hazard.severity];
  return (
    <li className="alarm-item" data-severity={hazard.severity.toLowerCase()}>
      <span className="alarm-badge" aria-hidden="true" style={{ background: style?.color }}>{style?.badge}</span>
      <span className="min-w-0 flex-1">
        <strong>{hazard.title || hazardDefinition(hazard.type)?.label}</strong>
        <span className="block text-sm text-on-surface/75">{hazard.severity} · {[hazard.barangay, hazard.municipality].filter(Boolean).join(', ') || 'Location unknown'} · {formatDistanceToNowStrict(new Date(hazard.dateAdded), { addSuffix: true })}{hazard.status === 'resolved' ? ' · since resolved' : ''}</span>
      </span>
      <button type="button" className="ack-icon" aria-label={`Show ${hazard.title || 'report'} on the map`} title="Show on the map" onClick={() => showOnMap(hazard)}><Crosshair size={18} aria-hidden="true" /></button>
      <AckButton hazard={hazard} compact />
    </li>
  );
}

/** Header chip that stays until every new Severe or Critical report is acknowledged (C12). */
export function AlarmChip() {
  const hazards = useStore(state => state.hazards);
  const authorized = useStore(state => state.isMapAuthorized);
  const [open, setOpen] = useState(false);
  const [optIn, setOptIn] = useState(readOptIn);
  const queue = alarmQueue(hazards);
  useEffect(() => { if (!queue.length) setOpen(false); }, [queue.length]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!queue.length) return null;
  const critical = queue.filter(h => h.severity === 'Critical').length, severe = queue.length - critical;
  const label = critical ? `${critical} new critical${severe ? ` · ${severe} severe` : ''}` : `${severe} new severe`;
  const burst = isBurst(queue);
  const toggleOptIn = async () => {
    const next = !optIn;
    if (next && 'Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch { /* sound still works */ } }
    try { next ? localStorage.setItem(OPT_IN_KEY, '1') : localStorage.removeItem(OPT_IN_KEY); } catch { /* private mode */ }
    setOptIn(next);
  };
  const ackGroup = async (items: Hazard[]) => {
    for (const item of items) { try { await acknowledgeHazard(item.id); } catch { break; } }
    useStore.getState().setHazards(await HazardAPI.getAllHazards());
  };
  return (
    <div className="relative">
      <button type="button" className="alarm-chip" data-tone={critical ? 'critical' : 'severe'} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(value => !value)}
        aria-label={`${label}. Not yet acknowledged. Open the list`}>
        {critical ? <AlertOctagon size={16} aria-hidden="true" /> : <TriangleAlert size={16} aria-hidden="true" />}
        <span className="max-2xl:hidden">{label}</span><span className="max-sm:hidden 2xl:hidden">{queue.length} new</span><span className="sm:hidden">{queue.length}</span>
      </button>
      {open && <div role="dialog" aria-label="New reports to acknowledge" className="alarm-panel">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-bold text-lg">New reports to acknowledge</h2>
            <p className="text-sm text-on-surface/75">Acknowledging tells everyone in the room that someone has seen it.{!authorized && ' Sign in to acknowledge.'}</p>
          </div>
          <button type="button" className="location-card-close w-10! h-10!" aria-label="Close list" onClick={() => setOpen(false)}><X size={18} aria-hidden="true" /></button>
        </div>
        {burst && <p className="text-sm font-semibold">More than {BURST_COUNT} arrived in the last 10 minutes, so they are grouped by municipality.</p>}
        <div className="alarm-list">
          {burst ? groupByMunicipality(queue).map(([place, items]) => <section key={place} className="space-y-1">
            <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">{place} · {items.length}</h3>
              {authorized && navigator.onLine && <button type="button" className="ack-button" onClick={() => ackGroup(items)}>Acknowledge all {items.length}</button>}</div>
            <ul>{items.map(h => <QueueItem key={h.id} hazard={h} />)}</ul>
          </section>) : <ul>{queue.map(h => <QueueItem key={h.id} hazard={h} />)}</ul>}
        </div>
        <label className="reference-check text-sm"><input type="checkbox" checked={optIn} onChange={toggleOptIn} />Sound and a notification for new critical reports while this tab is in the background</label>
      </div>}
    </div>
  );
}
