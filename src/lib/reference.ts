import locations from './barangays.json';
import type { Hazard } from './db';
import { INK, CSS_INK } from './palette';

export const HAZARD_TYPES = [
  // Incident-area colours (drawn areas and the report legend), in the same chart families as the hazard tints.
  { id: 'flood', label: 'Flood', color: '#21618f', symbol: '≋' },
  { id: 'storm_surge', label: 'Storm Surge', color: '#2a6f68', symbol: '↟' },
  { id: 'rain_induced_landslide', label: 'Rain-Induced Landslide', color: '#8f4c1a', symbol: '◩' },
  { id: 'tsunami', label: 'Tsunami', color: '#2f8c96', symbol: '≈' },
  { id: 'liquefaction', label: 'Liquefaction', color: '#6f7330', symbol: '▥' },
  { id: 'erosion', label: 'Erosion', color: '#7a5230', symbol: '⋰' },
  { id: 'groundshaking', label: 'Groundshaking', color: '#55506e', symbol: '⌁' },
  { id: 'earthquake_event', label: 'Earthquake', color: '#4a3f5c', symbol: 'ϟ' },
];
export const LEGACY_TYPES = [
  {id:'landslide',label:'Landslide (legacy)',color:'#8f4c1a',symbol:'◩'},
  {id:'earthquake',label:'Earthquake Fault (legacy)',color:'#4a3f5c',symbol:'ϟ'},
  {id:'vehicular_accident',label:'Vehicular Accident (legacy)',color:'#5b636c',symbol:'!'},
];
// Road and bridge status reuses incident storage; its status lives in the severity field.
export const ROAD_TYPE = {id:'road',label:'Road / Bridge Status',color:'#5b636c',symbol:'═'};
// Severity reads three ways at once (ISA-101 / WCAG 1.4.1): ring colour, marker size and a drawn badge shape
// (diamond, triangle, square; minor has none). Shapes live in severityShape.ts.
export const SEVERITY_STYLE: Record<string,{color:string;size:number;rank:number}> = {
  Critical:{color:CSS_INK.danger,size:40,rank:4},
  Severe:{color:CSS_INK.warn,size:38,rank:3},
  Moderate:{color:CSS_INK.caution,size:34,rank:2},
  Minor:{color:CSS_INK.minor,size:32,rank:1},
};
export const ROAD_STATUS: Record<string,string> = {Passable:INK.ok,'Limited access':INK.caution,'Not passable':INK.danger};
export const hazardDefinition = (id: string) => [...HAZARD_TYPES, ...LEGACY_TYPES, ROAD_TYPE].find(t => t.id === id);
// Hazard zones keep the colours of the official source legends (MGB, PHIVOLCS, Project NOAH), so the map matches
// the printed hazard maps staff compare it against. Do not re-ink these.
export const FLOOD_COLORS: Record<string,string> = {'Very High':'#12003c',High:'#3e0683',Moderate:'#a61fec',Low:'#d5beee'};
export const RIL_COLORS: Record<string,string> = {'Very High Susceptibility':'#902400','High Susceptibility':'#FF0000','Moderate Susceptibility':'#008000','Low Susceptibility':'#FFFF00','Debris Flow/Possible Accumulation Zone':'#000000'};
export const REFERENCE_LAYERS = [
  {id:'flood',label:'Flood Susceptibility',field:'Suscep',colors:FLOOD_COLORS},
  {id:'storm_surge',label:'Storm Surge (SSA1)',field:'hazardClass',colors:{'Class 1':'#bae6fd','Class 2':'#0284c7','Class 3':'#075985'} as Record<string,string>},
  {id:'landslide',label:'Rain-Induced Landslide Susceptibility',field:'lndslidesu',colors:RIL_COLORS},
  {id:'liquefaction',label:'Liquefaction Susceptibility',field:'Liq_Class',colors:{'Generally Susceptible':'#ffaa00'} as Record<string,string>},
  {id:'tsunami',label:'Tsunami Inundation',field:'Inun_desc',colors:{'General inundation':'#c7cf5d','Inundation depth':'#25cfde'} as Record<string,string>},
  // ponytail: display only; add to the private exposure index when it is next rebuilt.
  {id:'noah_flood_5yr',label:'Flood Hazard (Project NOAH, 5-year)',field:'hazardClass',colors:{Low:'#facc15',Medium:'#f97316',High:'#dc2626'} as Record<string,string>,exposure:false},
];
export const EXPOSURE_LAYERS = REFERENCE_LAYERS.filter(layer => layer.exposure !== false);
export const ELEMENT_LAYERS = [
  {id:'facilities',label:'Critical Point Facilities'}, {id:'population',label:'Households'},
  {id:'roads',label:'Road Network'}, {id:'rivers',label:'Rivers'},
];
export const municipalities = Object.keys(locations);
export const barangaysFor = (m: string) => (locations as Record<string,{barangays:{name:string;lat:number;lng:number}[]}>)[m]?.barangays.map(b => ({...b,name:b.name.trim()})) ?? [];
const normalize = (s: string) => s.trim().toLocaleLowerCase();
export function canonicalLocation(m: string = '', b: string = '') {
  const municipality = municipalities.find(v => normalize(v) === normalize(m));
  const barangay = municipality && barangaysFor(municipality).find(v => normalize(v.name) === normalize(b))?.name;
  return municipality && barangay ? {municipality,barangay} : null;
}
export function filterMapRecords(hazards: Hazard[], types: string[], municipality = '', barangay = '') {
  return hazards.filter(h => h.syncStatus !== 'pending_delete' && types.includes(h.type) &&
    (!municipality || normalize(h.municipality || '') === normalize(municipality)) &&
    (!barangay || normalize(h.barangay || '') === normalize(barangay)));
}
export const isIncident = (hazard: { type: string }) => hazard.type !== 'resource' && hazard.type !== 'road';
// Resolved incidents leave the working picture unless someone asks for them.
export function filterIncidents(hazards: Hazard[], types: string[], municipality = '', barangay = '', includeResolved = false) {
  return filterMapRecords(hazards, types.filter(type => type !== 'resource' && type !== 'road'), municipality, barangay)
    .filter(hazard => includeResolved || !hazard.resolvedAt);
}
// Ray casting over GeoJSON rings; a point inside a hole is outside the shape.
export function pointInShape([lng,lat]:[number,number], geometry:{type:string;coordinates:any}) {
  const polygons:number[][][][]=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
  return polygons.some(rings=>rings.every((ring,index)=>{
    let inside=false;
    for(let i=0,j=ring.length-1;i<ring.length;j=i++) {
      const [xi,yi]=ring[i],[xj,yj]=ring[j];
      if((yi>lat)!==(yj>lat) && lng<(xj-xi)*(lat-yi)/(yj-yi)+xi) inside=!inside;
    }
    return index===0?inside:!inside;
  }));
}
// Boundary names carry suffixes like "Daet (Capital)"; the barangay list uses "Daet".
export const municipalityFromBoundary = (name:string) => municipalities.find(m => m===name) ?? municipalities.find(m => name.startsWith(m)) ?? '';
// Fallback when a barangay has no outline: the closest barangay center stands in for "the barangay you clicked".
export function nearestBarangay(municipality:string, lat:number, lng:number) {
  return barangaysFor(municipality).reduce<{name:string;lat:number;lng:number}|null>((best,b)=>!best || (b.lat-lat)**2+(b.lng-lng)**2<(best.lat-lat)**2+(best.lng-lng)**2?b:best,null);
}

// Hazards the barangay card reads per barangay; other hazard layers keep their own zone popups.
export const SUSCEPTIBILITY_KEY: Record<string, string> = { flood: 'Flood', landslide: 'Rain-Induced Landslide', tsunami: 'Tsunami', liquefaction: 'Liquefaction' };
