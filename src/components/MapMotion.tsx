import { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import { useStore } from '../lib/store';
import { cardInsets, centerBeside, glideTo, reducedMotion, setLiveMap } from '../lib/liveMap';
import { MAP_CONFIG } from '../lib/constants';
import { distanceText } from '../lib/nearby';
import { getCentroid } from '../lib/utils';

/** Moves the map where the app asks, into the part no card covers, and keeps the picked pin in view. */
export function FlyToHandler() {
  const mapCenter = useStore(state => state.mapCenter);
  const mapZoom = useStore(state => state.mapZoom);
  const mapBounds = useStore(state => state.mapBounds);
  const hazard = useStore(state => state.selectedHazard);
  const center = useStore(state => state.selectedEvacuationCenter);
  const point = useStore(state => state.mapPoint);
  const map = useMap();
  const firstRun = useRef(true);
  const lastFlight = useRef(0);

  useEffect(() => { setLiveMap(map); return () => setLiveMap(null); }, [map]);

  useEffect(() => {
    // The province default means "home": fit the province to whatever screen size this is.
    const home = mapZoom === MAP_CONFIG.DEFAULT_ZOOM && mapCenter[0] === MAP_CONFIG.PROVINCE_CENTER[0] && mapCenter[1] === MAP_CONFIG.PROVINCE_CENTER[1];
    const animate = !firstRun.current;
    firstRun.current = false;
    lastFlight.current = performance.now();
    // Leaflet's flyTo divides by the container size, so a hidden (0×0) map would throw NaN LatLng.
    if (!map.getSize().x) { map.setView(mapCenter, mapZoom); return; }
    let target = L.latLng(mapCenter), zoom: number = mapZoom;
    if (home) {
      // The zoom floor keeps a map that loads mostly covered (phone sidebar) from opening on the whole country.
      target = L.latLngBounds(MAP_CONFIG.PROVINCE_BOUNDS).getCenter();
      zoom = Math.max(map.getBoundsZoom(MAP_CONFIG.PROVINCE_BOUNDS), MAP_CONFIG.DEFAULT_ZOOM - 1);
    } else if (animate) {
      const insets = cardInsets(map);
      if (mapBounds) {
        const box = L.latLngBounds(mapBounds);
        // A small barangay stops at street level; its card and a little margin stay clear of the outline.
        zoom = Math.min(16, map.getBoundsZoom(box, false, L.point(insets.left + insets.right + 48, insets.top + insets.bottom + 48)));
        target = box.getCenter();
      }
      target = centerBeside(map, target, zoom, insets);
    }
    if (animate) glideTo(map, target, zoom);
    else map.setView(target, zoom);
  }, [mapCenter, mapZoom, mapBounds, map]);

  // A tapped pin does not move the map unless its own card, or the edge, would hide it.
  useEffect(() => {
    const at = hazard ? getCentroid(hazard.geometry) : center?.coordinates?.every(Number.isFinite) ? { lat: center.coordinates[1], lng: center.coordinates[0] } : point;
    if (!at) return;
    const frame = requestAnimationFrame(() => {
      const size = map.getSize();
      if (!size.x || performance.now() - lastFlight.current < 250) return; // already on its way there
      const insets = cardInsets(map), spot = map.latLngToContainerPoint([at.lat, at.lng]), margin = 44;
      const clamp = (value: number, low: number, high: number) => high < low ? (low + high) / 2 : Math.min(high, Math.max(low, value));
      const wanted = L.point(clamp(spot.x, insets.left + margin, size.x - insets.right - margin), clamp(spot.y, insets.top + margin, size.y - insets.bottom - margin));
      const by = spot.subtract(wanted);
      if (Math.abs(by.x) > 1 || Math.abs(by.y) > 1) map.panBy(by, reducedMotion() ? { animate: false } : { duration: 0.4, easeLinearity: 0.2 });
    });
    return () => cancelAnimationFrame(frame);
    // The id, not the record: a refresh of the same report must not move the map under the operator.
  }, [map, hazard?.id, center?.id, point]);
  return null;
}

/**
 * The wheel zooms continuously towards the pointer instead of in steps. Leaflet waits for the wheel to pause, then
 * jumps; here each notch moves a goal and the map glides after it, which also makes trackpads usable.
 */
export function SmoothWheelZoom() {
  const map = useMap();
  useEffect(() => {
    if (reducedMotion() || !map.scrollWheelZoom) return; // Leaflet's own stepped zoom stays
    map.scrollWheelZoom.disable();
    const el = map.getContainer(), internals = map as any;
    let goal = 0, frame = 0, last = 0, shown = 0, idle = 0;
    let anchor = L.point(0, 0), under = L.latLng(0, 0);
    const finish = () => { if (!frame) return; cancelAnimationFrame(frame); frame = 0; internals._moveEnd(true); };
    const step = (now: number) => {
      // Something else (a flight, a button) moved the zoom meanwhile: let it win.
      if (Math.abs(map.getZoom() - shown) > 1e-6) { frame = 0; return; }
      if (now - idle > 110) goal = map.options.zoomSnap ? Math.round(goal / map.options.zoomSnap) * map.options.zoomSnap : goal; // settle where tiles are sharp
      const ease = 1 - Math.exp(-(now - last) / 70); // same feel at 60 and 120 Hz
      last = now;
      const left = goal - shown;
      shown = Math.abs(left) < 0.004 ? goal : shown + left * ease;
      const center = map.unproject(map.project(under, shown).subtract(anchor.subtract(map.getSize().divideBy(2))), shown);
      internals._move(center, shown, { flyTo: true }); // the same private call Leaflet's flyTo makes each frame
      if (shown === goal && now - idle > 110) { finish(); return; }
      frame = requestAnimationFrame(step);
    };
    const onWheel = (event: WheelEvent) => {
      // A list or card over the map scrolls itself.
      if ((event.target as Element | null)?.closest?.('.leaflet-control, .chart-frame, .move-bar')) return;
      event.preventDefault();
      if (!frame) { map.stop(); shown = goal = map.getZoom(); }
      anchor = map.mouseEventToContainerPoint(event);
      under = map.containerPointToLatLng(anchor);
      const delta = L.DomEvent.getWheelDelta(event);
      goal = Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), goal + Math.max(-1, Math.min(1, delta / 70))));
      idle = performance.now();
      if (!frame) { last = idle; internals._moveStart(true, false); frame = requestAnimationFrame(step); }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('pointerdown', finish, true); // grabbing the map takes over at once
    return () => { finish(); el.removeEventListener('wheel', onWheel); el.removeEventListener('pointerdown', finish, true); map.scrollWheelZoom.enable(); };
  }, [map]);
  return null;
}

