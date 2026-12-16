import { useState, useEffect, useRef } from 'react';
import { useStore } from '../lib/store';
import { EvacuationCenterAPI } from '../lib/api';
import { v4 as uuidv4 } from 'uuid';
import { motion } from 'framer-motion';
import { X, MapPin } from 'lucide-react';
import { detectLocationFromGeometry } from '../lib/utils';

const CENTER_TYPES = [
  { id: 'school', label: 'School' },
  { id: 'barangay_hall', label: 'Barangay hall' },
  { id: 'church', label: 'Church' },
  { id: 'covered_court', label: 'Covered court' },
  { id: 'other', label: 'Other' },
];

export function EvacuationCenterModal() {
  const {
    isEvacuationCenterModalOpen,
    evacuationCenterTempCoords,
    closeEvacuationCenterModal,
    setEvacuationCenters,
  } = useStore();

  const [name, setName] = useState('');
  const [type, setType] = useState<'school' | 'barangay_hall' | 'church' | 'covered_court' | 'other'>('barangay_hall');
  const [capacity, setCapacity] = useState('');
  const [municipality, setMunicipality] = useState('');
  const [barangay, setBarangay] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isDetecting, setIsDetecting] = useState(false);
  const detectStartedRef = useRef(false);

  useEffect(() => {
    if (isEvacuationCenterModalOpen) {
      setName('');
      setType('barangay_hall');
      setCapacity('');
      setMunicipality('');
      setBarangay('');
      setIsDetecting(true);
      detectStartedRef.current = false;
    }
  }, [isEvacuationCenterModalOpen]);

  useEffect(() => {
    if (!isEvacuationCenterModalOpen || !evacuationCenterTempCoords || detectStartedRef.current) return;
    if (municipality || barangay) return;

    detectStartedRef.current = true;
    const geometry = {
      type: 'Point',
      coordinates: [evacuationCenterTempCoords[0], evacuationCenterTempCoords[1]]
    };
    detectLocationFromGeometry(geometry).then((location) => {
      if (location) {
        setMunicipality(location.municipality);
        setBarangay(location.barangay);
      }
      setIsDetecting(false);
    });
  }, [isEvacuationCenterModalOpen, evacuationCenterTempCoords]);

  const parsedCapacity = capacity ? parseInt(capacity, 10) : NaN;

  const handleSave = async () => {
    if (!name.trim() || !evacuationCenterTempCoords || isNaN(parsedCapacity) || parsedCapacity <= 0) return;
    setIsSaving(true);
    try {
      const newCenter = {
        id: uuidv4(),
        name: name.trim(),
        type,
        capacity: parsedCapacity,
        municipality,
        barangay,
        coordinates: evacuationCenterTempCoords,
        dateAdded: new Date().toISOString()
      };
      await EvacuationCenterAPI.addCenter(newCenter);
      const centers = await EvacuationCenterAPI.getAllCenters();
      setEvacuationCenters(centers);
      closeEvacuationCenterModal();
    } finally {
      setIsSaving(false);
    }
  };

  if (!isEvacuationCenterModalOpen) return null;

  const capacityMissing = isNaN(parsedCapacity) || parsedCapacity <= 0;

  return (
    <div className="backdrop-in fixed inset-0 z-[1000] flex items-center justify-center bg-on-surface/20 backdrop-blur-sm p-4">
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="center-modal-title"
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 16 }}
        className="bg-surface-container-lowest shadow-panel w-full max-w-sm overflow-hidden text-on-surface rounded-2xl p-6 relative"
      >
        <div className="flex justify-between items-start mb-5">
          <div>
            <p className="text-xs font-semibold text-on-surface/70 mb-1 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5" aria-hidden="true" /> New evacuation center
            </p>
            <h2 id="center-modal-title" className="text-xl font-display font-bold text-on-surface">Add evacuation center</h2>
          </div>
          <button onClick={closeEvacuationCenterModal} aria-label="Close" className="location-card-close w-10! h-10!">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4">
          <label className="block">
            <span className="block text-sm font-semibold mb-1.5">Center name</span>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. San Jose Elementary School" className="w-full min-h-11 bg-surface-container-lowest border border-outline-variant px-3 text-base rounded-xl text-on-surface transition-colors" />
          </label>

          <label className="block">
            <span className="block text-sm font-semibold mb-1.5">Type</span>
            <select value={type} onChange={(e) => setType(e.target.value as any)} className="reference-select">
              {CENTER_TYPES.map(t => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="block text-sm font-semibold mb-1.5">Capacity <span className="font-normal text-on-surface/70">(persons)</span></span>
            <input type="number" inputMode="numeric" value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="e.g. 150" min="1" className="w-full min-h-11 bg-surface-container-lowest border border-outline-variant px-3 text-base rounded-xl text-on-surface transition-colors" />
          </label>

          {/* Filled from where the pin was dropped; editable when the boundary data is missing or wrong. */}
          <fieldset>
            <legend className="block text-sm font-semibold mb-1.5">Location {isDetecting && <span className="font-normal text-on-surface/70">· finding from the map…</span>}</legend>
            <div className="grid grid-cols-2 gap-2">
              <input type="text" aria-label="Municipality" value={municipality} onChange={(e) => setMunicipality(e.target.value)} placeholder="Municipality" className="w-full min-h-11 bg-surface-container-lowest border border-outline-variant px-3 text-base rounded-xl text-on-surface transition-colors" />
              <input type="text" aria-label="Barangay" value={barangay} onChange={(e) => setBarangay(e.target.value)} placeholder="Barangay" className="w-full min-h-11 bg-surface-container-lowest border border-outline-variant px-3 text-base rounded-xl text-on-surface transition-colors" />
            </div>
          </fieldset>
        </div>

        <div className="mt-6">
          {/* While disabled, the button says what is missing instead of greying out silently. */}
          <button
            onClick={handleSave}
            disabled={isSaving || !name.trim() || !evacuationCenterTempCoords || capacityMissing}
            className="btn-primary w-full min-h-12 rounded-xl font-semibold disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {isSaving ? 'Saving…' : !name.trim() ? 'Add a name to save' : capacityMissing ? 'Add a capacity to save' : 'Save center'}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
