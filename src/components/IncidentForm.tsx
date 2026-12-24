import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { format, formatDistanceToNowStrict } from 'date-fns';
import type { Hazard } from '../lib/db';
import { HAZARD_TYPES, ROAD_STATUS, SEVERITY_STYLE, hazardDefinition, canonicalLocation } from '../lib/reference';
import { SeverityShape } from './SeverityShape';
import { LocationFields } from './ReferenceControls';
import { SymbolOptions } from './SymbolOptions';
import { PLANNING_SYMBOLS } from '../lib/planning';
import { HazardAPI } from '../lib/api';
import { useStore } from '../lib/store';
import { detectLocationFromGeometry } from '../lib/utils';
import { noteOwnReport } from '../lib/alerts';
import { announceSave, showHazard } from '../lib/mapActions';
import { distanceText, likelyDuplicate } from '../lib/nearby';

// The form of a <input type="datetime-local"> value, in this device's time zone.
const localInput = (iso?: string) => { const date = iso ? new Date(iso) : new Date(); return Number.isNaN(date.getTime()) ? '' : format(date, "yyyy-MM-dd'T'HH:mm"); };

export function IncidentForm({record,geometry,onClose}:{record?:Hazard;geometry:any;onClose:()=>void}) {
  const [type,setType]=useState(record?.type ?? 'flood');
  const [symbolKey,setSymbolKey]=useState(record?.symbolKey ?? '');
  const [kind,setKind]=useState(record?.type === 'resource' || record?.type === 'road' ? record.type : record || geometry?.type!=='LineString' ? 'incident' : 'road');
  const isResource=kind==='resource', isRoad=kind==='road';
  const [severity,setSeverity]=useState(record?.severity ?? 'Moderate');
  const [roadStatus,setRoadStatus]=useState(isRoad && record ? record.severity : 'Not passable');
  const [title,setTitle]=useState(record?.title ?? '');
  const [municipality,setMunicipality]=useState(record?.municipality?.trim() ?? '');
  const [barangay,setBarangay]=useState(record?.barangay?.trim() ?? '');
  const [notes,setNotes]=useState(record?.notes ?? '');
  const [affected,setAffected]=useState(record?.affectedPopulation?.toString() ?? '');
  const [basis,setBasis]=useState<'reported'|'population_estimate'>(record?.affectedPopulationBasis ?? 'reported');
  const [radius,setRadius]=useState('');
  const [estimate,setEstimate]=useState<null | {matchedRecords:number;populationSum:number;missingPopulationRecords:number;duplicateIdRecords:number;method:string;calculatedAt:string;coverageNote:string;unavailableMunicipalities:string[]}>(null);
  const [estimating,setEstimating]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [suggestion,setSuggestion]=useState('');
  const setHazards=useStore(s=>s.setHazards);
  const hazards=useStore(s=>s.hazards);
  // Reports are often typed in after the event, so the time can be set; untouched, a new report is stamped when it is saved.
  const [openedAt]=useState(()=>localInput(record?.dateAdded));
  const [reportedAt,setReportedAt]=useState(openedAt);
  const entries=JSON.stringify([type,symbolKey,kind,severity,roadStatus,title,notes,affected,reportedAt]);
  const [untouched]=useState(entries);
  const [movedPlace,setMovedPlace]=useState(false);
  const dirty=entries!==untouched || movedPlace;
  const close=()=>{ if(!busy && (!dirty || confirm(record?'Discard your changes to this report?':'Discard this report? What you typed will be lost.'))) onClose(); };
  const closeRef=useRef(close);
  closeRef.current=close;
  useEffect(()=>{
    const onKey=(event:KeyboardEvent)=>{ if(event.key==='Escape' && !event.defaultPrevented){event.preventDefault();closeRef.current();} };
    window.addEventListener('keydown',onKey);
    return ()=>window.removeEventListener('keydown',onKey);
  },[]);
  const duplicate=useMemo(()=>record || kind!=='incident'?null:likelyDuplicate(geometry,type,hazards),[record,kind,geometry,type,hazards]);
  // New pins fill the location from the map boundaries so the reporter only confirms or corrects it.
  useEffect(()=>{
    if(record) return;
    let cancelled=false;
    setSuggestion('Finding the nearest barangay…');
    detectLocationFromGeometry(geometry).then(result=>{
      if(cancelled) return;
      const location=result && canonicalLocation(result.municipality,result.barangay);
      if(location){setMunicipality(m=>m || location.municipality);setBarangay(b=>b || location.barangay);setSuggestion('Filled in from where you placed the pin. Change it if it is wrong.');}
      else setSuggestion('No nearby barangay found. Choose the location.');
    }).catch(()=>{ if(!cancelled) setSuggestion('Could not find the location automatically. Choose it below.'); });
    return ()=>{cancelled=true;};
  },[record,geometry]);
  const unchangedLocation=record && municipality===record.municipality?.trim() && barangay===record.barangay?.trim();
  async function save(event:React.FormEvent) {
    event.preventDefault();
    if(!canonicalLocation(municipality,barangay) && !unchangedLocation) {setError('Select a valid municipality and barangay.');return;}
    const affectedPopulation=isResource || isRoad || affected===''?null:Number(affected);
    if(isResource && !symbolKey) {setError('Choose a resource symbol.');return;}
    if(affectedPopulation!==null && (!Number.isSafeInteger(affectedPopulation) || affectedPopulation<0 || affectedPopulation>100_000_000)) {setError('People affected must be a whole number from 0 to 100,000,000.');return;}
    const when=reportedAt===openedAt?(record?.dateAdded ?? new Date().toISOString()):reportedAt?new Date(reportedAt).toISOString():'';
    if(!when) {setError('Enter the date and time of the report.');return;}
    // Only a time someone typed is checked: a report from a device with a fast clock must stay editable.
    if(reportedAt!==openedAt && new Date(when).getTime()>Date.now()+60_000) {setError('The report time is in the future. Check the date and time.');return;}
    setBusy(true);setError('');
    const place=barangay?` – ${barangay}`:'';
    const defaultTitle=isResource?PLANNING_SYMBOLS.find(symbol=>symbol.key===symbolKey)?.label:isRoad?`Road or bridge${place}`:`${hazardDefinition(type)?.label || 'Incident'}${place}`;
    const hazard:Hazard={...record,id:record?.id ?? crypto.randomUUID(),type:isResource || isRoad?kind:type,symbolKey:isResource?symbolKey || null:null,severity:isResource?'Not applicable':isRoad?roadStatus:severity,title:title.trim() || defaultTitle,municipality,barangay,notes,affectedPopulation,affectedPopulationBasis:isResource || isRoad?'reported':basis,geometry,dateAdded:when};
    try {
      if(!record) noteOwnReport(hazard.id);
      if(record) await HazardAPI.updateHazard(hazard); else await HazardAPI.addHazard(hazard);
      const saved=await HazardAPI.getAllHazards();
      setHazards(saved);
      const status=saved.find(item=>item.id===hazard.id)?.syncStatus;
      announceSave(status==='conflict'?'conflict':status?.startsWith('pending')?'queued':'saved',record?'Changes saved':isResource?'Resource pin saved':isRoad?'Road status saved':'Incident saved');
      useStore.getState().setMapPoint(null);
      onClose();
    } catch(e) {setError(e instanceof Error?e.message:'Could not save. Your entries are still here.');}
    finally {setBusy(false);}
  }
  // Review 8.2: incidents and roads take their icon from the hazard type; only resources pick a symbol.
  const symbolField=geometry?.type==='Point' && <label className="block text-sm font-semibold">Pin symbol<select className="reference-select mt-1" value={symbolKey} onChange={e=>setSymbolKey(e.target.value)}>
        <option value="">Choose a resource symbol</option>
        <SymbolOptions />
      </select><span className="block text-xs font-normal mt-1">Uses the same symbols as Planning.</span></label>;
  return <div className="backdrop-in fixed inset-0 z-[1000] flex items-center justify-center bg-on-surface/20 backdrop-blur-sm p-4">
    <form onSubmit={save} role="dialog" aria-modal="true" aria-labelledby="incident-heading" className="sheet-in w-full max-w-lg max-h-[90dvh] flex flex-col rounded-2xl bg-surface-container-lowest shadow-panel text-on-surface overflow-hidden">
      <div className="flex justify-between items-center gap-3 px-6 pt-5 pb-3"><h2 id="incident-heading" className="text-xl font-bold">{isRoad?(record?'Edit road or bridge status':'Road or bridge status'):isResource?(record?'Edit resource pin':'Resource pin details'):(record?'Edit incident details':'Incident details')}</h2><button type="button" aria-label="Close incident details" className="location-card-close w-10! h-10!" onClick={close} disabled={busy}><X size={20}/></button></div>
      <div className="flex-1 overflow-y-auto px-6 pb-4 space-y-4">
      {!record && <label className="block text-sm font-semibold">Pin type<select className="reference-select mt-1" value={kind} onChange={e=>setKind(e.target.value)}><option value="incident">Incident</option>{geometry?.type==='Point' && <option value="resource">Resource</option>}<option value="road">Road or bridge status</option></select></label>}
      <label className="block text-sm font-semibold">{isResource?'Resource title':isRoad?'Road or bridge name':'Incident title'} <span className="font-normal text-on-surface/60">(optional)</span><input autoFocus className="reference-select mt-1" value={title} maxLength={120} onChange={e=>setTitle(e.target.value)} placeholder={isResource?'e.g. Ambulance Team Alpha':isRoad?'e.g. Bagasbas Bridge':'e.g. Flooding at Bagasbas'}/></label>
      <LocationFields required municipality={municipality} barangay={barangay} onChange={(m,b)=>{setMunicipality(m);setBarangay(b);setMovedPlace(true);setSuggestion('');}}/>
      {suggestion && <p role="status" className="text-xs text-on-surface/75 -mt-2">{suggestion}</p>}
      {isRoad && <label className="block text-sm font-semibold">Road status<select className="reference-select mt-1" value={roadStatus} onChange={e=>setRoadStatus(e.target.value)}>{Object.keys(ROAD_STATUS).map(s=><option key={s}>{s}</option>)}</select></label>}
      {kind==='incident' && <label className="block text-sm font-semibold">Hazard type<select className="reference-select mt-1" value={type} onChange={e=>setType(e.target.value)}>
        {!HAZARD_TYPES.some(t=>t.id===type) && <option value={type}>{hazardDefinition(type)?.label || type}</option>}
        {HAZARD_TYPES.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
      </select></label>}
      {duplicate && <div role="status" className="duplicate-note">
        <AlertTriangle size={18} aria-hidden="true"/>
        <p><strong>Already reported?</strong> “{duplicate.hazard.title || hazardDefinition(duplicate.hazard.type)?.label}” is {distanceText(duplicate.km)} away, reported {formatDistanceToNowStrict(new Date(duplicate.hazard.dateAdded),{addSuffix:true})}.</p>
        <button type="button" onClick={()=>{ if(!dirty || confirm('Open the existing report? What you typed here will be lost.')){onClose();showHazard(duplicate.hazard);} }}>Open it</button>
      </div>}
      {isResource && symbolField}
      {kind==='incident' && <><fieldset role="radiogroup" aria-label="Severity"><legend className="text-sm font-semibold mb-1">Severity</legend>
        {/* Same shapes and colors as the map key, so the choice reads the way it will look on the map. */}
        <div className="severity-options">{['Minor','Moderate','Severe','Critical'].map(level=>{const style=SEVERITY_STYLE[level];return <label key={level} style={{['--sev' as string]:style.color}}>
          <input type="radio" name="severity" value={level} checked={severity===level} onChange={()=>setSeverity(level)}/>
          <SeverityShape level={level} size={16} className="severity-shape" />{level}
        </label>;})}</div>
      </fieldset>
      <label className="block text-sm font-semibold">People affected<input type="number" min={0} max={100000000} step={1} className="reference-select mt-1" value={affected} onChange={e=>{setAffected(e.target.value);setBasis('reported');}} placeholder="Unknown"/></label>
      <p className="text-xs text-on-surface/75 -mt-2">Leave blank if unknown. Enter 0 only when zero affected people is confirmed.</p>
      </>}
      {kind==='incident' && <details className="rounded-xl border border-outline-variant p-3"><summary className="text-sm font-semibold cursor-pointer min-h-8">More options</summary><div className="space-y-4 mt-3">
      {kind==='incident' && <section className="space-y-2">
        <h3 className="text-sm font-bold">Estimate from household data</h3>
        <p className="text-xs">Counts household members within the incident area. Review coverage and data issues before using the estimate.</p>
        {geometry?.type==='Point' && <label className="block text-sm">Analysis radius (metres)<input type="number" min={1} max={50000} value={radius} className="reference-select mt-1" placeholder="Choose the incident impact radius" onChange={e=>{setRadius(e.target.value);setEstimate(null);}}/></label>}
        <button type="button" className="reference-select font-semibold disabled:opacity-50" disabled={estimating || geometry?.type==='LineString' || (geometry?.type==='Point' && (!radius || Number(radius)<=0 || Number(radius)>50000))} onClick={async()=>{
          setEstimating(true);setError('');setEstimate(null);
          try {
            const response=await fetch('/api/reference/population-exposure',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({geometry,...(geometry.type==='Point'?{radiusMetres:Number(radius)}:{})})});
            const data=await response.json();
            if(!response.ok) throw new Error(data.error || 'Household estimate unavailable');
            setEstimate(data);
          }catch(e){setError(e instanceof Error?e.message:'Household estimate unavailable. Existing entries are preserved.');}
          finally{setEstimating(false);}
        }}>{estimating?'Calculating household exposure…':'Calculate household exposure'}</button>
        {geometry?.type==='LineString' && <p className="text-xs">Household analysis is unavailable for saved lines. Use an incident pin with a radius.</p>}
        {estimate && <div role="status" className="text-xs space-y-2">
          <p><strong>Household members: {estimate.populationSum.toLocaleString()}</strong> across {estimate.matchedRecords.toLocaleString()} matching records.</p>
          <p>Records without member counts: {estimate.missingPopulationRecords}; records with duplicate IDs: {estimate.duplicateIdRecords}.</p>
          <p>{estimate.method}. Missing municipality files: {estimate.unavailableMunicipalities.join(', ') || 'None'}.</p>
          <p>{estimate.coverageNote}</p>
          <button type="button" className="reference-select font-bold" disabled={estimate.matchedRecords===estimate.missingPopulationRecords} onClick={()=>{
            setAffected(String(estimate.populationSum));setBasis('population_estimate');
            const provenance='Household-data provisional estimate: '+estimate.method+'; '+estimate.populationSum+' household members / '+estimate.matchedRecords+' records; '+estimate.missingPopulationRecords+' missing counts; '+estimate.duplicateIdRecords+' duplicate-ID records; calculated '+estimate.calculatedAt+'. Field verification required.';
            setNotes(current=>(current+'\n'+provenance).trim());
          }}>Use as provisional estimate</button>
        </div>}
        <p className="text-xs font-semibold">Count basis: {basis==='population_estimate'?'Provisional household-data estimate':'Field report / manual entry'}</p>
      </section>}</div></details>}
      <label className="block text-sm font-semibold">Time of report<input type="datetime-local" className="reference-select mt-1" value={reportedAt} onChange={e=>setReportedAt(e.target.value)}/></label>
      <label className="block text-sm font-semibold">Field notes<textarea className="reference-select mt-1" rows={3} maxLength={4000} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
      </div>
      {/* Pinned footer: the save action and any error stay in view however long the form gets. */}
      <div className="px-6 py-4 border-t border-outline-variant space-y-2 bg-surface-container-lowest">
        {error && <p role="alert" className="text-sm font-semibold text-on-error-container">{error}</p>}
        <button disabled={busy} className="btn-primary w-full min-h-12 rounded-xl font-semibold disabled:opacity-50">{busy?'Saving…':record?'Save changes':isResource?'Save resource pin':isRoad?'Save road status':'Save incident'}</button>
      </div>
    </form>
  </div>;
}
