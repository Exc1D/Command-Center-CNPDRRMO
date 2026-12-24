import L from 'leaflet';

// The one map on screen, for controls that sit outside it (zoom buttons) and for actions that need its real size.
let current: L.Map | null = null;
export const setLiveMap = (map: L.Map | null) => { current = map; };
export const liveMap = () => current;

export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

const bounds = new Map<string, L.LatLngBounds>();
const placeKey = (municipality: string, barangay = '') => `${municipality}|${barangay}`;
export const rememberPlaceBounds = (municipality: string, barangay: string, box: L.LatLngBounds) => { bounds.set(placeKey(municipality, barangay), box); };
/** The real extent of a place once its outline has loaded, so a small barangay fills the view and a large one fits in it. */
export function placeBounds(municipality: string, barangay = ''): [[number, number], [number, number]] | null {
  const box = bounds.get(placeKey(municipality, barangay));
  return box ? [[box.getSouth(), box.getWest()], [box.getNorth(), box.getEast()]] : null;
}

export type Insets = { top: number; right: number; bottom: number; left: number };
type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number };
const TOP_STRIP = 64; // the summary strip always floats over the top edge

/** How much of the map each side loses to open cards: a side card on a desk, a bottom sheet on a phone. */
export function coveredInsets(map: Box, cards: Box[]): Insets {
  const insets = { top: TOP_STRIP, right: 0, bottom: 0, left: 0 };
  for (const card of cards) {
    if (!card.width || !card.height) continue;
    if (card.width > map.width * 0.6) insets.bottom = Math.max(insets.bottom, map.bottom - card.top);
    else if ((card.left + card.right) / 2 > (map.left + map.right) / 2) insets.right = Math.max(insets.right, map.right - card.left);
    else insets.left = Math.max(insets.left, card.right - map.left);
  }
  // Some map must stay in view, or there is nothing left to centre in.
  insets.bottom = Math.min(insets.bottom, map.height * 0.7);
  return insets;
}
export const cardInsets = (map: L.Map) => coveredInsets(map.getContainer().getBoundingClientRect(), [...document.querySelectorAll('.incident-card, .location-card')].map(card => card.getBoundingClientRect()));

/** A hop is quick and a long trip has time to be followed; the old fixed 1.5 s made every short move feel slow. */
export function flightSeconds(screens: number, zoomSteps: number) {
  return Math.min(1.3, Math.max(0.45, 0.35 + 0.3 * Math.log2(1 + screens) + 0.12 * Math.abs(zoomSteps)));
}

export function glideTo(map: L.Map, center: L.LatLng, zoom: number) {
  if (reducedMotion()) { map.setView(center, zoom, { animate: false }); return; }
  const from = map.project(map.getCenter()), to = map.project(center), size = map.getSize();
  const screens = from.distanceTo(to) / Math.max(1, Math.min(size.x, size.y));
  if (screens < 0.002 && Math.abs(zoom - map.getZoom()) < 0.01) return;
  map.flyTo(center, zoom, { duration: flightSeconds(screens, zoom - map.getZoom()) });
}

/** The map centre that puts `target` in the middle of what the cards leave visible. */
export function centerBeside(map: L.Map, target: L.LatLng, zoom: number, insets: Insets) {
  const shift = L.point((insets.right - insets.left) / 2, (insets.bottom - insets.top) / 2);
  return map.unproject(map.project(target, zoom).add(shift), zoom);
}
