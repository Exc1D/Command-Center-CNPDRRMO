import { IncidentForm } from './IncidentForm';
import { filterMapRecords, hazardDefinition, ROAD_STATUS, SEVERITY_STYLE } from '../lib/reference';
import { usePlanningStore } from '../lib/planningStore';
import { SeverityShape } from './SeverityShape';
import { CSS_INK } from '../lib/palette';
import { PLANNING_SYMBOLS } from '../lib/planning';
import { useState, useEffect } from 'react';
import { useStore, DISASTER_TYPES } from '../lib/store';
import { HazardAPI } from '../lib/api';
import { v4 as uuidv4 } from 'uuid';
import { motion, AnimatePresence } from 'framer-motion';
import { Edit3, X, AlertTriangle, Check, CheckCheck, ChevronLeft, ChevronRight, Delete, CloudUpload, Crosshair, Move, RotateCcw, Share2, Trash2, LockKeyhole } from 'lucide-react';
import { detectLocationFromGeometry, formatDate, getCentroid } from '../lib/utils';
import { formatDistanceToNowStrict } from 'date-fns';
import { MAP_CONFIG } from '../lib/constants';
import type { Hazard } from '../lib/db';
import { announceSave, reviewOrder, saveHazardChange, showHazard } from '../lib/mapActions';
import { barangayContact } from '../lib/nearby';
import { PhoneLinks } from './PhoneLinks';
import { hazardText, shareText } from '../lib/share';
import { NearestCenters } from './NearestCenters';
import { ReportHistory } from './ReportHistory';

export function DropTagModal() {
  const {isDropTagModalOpen,dropTagTempGeometry,closeDropTagModal}=useStore();
  return isDropTagModalOpen ? <IncidentForm geometry={dropTagTempGeometry} onClose={closeDropTagModal}/> : null;
}

// Ends an incident without erasing it: it leaves the map and the counts, and stays in search, exports and history.
function ResolveButton({ hazard }: { hazard: Hazard }) {
  const [busy, setBusy] = useState(false);
  const apply = async (change: Partial<Hazard>, text: string) => {
    setBusy(true);
    try { announceSave(await saveHazardChange(hazard, change), text); }
    catch { /* the shared sync banner reports authorization and validation failures */ }
    setBusy(false);
  };
  if (hazard.type === 'road') {
    if (hazard.severity === 'Passable') return null;
    return <button type="button" disabled={busy} className="card-action card-action--ok" onClick={() => apply({ severity: 'Passable' }, 'Road marked passable')}><CheckCheck size={16} aria-hidden="true" />Mark passable</button>;
  }
  return hazard.resolvedAt
    ? <button type="button" disabled={busy} className="card-action" onClick={() => apply({ resolvedAt: null }, 'Incident reopened')}><RotateCcw size={16} aria-hidden="true" />Reopen</button>
    : <button type="button" disabled={busy} className="card-action card-action--ok" onClick={() => apply({ resolvedAt: new Date().toISOString() }, 'Incident resolved')}><CheckCheck size={16} aria-hidden="true" />Mark resolved</button>;
}

