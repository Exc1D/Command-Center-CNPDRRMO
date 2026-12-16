import { useId } from 'react';
import { HazardLegend } from './HazardLegend';
import { useStore } from '../lib/store';
import { barangaysFor, municipalities, HAZARD_TYPES, REFERENCE_LAYERS, ELEMENT_LAYERS, LEGACY_TYPES, SEVERITY_STYLE } from '../lib/reference';
import population from '../lib/populationSummary.json';
import { MAP_CONFIG } from '../lib/constants';
import { Map as MapIcon, Mountain, Satellite } from 'lucide-react';

const BASEMAPS = [{id:'street',label:'Street',Icon:MapIcon},{id:'topo',label:'Terrain',Icon:Mountain},{id:'satellite',label:'Satellite',Icon:Satellite}] as const;
const SEVERITY_KEY = Object.entries(SEVERITY_STYLE) as [string, typeof SEVERITY_STYLE[string]][];

export function LocationFields({municipality,barangay,onChange,required=false}:{municipality:string;barangay:string;onChange:(m:string,b:string)=>void;required?:boolean}) {
  const id = useId();
  const items = barangaysFor(municipality);
  return <div className="space-y-2">
    <label className="field-label" htmlFor={id+"m"}>Municipality</label>
    <select id={id+'m'} required={required} className="reference-select" value={municipality} onChange={e=>onChange(e.target.value,'')}>
      <option value="">{required?'Select municipality':'Province overview'}</option>
      {municipality && !municipalities.includes(municipality) && <option value={municipality}>{municipality} (legacy)</option>}
      {municipalities.map(m=><option key={m}>{m}</option>)}
    </select>
    <label className="field-label" htmlFor={id+"b"}>Barangay</label>
    <select id={id+'b'} required={required} disabled={!municipality} className="reference-select" value={barangay} onChange={e=>onChange(municipality,e.target.value)}>
      <option value="">{required?'Select barangay':'All barangays'}</option>
      {barangay && !items.some(b=>b.name===barangay) && <option value={barangay}>{barangay} (legacy)</option>}
      {items.map(b=><option key={b.name}>{b.name}</option>)}
    </select>
  </div>;
}
// Municipality-level population records; the location card on the map covers area and barangay facts.
export function PopulationRecords() {
  const m = useStore(s=>s.selectedMunicipality);
  const hh = population.filter(h=>!m || h.municipality===m);
  return <div className="text-xs space-y-1 leading-relaxed rounded-xl bg-surface-container-low p-3 mt-2">
    <strong>Population records · {m || 'Province'}</strong>
    {hh.length ? <><p>{hh.reduce((n,h)=>n+h.sourceRecords,0).toLocaleString()} household records (not people).</p><p>Reported population sum: {hh.some(h=>h.populationSum===null)?'Incomplete':hh.reduce((n,h)=>n+(h.populationSum ?? 0),0).toLocaleString()}.</p><p>{hh.reduce((n,h)=>n+h.duplicateIdExcess,0).toLocaleString()} records share an ID with another record and are kept for review.</p></> : <p>No population file supplied for this municipality.</p>}
    <p>Population coverage is incomplete; data year unconfirmed.</p>
  </div>;
}
export function ReferenceControls() {
  const s=useStore();
  const allTypes=HAZARD_TYPES.map(t=>t.id);
  const hasLegacy=s.hazards.some(h=>LEGACY_TYPES.some(t=>t.id===h.type));
  const legacyOn=LEGACY_TYPES.some(t=>s.activeFilters.includes(t.id));
  const shownTypes=s.activeFilters.filter(id=>allTypes.includes(id));
  const incidentType=shownTypes.length===allTypes.length?'':shownTypes.length===1?shownTypes[0]:'mixed';
  const check=(id:string)=><label key={id} className="reference-check"><input type="checkbox" checked={s.elementLayers.includes(id)} onChange={()=>s.toggleElementLayer(id)}/>{ELEMENT_LAYERS.find(t=>t.id===id)!.label}</label>;
  const pickLocation=(m:string,b:string)=>{
    s.setLocationFilter(m,b);
    const points=barangaysFor(m); const point=points.find(p=>p.name===b);
    if(point) s.flyTo([point.lat,point.lng],MAP_CONFIG.BARANGAY_ZOOM);
    else if(points.length) s.flyTo([points.reduce((n,p)=>n+p.lat,0)/points.length,points.reduce((n,p)=>n+p.lng,0)/points.length],MAP_CONFIG.MUNICIPALITY_ZOOM);
    else s.flyTo(MAP_CONFIG.PROVINCE_CENTER,MAP_CONFIG.DEFAULT_ZOOM);
  };
  const incidentsNarrowed=!s.incidentsVisible || shownTypes.length<allTypes.length;
  // One quiet panel (C5): sentence-case section names, one card style, and a "Filtered" tag wherever a section hides part of the province (C6).
  return <div className="layer-panel">
    <section className="layer-section" aria-labelledby="layers-location">
      <div className="section-head"><h3 id="layers-location">Location</h3>{s.selectedMunicipality && <><span className="filtered-tag">Filtered</span><button type="button" className="section-action" onClick={()=>pickLocation('','')}>Clear</button></>}</div>
      <div className="layer-card"><LocationFields municipality={s.selectedMunicipality} barangay={s.selectedBarangay} onChange={pickLocation}/></div>
      <p className="section-hint">Or click a municipality on the map, then a barangay.</p>
    </section>
    {/* Roth & Harrower: show the choices instead of hiding them in a dropdown. */}
    <fieldset className="basemap-picker layer-section"><legend>Basemap</legend>
      <div className="basemap-options">
        {BASEMAPS.map(({id,label,Icon})=><label key={id} className="basemap-option">
          <input type="radio" name="basemap" value={id} checked={(s.baseMap||'street')===id} onChange={()=>s.setBaseMap(id)}/>
          <Icon size={16} aria-hidden="true"/><span>{label}</span>
        </label>)}
      </div>
    </fieldset>
    <section className="layer-section" aria-labelledby="layers-hazard">
      <div className="section-head"><h3 id="layers-hazard">Hazard zones</h3></div>
      <div className="layer-card">
        <select className="reference-select" aria-label="Hazard zones" value={s.referenceLayers[0] ?? ''} onChange={e=>useStore.setState({referenceLayers:e.target.value?[e.target.value]:[]})}>
          <option value="">None shown</option>
          {REFERENCE_LAYERS.map(layer=><option key={layer.id} value={layer.id}>{layer.label}</option>)}
        </select>
        {/* The legend sits right under the hazard choice so the colors are explained whenever a zone layer is on. */}
        {s.referenceLayers.length>0 && <HazardLegend filterFlood />}
      </div>
    </section>
    <section className="layer-section" aria-labelledby="layers-incidents">
      <div className="section-head"><h3 id="layers-incidents">Incidents</h3>{incidentsNarrowed && <span className="filtered-tag">Filtered</span>}</div>
      <div className="layer-card">
        <label className="reference-check"><input type="checkbox" checked={s.incidentsVisible} onChange={s.toggleIncidents}/>Show incidents and resource pins</label>
        <select className="reference-select" aria-label="Incident type" disabled={!s.incidentsVisible} value={incidentType} onChange={e=>s.setFilters([...s.activeFilters.filter(id=>!allTypes.includes(id)),...(e.target.value?[e.target.value]:allTypes)])}>
          <option value="">All incident types</option>
          {incidentType==='mixed' && <option value="mixed" disabled>Several types</option>}
          {HAZARD_TYPES.map(t=><option key={t.id} value={t.id}>{t.symbol} {t.label}</option>)}
        </select>
        {s.incidentsVisible && <div className="severity-key" aria-label="Incident marker key">
          {SEVERITY_KEY.map(([label,style])=><span key={label}><i aria-hidden="true" style={{borderColor:style.color}}/>{style.badge && <b aria-hidden="true" style={{color:style.color}}>{style.badge}</b>}{label}</span>)}
          <span><i aria-hidden="true" style={{borderColor:'#8e8e93',borderStyle:'dashed'}}/>Not yet confirmed</span>
        </div>}
        <label className="reference-check"><input type="checkbox" disabled={!s.incidentsVisible} checked={s.showResolved} onChange={()=>s.setShowResolved(!s.showResolved)}/>Show resolved incidents</label>
        {hasLegacy && <label className="reference-check"><input type="checkbox" disabled={!s.incidentsVisible} checked={legacyOn} onChange={()=>LEGACY_TYPES.forEach(t=>s.toggleFilter(t.id))}/>Include legacy records</label>}
      </div>
    </section>
    <section className="layer-section" aria-labelledby="layers-elements">
      <div className="section-head"><h3 id="layers-elements">Map elements</h3></div>
      <div className="layer-card layer-list">
        <div>{check('facilities')}<p className="row-hint">Includes transport facilities: ports, airport and terminals.</p></div>
        <div>{check('population')}{s.elementLayers.includes('population') && <PopulationRecords/>}</div>
        <div>{check('rivers')}</div>
        <div><label className="reference-check"><input type="checkbox" checked={s.evacuationCentersVisible} onChange={s.toggleEvacuationCenters}/>Evacuation centers</label></div>
      </div>
      <div role="group" aria-labelledby="layers-lifeline" className="layer-card layer-list">
        <p id="layers-lifeline" className="group-label">Lifeline Utilities</p>
        <div>{check('roads')}<p className="row-hint">Reference locations only; road conditions are unverified. Roads © OpenStreetMap contributors.</p></div>
      </div>
    </section>
  </div>;
}
