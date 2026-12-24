import { ELEMENT_LAYERS, REFERENCE_LAYERS } from './reference';
import { useStore } from './store';

// The basemap and layers an operator chose come back after a reload, so a wall display keeps its picture.
// Filters and hidden incidents are deliberately not remembered: a map must never reopen with reports missing (C6).
const KEY = 'mapView';
const BASEMAPS = ['', 'street', 'topo', 'satellite'];

export function restoreMapView() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!saved || typeof saved !== 'object') return;
    const known = (value: unknown, ids: string[]) => Array.isArray(value) ? value.filter(id => ids.includes(id)) : [];
    useStore.setState({
      ...(BASEMAPS.includes(saved.baseMap) ? { baseMap: saved.baseMap } : {}),
      referenceLayers: known(saved.referenceLayers, REFERENCE_LAYERS.map(layer => layer.id)).slice(0, 1),
      // Household points need the PIN and a municipality, so they are not brought back.
      elementLayers: known(saved.elementLayers, ELEMENT_LAYERS.map(layer => layer.id)).filter(id => id !== 'population'),
    });
  } catch { /* unreadable or blocked storage: start from the defaults */ }
}

export function rememberMapView() {
  return useStore.subscribe((state, before) => {
    if (state.baseMap === before.baseMap && state.referenceLayers === before.referenceLayers && state.elementLayers === before.elementLayers) return;
    try { localStorage.setItem(KEY, JSON.stringify({ baseMap: state.baseMap, referenceLayers: state.referenceLayers, elementLayers: state.elementLayers })); } catch { /* private mode: lasts this visit */ }
  });
}
