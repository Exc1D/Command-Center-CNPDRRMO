import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import { Check, Move, X } from 'lucide-react';
import { useStore } from '../lib/store';
import { announceSave, saveCenterChange, saveHazardChange } from '../lib/mapActions';
import { canonicalLocation } from '../lib/reference';
import { detectLocationFromGeometry, getCentroid } from '../lib/utils';

function topPane(map: L.Map) {
  const pane = map.getPane('point') ?? map.createPane('point');
  pane.style.zIndex = '640'; // above incident pins (600), below tooltips and popups
  return 'point';
}

// The selected spot, and the right-click (long-press on touch) that picks one anywhere on the map.
export function MapPointLayer({ interactive }: { interactive: boolean }) {
  const map = useMap();
  const point = useStore(state => state.mapPoint);

  useEffect(() => {
    if (!interactive) return;
    const onMenu = (event: L.LeafletMouseEvent) => {
      if (map.pm?.globalDrawModeEnabled?.() || useStore.getState().movingRecord) return;
      if (window.matchMedia?.('(pointer: coarse)').matches) navigator.vibrate?.(12); // a long-press has no click to feel
      useStore.getState().setMapPoint({ lat: event.latlng.lat, lng: event.latlng.lng });
    };
    map.on('contextmenu', onMenu);
    return () => { map.off('contextmenu', onMenu); };
  }, [map, interactive]);

  useEffect(() => {
    if (!point) return;
    const pane = topPane(map);
    const group = L.layerGroup().addTo(map);
    if (point.accuracy) L.circle([point.lat, point.lng], { radius: point.accuracy, className: 'point-accuracy', weight: 1, interactive: false, pmIgnore: true } as L.CircleMarkerOptions as any).addTo(group);
    L.marker([point.lat, point.lng], { pane, interactive: false, keyboard: false, pmIgnore: true, icon: L.divIcon({ className: 'point-marker', iconSize: [28, 28], iconAnchor: [14, 14] }) } as L.MarkerOptions).addTo(group);
    return () => { group.remove(); };
  }, [map, point]);
  return null;
}

// Moves a misplaced pin: drag it or tap the right spot, check the barangay it lands in, then save.
export function MovePinLayer() {
  const moving = useStore(state => state.movingRecord);
  return moving ? <MovePin key={moving.id} kind={moving.kind} id={moving.id} /> : null;
}

function MovePin({ kind, id }: { kind: 'hazard' | 'center'; id: string }) {
  const map = useMap();
  // The record as it was when the move began; a refresh while dragging must not swap it underneath.
  const [record] = useState(() => {
    const s = useStore.getState();
    const hazard = kind === 'hazard' ? s.hazards.find(item => item.id === id) : undefined;
    const center = kind === 'center' ? s.evacuationCenters.find(item => item.id === id) : undefined;
    const from = hazard ? getCentroid(hazard.geometry) : center ? { lat: center.coordinates[1], lng: center.coordinates[0] } : null;
    return { hazard, center, from, name: hazard?.title || center?.name || 'pin' };
  });
  const [spot, setSpot] = useState<{ lat: number; lng: number } | null>(null);
  const [place, setPlace] = useState<{ municipality: string; barangay: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const barRef = useRef<HTMLDivElement>(null);
  const done = () => useStore.getState().setMovingRecord(null);

  useEffect(() => {
    if (!record.from) { done(); return; }
    const container = map.getContainer();
    container.classList.add('incident-drawing'); // other pins stop taking taps, as they do while drawing
    const marker = L.marker(record.from, { pane: topPane(map), draggable: true, autoPan: true, pmIgnore: true, title: 'Drag to the right place', icon: L.divIcon({ className: 'move-marker', iconSize: [44, 44], iconAnchor: [22, 22] }) } as L.MarkerOptions).addTo(map);
    const place = (latlng: L.LatLng) => { marker.setLatLng(latlng); setSpot({ lat: latlng.lat, lng: latlng.lng }); };
    marker.on('dragend', () => place(marker.getLatLng()));
    const onClick = (event: L.LeafletMouseEvent) => place(event.latlng);
    map.on('click', onClick);
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); done(); } };
    window.addEventListener('keydown', onKey, true);
    if (barRef.current) { L.DomEvent.disableClickPropagation(barRef.current); L.DomEvent.disableScrollPropagation(barRef.current); }
    return () => { container.classList.remove('incident-drawing'); marker.remove(); map.off('click', onClick); window.removeEventListener('keydown', onKey, true); };
  }, [map, record]);

  useEffect(() => {
    if (!spot) return;
    let on = true;
    setChecking(true);
    detectLocationFromGeometry({ type: 'Point', coordinates: [spot.lng, spot.lat] })
      .then(found => { if (on) setPlace(found && canonicalLocation(found.municipality, found.barangay)); })
      .catch(() => { if (on) setPlace(null); })
      .finally(() => { if (on) setChecking(false); });
    return () => { on = false; };
  }, [spot]);

  const save = async () => {
    if (!spot) return;
    setSaving(true); setError('');
    const coordinates: [number, number] = [spot.lng, spot.lat];
    try {
      const outcome = record.hazard
        ? await saveHazardChange(record.hazard, {
          geometry: { type: 'Point', coordinates }, ...place,
          // A household estimate was counted around the old position, so it no longer applies.
          ...(record.hazard.affectedPopulationBasis === 'population_estimate' ? { affectedPopulation: null, affectedPopulationBasis: 'reported' as const } : {}),
        })
        : await saveCenterChange(record.center!, { coordinates, ...place });
      announceSave(outcome, 'New position saved');
      done();
    } catch { setError('Could not save the new position. Try again.'); setSaving(false); }
  };

  const status = error || (!spot ? 'Drag the pin, or tap the right spot on the map.' : checking ? 'Checking the barangay…' : place ? `Now in ${place.barangay}, ${place.municipality}` : 'No barangay found here; the recorded one is kept.');
  return createPortal(
    <div ref={barRef} role="region" aria-label="Move pin" className="move-bar">
      <Move size={20} aria-hidden="true" className="shrink-0" />
      <div className="min-w-0 flex-1"><strong>Moving {record.name}</strong><p role="status">{status}</p></div>
      <div className="move-bar-actions">
        <button type="button" className="card-action px-4" onClick={done} disabled={saving}><X size={16} aria-hidden="true" />Cancel</button>
        <button type="button" className="btn-primary min-h-11 px-4 rounded-xl font-semibold inline-flex items-center gap-2 disabled:opacity-50" onClick={save} disabled={!spot || checking || saving}><Check size={16} aria-hidden="true" />{saving ? 'Saving…' : 'Save'}</button>
      </div>
    </div>, map.getContainer());
}