/**
 * Leaflet clips outlines to the view they were drawn for and only redraws when a zoom ends, so zooming out showed the
 * province cut off by a hard edge. A wider drawn margin (which dragging gains from too) and a redraw as soon as the
 * view outgrows it keep the shapes whole on the way.
 */
const DRAWN_MARGIN = 0.35; // of the view, on each side; Leaflet's own is 0.1
L.Renderer.mergeOptions({ padding: DRAWN_MARGIN });
export function WholeShapesWhileZooming() {
  const map = useMap();
  useEffect(() => {
    const internals = map as any;
    const onZoom = () => {
      const zoom = map.getZoom(), half = map.getSize().divideBy(2), center = map.project(map.getCenter(), zoom);
      for (const renderer of [internals._renderer, ...Object.values(internals._paneRenderers ?? {})] as any[]) {
        if (!renderer?._map || !(renderer._zoom > zoom)) continue; // zooming in never runs out of drawing for long
        const drawn = half.multiplyBy((1 + 2 * DRAWN_MARGIN) * map.getZoomScale(zoom, renderer._zoom));
        const off = map.project(renderer._center, zoom).subtract(center);
        if (Math.abs(off.x) + half.x > drawn.x || Math.abs(off.y) + half.y > drawn.y) renderer._reset();
      }
    };
    map.on('zoom', onZoom);
    return () => { map.off('zoom', onZoom); };
  }, [map]);
  return null;
}

/** Ties an open card to the map: its pin is ringed, and a shelter pointed at in the card is joined to it by a line. */
export function PinLinks() {
  const map = useMap();
  const selectedId = useStore(state => state.selectedHazard?.id ?? state.selectedEvacuationCenter?.id);
  const link = useStore(state => state.mapLink);

  useEffect(() => {
    const mark = (layer: L.Layer) => {
      const id = (layer.options as { recordId?: string }).recordId;
      const icon = id && layer instanceof L.Marker ? layer.getElement() : undefined;
      icon?.classList.toggle('pin-selected', id === selectedId);
      icon?.classList.toggle('pin-linked', id === link?.centerId);
    };
    // Pins are redrawn when a refresh changes them, so new ones are marked as they arrive.
    const onAdd = (event: L.LayerEvent) => mark(event.layer);
    map.eachLayer(mark);
    map.on('layeradd', onAdd);
    return () => { map.off('layeradd', onAdd); };
  }, [map, selectedId, link?.centerId]);

  useEffect(() => {
    if (!link) return;
    const line = L.polyline([[link.from.lat, link.from.lng], [link.to.lat, link.to.lng]], { className: 'map-link', weight: 3, interactive: false, pmIgnore: true } as L.PolylineOptions)
      .bindTooltip(distanceText(link.km), { permanent: true, direction: 'center', className: 'map-link-label' }).addTo(map);
    // The shelter is often behind the card or off the map. Resting on its row brings both ends into view, never closer in;
    // sweeping down the list moves nothing.
    const rest = setTimeout(() => {
      const size = map.getSize();
      if (!size.x) return;
      const insets = cardInsets(map), margin = 56, spot = map.latLngToContainerPoint([link.to.lat, link.to.lng]);
      if (spot.x > insets.left + margin && spot.x < size.x - insets.right - margin && spot.y > insets.top + margin && spot.y < size.y - insets.bottom - margin) return;
      const box = L.latLngBounds([link.from.lat, link.from.lng], [link.to.lat, link.to.lng]);
      const zoom = Math.min(map.getZoom(), map.getBoundsZoom(box, false, L.point(insets.left + insets.right + margin * 2, insets.top + insets.bottom + margin * 2)));
      glideTo(map, centerBeside(map, box.getCenter(), zoom, insets), zoom);
    }, 300);
    return () => { clearTimeout(rest); line.remove(); };
  }, [map, link]);
  return null;
}
