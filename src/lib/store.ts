import { create } from 'zustand';
import { Hazard, EvacuationCenter } from './db';
import type { PlanningScenario } from './planning';

import { HAZARD_TYPES, FLOOD_COLORS, filterIncidents } from './reference';

// '' = not chosen yet: the map draws Street, so the picker marks Street as the one shown.
type BaseMapType = '' | 'street' | 'topo' | 'satellite';

// A place on the map that is not a record: a search hit, "my location" or a right-clicked spot.
export type MapPoint = { lat: number; lng: number; label?: string; detail?: string; accuracy?: number };
export type MovingRecord = { kind: 'hazard' | 'center'; id: string };
export type Toast = { id: number; text: string; action?: { label: string; run: () => void } };

type MapBounds = [[number, number], [number, number]];
type MapLink = { from: { lat: number; lng: number }; to: { lat: number; lng: number }; centerId: string; km: number };

interface AppState {
  showResolved: boolean;
  toggleShowResolved: () => void;
  mapPoint: MapPoint | null;
  setMapPoint: (point: MapPoint | null) => void;
  movingRecord: MovingRecord | null;
  setMovingRecord: (record: MovingRecord | null) => void;
  isSearchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  toast: Toast | null;
  showToast: (text: string, action?: Toast['action']) => void;
  clearToast: () => void;
  referenceLayers: string[];
  elementLayers: string[];
  incidentsVisible: boolean;
  selectedMunicipality: string;
  selectedBarangay: string;
  toggleReferenceLayer: (id: string) => void;
  toggleElementLayer: (id: string) => void;
  toggleIncidents: () => void;
  setFilters: (types: string[]) => void;
  setLocationFilter: (municipality: string, barangay: string) => void;
  hazards: Hazard[];
  filteredHazards: Hazard[];
  activeFilters: string[];
  activeSusceptibilityFilters: string[];
  baseMap: BaseMapType;
  selectedHazard: Hazard | null;
  mapCenter: [number, number];
  mapZoom: number;
  evacuationCenters: EvacuationCenter[];
  evacuationCentersVisible: boolean;
  toggleEvacuationCenters: () => void;
  
  // Evacuation center modal
  isEvacuationCenterModalOpen: boolean;
  evacuationCenterTempCoords: [number, number] | null;
  // With a center, the dialog edits that center's details; without one it adds a new center.
  editingEvacuationCenter: EvacuationCenter | null;
  openEvacuationCenterModal: (coords: [number, number], center?: EvacuationCenter) => void;
  closeEvacuationCenterModal: () => void;

  // Evacuation center selection (for popup card)
  selectedEvacuationCenter: EvacuationCenter | null;
  setSelectedEvacuationCenter: (center: EvacuationCenter | null) => void;

  // Authorization
  isMapAuthorized: boolean;

  // Sync state
  syncState: { isSyncing: boolean; lastSyncError: string | null };
  setSyncState: (s: { isSyncing: boolean; lastSyncError: string | null }) => void;
  clearSyncError: () => void;
  setSyncError: (msg: string) => void;
  // How current each feed is: when the server last answered it, or, for a feed that has never answered,
  // when it was first asked. lastServerFetchAt is the oldest of them, so one fresh feed never hides a
  // stale or silent one. It stays null until some feed has answered, which is what "still loading" means.
  feedFetchedAt: Record<string, number>;
  feedAnswered: Record<string, true>;
  lastServerFetchAt: number | null;
  markServerAsk: (feed?: string) => void;
  markServerFetch: (feed?: string) => void;
  // Planning drafts and templates saved on this device but not yet on the server.
  pendingPlanningChanges: number;
  setPendingPlanningChanges: (count: number) => void;

  // Modals state
  isDropTagModalOpen: boolean;
  dropTagTempGeometry: any | null; // From geoman
  isPinModalOpen: boolean;
  pinActionType: 'delete' | 'unlock' | null;
  pinActionData: any;
  isAnalyticsOpen: boolean;
  theme: Theme;
  setTheme: (theme: Theme) => void;

  // Edit hazard modal
  isEditModalOpen: boolean;
  editModalHazard: Hazard | null;
  openEditModal: (hazard: Hazard) => void;
  closeEditModal: () => void;

  // Actions
  setHazards: (h: Hazard[]) => void;
  setEvacuationCenters: (c: EvacuationCenter[]) => void;
  toggleFilter: (type: string) => void;
  toggleSusceptibilityFilter: (level: string) => void;
  setBaseMap: (map: BaseMapType) => void;
  setSelectedHazard: (h: Hazard | null) => void;
  /** `bounds` fits a whole place; without it the map centres on the point at that zoom. */
  flyTo: (center: [number, number], zoom: number, bounds?: MapBounds | null) => void;
  mapBounds: MapBounds | null;
  /** A shelter pointed at in an open card, drawn on the map as a line from the spot. */
  mapLink: MapLink | null;
  setMapLink: (link: MapLink | null) => void;
  applyPlanningMapState: (mapState: PlanningScenario['mapState']) => void;
  setMapAuthorized: (val: boolean) => void;
  
