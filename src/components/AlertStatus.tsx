import { useState } from 'react';
import axios from 'axios';
import { format } from 'date-fns';
import { Siren } from 'lucide-react';
import { useStore } from '../lib/store';
import { ALERT_LEVELS, alertLevel, type AlertLevel } from '../lib/reference';

// Phase 6 (G8): the EOC alert status is set by a person on purpose, logged, and shown only when raised (ISA-101).

export type AlertStatus = { level: AlertLevel; note: string | null; updatedAt: string | null; updatedBy: string | null };
const CACHE_KEY = 'alertStatus';

export async function loadAlertStatus() {
  try {
    const status = (await axios.get('/api/alert-status')).data as AlertStatus;
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(status)); } catch { /* private mode */ }
    useStore.getState().setAlertStatus(status);
  } catch {
    // Offline: keep the last status this device saw rather than dropping to normal.
    try { const cached = localStorage.getItem(CACHE_KEY); if (cached && !useStore.getState().alertStatus) useStore.getState().setAlertStatus(JSON.parse(cached)); } catch { /* none cached */ }
  }
}

export function AlertStatusChip({ className = '' }: { className?: string }) {
  const status = useStore(state => state.alertStatus);
  if (!status || status.level === 'white') return null;
  const level = alertLevel(status.level);
  const since = status.updatedAt ? format(new Date(status.updatedAt), 'd MMM HH:mm') : '';
  return (
    <span className={`alert-status-chip ${className}`} data-level={status.level} role="status" title={`${level.label}: ${level.hint}${since ? `. Raised ${since}` : ''}${status.updatedBy ? ` by ${status.updatedBy}` : ''}${status.note ? `. ${status.note}` : ''}`}>
      <Siren size={16} aria-hidden="true" /><span>{level.label}</span>{since && <small className="alert-status-since">since {format(new Date(status.updatedAt!), 'HH:mm')}</small>}
    </span>
  );
}

export function AlertStatusControl() {
  const authorized = useStore(state => state.isMapAuthorized);
  const status = useStore(state => state.alertStatus);
  const current = status?.level ?? 'white';
  const [choice, setChoice] = useState<AlertLevel | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const level = alertLevel(current);
  async function save() {
    if (!choice || choice === current) return;
    setBusy(true); setError('');
    try {
      const saved = (await axios.post('/api/alert-status', { level: choice, note: note.trim() || undefined, editedBy: useStore.getState().operator?.name })).data as AlertStatus;
      useStore.getState().setAlertStatus(saved);
      setChoice(null); setNote('');
    } catch { setError('Could not change the alert status. It needs a connection to the server.'); }
    finally { setBusy(false); }
  }
  return (
    <section aria-labelledby="alert-status-heading" className="space-y-3">
      <div>
        <h3 id="alert-status-heading" className="font-bold text-lg">EOC alert status</h3>
        <p className="text-sm text-on-surface/70"><strong>{level.label}</strong> · {level.hint}{status?.updatedAt ? ` · set ${format(new Date(status.updatedAt), 'd MMM HH:mm')}${status.updatedBy ? ` by ${status.updatedBy}` : ''}` : ''}</p>
      </div>
      {authorized && <>
        <div role="radiogroup" aria-label="Change alert status" className="segmented-row">
          {ALERT_LEVELS.map(item => <button key={item.id} role="radio" aria-checked={(choice ?? current) === item.id} className="segmented-option" onClick={() => setChoice(item.id)}>{item.label}</button>)}
        </div>
        {choice && choice !== current && <div className="space-y-2">
          <label className="block text-sm font-semibold">Reason <span className="font-normal text-on-surface/60">(optional, goes in the log)</span><input className="reference-select mt-1" value={note} maxLength={300} onChange={e => setNote(e.target.value)} placeholder="e.g. PAGASA TCWS no. 2 for Camarines Norte" /></label>
          <div className="flex gap-2"><button className="min-h-11 px-4 rounded-xl btn-primary font-semibold disabled:opacity-60" onClick={save} disabled={busy}>{busy ? 'Saving…' : `Change to ${alertLevel(choice).label}`}</button><button className="min-h-11 px-3" onClick={() => setChoice(null)}>Cancel</button></div>
        </div>}
        {error && <p role="alert" className="text-sm">{error}</p>}
      </>}
    </section>
  );
}
