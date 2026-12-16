import { IncidentForm } from './IncidentForm';
import { hazardDefinition, INCIDENT_STATUS, INCIDENT_STATUSES, ROAD_STATUS, LIFELINE_STATUS, lifelineLabel, SEVERITY_STYLE, type IncidentStatus } from '../lib/reference';
import { PLANNING_SYMBOLS } from '../lib/planning';
import { useState, useEffect } from 'react';
import { useStore, DISASTER_TYPES } from '../lib/store';
import { HazardAPI } from '../lib/api';
import { v4 as uuidv4 } from 'uuid';
import { motion, AnimatePresence } from 'framer-motion';
import { Edit3, X, AlertTriangle, ShieldAlert, Check, Delete, CloudUpload, Crosshair, Trash2 } from 'lucide-react';
import { detectLocationFromGeometry, formatDate, getCentroid } from '../lib/utils';
import { formatDistanceToNowStrict } from 'date-fns';
import { MAP_CONFIG } from '../lib/constants';
import { OPERATOR_ROLES, RecordHistory, loadSession, recentOperators, rememberOperator } from './Operations';
import { ALARM_SEVERITIES, AckButton } from './Alerts';

export function DropTagModal() {
  const {isDropTagModalOpen,dropTagTempGeometry,closeDropTagModal}=useStore();
  return isDropTagModalOpen ? <IncidentForm geometry={dropTagTempGeometry} onClose={closeDropTagModal}/> : null;
}