  openDropTagModal: (geom: any) => void;
  closeDropTagModal: () => void;
  
  openPinModal: (type: 'delete' | 'unlock', data?: any) => void;
  closePinModal: () => void;

  setAnalyticsOpen: (val: boolean) => void;
}

export const DISASTER_TYPES = HAZARD_TYPES;
export const SUSCEPTIBILITY_LEVELS = Object.entries(FLOOD_COLORS).map(([id,color]) => ({id,label:id,color}));

export type Theme = 'day' | 'night';
// Night is for the operations room after dark. A saved choice wins; otherwise follow the device.
function initialTheme(): Theme {
  try { const saved = localStorage.getItem('theme'); if (saved === 'day' || saved === 'night') return saved; } catch { /* ignore */ }
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day';
}

type FilterState = Pick<AppState, 'hazards' | 'activeFilters' | 'selectedMunicipality' | 'selectedBarangay' | 'showResolved'>;
// One place decides which incidents are on the map, so a new filter cannot be missed by one of the setters.
const refilter = (state: FilterState, change: Partial<FilterState>) => {
  const next = { ...state, ...change };
  return { ...change, filteredHazards: filterIncidents(next.hazards, next.activeFilters, next.selectedMunicipality, next.selectedBarangay, next.showResolved) };
};
// The 15 s poll usually brings back identical records. Keeping the old array keeps every marker on the map in place.
const keepIfSame = <T>(current: T[], next: T[]) => current.length === next.length && JSON.stringify(current) === JSON.stringify(next) ? current : next;
let toastId = 0;

