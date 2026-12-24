import { useState, useEffect, useRef } from 'react';
import { useStore } from '../lib/store';
import { EvacuationCenterAPI } from '../lib/api';
import { v4 as uuidv4 } from 'uuid';
import { motion } from 'framer-motion';
import { X, MapPin } from 'lucide-react';
import type { EvacuationCenter } from '../lib/db';
import { announceSave, saveCenterChange } from '../lib/mapActions';
import { canonicalLocation } from '../lib/reference';
import { detectLocationFromGeometry } from '../lib/utils';
import { LocationFields } from './ReferenceControls';

const CENTER_TYPES = [
  { id: 'school', label: 'School' },
  { id: 'barangay_hall', label: 'Barangay hall' },
  { id: 'church', label: 'Church' },
  { id: 'covered_court', label: 'Covered court' },
  { id: 'other', label: 'Other' },
];
const FIELD = 'w-full min-h-11 bg-surface-container-lowest border border-outline-variant px-3 text-base rounded-xl text-on-surface transition-colors';

export function EvacuationCenterModal() {
  const isOpen = useStore(state => state.isEvacuationCenterModalOpen);
  const coordinates = useStore(state => state.evacuationCenterTempCoords);
  const center = useStore(state => state.editingEvacuationCenter);
  // Mounted fresh for each center, so one center's entries never show up in the next.
  return isOpen ? <CenterForm key={center?.id ?? String(coordinates)} center={center} coordinates={coordinates} /> : null;
}

function CenterForm({ center, coordinates }: { center: EvacuationCenter | null; coordinates: [number, number] | null }) {
  const closeModal = useStore(state => state.closeEvacuationCenterModal);
  const [name, setName] = useState(center?.name ?? '');
  const [type, setType] = useState<EvacuationCenter['type']>(center?.type ?? 'barangay_hall');
  const [capacity, setCapacity] = useState(center ? String(center.capacity) : '');
  const [municipality, setMunicipality] = useState(center?.municipality?.trim() ?? '');
  const [barangay, setBarangay] = useState(center?.barangay?.trim() ?? '');
  const [placeEdited, setPlaceEdited] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDetecting, setIsDetecting] = useState(!center);
  const [error, setError] = useState('');

  useEffect(() => {
    if (center || !coordinates) return;
    let on = true;
    detectLocationFromGeometry({ type: 'Point', coordinates: [coordinates[0], coordinates[1]] })
      .then(found => {
        const place = found && canonicalLocation(found.municipality, found.barangay);
        // Whatever someone has already chosen wins over a late answer.
        if (on && place) { setMunicipality(current => current || place.municipality); setBarangay(current => current || place.barangay); }
      })
      .catch(() => { /* chosen by hand below */ })
      .finally(() => { if (on) setIsDetecting(false); });
    return () => { on = false; };
  }, [center, coordinates]);

  const parsedCapacity = /^\d+$/.test(capacity.trim()) ? Number(capacity) : NaN;
  const capacityMissing = isNaN(parsedCapacity) || parsedCapacity <= 0;
  const samePlace = center && municipality === center.municipality?.trim() && barangay === center.barangay?.trim();
  const placeMissing = !samePlace && !canonicalLocation(municipality, barangay);

  const dirty = name !== (center?.name ?? '') || type !== (center?.type ?? 'barangay_hall') || capacity !== (center ? String(center.capacity) : '') || placeEdited;
  const close = () => { if (!isSaving && (!dirty || confirm('Discard what you typed for this center?'))) closeModal(); };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); closeRef.current(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !coordinates || capacityMissing || placeMissing) return;
    setIsSaving(true); setError('');
    const details = { name: name.trim(), type, capacity: parsedCapacity, municipality, barangay };
    try {
      if (center) {
        // Counts and status may have changed since the dialog opened, so the edit goes on top of the live record.
        const live = useStore.getState().evacuationCenters.find(item => item.id === center.id) ?? center;
        announceSave(await saveCenterChange(live, details), 'Center details saved');
      } else {
        const id = uuidv4();
        await EvacuationCenterAPI.addCenter({ id, ...details, coordinates, dateAdded: new Date().toISOString() });
        const centers = await EvacuationCenterAPI.getAllCenters();
        useStore.getState().setEvacuationCenters(centers);
        announceSave(centers.find(item => item.id === id)?.syncStatus?.startsWith('pending') ? 'queued' : 'saved', 'Center saved');
        useStore.getState().setMapPoint(null);
      }
      closeModal();
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? `Could not save: ${failure.message}` : 'Could not save. Your entries are still here.');
      setIsSaving(false);
    }
  };

  return (
    <div className="backdrop-in fixed inset-0 z-[1000] flex items-center justify-center bg-on-surface/20 backdrop-blur-sm p-4">
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="center-modal-title"
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 16 }}
        className="bg-surface-container-lowest shadow-panel w-full max-w-sm max-h-[90dvh] overflow-y-auto text-on-surface rounded-2xl p-6 relative"
      >
        <form onSubmit={handleSave}>
          <div className="flex justify-between items-start mb-5">
            <div>
              <p className="text-xs font-semibold text-on-surface/70 mb-1 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5" aria-hidden="true" /> {center ? 'Evacuation center' : 'New evacuation center'}
              </p>
              <h2 id="center-modal-title" className="text-xl font-bold text-on-surface">{center ? 'Edit center details' : 'Add evacuation center'}</h2>
            </div>
            <button type="button" onClick={close} aria-label="Close" className="location-card-close w-10! h-10!">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="space-y-4">
            <label className="block">
              <span className="block text-sm font-semibold mb-1.5">Center name</span>
              <input type="text" autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. San Jose Elementary School" className={FIELD} />
            </label>

            <label className="block">
              <span className="block text-sm font-semibold mb-1.5">Type</span>
              <select value={type} onChange={(e) => setType(e.target.value as EvacuationCenter['type'])} className="reference-select">
                {CENTER_TYPES.map(t => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-sm font-semibold mb-1.5">Capacity <span className="font-normal text-on-surface/70">(persons)</span></span>
              <input type="number" inputMode="numeric" value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="e.g. 150" min="1" step="1" className={FIELD} />
            </label>

            {/* Chosen from the barangay list, not typed: a misspelled barangay left the center out of Shelter readiness. */}
            <fieldset>
              <legend className="block text-sm font-semibold mb-1.5">Location {isDetecting && <span className="font-normal text-on-surface/70">· finding from the map…</span>}</legend>
              <LocationFields required municipality={municipality} barangay={barangay} onChange={(m, b) => { setMunicipality(m); setBarangay(b); setPlaceEdited(true); }} />
            </fieldset>
          </div>

          <div className="mt-6 space-y-2">
            {error && <p role="alert" className="text-sm font-semibold text-on-error-container">{error}</p>}
            {/* While disabled, the button says what is missing instead of greying out silently. */}
            <button
              type="submit"
              disabled={isSaving || !name.trim() || !coordinates || capacityMissing || placeMissing}
              className="btn-primary w-full min-h-12 rounded-xl font-semibold disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {isSaving ? 'Saving…' : !name.trim() ? 'Add a name to save' : capacityMissing ? 'Add a capacity to save' : placeMissing ? 'Choose the barangay to save' : center ? 'Save changes' : 'Save center'}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}
