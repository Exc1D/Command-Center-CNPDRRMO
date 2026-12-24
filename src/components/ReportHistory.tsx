import { useState } from 'react';
import { formatDate } from '../lib/utils';
import { hazardDefinition } from '../lib/reference';

type Change = { field: string; from?: unknown; to?: unknown };
type Entry = { version: number; changedAt: string; changes: Change[] };

const LABELS: Record<string, string> = { type: 'Hazard type', severity: 'Severity', title: 'Title', municipality: 'Municipality', barangay: 'Barangay', affectedPopulation: 'People affected', dateAdded: 'Reported time', symbolKey: 'Symbol' };
export function describeChange({ field, from, to }: Change) {
  if (field === 'notes') return 'Field notes edited';
  if (field === 'geometry') return 'Pin moved';
  if (field === 'resolvedAt') return to ? 'Marked resolved' : 'Reopened';
  const show = (value: unknown) => value == null || value === '' ? 'not set'
    : field === 'type' ? hazardDefinition(String(value))?.label ?? String(value)
    : field === 'dateAdded' ? formatDate(String(value), 'MMM d, HH:mm')
    : typeof value === 'number' ? value.toLocaleString() : String(value);
  return `${LABELS[field] ?? field}: ${show(from)} → ${show(to)}`;
}

// Folded until asked for: who opens it is checking how a report changed, not reading the situation.
export function ReportHistory({ id }: { id: string }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState('');
  const load = async () => {
    setError('');
    try {
      const response = await fetch(`/api/hazards/${id}/history`, { cache: 'no-store' });
      if (!response.ok) throw new Error();
      setEntries(await response.json());
    } catch { setError('Could not load the changes. They need a connection to the server.'); }
  };
  return (
    <details className="report-history" onToggle={event => { if ((event.currentTarget as HTMLDetailsElement).open && !entries) void load(); }}>
      <summary>Changes to this report</summary>
      {error ? <p role="alert">{error}</p> : !entries ? <p>Loading…</p> : !entries.length ? <p>No changes since it was reported.</p>
        : <ol>{entries.map(entry => <li key={entry.version}><time dateTime={entry.changedAt}>{formatDate(entry.changedAt, 'MMM d, HH:mm')}</time><ul>{entry.changes.map(change => <li key={change.field}>{describeChange(change)}</li>)}</ul></li>)}</ol>}
    </details>
  );
}
