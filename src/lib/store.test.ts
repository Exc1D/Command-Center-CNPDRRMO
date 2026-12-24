import { describe, it, expect, beforeEach } from 'vitest';
import { useStore, DISASTER_TYPES } from './store';
import { h1, h2, h3, h4 } from '../test/fixtures/hazards';
import { ec1, ec2, ec3 } from '../test/fixtures/evacuationCenters';
import { createPlanningScenario } from './planning';

it('restores older transport layers under the critical facilities control', () => {
  const scenario = createPlanningScenario('Legacy map');
  useStore.getState().applyPlanningMapState({ ...scenario.mapState, elementLayers: ['lifelines', 'facilities', 'roads', 'households'] });
  expect(useStore.getState().elementLayers).toEqual(['facilities', 'roads', 'population']);
});

describe('useStore', () => {
  beforeEach(() => {
    useStore.setState({
      hazards: [],
      filteredHazards: [],
      activeFilters: [],
      baseMap: 'street',
      selectedHazard: null,
      mapCenter: [14.1167, 122.9500],
      mapZoom: 10,
      isMapAuthorized: false,
      isDropTagModalOpen: false,
      dropTagTempGeometry: null,
      isPinModalOpen: false,
      pinActionType: null,
      pinActionData: null,
      isAnalyticsOpen: false,
      isEditModalOpen: false,
      editModalHazard: null,
      evacuationCenters: []
    });
  });

  describe('default state', () => {
    it('an explicitly empty incident selection remains empty', () => {
      const state = useStore.getState();
      expect(state.activeFilters).toEqual([]);
    });

    it('default filteredHazards is empty', () => {
      const state = useStore.getState();
      expect(state.filteredHazards).toEqual([]);
    });
  });

  describe('toggleFilter', () => {
    it('adds filter when toggling an inactive filter', () => {
      useStore.getState().toggleFilter('flood');
      const state = useStore.getState();
      expect(state.activeFilters).toContain('flood');
    });

    it('removes active filter when toggling an active filter', () => {
      useStore.getState().toggleFilter('flood');
      useStore.getState().toggleFilter('flood');
      const state = useStore.getState();
      expect(state.activeFilters).not.toContain('flood');
    });

    it('handles multiple toggles correctly', () => {
      useStore.getState().toggleFilter('flood');
      useStore.getState().toggleFilter('landslide');
      const state = useStore.getState();
      expect(state.activeFilters).toContain('flood');
      expect(state.activeFilters).toContain('landslide');
    });
  });

  describe('setHazards', () => {
    it('keeps hazard incidents visible when filtering the separate susceptibility overlay', () => {
      useStore.getState().toggleFilter('flood');
      useStore.getState().setHazards([h1]);
      useStore.getState().toggleSusceptibilityFilter('High');
      expect(useStore.getState().filteredHazards).toEqual([h1]);
    });

    it('filters hazards by activeFilters', () => {
      useStore.getState().toggleFilter('landslide');
      useStore.getState().toggleFilter('storm_surge');
      useStore.getState().toggleFilter('vehicular_accident');
      useStore.getState().toggleFilter('earthquake');
      useStore.getState().toggleFilter('tsunami');
      useStore.getState().setHazards([h1, h2]);
      const state = useStore.getState();
      expect(state.hazards).toEqual([h1, h2]);
      expect(state.filteredHazards).toEqual([h2]);
    });

    it('returns all matching hazards when all match filter', () => {
      useStore.getState().toggleFilter('flood');
      useStore.getState().setHazards([h1, h1]);
      const state = useStore.getState();
      expect(state.filteredHazards).toEqual([h1, h1]);
    });

    it('returns empty array when no hazards match filters', () => {
      useStore.getState().toggleFilter('landslide');
      useStore.getState().toggleFilter('storm_surge');
      useStore.getState().toggleFilter('vehicular_accident');
      useStore.getState().toggleFilter('earthquake');
      useStore.getState().toggleFilter('tsunami');
      useStore.getState().setHazards([h1]);
      const state = useStore.getState();
      expect(state.filteredHazards).toEqual([]);
    });

    it('handles empty hazards array', () => {
      useStore.getState().setHazards([]);
      const state = useStore.getState();
      expect(state.filteredHazards).toEqual([]);
      expect(state.hazards).toEqual([]);
    });

    it('sets hazards array correctly', () => {
      useStore.getState().setHazards([h1, h2, h3, h4]);
      const state = useStore.getState();
      expect(state.hazards).toEqual([h1, h2, h3, h4]);
    });
  });

  describe('flyTo', () => {
    it('sets mapCenter and mapZoom atomically', () => {
      useStore.getState().flyTo([14.1, 122.9], 12);
      const state = useStore.getState();
      expect(state.mapCenter).toEqual([14.1, 122.9]);
      expect(state.mapZoom).toBe(12);
    });
    it('counts as a new move when the same view is asked for again', () => {
      const home: [number, number] = [14.1, 122.9];
      useStore.getState().flyTo(home, 10);
      const before = useStore.getState().mapCenter;
      useStore.getState().flyTo(home, 10);
      expect(useStore.getState().mapCenter).not.toBe(before);
    });
  });

  describe('openEditModal / closeEditModal', () => {
    it('openEditModal sets isEditModalOpen=true and editModalHazard', () => {
      useStore.getState().openEditModal(h1);
      const state = useStore.getState();
      expect(state.isEditModalOpen).toBe(true);
      expect(state.editModalHazard).toEqual(h1);
    });

    it('closeEditModal resets isEditModalOpen=false and editModalHazard=null', () => {
      useStore.getState().openEditModal(h1);
      useStore.getState().closeEditModal();
      const state = useStore.getState();
      expect(state.isEditModalOpen).toBe(false);
      expect(state.editModalHazard).toBe(null);
    });
  });

  describe('setEvacuationCenters', () => {
    it('sets evacuationCenters array correctly', () => {
      useStore.getState().setEvacuationCenters([ec1, ec2]);
      const state = useStore.getState();
      expect(state.evacuationCenters).toEqual([ec1, ec2]);
    });

    it('replaces existing evacuation centers', () => {
      useStore.getState().setEvacuationCenters([ec1, ec2]);
      useStore.getState().setEvacuationCenters([ec3]);
      const state = useStore.getState();
      expect(state.evacuationCenters).toEqual([ec3]);
    });

    it('handles empty array', () => {
      useStore.getState().setEvacuationCenters([ec1]);
      useStore.getState().setEvacuationCenters([]);
      const state = useStore.getState();
      expect(state.evacuationCenters).toEqual([]);
    });
  });
});