export function PopUpCard() {
  const { selectedHazard, setSelectedHazard, setHazards, openPinModal, openEditModal, isMapAuthorized } = useStore();
  // Re-render every 30 s so "12 minutes ago" stays true while the card is open (C10).
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!selectedHazard) return;
    const timer = window.setInterval(() => setTick(tick => tick + 1), 30_000);
    return () => window.clearInterval(timer);
  }, [selectedHazard]);

  const moving = useStore(state => Boolean(state.movingRecord));
  if (!selectedHazard || moving) return null;

  const typeDef = hazardDefinition(selectedHazard.type);
  const isResource = selectedHazard.type === 'resource';
  const isRoad = selectedHazard.type === 'road';
  const symbolLabel = PLANNING_SYMBOLS.find(symbol => symbol.key === selectedHazard.symbolKey)?.label;

  const severityStyle = !isResource && !isRoad ? SEVERITY_STYLE[selectedHazard.severity] : undefined;
  const resolved = selectedHazard.resolvedAt;
  const contact = isResource ? null : barangayContact(selectedHazard.municipality, selectedHazard.barangay);
  const point = getCentroid(selectedHazard.geometry);
  const canResolve = isMapAuthorized && !isResource && selectedHazard.syncStatus !== 'conflict' && !(isRoad && selectedHazard.severity === 'Passable');
  const accent = resolved ? CSS_INK.minor : isRoad ? ROAD_STATUS[selectedHazard.severity] : severityStyle?.color ?? typeDef?.color;
  const kind = isResource ? 'Resource pin' : isRoad ? 'Road / bridge status' : 'Incident report';
  const added = new Date(selectedHazard.dateAdded);
  const age = Number.isNaN(added.getTime()) ? '' : formatDistanceToNowStrict(added, { addSuffix: true });
  const zoomTo = () => { if (point) useStore.getState().flyTo([point.lat, point.lng], MAP_CONFIG.BARANGAY_ZOOM); };

  return (
    <motion.div 
      key={selectedHazard.id}
      role="dialog"
      aria-labelledby="incident-card-title"
      // Settles in without overshoot, so the card arrives calmly (C2).
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 12, scale: 0.98 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      style={{ transformOrigin: 'bottom right' }}
      className="incident-card absolute bottom-6 right-6 z-[400] w-[min(360px,calc(100%-32px))] overflow-y-auto bg-surface-container-lowest shadow-panel rounded-2xl"
    >
      <div className="h-1 w-full" style={{ backgroundColor: accent }} />
      <ReportStepper current={selectedHazard} />
      <div className="p-5 space-y-4">
        <div className="flex justify-between items-start gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-on-surface/70">{kind}{age && <> · <time dateTime={selectedHazard.dateAdded}>{age}</time></>}</p>
            <h3 id="incident-card-title" className="text-xl font-bold text-on-surface leading-tight mt-0.5">
              {selectedHazard.title || typeDef?.label}
            </h3>
            <p className="text-sm text-on-surface/75 mt-1">{[typeDef?.label, symbolLabel].filter(Boolean).join(' · ')}</p>
          </div>
          <button onClick={() => setSelectedHazard(null)} aria-label="Close details" className="location-card-close w-10! h-10!">
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {(isRoad || severityStyle || (!isResource && selectedHazard.severity)) && (
          <span className="severity-pill" style={{ ['--pill' as string]: accent }}>
            {resolved ? <CheckCheck size={14} aria-hidden="true" /> : severityStyle && <SeverityShape level={selectedHazard.severity} />}
            {resolved ? `Resolved · was ${selectedHazard.severity.toLowerCase()}` : <>{selectedHazard.severity}{!isRoad && ' severity'}</>}
          </span>
        )}

        <dl className="incident-facts">
          <dt>Location</dt><dd>{[selectedHazard.barangay || 'Barangay unknown', selectedHazard.municipality || 'Location unknown'].join(', ')}</dd>
          {!isResource && !isRoad && <><dt>People affected</dt><dd>{selectedHazard.affectedPopulation == null ? 'Not reported' : selectedHazard.affectedPopulation.toLocaleString()}{selectedHazard.affectedPopulationBasis === 'population_estimate' && <span className="block text-xs font-normal text-on-surface/70">Provisional household-data estimate</span>}</dd></>}
          <dt>Reported</dt><dd>{formatDate(selectedHazard.dateAdded, 'MMM d, yyyy · HH:mm')}</dd>
          {resolved && <><dt>Resolved</dt><dd>{formatDate(resolved, 'MMM d, yyyy · HH:mm')}</dd></>}
          {contact?.captain && <><dt>Kapitan</dt><dd>{contact.captain}{contact.contact && <PhoneLinks contact={contact.contact} />}</dd></>}
        </dl>

        <div>
          <p className="text-xs font-semibold text-on-surface/70 mb-1">Field notes</p>
          <p className="text-sm text-on-surface leading-relaxed bg-surface-container-low p-3 rounded-xl whitespace-pre-wrap">
            {selectedHazard.notes || <span className="text-on-surface/60">No notes.</span>}
          </p>
        </div>

        {!isResource && !isRoad && !resolved && point && <NearestCenters from={point} />}

        {selectedHazard.syncStatus && selectedHazard.syncStatus !== 'synced' && selectedHazard.syncStatus !== 'conflict' && (
          <p className="flex items-center gap-2 rounded-xl bg-caution-container text-on-caution-container px-3 py-2 text-sm font-semibold">
            <CloudUpload size={16} aria-hidden="true" /> Saved on this device, not yet sent to the server
          </p>
        )}
        {selectedHazard.syncStatus === 'conflict' && (
          <div className="rounded-xl bg-error-container p-3 text-sm space-y-2">
            <p className="font-semibold flex items-center gap-2 text-on-error-container"><AlertTriangle size={16} aria-hidden="true" />Someone else changed this report. The server version is shown.</p>
            <div className="flex gap-2">
              <button className="flex-1 min-h-11 bg-surface-container-lowest rounded-lg font-semibold" onClick={async () => {
                await HazardAPI.acceptHazardConflict(selectedHazard.id);
                const hazards = await HazardAPI.getAllHazards();
                setHazards(hazards);
                setSelectedHazard(hazards.find(item => item.id === selectedHazard.id) ?? null);
              }}>Keep server</button>
              <button disabled={!isMapAuthorized} className="flex-1 min-h-11 bg-tertiary text-on-tertiary rounded-lg font-semibold disabled:opacity-40" onClick={async () => {
                await HazardAPI.applyHazardConflict(selectedHazard.id);
                const hazards = await HazardAPI.getAllHazards();
                setHazards(hazards);
                setSelectedHazard(hazards.find(item => item.id === selectedHazard.id) ?? null);
              }}>Apply local</button>
            </div>
          </div>
        )}

        {isMapAuthorized && <ReportHistory key={`${selectedHazard.id}:${selectedHazard.version}`} id={selectedHazard.id} />}

        <div className="card-foot space-y-2">
          <div className="card-tools">
            <button type="button" onClick={zoomTo}><Crosshair size={18} aria-hidden="true" />Zoom to</button>
            <button type="button" onClick={() => void shareText(hazardText(selectedHazard))}><Share2 size={18} aria-hidden="true" />Share</button>
            {isMapAuthorized && <button type="button" onClick={() => openEditModal(selectedHazard)}><Edit3 size={18} aria-hidden="true" />Edit</button>}
            {isMapAuthorized && selectedHazard.geometry?.type === 'Point' && selectedHazard.syncStatus !== 'conflict' && <button type="button" onClick={() => useStore.getState().setMovingRecord({ kind: 'hazard', id: selectedHazard.id })}><Move size={18} aria-hidden="true" />Move</button>}
          </div>
          {isMapAuthorized && <div className="grid grid-cols-2 gap-2">
            {canResolve && <ResolveButton hazard={selectedHazard} />}
            <button type="button" onClick={() => openPinModal('delete', selectedHazard.id)} className={`card-action card-action--danger ${canResolve ? '' : 'col-span-2'}`}><Trash2 className="w-4 h-4" aria-hidden="true" /> Delete report</button>
          </div>}
        </div>
      </div>
    </motion.div>
  );
}

