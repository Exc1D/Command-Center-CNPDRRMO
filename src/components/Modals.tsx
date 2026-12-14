import { IncidentForm } from './IncidentForm';
import { hazardDefinition, ROAD_STATUS } from '../lib/reference';
import { PLANNING_SYMBOLS } from '../lib/planning';
import { useState, useEffect, useEffectEvent } from 'react';
import { useStore } from '../lib/store';
import { useShallow } from 'zustand/react/shallow';
import { HazardAPI } from '../lib/api';
import { motion } from 'framer-motion';
import { Edit3, X, AlertTriangle, ShieldAlert, Check, Delete } from 'lucide-react';
import { formatDate } from '../lib/utils';
import { Dialog } from './Dialog';
import { askConfirm } from './ConfirmDialog';

export function DropTagModal() {
  const {isDropTagModalOpen,dropTagTempGeometry,closeDropTagModal}=useStore(useShallow(state=>({ isDropTagModalOpen: state.isDropTagModalOpen, dropTagTempGeometry: state.dropTagTempGeometry, closeDropTagModal: state.closeDropTagModal })));
  return isDropTagModalOpen ? <IncidentForm geometry={dropTagTempGeometry} onClose={closeDropTagModal}/> : null;
}

export function PopUpCard() {
  const { selectedHazard, setSelectedHazard, setHazards, openEditModal, isMapAuthorized } = useStore(useShallow(state => ({ selectedHazard: state.selectedHazard, setSelectedHazard: state.setSelectedHazard, setHazards: state.setHazards, openEditModal: state.openEditModal, isMapAuthorized: state.isMapAuthorized })));
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const selectedId = selectedHazard?.id;
  useEffect(() => { setDeleteError(''); }, [selectedId]);

  if (!selectedHazard) return null;

  // Editing is already unlocked here and the server checks the session on DELETE, so a confirmation is enough.
  const deleteReport = async () => {
    const name = selectedHazard.title || hazardDefinition(selectedHazard.type)?.label || 'this report';
    if (!await askConfirm({ title: 'Delete this report?', message: `“${name}” will be removed from the map for everyone. This cannot be undone.`, confirmLabel: 'Delete report', tone: 'danger' })) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await HazardAPI.deleteHazard(selectedHazard.id);
      setHazards(await HazardAPI.getAllHazards());
      setSelectedHazard(null);
    } catch {
      setDeleteError('Could not delete this report. Try again.');
    } finally {
      setDeleting(false);
    }
  };

  const typeDef = hazardDefinition(selectedHazard.type);
  const isResource = selectedHazard.type === 'resource';
  const isRoad = selectedHazard.type === 'road';
  const symbolLabel = PLANNING_SYMBOLS.find(symbol => symbol.key === selectedHazard.symbolKey)?.label;

  return (
    <motion.div 
      key={selectedHazard.id}
      initial={{ opacity: 0, y: 24, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 24, scale: 0.94 }}
      style={{ transformOrigin: 'bottom right' }}
      className="absolute bottom-6 right-6 z-[400] w-80 bg-surface-container-lowest shadow-ambient overflow-hidden rounded-xl border border-white/50"
    >
      <div 
        className="h-1.5 w-full" 
        style={{ backgroundColor: isRoad ? ROAD_STATUS[selectedHazard.severity] : typeDef?.color }}
      />
      <div className="p-6">
        <div className="flex justify-between items-start mb-4">
          <div>
            <div className="text-[10px] uppercase text-tertiary mb-1 font-bold tracking-[0.05em]">{isResource ? 'Resource Pin' : isRoad ? 'Road / Bridge Status' : 'Active Hazard Profile'}</div>
            <h3 className="text-xl font-display font-bold text-on-surface leading-tight mb-1">
              {selectedHazard.title || typeDef?.label}
            </h3>
            <p className="text-xs font-semibold text-on-surface/60 mb-3">{[typeDef?.label, symbolLabel].filter(Boolean).join(' · ')}</p>
            {isRoad && <span className="inline-block px-3 py-1 text-[10px] uppercase tracking-[0.05em] font-bold rounded-sm text-white" style={{ backgroundColor: ROAD_STATUS[selectedHazard.severity] }}>{selectedHazard.severity}</span>}
            {!isResource && !isRoad && <span className={`inline-block px-3 py-1 text-[10px] uppercase tracking-[0.05em] font-bold rounded-sm border ${
              selectedHazard.severity === 'Critical' ? 'bg-error-container text-[var(--color-primary-container)] border-error-container' :
              selectedHazard.severity === 'Severe' ? 'bg-[#ffe4cc] text-[#ea580c] border-transparent' :
              selectedHazard.severity === 'Moderate' ? 'bg-[#fef3c7] text-[#ca8a04] border-transparent' :
              'bg-surface-container text-tertiary border-transparent'
            }`}>
              {selectedHazard.severity}
            </span>}
          </div>
          <button aria-label="Close incident details" onClick={() => setSelectedHazard(null)} className="min-w-11 min-h-11 -mr-3 -mt-3 grid place-items-center text-on-surface/40 hover:text-on-surface transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>
        
        <div className="space-y-4 mb-6"><p className="text-sm">{selectedHazard.municipality || "Location unknown"} · {selectedHazard.barangay || "Barangay unknown"}</p>{!isResource && !isRoad && <p className="text-sm">Affected population: {selectedHazard.affectedPopulation == null ? "Unknown" : selectedHazard.affectedPopulation.toLocaleString()} {selectedHazard.affectedPopulationBasis === "population_estimate" && "(provisional population estimate)"}</p>}
          <div>
            <p className="text-[9px] uppercase font-bold text-on-surface/50 tracking-[0.05em]">Timestamp</p>
            <p className="text-sm text-on-surface/80 font-sans font-medium mt-1">{formatDate(selectedHazard.dateAdded, 'MM/dd/yyyy HH:mm:ss')}</p>
          </div>
          <div>
            <p className="text-[9px] uppercase font-bold text-on-surface/50 tracking-[0.05em]">Field Context</p>
            <p className="text-xs text-on-surface/80 leading-relaxed bg-surface-container-low p-3 mt-1 rounded-sm border border-outline-variant/30 font-medium whitespace-pre-wrap">
              {selectedHazard.notes || <span className="italic text-on-surface/40">No operational notes provided.</span>}
            </p>
          </div>
          {selectedHazard.syncStatus && selectedHazard.syncStatus !== 'synced' && selectedHazard.syncStatus !== 'conflict' && (
             <div>
               <p className="text-[9px] uppercase font-bold text-primary tracking-[0.05em] flex items-center gap-1">
                 <AlertTriangle size={10}/> Local Buffer Active
               </p>
             </div>
          )}
          {selectedHazard.syncStatus === 'conflict' && (
            <div className="rounded-sm bg-error-container p-3 text-[10px]">
              <p className="font-bold uppercase mb-2"><AlertTriangle size={10} className="inline mr-1" />Sync conflict — server version shown</p>
              <div className="flex gap-2">
                <button className="flex-1 bg-surface-container-lowest rounded p-2 font-bold" onClick={async () => {
                  await HazardAPI.acceptHazardConflict(selectedHazard.id);
                  const hazards = await HazardAPI.getAllHazards();
                  setHazards(hazards);
                  setSelectedHazard(hazards.find(item => item.id === selectedHazard.id) ?? null);
                }}>Keep server</button>
                <button disabled={!isMapAuthorized} className="flex-1 bg-primary text-on-primary rounded p-2 font-bold disabled:opacity-40" onClick={async () => {
                  await HazardAPI.applyHazardConflict(selectedHazard.id);
                  const hazards = await HazardAPI.getAllHazards();
                  setHazards(hazards);
                  setSelectedHazard(hazards.find(item => item.id === selectedHazard.id) ?? null);
                }}>Apply local</button>
              </div>
            </div>
          )}
        </div>

        {isMapAuthorized && (
          <div className="flex flex-col gap-3">
            <button
              onClick={() => {
                openEditModal(selectedHazard);
              }}
              className="w-full flex items-center justify-center gap-2 bg-transparent hover:bg-surface-container text-tertiary border border-surface-container py-2.5 text-[11px] font-bold uppercase tracking-[0.05em] transition-colors rounded-md"
            >
              <Edit3 className="w-4 h-4" /> Modify Record
            </button>
            {deleteError && <p role="alert" className="text-sm font-semibold text-primary">{deleteError}</p>}
            <button 
              onClick={deleteReport}
              disabled={deleting}
              className="disabled:opacity-50 w-full flex items-center justify-center gap-2 bg-error-container/50 text-[var(--color-primary-container)] hover:bg-[#ffdad6] py-2.5 text-[11px] font-bold uppercase tracking-[0.05em] transition-colors rounded-md"
            >
              <X className="w-4 h-4" /> {deleting ? 'Deleting…' : 'Delete report'}
            </button>
          </div>
        )}
      </div>
    </motion.div>
  );
}