export const useStore = create<AppState>((set) => ({
  showResolved: false,
  toggleShowResolved: () => set(state => refilter(state, { showResolved: !state.showResolved })),
  mapPoint: null,
  setMapPoint: mapPoint => set(mapPoint ? { mapPoint, selectedHazard: null, selectedEvacuationCenter: null } : { mapPoint: null }),
  movingRecord: null,
  setMovingRecord: movingRecord => set({ movingRecord }),
  isSearchOpen: false,
  setSearchOpen: isSearchOpen => set({ isSearchOpen }),
  toast: null,
  showToast: (text, action) => set({ toast: { id: ++toastId, text, action } }),
  clearToast: () => set({ toast: null }),
  referenceLayers: [],
  elementLayers: [],
  incidentsVisible: true,
  selectedMunicipality: '',
  selectedBarangay: '',
  toggleReferenceLayer: id => set(s => ({referenceLayers: s.referenceLayers.includes(id) ? s.referenceLayers.filter(x => x !== id) : [...s.referenceLayers,id]})),
  toggleElementLayer: id => set(s => ({elementLayers: s.elementLayers.includes(id) ? s.elementLayers.filter(x => x !== id) : [...s.elementLayers,id]})),
  toggleIncidents: () => set(s => ({incidentsVisible: !s.incidentsVisible})),
  setFilters: activeFilters => set(s => refilter(s, { activeFilters })),
  setLocationFilter: (selectedMunicipality,selectedBarangay) => set(s => refilter(s, { selectedMunicipality, selectedBarangay })),
  hazards: [],
  filteredHazards: [],
  activeFilters: HAZARD_TYPES.map(t=>t.id),
  activeSusceptibilityFilters: [],
  baseMap: '',
  selectedHazard: null,
  mapCenter: [14.1167, 122.9500] as [number, number], // Camarines Norte center approx
  mapZoom: 10,
  evacuationCenters: [],
  evacuationCentersVisible: true, // Shelters are half of the monitoring picture, so they show from the start.
  toggleEvacuationCenters: () => set((state) => ({ evacuationCentersVisible: !state.evacuationCentersVisible })),

  isEvacuationCenterModalOpen: false,
  evacuationCenterTempCoords: null,
  editingEvacuationCenter: null,
  openEvacuationCenterModal: (coords, center) => set({ isEvacuationCenterModalOpen: true, evacuationCenterTempCoords: coords, editingEvacuationCenter: center ?? null }),
  closeEvacuationCenterModal: () => set({ isEvacuationCenterModalOpen: false, evacuationCenterTempCoords: null, editingEvacuationCenter: null }),

  selectedEvacuationCenter: null,
  // One detail card at a time: picking a center closes an open incident card, and the reverse.
  setSelectedEvacuationCenter: (center) => set(center ? { selectedEvacuationCenter: center, selectedHazard: null, mapPoint: null } : { selectedEvacuationCenter: null }),

  isMapAuthorized: false,

  isDropTagModalOpen: false,
  dropTagTempGeometry: null,
  isPinModalOpen: false,
  pinActionType: null,
  pinActionData: null,
  isAnalyticsOpen: false,

  isEditModalOpen: false,
  editModalHazard: null,
  openEditModal: (hazard) => set({ isEditModalOpen: true, editModalHazard: hazard }),
  closeEditModal: () => set({ isEditModalOpen: false, editModalHazard: null }),

  setHazards: (incoming) => set((state) => {
    const hazards = keepIfSame(state.hazards, incoming);
    return {
      ...(hazards === state.hazards ? {} : refilter(state, { hazards })),
      selectedHazard: state.selectedHazard ? hazards.find(hazard => hazard.id === state.selectedHazard?.id) ?? null : null,
    };
  }),
  setEvacuationCenters: (incoming) => set(state => {
    const evacuationCenters = keepIfSame(state.evacuationCenters, incoming);
    return {
      evacuationCenters,
      selectedEvacuationCenter: state.selectedEvacuationCenter
        ? evacuationCenters.find(center => center.id === state.selectedEvacuationCenter?.id) ?? null
        : null,
    };
  }),
  toggleFilter: (type) => set((state) => {
    const newFilters = state.activeFilters.includes(type)
      ? state.activeFilters.filter(f => f !== type)
      : [...state.activeFilters, type];
    return refilter(state, { activeFilters: newFilters });
  }),
  toggleSusceptibilityFilter: (level) => set((state) => {
    const newSuscepFilters = state.activeSusceptibilityFilters.includes(level)
      ? state.activeSusceptibilityFilters.filter(f => f !== level)
      : [...state.activeSusceptibilityFilters, level];
    return { activeSusceptibilityFilters: newSuscepFilters };
  }),
  setBaseMap: (baseMap) => set({ baseMap }),
  setSelectedHazard: (selectedHazard) => set(selectedHazard ? { selectedHazard, selectedEvacuationCenter: null, mapPoint: null } : { selectedHazard: null }),
  flyTo: (mapCenter, mapZoom, mapBounds = null) => set({ mapCenter: [...mapCenter], mapZoom, mapBounds }), // a new array each time, so asking for the same view again after panning by hand still moves the map
  mapBounds: null,
  mapLink: null,
  setMapLink: (mapLink) => set({ mapLink }),
  applyPlanningMapState: (mapState) => set(state => ({
    mapCenter: mapState.center,
    mapZoom: mapState.zoom,
    mapBounds: null,
    baseMap: mapState.baseMap,
    activeSusceptibilityFilters: mapState.susceptibilityFilters,
    evacuationCentersVisible: mapState.evacuationCentersVisible,
    referenceLayers: mapState.referenceLayers ?? [],
    elementLayers: [...new Set((mapState.elementLayers ?? []).map(id=>id==='households'?'population':id==='lifelines'?'facilities':id))],
    incidentsVisible: mapState.incidentsVisible ?? true,
    ...refilter(state, { activeFilters: mapState.activeFilters, selectedMunicipality: mapState.selectedMunicipality ?? '', selectedBarangay: mapState.selectedBarangay ?? '' }),
  })),
  setMapAuthorized: (isMapAuthorized) => set({ isMapAuthorized }),
  
  openDropTagModal: (geom) => set({ isDropTagModalOpen: true, dropTagTempGeometry: geom }),
  closeDropTagModal: () => set({ isDropTagModalOpen: false, dropTagTempGeometry: null }),
  
  openPinModal: (type, data) => set({ isPinModalOpen: true, pinActionType: type, pinActionData: data }),
  closePinModal: () => set({ isPinModalOpen: false, pinActionType: null, pinActionData: null }),

  setAnalyticsOpen: (val) => set({ isAnalyticsOpen: val }),
  theme: initialTheme(),
  setTheme: (theme) => { try { localStorage.setItem('theme', theme); } catch { /* private mode: lasts this visit */ } set({ theme }); },

  // Sync state
  syncState: { isSyncing: false, lastSyncError: null },
  setSyncState: (s) => set({ syncState: s }),
  clearSyncError: () => set((state) => ({ syncState: { ...state.syncState, lastSyncError: null } })),
  setSyncError: (msg) => set((state) => ({ syncState: { ...state.syncState, lastSyncError: msg } })),
  feedFetchedAt: {},
  feedAnswered: {},
  lastServerFetchAt: null,
  markServerAsk: (feed = 'default') => set(state => {
    if (feed in state.feedFetchedAt) return {};
    const feedFetchedAt = { ...state.feedFetchedAt, [feed]: Date.now() };
    const answered = Object.keys(state.feedAnswered).length > 0;
    return { feedFetchedAt, lastServerFetchAt: answered ? Math.min(...Object.values(feedFetchedAt)) : null };
  }),
  markServerFetch: (feed = 'default') => set(state => {
    const feedFetchedAt = { ...state.feedFetchedAt, [feed]: Date.now() };
    return { feedFetchedAt, feedAnswered: { ...state.feedAnswered, [feed]: true }, lastServerFetchAt: Math.min(...Object.values(feedFetchedAt)) };
  }),
  pendingPlanningChanges: 0,
  setPendingPlanningChanges: (count) => set({ pendingPlanningChanges: count }),
}));
