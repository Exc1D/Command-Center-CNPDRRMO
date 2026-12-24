import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { formatDistanceToNowStrict } from 'date-fns';
import { useStore } from '../lib/store';
import { AlertTriangle, CloudUpload, Crosshair, Edit3, Move, Share2, Trash2, X } from 'lucide-react';
import { CENTER_STATUS, centerOccupancyTone, formatDate } from '../lib/utils';
import { EvacuationCenterAPI } from '../lib/api';
import { announceSave, saveCenterChange } from '../lib/mapActions';
import { barangayContact, telHref } from '../lib/nearby';
import { centerText, shareText } from '../lib/share';
import { MAP_CONFIG } from '../lib/constants';
import type { EvacuationCenter } from '../lib/db';

const CENTER_TYPE_LABELS: Record<string, string> = {
  school: 'School',
  barangay_hall: 'Barangay hall',
  church: 'Church',
  covered_court: 'Covered court',
  other: 'Other',
};

// Grouped the way DROMIC reports read: who is inside now, and everyone served so far.
const COUNT_GROUPS = [
  ['Inside now', [['familiesNow', 'Families'], ['personsNow', 'Persons']]],
  ['Served so far', [['familiesCumulative', 'Families'], ['personsCumulative', 'Persons']]],
] as const;
type CountField = typeof COUNT_GROUPS[number][1][number][0];
const COUNT_FIELDS: CountField[] = ['familiesNow', 'personsNow', 'familiesCumulative', 'personsCumulative'];

const ago = (iso?: string) => {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime()) ? formatDistanceToNowStrict(date, { addSuffix: true }) : '';
};

