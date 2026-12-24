import { useEffect, useState } from 'react';
import { Copy, House, LocateFixed, LockKeyhole, MapPinPlus, Maximize, Minus, Plus, Search, X } from 'lucide-react';
import { useStore } from '../lib/store';
import { usePlanningStore } from '../lib/planningStore';
import { formatPosition } from '../lib/chartFormat';
import { MAP_CONFIG } from '../lib/constants';
import { liveMap } from '../lib/liveMap';
import { pickLocation } from '../lib/mapActions';
import { copyText } from '../lib/share';
import { detectLocationFromGeometry } from '../lib/utils';
import { NearestCenters } from './NearestCenters';

// Card for a spot that is not a record: right-clicked, found by search, or where this device is.
export function PointCard() {
  const point = useStore(state => state.mapPoint);
  const authorized = useStore(state => state.isMapAuthorized);
  const isPlanningMode = usePlanningStore(state => state.isPlanningMode);
  const [place, setPlace] = useState('');
  useEffect(() => {
    if (!point) return;
    let on = true;
    setPlace('');
    detectLocationFromGeometry({ type: 'Point', coordinates: [point.lng, point.lat] })
      .then(found => { if (on) setPlace(found ? `${found.barangay}, ${found.municipality}` : 'Outside the barangay boundaries'); })
      .catch(() => { if (on) setPlace(''); });
    return () => { on = false; };
  }, [point]);
  if (!point) return null;
  const s = useStore.getState();
  const position = formatPosition(point.lat, point.lng);
  return (
    <div role="dialog" aria-labelledby="point-card-title" className="incident-card point-card absolute bottom-6 right-6 z-[400] w-[min(360px,calc(100%-32px))] overflow-y-auto bg-surface-container-lowest shadow-panel rounded-2xl p-5 space-y-4">
      <div className="flex justify-between items-start gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-on-surface/70">{point.detail || 'Point on the map'}</p>
          <h3 id="point-card-title" className="text-xl font-bold leading-tight mt-0.5">{point.label || place || 'Selected point'}</h3>
          {point.label && place && <p className="text-sm text-on-surface/75 mt-1">{place}</p>}
          <p className="point-position">{position}</p>
          {point.accuracy != null && <p className="text-xs text-on-surface/75">Accurate to about {Math.max(1, Math.round(point.accuracy)).toLocaleString()} m</p>}
        </div>
        <button type="button" onClick={() => s.setMapPoint(null)} aria-label="Close point details" className="location-card-close w-10! h-10!"><X className="w-5 h-5" aria-hidden="true" /></button>
      </div>
      <NearestCenters from={point} />
      <div className="grid grid-cols-2 gap-2">
        {!isPlanningMode && (authorized ? <>
          <button type="button" className="btn-primary col-span-2 min-h-11 rounded-xl font-semibold flex items-center justify-center gap-2" onClick={() => s.openDropTagModal({ type: 'Point', coordinates: [point.lng, point.lat] })}><MapPinPlus size={18} aria-hidden="true" />Report here</button>
          <button type="button" className="card-action" onClick={() => s.openEvacuationCenterModal([point.lng, point.lat])}><House size={16} aria-hidden="true" />Add center</button>
        </> : <button type="button" className="card-action" onClick={() => s.openPinModal('unlock')}><LockKeyhole size={16} aria-hidden="true" />Unlock to report</button>)}
        <button type="button" className={`card-action ${isPlanningMode ? 'col-span-2' : ''}`} onClick={() => void copyText(`${position} (${point.lat.toFixed(5)}, ${point.lng.toFixed(5)})`, 'Position copied')}><Copy size={16} aria-hidden="true" />Copy position</button>
      </div>
    </div>
  );
}

// Bottom-right, under the thumb. Find is here only on phones, where the header has no room for it.
export function MapTools() {
  const isPlanningMode = usePlanningStore(state => state.isPlanningMode);
  const [locating, setLocating] = useState(false);
  const locate = () => {
    const s = useStore.getState();
    if (!navigator.geolocation) { s.showToast('This device cannot share its location.'); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setLocating(false);
      s.setMapPoint({ lat: coords.latitude, lng: coords.longitude, label: 'My location', detail: 'Where this device is', accuracy: coords.accuracy });
      s.flyTo([coords.latitude, coords.longitude], MAP_CONFIG.BARANGAY_ZOOM + 2);
    }, error => {
      setLocating(false);
      s.showToast(error.code === error.PERMISSION_DENIED ? 'Location is blocked for this site. Allow it in the browser settings, then try again.' : 'Could not find this device. Move into the open and try again.');
    }, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 10_000 });
  };
  return (
    <div className="map-tools">
      <button type="button" className="map-tool map-tool--find" aria-label="Find on the map" title="Find" onClick={() => useStore.getState().setSearchOpen(true)}><Search size={20} aria-hidden="true" /></button>
      <div className="map-tool-group">
        <button type="button" className="map-tool" aria-label="Zoom in" title="Zoom in" onClick={() => liveMap()?.zoomIn(1)}><Plus size={20} aria-hidden="true" /></button>
        <button type="button" className="map-tool" aria-label="Zoom out" title="Zoom out" onClick={() => liveMap()?.zoomOut(1)}><Minus size={20} aria-hidden="true" /></button>
      </div>
      <button type="button" className="map-tool" aria-label="Whole province" title="Whole province" onClick={() => pickLocation('', '')}><Maximize size={20} aria-hidden="true" /></button>
      {!isPlanningMode && <button type="button" className="map-tool" aria-label="Show my location" title="Show my location" aria-busy={locating} disabled={locating} onClick={locate}><LocateFixed size={20} aria-hidden="true" /></button>}
    </div>
  );
}