export function PopUpCard() {
  const { selectedHazard, setSelectedHazard, setHazards, openPinModal, openEditModal, isMapAuthorized } = useStore();
  // Re-render every 30 s so "12 minutes ago" stays true while the card is open (C10).
  const [, setTick] = useState(0);
  const [statusBusy, setStatusBusy] = useState(false);
  useEffect(() => {
    if (!selectedHazard) return;
    const timer = window.setInterval(() => setTick(tick => tick + 1), 30_000);
    return () => window.clearInterval(timer);
  }, [selectedHazard]);

  if (!selectedHazard) return null;

  const typeDef = hazardDefinition(selectedHazard.type);
  const isResource = selectedHazard.type === 'resource';
  const isRoad = selectedHazard.type === 'road';
  const isLifeline = selectedHazard.type === 'lifeline';
  const isStatusPin = isResource || isRoad || isLifeline;
  const symbolLabel = isLifeline ? lifelineLabel(selectedHazard.symbolKey) : PLANNING_SYMBOLS.find(symbol => symbol.key === selectedHazard.symbolKey)?.label;

  const severityStyle = !isStatusPin ? SEVERITY_STYLE[selectedHazard.severity] : undefined;
  const accent = isRoad ? ROAD_STATUS[selectedHazard.severity] : isLifeline ? LIFELINE_STATUS[selectedHazard.severity] : severityStyle?.color ?? typeDef?.color;
  const kind = isResource ? 'Resource pin' : isRoad ? 'Road / bridge status' : isLifeline ? 'Lifeline status' : 'Incident report';
  const changeService = async (next: string) => {
    if (next === selectedHazard.severity) return;
    setStatusBusy(true);
    try {
      await HazardAPI.updateHazard({ ...selectedHazard, severity: next, statusUpdatedAt: new Date().toISOString() });
      setHazards(await HazardAPI.getAllHazards());
    } catch { /* the shared sync banner reports authorization and validation failures */ }
    setStatusBusy(false);
  };
  const added = new Date(selectedHazard.dateAdded);
  const age = Number.isNaN(added.getTime()) ? '' : formatDistanceToNowStrict(added, { addSuffix: true });
  const status = (selectedHazard.status ?? 'active') as IncidentStatus;
  const statusAge = selectedHazard.statusUpdatedAt ? formatDistanceToNowStrict(new Date(selectedHazard.statusUpdatedAt), { addSuffix: true }) : '';
  const changeStatus = async (next: IncidentStatus) => {
    if (next === status) return;
    setStatusBusy(true);
    try {
      await HazardAPI.updateHazard({ ...selectedHazard, status: next, statusUpdatedAt: new Date().toISOString() });
      setHazards(await HazardAPI.getAllHazards());
    } catch { /* the shared sync banner reports authorization and validation failures */ }
    setStatusBusy(false);
  };
  const zoomTo = () => { const point = getCentroid(selectedHazard.geometry); if (point) useStore.getState().flyTo([point.lat, point.lng], MAP_CONFIG.BARANGAY_ZOOM); };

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
      className="incident-card absolute bottom-6 right-6 z-[400] w-[min(360px,calc(100%-32px))] max-h-[calc(100%-48px)] overflow-y-auto bg-surface-container-lowest shadow-panel rounded-2xl"
    >
      <div className="h-1 w-full" style={{ backgroundColor: accent }} />
      <div className="p-5 space-y-4">
        <div className="flex justify-between items-start gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-on-surface/70">{kind}{age && <> · <time dateTime={selectedHazard.dateAdded}>{age}</time></>}</p>
            <h3 id="incident-card-title" className="text-xl font-display font-bold text-on-surface leading-tight mt-0.5">
              {selectedHazard.title || typeDef?.label}
            </h3>
            <p className="text-sm text-on-surface/75 mt-1">{[typeDef?.label, symbolLabel].filter(Boolean).join(' · ')}</p>
          </div>
          <button onClick={() => setSelectedHazard(null)} aria-label="Close details" className="location-card-close w-10! h-10!">
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {(isRoad || isLifeline || severityStyle || (!isResource && selectedHazard.severity)) && (
          <span className="severity-pill" style={{ ['--pill' as string]: accent }}>
            {severityStyle?.badge && <span aria-hidden="true">{severityStyle.badge}</span>}
            {selectedHazard.severity}{!isRoad && !isLifeline && ' severity'}
          </span>
        )}

        {isLifeline && <div className="space-y-2">
          <p className="text-sm text-on-surface/75">{selectedHazard.severity === 'Restored' ? 'Service restored' : 'Service out'}{statusAge && <> · as of <time dateTime={selectedHazard.statusUpdatedAt}>{statusAge}</time></>}</p>
          {isMapAuthorized && <div role="group" aria-label="Change service status" className="status-buttons">
            {Object.keys(LIFELINE_STATUS).map(item => <button key={item} type="button" aria-pressed={item === selectedHazard.severity} disabled={statusBusy} onClick={() => changeService(item)}>{item}</button>)}
          </div>}
        </div>}

        {!isStatusPin && <div className="space-y-2">
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className="status-pill" data-status={status}>{INCIDENT_STATUS[status].label}</span>
            <span className="text-on-surface/75">{INCIDENT_STATUS[status].hint}{statusAge && <> · as of <time dateTime={selectedHazard.statusUpdatedAt}>{statusAge}</time></>}</span>
          </p>
          {isMapAuthorized && <div role="group" aria-label="Change incident status" className="status-buttons">
            {INCIDENT_STATUSES.map(item => <button key={item} type="button" aria-pressed={item === status} disabled={statusBusy} onClick={() => changeStatus(item)} title={INCIDENT_STATUS[item].hint}>{INCIDENT_STATUS[item].label}</button>)}
          </div>}
        </div>}

        {!isStatusPin && ALARM_SEVERITIES.includes(selectedHazard.severity) && (selectedHazard.acknowledgedAt
          ? <p className="text-xs text-on-surface/75">Acknowledged by {selectedHazard.acknowledgedBy || 'staff'} {formatDistanceToNowStrict(new Date(selectedHazard.acknowledgedAt), { addSuffix: true })}</p>
          : <div className="ack-callout"><p><strong>New</strong> · not yet acknowledged by anyone in the room</p><AckButton hazard={selectedHazard} /></div>)}

        <dl className="incident-facts">
          <dt>Location</dt><dd>{[selectedHazard.barangay || 'Barangay unknown', selectedHazard.municipality || 'Location unknown'].join(', ')}</dd>
          {!isStatusPin && <><dt>People affected</dt><dd>{selectedHazard.affectedPopulation == null ? 'Not reported' : selectedHazard.affectedPopulation.toLocaleString()}{selectedHazard.affectedPopulationBasis === 'population_estimate' && <span className="block text-xs font-normal text-on-surface/70">Provisional population estimate</span>}</dd></>}
          <dt>Reported</dt><dd>{formatDate(selectedHazard.dateAdded, 'MMM d, yyyy · HH:mm')}</dd>
        </dl>

        <div>
          <p className="text-xs font-semibold text-on-surface/70 mb-1">Field notes</p>
          <p className="text-sm text-on-surface leading-relaxed bg-surface-container-low p-3 rounded-xl whitespace-pre-wrap">
            {selectedHazard.notes || <span className="text-on-surface/60">No notes.</span>}
          </p>
        </div>

        <RecordHistory recordId={selectedHazard.id} version={selectedHazard.version} />

        {selectedHazard.syncStatus && selectedHazard.syncStatus !== 'synced' && selectedHazard.syncStatus !== 'conflict' && (
          <p className="flex items-center gap-2 rounded-xl bg-[#fff4d6] text-[#7a4f00] px-3 py-2 text-sm font-semibold">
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

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button onClick={zoomTo} className={`card-action ${isMapAuthorized ? '' : 'col-span-2'}`}>
            <Crosshair className="w-4 h-4" aria-hidden="true" /> Zoom to
          </button>
          {isMapAuthorized && <button onClick={() => openEditModal(selectedHazard)} className="card-action">
            <Edit3 className="w-4 h-4" aria-hidden="true" /> Edit
          </button>}
          {isMapAuthorized && <button onClick={() => openPinModal('delete', selectedHazard.id)} className="card-action card-action--danger col-span-2">
            <Trash2 className="w-4 h-4" aria-hidden="true" /> Delete report
          </button>}
        </div>
      </div>
    </motion.div>
  );
}

export function PinModal() {
  const { isPinModalOpen, pinActionType, pinActionData, closePinModal, setHazards, setSelectedHazard, setMapAuthorized } = useStore();
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);
  const [operationError, setOperationError] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [success, setSuccess] = useState(false);
  const [message, setMessage] = useState('');
  // Unlocking starts by asking who is at the screen, so every change carries a name (C11, decision D1).
  const [step, setStep] = useState<'who' | 'pin'>('pin');
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const recent = isPinModalOpen ? recentOperators() : [];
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
      const last = recentOperators()[0];
      setName(last?.name ?? '');
      setRole(last?.role ?? '');
      setStep(pinActionType === 'unlock' ? 'who' : 'pin');
    }
  }, [isPinModalOpen, pinActionType]);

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
        body: JSON.stringify(pinActionType === 'unlock'
          ? { pin, name: name.trim(), role: role || undefined }
          : { pin, name: useStore.getState().operator?.name, role: useStore.getState().operator?.role ?? undefined }),
      });
      const data = await response.json();
      if (data.valid) {
        // Hold the green "accepted" state briefly so the unlock reads as a confirmation, not a vanish.
        setSuccess(true);
        buzz(30);
        await new Promise(resolve => setTimeout(resolve, 450));
        if (data.operator) {
          useStore.getState().setOperator(data.operator);
          if (pinActionType === 'unlock') rememberOperator(data.operator);
        }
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
      if (step === 'who') { if (e.key === 'Escape') closePinModal(); return; }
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
  }, [isPinModalOpen, pin, busy, step]);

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
    void loadSession();
  };

  const handleKeyPress = (num: string) => {
    if (pin.length < 4 && !busy) {
      setPin(prev => prev + num);
    }
  };

  if (!isPinModalOpen) return null;

  if (step === 'who') {
    const ready = name.trim().length > 0 && role !== '';
    return (
      <div className="backdrop-in fixed inset-0 z-[2000] flex items-center justify-center bg-on-surface/20 backdrop-blur-sm p-4">
        <form
          onSubmit={event => { event.preventDefault(); if (ready) setStep('pin'); }}
          aria-labelledby="signin-title"
          className="w-[min(420px,100%)] bg-surface-container-lowest shadow-ambient rounded-2xl p-6 relative space-y-4"
        >
          <button type="button" aria-label="Close sign-in" onClick={closePinModal} className="location-card-close absolute top-4 right-4 w-10! h-10!"><X className="w-5 h-5" /></button>
          <div>
            <h2 id="signin-title" className="text-xl font-display font-bold">Who is signing in?</h2>
            <p className="text-sm text-on-surface/75 mt-1">Your name is saved with every change you make, so the team can see who did what.</p>
          </div>
          {recent.length > 0 && <div className="signin-recent" aria-label="Recent names on this device">
            {recent.map(item => <button type="button" key={item.name} aria-pressed={item.name === name} onClick={() => { setName(item.name); setRole(item.role ?? ''); }}>
              {item.name}{item.role && <small>{item.role}</small>}
            </button>)}
          </div>}
          <label className="block text-sm font-semibold">Name
            <input className="signin-input mt-1" value={name} maxLength={60} autoComplete="name" autoFocus={!recent.length} onChange={event => setName(event.target.value)} placeholder="e.g. Juan Dela Cruz" />
          </label>
          <fieldset>
            <legend className="text-sm font-semibold mb-1">Role on this shift</legend>
            <div role="radiogroup" aria-label="Role" className="segmented-row">
              {OPERATOR_ROLES.map(item => <button type="button" key={item} role="radio" aria-checked={role === item} onClick={() => setRole(item)} className="segmented-option">{item}</button>)}
            </div>
          </fieldset>
          <button type="submit" disabled={!ready} className="signin-continue">Continue to PIN</button>
        </form>
      </div>
    );
  }

  return (
    <div className="backdrop-in fixed inset-0 z-[2000] flex items-center justify-center bg-on-surface/20 backdrop-blur-sm">
      <motion.div 
        initial={{ opacity: 0, scale: 0.9 }}
        animate={error || operationError ? { opacity: 1, scale: 1, x: [-10, 10, -10, 10, 0] } : { opacity: 1, scale: 1, x: 0 }}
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
            {success ? <Check className="w-7 h-7" strokeWidth={3} /> : pinActionType === 'unlock' ? <ShieldAlert className="w-6 h-6" /> : '!'}
          </motion.div>
          <h2 className="text-xl font-display font-bold tracking-tight text-on-surface">Enter PIN</h2>
          {pinActionType === 'unlock' && <button type="button" onClick={() => setStep('who')} disabled={busy} className="mt-1 min-h-11 px-2 text-sm font-semibold text-tertiary">
            Signing in as {name.trim()}{role ? ` · ${role}` : ''} · Change
          </button>}
          <p className="text-[11px] text-on-surface/60 mt-2 font-medium uppercase tracking-[0.05em]">
            {pinActionType === 'unlock' 
              ? 'Enter the 4-digit PIN to add and edit pins on the map.' 
              : 'Enter the 4-digit PIN to delete this record.'}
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
    </div>
  );
}