function OccupancyEditor({ center }: { center: EvacuationCenter }) {
  const [status, setStatus] = useState(center.status ?? 'standby');
  const [counts, setCounts] = useState(() => Object.fromEntries(COUNT_FIELDS.map(field => [field, center[field] ?? 0])) as Record<CountField, number>);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      // Cumulative counts everyone ever served, so it can never trail the current headcount.
      announceSave(await saveCenterChange(center, {
        ...counts,
        status,
        familiesCumulative: Math.max(counts.familiesCumulative, counts.familiesNow),
        personsCumulative: Math.max(counts.personsCumulative, counts.personsNow),
        occupancyUpdatedAt: new Date().toISOString(),
      }), 'Occupancy updated');
    } catch { /* the shared sync banner reports authorization and validation failures */ }
    setSaving(false);
  };

  return (
    <div className="rounded-2xl bg-surface-container-low p-3 space-y-3">
      {/* Four statuses, all visible: one tap instead of opening a list (Roth & Harrower). */}
      <fieldset>
        <legend className="text-sm font-semibold mb-1.5">Status</legend>
        <div className="center-status-options">
          {Object.entries(CENTER_STATUS).map(([value, { label }]) => (
            <label key={value}>
              <input type="radio" name={`status-${center.id}`} value={value} checked={status === value} onChange={() => setStatus(value as typeof status)} />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {COUNT_GROUPS.map(([group, fields]) => (
        <fieldset key={group}>
          <legend className="text-sm font-semibold mb-1.5">{group}</legend>
          <div className="grid grid-cols-2 gap-2">
            {fields.map(([field, label]) => (
              <label key={field} className="block text-xs font-medium text-on-surface/75">
                {label}
                <input type="number" min={0} step={1} inputMode="numeric" value={counts[field]} aria-label={`${label} ${group.toLowerCase()}`}
                  onChange={event => setCounts(current => ({ ...current, [field]: Math.max(0, Math.floor(Number(event.target.value) || 0)) }))}
                  className="mt-1 w-full min-h-11 bg-surface-container-lowest border border-outline-variant px-3 text-base rounded-lg text-on-surface font-semibold tabular-nums" />
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <button onClick={save} disabled={saving} className="btn-primary w-full min-h-11 rounded-xl font-semibold disabled:opacity-50">
        {saving ? 'Saving…' : 'Update occupancy'}
      </button>
    </div>
  );
}

export function EvacuationCenterCard() {
  const { selectedEvacuationCenter: center, setSelectedEvacuationCenter, isMapAuthorized, setEvacuationCenters } = useStore();
  // Re-render every 30 s so "updated 5 min ago" stays true while the card is open.
  const [, tick] = useState(0);
  useEffect(() => { const timer = window.setInterval(() => tick(n => n + 1), 30_000); return () => window.clearInterval(timer); }, []);

  const moving = useStore(state => Boolean(state.movingRecord));
  if (!center || moving) return null;

  const tone = centerOccupancyTone(center);
  const persons = center.personsNow ?? 0;
  const percent = center.capacity > 0 ? Math.round((persons / center.capacity) * 100) : 0;
  const updated = ago(center.occupancyUpdatedAt);
  const contact = barangayContact(center.municipality, center.barangay);
  const refresh = async () => {
    const centers = await EvacuationCenterAPI.getAllCenters();
    setEvacuationCenters(centers);
    setSelectedEvacuationCenter(centers.find(item => item.id === center.id) ?? null);
  };
  const zoomTo = () => useStore.getState().flyTo([center.coordinates[1], center.coordinates[0]], MAP_CONFIG.BARANGAY_ZOOM);

  return (
    <motion.div
      key={center.id}
      role="dialog"
      aria-labelledby="center-card-title"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 16 }}
      className="incident-card absolute bottom-6 right-6 z-[400] w-[min(360px,calc(100%-32px))] overflow-y-auto bg-surface-container-lowest shadow-panel rounded-2xl"
    >
      <div className="h-1.5 w-full" style={{ background: tone.color }} />
      <div className="p-5 space-y-4">
        <div className="flex justify-between items-start gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-on-surface/70">Evacuation center · {CENTER_TYPE_LABELS[center.type] ?? 'Other'}</p>
            <h3 id="center-card-title" className="place-name text-xl text-on-surface leading-tight mt-0.5">{center.name}</h3>
            <p className="text-sm text-on-surface/75 mt-1">{[center.barangay, center.municipality].filter(Boolean).join(', ') || 'Location unknown'}</p>
          </div>
          <button onClick={() => setSelectedEvacuationCenter(null)} aria-label="Close center details" className="location-card-close w-10! h-10!">
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* The meter carries its numbers in text, so color is never the only cue. */}
        <div>
          <div className="flex items-baseline justify-between gap-3">
            <span className="severity-pill" style={{ ['--pill' as string]: tone.color }}>{tone.label}</span>
            <span className="text-sm font-semibold tabular-nums">{persons.toLocaleString()} of {center.capacity.toLocaleString()} persons</span>
          </div>
          <div className="occupancy-meter mt-2" role="meter" aria-label="Occupancy" aria-valuemin={0} aria-valuemax={center.capacity} aria-valuenow={persons} aria-valuetext={`${percent}% full`}>
            <span style={{ width: `${Math.min(100, percent)}%`, background: tone.color }} />
          </div>
          <p className="text-xs text-on-surface/75 mt-1.5">{percent}% full · {(center.familiesNow ?? 0).toLocaleString()} families inside{updated && <> · updated <time dateTime={center.occupancyUpdatedAt}>{updated}</time></>}</p>
        </div>

        <dl className="incident-facts">
          <dt>Served so far</dt><dd>{(center.personsCumulative ?? 0).toLocaleString()} persons · {(center.familiesCumulative ?? 0).toLocaleString()} families</dd>
          {contact?.captain && <><dt>Kapitan</dt><dd>{contact.captain}{contact.contact && <><br /><a className="phone-link" href={telHref(contact.contact)}>{contact.contact}</a></>}</dd></>}
          <dt>Added</dt><dd>{formatDate(center.dateAdded, 'MMM d, yyyy · HH:mm')}</dd>
        </dl>

        {isMapAuthorized && center.syncStatus !== 'conflict' && <OccupancyEditor key={`${center.id}:${center.version}`} center={center} />}

        {center.syncStatus && !['synced', 'conflict'].includes(center.syncStatus) && (
          <p className="flex items-center gap-2 rounded-xl bg-caution-container text-on-caution-container px-3 py-2 text-sm font-semibold">
            <CloudUpload size={16} aria-hidden="true" /> Saved on this device, not yet sent to the server
          </p>
        )}
        {center.syncStatus === 'conflict' && (
          <div className="rounded-xl bg-error-container p-3 text-sm space-y-2">
            <p className="font-semibold flex items-center gap-2 text-on-error-container"><AlertTriangle size={16} aria-hidden="true" />Someone else changed this center. The server version is shown.</p>
            <div className="flex gap-2">
              <button className="flex-1 min-h-11 bg-surface-container-lowest rounded-lg font-semibold" onClick={async () => { await EvacuationCenterAPI.acceptCenterConflict(center.id); await refresh(); }}>Keep server</button>
              <button disabled={!isMapAuthorized} className="flex-1 min-h-11 bg-tertiary text-on-tertiary rounded-lg font-semibold disabled:opacity-40" onClick={async () => { await EvacuationCenterAPI.applyCenterConflict(center.id); await refresh(); }}>Apply local</button>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <div className="card-tools">
            <button type="button" onClick={zoomTo}><Crosshair size={18} aria-hidden="true" />Zoom to</button>
            <button type="button" onClick={() => void shareText(centerText(center))}><Share2 size={18} aria-hidden="true" />Share</button>
            {isMapAuthorized && center.syncStatus !== 'conflict' && <>
              <button type="button" onClick={() => useStore.getState().openEvacuationCenterModal(center.coordinates, center)}><Edit3 size={18} aria-hidden="true" />Edit</button>
              <button type="button" onClick={() => useStore.getState().setMovingRecord({ kind: 'center', id: center.id })}><Move size={18} aria-hidden="true" />Move</button>
            </>}
          </div>
          {isMapAuthorized && <button onClick={async () => {
            if (!confirm(`Delete evacuation center “${center.name}”?`)) return;
            try {
              await EvacuationCenterAPI.deleteCenter(center.id);
              setEvacuationCenters(await EvacuationCenterAPI.getAllCenters());
              setSelectedEvacuationCenter(null);
            } catch { /* the shared sync banner reports authorization and validation failures */ }
          }} className="card-action card-action--danger w-full"><Trash2 className="w-4 h-4" aria-hidden="true" />Delete</button>}
        </div>
      </div>
    </motion.div>
  );
}