it('keeps reference layers and incident overlays independent of incident type and location filters',()=>{
  useStore.setState({...useStore.getInitialState(),activeFilters:['flood']});
  useStore.getState().setHazards([{id:'a',type:'flood',municipality:'Daet',barangay:'Bagasbas'},{id:'b',type:'flood',municipality:'Basud',barangay:'Angas'}] as any);
  useStore.getState().toggleReferenceLayer('landslide');
  useStore.getState().toggleIncidents();
  expect(useStore.getState().filteredHazards).toHaveLength(2);
  expect(useStore.getState().referenceLayers).toEqual(['landslide']);
  useStore.getState().setLocationFilter('Daet','Bagasbas');
  expect(useStore.getState().filteredHazards.map(h=>h.id)).toEqual(['a']);
  useStore.getState().toggleFilter('flood');
  expect(useStore.getState().referenceLayers).toEqual(['landslide']);
});

it('restores old transport selections as one combined facilities layer', () => {
  const state=useStore.getState();
  state.applyPlanningMapState({center:[14,123],zoom:10,baseMap:'street',activeFilters:['flood'],susceptibilityFilters:[],evacuationCentersVisible:false,elementLayers:['lifelines','facilities']});
  expect(useStore.getState().elementLayers).toEqual(['facilities']);
});

it('keeps resource pins out of incident results even with an imported resource filter', () => {
  const resource={id:'resource',type:'resource',symbolKey:'ambulance',severity:'Not applicable',notes:'',geometry:{type:'Point',coordinates:[123,14]},dateAdded:'2026-10-11T00:00:00Z'};
  useStore.setState({activeFilters:['flood','resource']});
  useStore.getState().setHazards([resource]);
  expect(useStore.getState().hazards).toEqual([resource]);
  expect(useStore.getState().filteredHazards).toEqual([]);
});

it('keeps only one detail card open: an incident and an evacuation center replace each other', () => {
  useStore.setState({ selectedHazard: null, selectedEvacuationCenter: null });
  useStore.getState().setSelectedHazard(h1);
  useStore.getState().setSelectedEvacuationCenter(ec1);
  expect(useStore.getState().selectedHazard).toBeNull();
  expect(useStore.getState().selectedEvacuationCenter).toEqual(ec1);
  useStore.getState().setSelectedHazard(h2);
  expect(useStore.getState().selectedEvacuationCenter).toBeNull();
  expect(useStore.getState().selectedHazard).toEqual(h2);
  useStore.getState().setSelectedHazard(null);
  expect(useStore.getState().selectedHazard).toBeNull();
});