// Working through a list: the next report opens in the same place, worst first, without going back to the map.
function ReportStepper({ current }: { current: Hazard }) {
  const incidents = useStore(state => state.filteredHazards);
  const hazards = useStore(state => state.hazards);
  const municipality = useStore(state => state.selectedMunicipality);
  const barangay = useStore(state => state.selectedBarangay);
  const isPlanningMode = usePlanningStore(state => state.isPlanningMode);
  const list = reviewOrder(incidents, filterMapRecords(hazards, ['road'], municipality, barangay));
  const at = list.findIndex(item => item.id === current.id);
  if (isPlanningMode || at < 0 || list.length < 2) return null;
  const go = (by: number) => showHazard(list[(at + by + list.length) % list.length]);
  return <div className="report-stepper">
    <button type="button" aria-label="Previous report" onClick={() => go(-1)}><ChevronLeft size={20} aria-hidden="true" /></button>
    <span aria-live="polite">Report {at + 1} of {list.length}<small> · most urgent first</small></span>
    <button type="button" aria-label="Next report" onClick={() => go(1)}><ChevronRight size={20} aria-hidden="true" /></button>
  </div>;
}

export function PinModal() {
  const { isPinModalOpen, pinActionType, pinActionData, closePinModal, setHazards, setSelectedHazard, setMapAuthorized } = useStore();
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);
  const [operationError, setOperationError] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [success, setSuccess] = useState(false);
  const [message, setMessage] = useState('');
  const busy = error || isVerifying || success;
  // Short buzz on phones that support it; silently skipped elsewhere.
  const buzz = (pattern: number | number[]) => navigator.vibrate?.(pattern);

  useEffect(() => {
    if (isPinModalOpen) {
      setPin('');
      setError(false);
      setOperationError(false);
      setIsVerifying(false);
      setSuccess(false);
      setMessage('');
    }
  }, [isPinModalOpen]);

  useEffect(() => {
    if (pin.length === 4 && !isVerifying) {
      verifyPin();
    }
  }, [pin]);

  const verifyPin = async () => {
    setIsVerifying(true);
    setMessage('');
    try {
      const response = await fetch('/api/verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      const data = await response.json();
      if (data.valid) {
        // Hold the green "accepted" state briefly so the unlock reads as a confirmation, not a vanish.
        setSuccess(true);
        buzz(30);
        await new Promise(resolve => setTimeout(resolve, 450));
        if (pinActionType === 'delete') {
          await handleDelete();
        } else if (pinActionType === 'unlock') {
          handleUnlock();
        }
      } else {
        setMessage('Wrong PIN. Try again.');
        setError(true);
        buzz([40, 60, 40]);
        setTimeout(() => {
          setPin('');
          setError(false);
        }, 500);
      }
    } catch {
      setMessage('Could not check the PIN. Check your connection and try again.');
      setError(true);
      setTimeout(() => {
        setPin('');
        setError(false);
      }, 500);
    } finally {
      setIsVerifying(false);
    }
  };

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (!isPinModalOpen) return;
      if (e.key >= '0' && e.key <= '9') {
        if (pin.length < 4 && !busy) {
          setPin(prev => prev + e.key);
        }
      } else if (e.key === 'Backspace') {
        if (!busy) setPin(prev => prev.slice(0, -1));
      } else if (e.key === 'Escape') {
        closePinModal();
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isPinModalOpen, pin, busy]);

  const handleDelete = async () => {
    if (pinActionData) {
      try {
        await HazardAPI.deleteHazard(pinActionData);
        const hazards = await HazardAPI.getAllHazards();
        setHazards(hazards);
        setSelectedHazard(null);
        closePinModal();
      } catch {
        setSuccess(false);
        setPin('');
        setMessage('Could not delete this record. Try again.');
        setOperationError(true);
        setTimeout(() => {
          setOperationError(false);
        }, 500);
      }
    }
  };

  const handleUnlock = () => {
    setMapAuthorized(true);
    closePinModal();
  };

  const handleKeyPress = (num: string) => {
    if (pin.length < 4 && !busy) {
      setPin(prev => prev + num);
    }
  };

  if (!isPinModalOpen) return null;

  return (
    <div className="backdrop-in fixed inset-0 z-[2000] flex items-center justify-center bg-on-surface/20 backdrop-blur-sm">
      <motion.div 
        initial={{ opacity: 0, scale: 0.9 }}
        animate={error || operationError ? { opacity: 1, scale: 1, x: [-10, 10, -10, 10, 0] } : { opacity: 1, scale: 1, x: 0 }}
        transition={{ type: 'spring', duration: 0.45, bounce: 0.3, x: { duration: 0.3 } }}
        className="w-[min(340px,calc(100vw-32px))] bg-surface-container-lowest shadow-panel rounded-2xl p-7 relative"
      >
        <button aria-label="Close PIN verification" onClick={closePinModal} className="location-card-close absolute top-3 right-3 w-10! h-10!">
          <X className="w-5 h-5" />
        </button>

        <div className="flex flex-col items-center text-center mb-6">
          <motion.div
            animate={success ? { scale: [1, 1.15, 1] } : { scale: 1 }}
            className={`w-14 h-14 rounded-full flex items-center justify-center font-bold text-3xl mx-auto mb-4 transition-colors duration-300 ${success ? 'bg-success text-surface-container-lowest' : pinActionType === 'delete' ? 'bg-error-container text-on-error-container' : 'bg-[rgb(0_122_255/0.12)] text-tertiary'}`}
          >
            {success ? <Check className="w-7 h-7" strokeWidth={3} /> : pinActionType === 'unlock' ? <LockKeyhole className="w-6 h-6" aria-hidden="true" /> : <Trash2 className="w-6 h-6" aria-hidden="true" />}
          </motion.div>
          <h2 className="text-xl font-bold tracking-tight text-on-surface">Enter PIN</h2>
          <p className="text-sm text-on-surface/75 mt-1.5">
            {pinActionType === 'unlock' 
              ? 'Unlocks adding and editing reports on the map.' 
              : 'Confirms deleting this report. This cannot be undone.'}
          </p>
        </div>
        <p role="alert" className="min-h-5 -mt-3 mb-3 text-center text-sm font-semibold text-on-error-container">{message}</p>

        {/* PIN Indicators */}
        <div className={`flex justify-center gap-3 mb-3 ${isVerifying ? 'animate-pulse' : ''}`}>
          {[0, 1, 2, 3].map(i => {
            const filled = pin.length > i;
            return (
              <motion.div
                key={i}
                animate={success ? { scale: [1, 1.4, 1] } : filled ? { scale: [0.5, 1.3, 1] } : { scale: 1 }}
                transition={{ duration: 0.28, delay: success ? i * 0.05 : 0 }}
                className={`w-4 h-4 rounded-full transition-colors duration-200 border-2 ${
                  success ? 'bg-success border-success'
                  : filled
                    ? error ? 'bg-primary border-primary' : 'bg-tertiary border-tertiary shadow-[0_0_8px_rgba(0,94,145,0.4)]'
                    : 'bg-transparent border-on-surface/30'
                }`}
              />
            );
          })}
        </div>
        <p aria-live="polite" className={`mb-6 text-center text-xs font-medium ${success ? 'text-success' : 'text-on-surface/70'}`}>
          {success ? 'PIN accepted' : isVerifying ? 'Checking…' : 'Opens by itself after the 4th digit'}
        </p>

        {/* Keypad */}
        <div className="grid grid-cols-3 gap-3">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(num => (
            <button
              key={num}
              onClick={() => handleKeyPress(num.toString())}
              className="h-14 bg-surface-container-low hover:bg-surface-container shadow-sm flex items-center justify-center font-semibold tabular-nums text-xl text-on-surface rounded-md transition-[transform,background-color] active:scale-95 active:bg-surface-container-high disabled:opacity-60"
              disabled={busy}
            >
              {num}
            </button>
          ))}
          <button
            onClick={() => handleKeyPress('0')}
            className="h-14 bg-surface-container-low hover:bg-surface-container shadow-sm flex items-center justify-center font-semibold tabular-nums text-xl text-on-surface rounded-md transition-[transform,background-color] active:scale-95 active:bg-surface-container-high disabled:opacity-60 col-start-2"
            disabled={busy}
          >
            0
          </button>
          <button
            aria-label="Remove last PIN digit"
            onClick={() => setPin(prev => prev.slice(0, -1))}
            disabled={busy || pin.length === 0}
            className="h-14 bg-transparent hover:bg-surface-container text-on-surface/50 hover:text-on-surface flex items-center justify-center transition-[transform,background-color] active:scale-95 rounded-md disabled:opacity-30"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>
      </motion.div>
    </div>
  );
}
