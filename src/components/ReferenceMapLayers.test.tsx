import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MapContainer, useMap } from 'react-leaflet';
import L from 'leaflet';
import { ReferenceMapLayers } from './ReferenceMapLayers';
import { useStore } from '../lib/store';
import { usePlanningStore } from '../lib/planningStore';

afterEach(() => vi.unstubAllGlobals());

it('shows transport and other facilities together and keeps legend interactions off the map', async () => {
  const categories=['School','Transportation: Port, Airport','Transportation: Port, Fishlanding/Dock/Pier','Transportation: Terminal, PUV/Bus'];
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue({ok:true,json:async()=>({type:'FeatureCollection',features:categories.map((category,index)=>({type:'Feature',geometry:{type:'Point',coordinates:[123+index/100,14]},properties:{Name:category,SubCategor:category}}))})}));
  useStore.setState({...useStore.getInitialState(),elementLayers:['facilities']});
  usePlanningStore.setState({...usePlanningStore.getInitialState(),isPlanningMode:true});
  let map:L.Map;
  function CaptureMap() { map=useMap(); return null; }
  const view=render(<MapContainer center={[14,123]} zoom={14}><CaptureMap/><ReferenceMapLayers/></MapContainer>);
  await waitFor(()=>expect(view.container.querySelectorAll('.incident-icon')).toHaveLength(4));
  expect(view.container.querySelector('.lucide-plane')).toBeInTheDocument();
  expect(view.container.querySelector('.lucide-anchor')).toBeInTheDocument();
  expect(view.container.querySelector('.lucide-bus')).toBeInTheDocument();
  const click=vi.fn();map.on('click',click);
  fireEvent.click(screen.getByText('Hazard legend'));
  expect(click).not.toHaveBeenCalled();
  act(()=>useStore.getState().toggleElementLayer('facilities'));
  expect(view.container.querySelectorAll('.incident-icon')).toHaveLength(0);
  view.unmount();
});

it('offers Retry only after a layer fails to load', async () => {
  let fail=true;
  vi.stubGlobal('fetch',vi.fn().mockImplementation(async()=>fail?{ok:false,json:async()=>({})}:{ok:true,json:async()=>({type:'FeatureCollection',features:[]})}));
  useStore.setState({...useStore.getInitialState(),elementLayers:['rivers','population']});
  usePlanningStore.setState({...usePlanningStore.getInitialState(),isPlanningMode:false});
  const view=render(<MapContainer center={[14,123]} zoom={10}><ReferenceMapLayers/></MapContainer>);
  // The population hint asks the operator to unlock; it is not a failure.
  expect(screen.getByText(/Population: unlock operations/)).toBeInTheDocument();
  await waitFor(()=>expect(screen.getByText('Could not load Rivers')).toBeInTheDocument());
  expect(screen.getAllByRole('button',{name:'Retry'})).toHaveLength(1);
  fail=false;
  fireEvent.click(screen.getByRole('button',{name:'Retry'}));
  await waitFor(()=>expect(screen.queryByText('Could not load Rivers')).not.toBeInTheDocument());
  expect(screen.queryByRole('button',{name:'Retry'})).not.toBeInTheDocument();
  view.unmount();
});
