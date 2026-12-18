import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { AnalyticsPanel, summarizePlaces, rankPlaces, shelterStatus, shelterReadiness } from './AnalyticsPanel';
import { CSS_INK } from '../lib/palette';
import { useStore } from '../lib/store';
import Sidebar from './Sidebar';
import { h1, h2, h3 } from '../test/fixtures/hazards';
import { ec1, ec2 } from '../test/fixtures/evacuationCenters';

import JSZip from 'jszip';
vi.mock('html2canvas',()=>({default:vi.fn(async()=>({width:274,height:761,toBlob:(done:(b:unknown)=>void)=>done({arrayBuffer:async()=>new Uint8Array([255,216,255]).buffer})}))}));

beforeEach(()=>{
  vi.clearAllMocks();
  useStore.setState({...useStore.getInitialState(),isAnalyticsOpen:true,activeFilters:['flood','landslide','vehicular_accident']});
  useStore.getState().setHazards([h1,h2,h3]);
});
const tile=(label:string)=>within(screen.getByRole('region',{name:'Headline figures'})).getByText(label).parentElement!;
it('shows headline figures and keeps unknown affected counts apart from zero',()=>{
  useStore.getState().setHazards([{...h1,affectedPopulation:0},{...h3,affectedPopulation:12},{...h2,affectedPopulation:null}]);
  useStore.getState().setEvacuationCenters([ec1,ec2,{...ec2,id:'gone',syncStatus:'pending_delete'}]);
  render(<AnalyticsPanel/>);
  expect(tile('Active incidents')).toHaveTextContent('31 severe');
  expect(tile('Barangays affected')).toHaveTextContent('3');
  expect(tile('People reported affected')).toHaveTextContent('121 incident without a count');
  expect(tile('Evacuation spaces')).toHaveTextContent('2302 centers');
});
it('ranks places by severity and drills down from municipality to barangay',()=>{
  render(<AnalyticsPanel/>);
  const focus=screen.getByRole('region',{name:'Where to focus'});
  expect(within(focus).getAllByRole('listitem').map(li=>li.querySelector('strong')!.textContent)).toEqual(['Mercedes','Daet']);
  fireEvent.click(within(focus).getByRole('button',{name:/Daet/}));
  expect(useStore.getState().selectedMunicipality).toBe('Daet');
  fireEvent.click(within(screen.getByRole('region',{name:'Where to focus'})).getByRole('button',{name:/Bagasbas/}));
  expect(useStore.getState().selectedBarangay).toBe('Bagasbas');
  expect(useStore.getState().filteredHazards.map(h=>h.id)).toEqual(['h1']);
});
it('flags shelter shortfalls, missing centers and enough space',()=>{
  useStore.getState().setHazards([{...h1,affectedPopulation:200},{...h2,affectedPopulation:10},{...h3,municipality:'Basud',barangay:'Poblacion 1',affectedPopulation:5}]);
  useStore.getState().setEvacuationCenters([ec1,ec2]);
  render(<AnalyticsPanel/>);
  const items=within(screen.getByRole('region',{name:'Shelter readiness'})).getAllByRole('listitem').map(li=>li.textContent);
  // A confirmed shortfall outranks a missing center record; the bigger gap comes first.
  expect(items[0]).toMatch(/Daet.*Short by 50 spaces/);
  expect(items[1]).toMatch(/Basud.*No evacuation center · 5 need space/);
  expect(items[2]).toMatch(/Mercedes.*Enough space/);
});
it('lists latest reports newest first and shows the selected one on the map',()=>{
  render(<AnalyticsPanel/>);
  const latest=within(screen.getByRole('region',{name:'Latest reports'})).getAllByRole('button');
  expect(latest.map(b=>b.querySelector('strong')!.textContent)).toEqual([h3.title,h2.title,h1.title]);
  fireEvent.click(latest[0]);
  expect(useStore.getState().selectedHazard?.id).toBe('h3');
  expect(useStore.getState().mapCenter).toEqual([14.1167055,122.9508094]);
});
it('shows an empty state that does not imply zero risk',()=>{
  useStore.getState().setHazards([]);
  render(<AnalyticsPanel/>);
  expect(screen.getByText(/No reports does not mean no risk/,{selector:'p.rounded-2xl'})).toBeInTheDocument();
  expect(screen.queryByRole('region',{name:'Where to focus'})).not.toBeInTheDocument();
});
it('shares dependent geographic filters with the map and preserves hazard filters',()=>{
  render(<><Sidebar/><AnalyticsPanel/></>);
  expect(within(screen.getByRole('complementary',{name:'Situation overview'})).queryByLabelText('Municipality')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Municipality'),{target:{value:'Daet'}});
  fireEvent.change(screen.getByLabelText('Barangay'),{target:{value:'Bagasbas'}});
  expect(useStore.getState().filteredHazards.map(h=>h.id)).toEqual(['h1']);
  fireEvent.change(screen.getByLabelText('Municipality'),{target:{value:'Mercedes'}});
  expect(useStore.getState().selectedBarangay).toBe('');
  expect(useStore.getState().filteredHazards.map(h=>h.id)).toEqual(['h2']);
});
it('keeps incident-log navigation removed',()=>{
  render(<><Sidebar/><AnalyticsPanel/></>);
  expect(screen.queryByRole('button',{name:/Incident Logs/})).not.toBeInTheDocument();
});
it('exports the situation report as a Word document with the map',async()=>{
  let blob:Blob|undefined;
  URL.createObjectURL=(b:Blob)=>{blob=b;return 'blob:report';};URL.revokeObjectURL=()=>{};
  vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
  render(<><div className="leaflet-container"/><AnalyticsPanel/></>);
  fireEvent.click(screen.getByRole('button',{name:'Export report (Word)'}));
  await waitFor(()=>expect(blob).toBeDefined());
  const zip=await JSZip.loadAsync(blob!);
  const xml=await zip.file('word/document.xml')!.async('string');
  expect(xml).toContain('Camarines Norte - Situation Report · Camarines Norte');
  expect(xml).toContain('Mercedes: 1 severe · 1 total');
  expect(xml).toContain('Map context - current visible layers');
  expect(Object.keys(zip.files).some(f=>f.startsWith('word/media/'))).toBe(true);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
it('groups places case-insensitively and ranks critical before severe before volume',()=>{
  const places=summarizePlaces([
    {...h1,municipality:' daet ',barangay:' bagasbas ',affectedPopulation:12},
    {...h1,id:'b',affectedPopulation:null},
    {...h2,id:'c',severity:'Critical'},
    {...h3,id:'d',municipality:undefined,barangay:undefined},
  ],[ec1],true);
  expect(places.find(p=>p.name==='Bagasbas')).toMatchObject({municipality:'Daet',total:2,affected:12,unknown:1,centers:1,capacity:150});
  expect(places.find(p=>p.name==='Unknown barangay')).toMatchObject({municipality:'',total:1});
  expect(rankPlaces(places).map(p=>p.name)).toEqual(['Mercedes','Bagasbas','Unknown barangay']);
  expect(shelterStatus({...places[0],centers:1,capacity:5,affected:0,unknown:2,total:2}).label).toBe('Affected count not reported');
});

it('ranks known shortfalls above unknowns and keeps red for critical incidents', () => {
  const base={key:'x',name:'X',municipality:'X',counts:[1,0,0,0],total:1,affected:0,unknown:1,centers:0,capacity:0};
  expect(shelterStatus(base)).toMatchObject({label:'No evacuation center recorded',tone:CSS_INK.caution,rank:1});
  expect(shelterStatus({...base,affected:40,unknown:0})).toMatchObject({tone:CSS_INK.warn,rank:0,gap:40});
  const ranked=shelterReadiness([{...base,name:'Unknown place'},{...base,name:'Daet',affected:1200,unknown:0,centers:2,capacity:400},{...base,name:'Small gap',affected:30,unknown:0,centers:1,capacity:10}]);
  expect(ranked.map(p=>p.name)).toEqual(['Daet','Small gap','Unknown place']);
  expect(shelterStatus({...base,affected:40,unknown:0,centers:1,capacity:100}).tone).not.toMatch(/success/);
});

it('keeps the legacy-records switch in Analytics, not the map sidebar',()=>{
  useStore.setState({activeFilters:['flood']});
  useStore.getState().setHazards([h1,{...h2,type:'earthquake'}]);
  render(<><AnalyticsPanel/><Sidebar/></>);
  const toggle=screen.getByRole('checkbox',{name:/Include 1 older record with retired hazard types/});
  expect(toggle).not.toBeChecked();
  fireEvent.click(toggle);
  expect(useStore.getState().activeFilters).toEqual(expect.arrayContaining(['landslide','earthquake','vehicular_accident']));
  expect(screen.queryByText('Include legacy records')).not.toBeInTheDocument();
});
