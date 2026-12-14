import { useState, useEffect, useId } from 'react';
import { useStore } from '../lib/store';
import { useShallow } from 'zustand/react/shallow';
import { EvacuationCenterAPI } from '../lib/api';
import { motion } from 'framer-motion';
import { X, MapPin } from 'lucide-react';
import { detectLocationFromGeometry } from '../lib/utils';
import { canonicalLocation } from '../lib/reference';
import { Dialog } from './Dialog';
import { LocationFields } from './ReferenceControls';

const CENTER_TYPES = [
  { id: 'school', label: 'School' },
  { id: 'barangay_hall', label: 'Barangay Hall' },
  { id: 'church', label: 'Church' },
  { id: 'covered_court', label: 'Covered Court' },
  { id: 'other', label: 'Other' },
];

const fieldClass = 'w-full min-h-12 bg-surface-container-lowest border border-outline-variant px-3 text-sm rounded-sm outline-none focus:border-primary focus:ring-1 focus:ring-primary text-on-surface transition-colors font-medium';
const labelClass = 'block text-[11px] font-bold text-on-surface/60 uppercase tracking-[0.05em] mb-2';

export function EvacuationCenterModal() {
  const { isEvacuationCenterModalOpen, evacuationCenterTempCoords, closeEvacuationCenterModal, setEvacuationCenters } = useStore(useShallow(state => ({ isEvacuationCenterModalOpen: state.isEvacuationCenterModalOpen, evacuationCenterTempCoords: state.evacuationCenterTempCoords, closeEvacuationCenterModal: state.closeEvacuationCenterModal, setEvacuationCenters: state.setEvacuationCenters })));
  if (!isEvacuationCenterModalOpen || !evacuationCenterTempCoords) return null;
  return <EvacuationCenterForm coords={evacuationCenterTempCoords} onClose={closeEvacuationCenterModal} onSaved={setEvacuationCenters} />;
}

function EvacuationCenterForm({ coords, onClose, onSaved }: {
  coords: [number, number];
  onClose: () => void;
  onSaved: (centers: Awaited<ReturnType<typeof EvacuationCenterAPI.getAllCenters>>) => void;
}) {
  const id = useId();
  const [name, setName] = useState('');
  const [type, setType] = useState<'school' | 'barangay_hall' | 'church' | 'covered_court' | 'other'>('barangay_hall');
  const [capacity, setCapacity] = useState('');
  const [municipality, setMunicipality] = useState('');
  const [barangay, setBarangay] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [suggestion, setSuggestion] = useState('Finding the barangay for this pin…');
  const [error, setError] = useState('');

  // Fill the location from where the pin was placed; the operator only confirms or corrects it.
  useEffect(() => {
    let cancelled = false;
    detectLocationFromGeometry({ type: 'Point', coordinates: [coords[0], coords[1]] })
      .then(result => {
        if (cancelled) return;
        const location = result && canonicalLocation(result.municipality, result.barangay);
        if (location) {
          setMunicipality(current => current || location.municipality);
          setBarangay(current => current || location.barangay);
          setSuggestion('Filled in from where you placed the pin. Change it if it is wrong.');
        } else setSuggestion('No barangay found at this spot. Choose the location.');
      })
      .catch(() => { if (!cancelled) setSuggestion('Could not find the location automatically. Choose it below.'); });
    return () => { cancelled = true; };
  }, [coords]);

  const parsedCapacity = capacity ? parseInt(capacity, 10) : NaN;
  const location = canonicalLocation(municipality, barangay);

  const handleSave = async () => {
    if (!name.trim() || isNaN(parsedCapacity) || parsedCapacity <= 0) return;
    if (!location) { setError('Select a valid municipality and barangay.'); return; }
    setIsSaving(true);
    setError('');
    try {
      await EvacuationCenterAPI.addCenter({
        id: crypto.randomUUID(),
        name: name.trim(),
        type,
        capacity: parsedCapacity,
        municipality: location.municipality,
        barangay: location.barangay,
        coordinates: coords,
        dateAdded: new Date().toISOString(),
      });
      onSaved(await EvacuationCenterAPI.getAllCenters());
      onClose();
    } catch (e) {
      setError(e instanceof Error && e.message ? `Could not save the center: ${e.message}` : 'Could not save the center. Your entries are still here.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog onClose={() => { if (!isSaving) onClose(); }} labelledBy="evacuation-center-heading">
      <motion.div
        initial={{ opacity: 0, scale: 0.9, y: 24 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="bg-surface-container-highest shadow-ambient w-full max-w-sm max-h-[90dvh] overflow-y-auto text-on-surface rounded-xl p-6 relative border border-white/50"
      >
        <div className="flex justify-between items-start mb-4">
          <div>
            <div className="text-[10px] uppercase text-primary mb-1 font-bold tracking-[0.05em] flex items-center gap-2">
              <MapPin className="w-3 h-3" /> New Evacuation Center
            </div>
            <h2 id="evacuation-center-heading" className="text-xl font-display font-bold text-on-surface">Add Evacuation Center</h2>
          </div>
          <button aria-label="Close add evacuation center" onClick={onClose} disabled={isSaving} className="min-w-11 min-h-11 -mr-3 -mt-3 grid place-items-center text-on-surface/40 hover:text-on-surface transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label htmlFor={`${id}-name`} className={labelClass}>Center Name</label>
            <input
              id={`${id}-name`}
              data-autofocus
              type="text"
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. San Jose Elementary School"
              className={fieldClass}
            />
          </div>

          <div>
            <label htmlFor={`${id}-type`} className={labelClass}>Type</label>
            <select
              id={`${id}-type`}
              value={type}
              onChange={(e) => setType(e.target.value as typeof type)}
              className={fieldClass}
            >
              {CENTER_TYPES.map(t => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor={`${id}-capacity`} className={labelClass}>Capacity (persons)</label>
            <input
              id={`${id}-capacity`}
              type="number"
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              placeholder="e.g. 150"
              min="1"
              className={fieldClass}
            />
          </div>

          <LocationFields required municipality={municipality} barangay={barangay} onChange={(m, b) => { setMunicipality(m); setBarangay(b); setSuggestion(''); }} />
          {suggestion && <p role="status" className="text-xs">{suggestion}</p>}
        </div>

        {error && <p role="alert" className="mt-4 text-sm font-semibold text-primary">{error}</p>}

        <div className="mt-6">
          <button
            onClick={handleSave}
            disabled={isSaving || !name.trim() || isNaN(parsedCapacity) || parsedCapacity <= 0 || !location}
            className="w-full min-h-12 py-3 btn-primary font-bold text-[11px] uppercase tracking-[0.05em] shadow-ambient disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {isSaving ? 'Saving...' : !name.trim() ? 'Name Required' : isNaN(parsedCapacity) || parsedCapacity <= 0 ? 'Valid Capacity Required' : !location ? 'Location Required' : 'Save Center'}
          </button>
        </div>
      </motion.div>
    </Dialog>
  );
}
