import { HazardAPI, EvacuationCenterAPI } from './api';
import { MAP_CONFIG } from './constants';
import type { EvacuationCenter, Hazard } from './db';
import { usePlanningStore } from './planningStore';
import { placeBounds } from './liveMap';
import { barangaysFor, isIncident, SEVERITY_STYLE } from './reference';
import { useStore } from './store';
import { getCentroid } from './utils';

const planning = () => usePlanningStore.getState().isPlanningMode;

/** Filters the map to a place and moves there; empty strings mean the whole province. */
export function pickLocation(municipality: string, barangay: string) {
  const s = useStore.getState();
  // Planning saves the map filters with the plan, so looking a place up there only moves the map.
  if (!planning()) s.setLocationFilter(municipality, barangay);
  const points = barangaysFor(municipality);
  const point = points.find(p => p.name === barangay);
  if (point) s.flyTo([point.lat, point.lng], MAP_CONFIG.BARANGAY_ZOOM, placeBounds(municipality, barangay));
  else if (points.length) s.flyTo([points.reduce((n, p) => n + p.lat, 0) / points.length, points.reduce((n, p) => n + p.lng, 0) / points.length], MAP_CONFIG.MUNICIPALITY_ZOOM, placeBounds(municipality));
  else s.flyTo(MAP_CONFIG.PROVINCE_CENTER, MAP_CONFIG.DEFAULT_ZOOM);
}

/** One step back out: barangay to its town, town to the province. Returns false when already at the province. */
export function stepOut() {
  const { selectedMunicipality, selectedBarangay } = useStore.getState();
  if (!selectedMunicipality) return false;
  pickLocation(selectedBarangay ? selectedMunicipality : '', '');
  return true;
}

const urgency = (hazard: Hazard) => hazard.type === 'road' ? ({ 'Not passable': 3.5, 'Limited access': 1.5 } as Record<string, number>)[hazard.severity] ?? 0 : SEVERITY_STYLE[hazard.severity]?.rank ?? 0;
/** The reports on the map in the order to work through them: worst first, then newest. */
export function reviewOrder(incidents: Hazard[], roads: Hazard[]) {
  return [...incidents.filter(hazard => !hazard.resolvedAt), ...roads.filter(hazard => hazard.type === 'road' && hazard.severity !== 'Passable')]
    .filter(hazard => hazard.syncStatus !== 'pending_delete' && getCentroid(hazard.geometry))
    .sort((a, b) => urgency(b) - urgency(a) || b.dateAdded.localeCompare(a.dateAdded) || a.id.localeCompare(b.id));
}

const samePlace = (a = '', b = '') => !b || a.trim().toLowerCase() === b.trim().toLowerCase();

/** Opens a report's card and moves to it, lifting any filter that would leave the card without its pin. */
export function showHazard(found: Hazard) {
  const s = useStore.getState();
  // An alert or a search result can be older than the last refresh; editing from it would raise a false conflict.
  const hazard = s.hazards.find(item => item.id === found.id) ?? found;
  if (!planning()) {
    if (!s.incidentsVisible) s.toggleIncidents();
    if (!samePlace(hazard.municipality, s.selectedMunicipality) || !samePlace(hazard.barangay, s.selectedBarangay)) s.setLocationFilter('', '');
    if (isIncident(hazard) && !s.activeFilters.includes(hazard.type)) s.setFilters([...s.activeFilters, hazard.type]);
    if (hazard.resolvedAt && !s.showResolved) s.toggleShowResolved();
  }
  s.setSelectedHazard(hazard);
  const point = getCentroid(hazard.geometry);
  if (point) s.flyTo([point.lat, point.lng], MAP_CONFIG.BARANGAY_ZOOM);
}

export function showCenter(found: EvacuationCenter) {
  const s = useStore.getState();
  const center = s.evacuationCenters.find(item => item.id === found.id) ?? found;
  if (!s.evacuationCentersVisible) s.toggleEvacuationCenters();
  s.setSelectedEvacuationCenter(center);
  if (center.coordinates?.every(Number.isFinite)) s.flyTo([center.coordinates[1], center.coordinates[0]], MAP_CONFIG.BARANGAY_ZOOM);
}

type Outcome = 'saved' | 'queued' | 'conflict';
const outcomeOf = (syncStatus?: string): Outcome => syncStatus === 'conflict' ? 'conflict' : syncStatus?.startsWith('pending') ? 'queued' : 'saved';
/** Says what happened to a save, without calling a queued or conflicting change "saved" outright. */
export function announceSave(outcome: Outcome, text: string) {
  if (outcome === 'conflict') return; // the open card explains the conflict and offers both versions
  useStore.getState().showToast(outcome === 'queued' ? `${text} on this device. It will be sent when the connection returns.` : text);
}

export async function saveHazardChange(hazard: Hazard, change: Partial<Hazard>): Promise<Outcome> {
  const { syncStatus: _syncStatus, conflictData: _conflictData, ...base } = hazard;
  await HazardAPI.updateHazard({ ...base, ...change });
  const hazards = await HazardAPI.getAllHazards();
  useStore.getState().setHazards(hazards);
  return outcomeOf(hazards.find(item => item.id === hazard.id)?.syncStatus);
}

export async function saveCenterChange(center: EvacuationCenter, change: Partial<EvacuationCenter>): Promise<Outcome> {
  const { syncStatus: _syncStatus, conflictData: _conflictData, ...base } = center;
  await EvacuationCenterAPI.updateCenter({ ...base, ...change });
  const centers = await EvacuationCenterAPI.getAllCenters();
  useStore.getState().setEvacuationCenters(centers);
  return outcomeOf(centers.find(item => item.id === center.id)?.syncStatus);
}

/** Opens the record a shared link points to, once, then clears it from the address bar. Returns false until the record is loaded. */
export function openSharedRecord(): boolean {
  const params = new URLSearchParams(location.search);
  const report = params.get('report'), center = params.get('center');
  if (!report && !center) return true;
  const s = useStore.getState();
  const hazard = report && s.hazards.find(item => item.id === report);
  const shelter = center && s.evacuationCenters.find(item => item.id === center);
  if (hazard) showHazard(hazard);
  else if (shelter) showCenter(shelter);
  else if (s.lastServerFetchAt === null) return false; // not loaded yet: keep the link for the next refresh
  else s.showToast('That report is no longer on the map. It may have been deleted.');
  history.replaceState(null, '', location.pathname);
  return true;
}