export function PinModal() {
  const { isPinModalOpen, closePinModal, setMapAuthorized } = useStore(useShallow(state => ({ isPinModalOpen: state.isPinModalOpen, closePinModal: state.closePinModal, setMapAuthorized: state.setMapAuthorized })));
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [success, setSuccess] = useState(false);
  const [message, setMessage] = useState('');
  // The server allows 5 tries per 15 minutes; once it refuses, the keypad stays off instead of inviting more tries.
  const [lockedOut, setLockedOut] = useState(false);
  const busy = error || isVerifying || success || lockedOut;
  // Short buzz on phones that support it; silently skipped elsewhere.
  const buzz = (pattern: number | number[]) => navigator.vibrate?.(pattern);

  useEffect(() => {
    if (isPinModalOpen) {
      setPin('');
      setError(false);
      setIsVerifying(false);
      setSuccess(false);
      setMessage('');
      setLockedOut(false);
    }
  }, [isPinModalOpen]);

  // Verify once the 4th digit lands; the event reads the latest state without re-running on every render.
  const onPinComplete = useEffectEvent(() => {
    if (!isVerifying) verifyPin();
  });
  useEffect(() => {
    if (pin.length === 4) onPinComplete();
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
      if (response.status === 429) {
        setPin('');
        setLockedOut(true);
        setMessage('Too many attempts. Wait 15 minutes, then try again.');
        buzz([40, 60, 40]);
        return;
      }
      const data = await response.json().catch(() => ({}));
      if (response.status === 400) {
        setMessage('Enter exactly 4 digits.');
        setError(true);
        setTimeout(() => {
          setPin('');
          setError(false);
        }, 500);
      } else if (data.valid) {
        // Hold the green "accepted" state briefly so the unlock reads as a confirmation, not a vanish.
        setSuccess(true);
        buzz(30);
        await new Promise(resolve => setTimeout(resolve, 450));
        handleUnlock();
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
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isPinModalOpen, pin, busy]);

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
    <Dialog onClose={closePinModal} labelledBy="pin-heading">
      <motion.div 
        initial={{ opacity: 0, scale: 0.9 }}
        animate={error ? { opacity: 1, scale: 1, x: [-10, 10, -10, 10, 0] } : { opacity: 1, scale: 1, x: 0 }}
        transition={{ type: 'spring', duration: 0.45, bounce: 0.3, x: { duration: 0.3 } }}
        className="w-80 bg-surface-container-lowest shadow-ambient rounded-xl p-8 relative border border-white/50"
      >
        <button aria-label="Close PIN verification" onClick={closePinModal} className="absolute top-4 right-4 text-on-surface/40 hover:text-on-surface">
          <X className="w-5 h-5" />
        </button>

        <div className="flex flex-col items-center text-center mb-6">
          <motion.div
            animate={success ? { scale: [1, 1.15, 1] } : { scale: 1 }}
            className={`w-14 h-14 rounded-full flex items-center justify-center font-bold text-3xl mx-auto mb-4 transition-colors duration-300 ${success ? 'bg-success text-white' : 'bg-error-container text-[var(--color-primary-container)] shadow-[0_4px_12px_rgba(183,0,17,0.1)]'}`}
          >
            {success ? <Check className="w-7 h-7" strokeWidth={3} /> : <ShieldAlert className="w-6 h-6" />}
          </motion.div>
          <h2 id="pin-heading" className="text-xl font-display font-bold tracking-tight text-on-surface">Enter PIN</h2>
          <p className="text-[11px] text-on-surface/60 mt-2 font-medium uppercase tracking-[0.05em]">
            Enter the 4-digit PIN to add and edit pins on the map.
          </p>
        </div>
        <p role="alert" className="min-h-5 -mt-3 mb-3 text-center text-sm font-semibold text-primary">{message}</p>

        {/* PIN Indicators */}
        <div className={`flex justify-center gap-3 mb-3 ${isVerifying ? 'animate-pulse' : ''}`}>
          {[0, 1, 2, 3].map(i => {
            const filled = pin.length > i;
            return (
              <motion.div
                key={i}
                animate={success ? { scale: [1, 1.4, 1] } : filled ? { scale: [0.5, 1.3, 1] } : { scale: 1 }}
                transition={{ duration: 0.28, delay: success ? i * 0.05 : 0 }}
                className={`w-3.5 h-3.5 rounded-full transition-colors duration-200 border ${
                  success ? 'bg-success border-success'
                  : filled
                    ? error ? 'bg-primary border-primary' : 'bg-tertiary border-tertiary shadow-[0_0_8px_rgba(0,94,145,0.4)]'
                    : 'bg-transparent border-on-surface/20'
                }`}
              />
            );
          })}
        </div>
        <p aria-live="polite" className={`mb-6 text-center text-xs font-medium ${success ? 'text-success' : 'text-on-surface/50'}`}>
          {success ? 'PIN accepted' : isVerifying ? 'Checking…' : 'Opens by itself after the 4th digit'}
        </p>

        {/* Keypad */}
        <div className="grid grid-cols-3 gap-3">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(num => (
            <button
              key={num}
              onClick={() => handleKeyPress(num.toString())}
              className="h-14 bg-surface-container-low hover:bg-surface-container shadow-sm flex items-center justify-center font-display font-bold text-xl text-on-surface rounded-md transition-[transform,background-color] active:scale-95 active:bg-surface-container-high disabled:opacity-60"
              disabled={busy}
            >
              {num}
            </button>
          ))}
          <button
            onClick={() => handleKeyPress('0')}
            className="h-14 bg-surface-container-low hover:bg-surface-container shadow-sm flex items-center justify-center font-display font-bold text-xl text-on-surface rounded-md transition-[transform,background-color] active:scale-95 active:bg-surface-container-high disabled:opacity-60 col-start-2"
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
    </Dialog>
  );
}
