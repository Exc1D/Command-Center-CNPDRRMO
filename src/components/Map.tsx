import { useEffect, useRef } from 'react';
import { MapContainer, TileLayer, useMap, GeoJSON, FeatureGroup } from 'react-leaflet';
import { ChartFrame } from './ChartFrame';
import L from 'leaflet';
import '@geoman-io/leaflet-geoman-free';
import { useStore } from '../lib/store';
import { EvacuationCenterAPI } from '../lib/api';
import { MAP_CONFIG } from '../lib/constants';
import { MAP_INK } from '../lib/palette';
import { usePlanningStore } from '../lib/planningStore';
import { MapScaleControl, PlanningMapLayer, PublishedPlanningLayers } from './PlanningMapLayer';
import { ReferenceMapLayers, incidentIcon, SEVERITY_STYLE } from './ReferenceMapLayers';
import { LocationPicker, LocationCard } from './LocationPicker';
import { MapPointLayer, MovePinLayer } from './MapPoint';
import { FlyToHandler, PinLinks, SmoothWheelZoom, WholeShapesWhileZooming } from './MapMotion';
import { hazardDefinition, filterMapRecords, ROAD_STATUS } from '../lib/reference';
import { centerOccupancyTone, getCentroid } from '../lib/utils';
import type { Hazard } from '../lib/db';
import { formatDistanceToNowStrict } from 'date-fns';

// Fix Leaflet icon issue
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

export function escapeHtml(str: string): string {
  return str.replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c] || c);
}

// Leaflet lets a pin take focus but only opens popups from the keyboard; these pins open cards.
const openOnEnter = (event: L.LeafletEvent) => {
  const key = (event as L.LeafletKeyboardEvent).originalEvent;
  if (key.key !== 'Enter' && key.key !== ' ') return;
  key.preventDefault();
  event.target.fire('click', { originalEvent: key });
};
const pinName = (hazard: Hazard) => {
  const label = hazard.title || hazardDefinition(hazard.type)?.label || 'Resource pin';
  return hazard.type === 'resource' ? label : `${label} · ${hazard.resolvedAt ? 'Resolved' : hazard.severity}`;
};
/** What a pin is before anyone opens it: name, state, place, age and head count. */
function pinLabel(hazard: Hazard) {
  const added = new Date(hazard.dateAdded);
  const lines = [
    [hazard.type !== 'resource' && (hazard.resolvedAt ? 'Resolved' : hazard.severity), hazard.barangay].filter(Boolean).join(' · '),
    [!Number.isNaN(added.getTime()) && formatDistanceToNowStrict(added, { addSuffix: true }), hazard.affectedPopulation ? `${hazard.affectedPopulation.toLocaleString()} affected` : ''].filter(Boolean).join(' · '),
  ].filter(Boolean);
  const element = document.createElement('div');
  element.className = 'map-label';
  element.innerHTML = `<strong>${escapeHtml(hazard.title || hazardDefinition(hazard.type)?.label || 'Resource pin')}</strong>${lines.map(line => `<span>${escapeHtml(line)}</span>`).join('')}`;
  return element;
}

export const CENTER_TYPE_LABELS: Record<string, string> = {
  school: 'School',
  barangay_hall: 'Barangay Hall',
  church: 'Church',
  covered_court: 'Covered Court',
  other: 'Other',
};

const GEOMAN_TRANSLATIONS = {
  tooltips: { placeMarker: 'Click the map to add an incident or resource pin' },
  actions: { cancel: 'Stop tool' },
  buttonTitles: {
    drawMarkerButton: 'Add incident or resource pin',
    drawCircleMarkerButton: 'Add evacuation center pin',
    drawLineButton: 'Mark road status along a line',
  },
};

export async function loadEvacuationCenters() {
  const centers = await EvacuationCenterAPI.getAllCenters();
  useStore.getState().setEvacuationCenters(centers);
  return centers;
}

const evacuationCenterIcon = (color: string) => L.divIcon({
  className: 'evacuation-center-marker',
  html: `<div style="
    background: ${color};
    width: 32px;
    height: 32px;
    border-radius: 50% 50% 50% 0;
    transform: rotate(-45deg);
    border: 2px solid var(--card);
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.3);
    display: flex;
    align-items: center;
    justify-content: center;
  ">
    <svg style="transform: rotate(45deg); width: 16px; height: 16px; color: white;" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
    </svg>
  </div>`,
  iconSize: [32, 32],
  iconAnchor: [16, 32],
  popupAnchor: [0, -32],
});

export function MonitoringPins() {
  const map = useMap();
  const openDropTagModal = useStore(state => state.openDropTagModal);
  const openEvacuationCenterModal = useStore(state => state.openEvacuationCenterModal);
  const isMapAuthorized = useStore(state => state.isMapAuthorized);

  useEffect(() => {
    if (!isMapAuthorized) {
      if (map.pm) {
        map.pm.disableDraw();
        if (map.pm.globalEditModeEnabled()) map.pm.disableGlobalEditMode();
        if (map.pm.globalDragModeEnabled()) map.pm.disableGlobalDragMode();
        if (map.pm.globalRemovalModeEnabled()) map.pm.disableGlobalRemovalMode();
        map.pm.removeControls();
      }
      return;
    }

    map.pm.setLang('en', GEOMAN_TRANSLATIONS, 'en');
    map.pm.addControls({
      position: 'topleft',
      drawMarker: true,
      drawCircleMarker: true,
      drawPolyline: true,
      drawRectangle: false,
      drawPolygon: false,
      drawCircle: false,
      drawText: false,
      editMode: false,
      dragMode: false,
      cutPolygon: false,
      removalMode: false,
      rotateMode: false,
    });

    // Icon-only tools broke C7 (show choices): each gets a short visible word as well as its full name.
    const SHORT: Record<string, string> = {
      [GEOMAN_TRANSLATIONS.buttonTitles.drawMarkerButton]: 'Report',
      [GEOMAN_TRANSLATIONS.buttonTitles.drawCircleMarkerButton]: 'Center',
      [GEOMAN_TRANSLATIONS.buttonTitles.drawLineButton]: 'Road',
    };
    map.getContainer().querySelectorAll('.leaflet-pm-toolbar a[role="button"]').forEach(button => {
      const label=button.closest('[title]')?.getAttribute('title');
      if(!label) return;
      button.setAttribute('aria-label',label);
      if(SHORT[label] && !button.querySelector('.pm-word')) button.insertAdjacentHTML('beforeend',`<span class="pm-word" aria-hidden="true">${SHORT[label]}</span>`);
    });
    const beginDrawing=()=>map.getContainer().classList.add('incident-drawing');
    const endDrawing=()=>map.getContainer().classList.remove('incident-drawing');
    map.on('pm:drawstart',beginDrawing);
    map.on('pm:drawend',endDrawing);

    // Handle creation
    const created = (e: L.LeafletEvent & { layer: L.Layer; shape: string }) => {
      const layer = e.layer;
      const geojson = (layer as any).toGeoJSON();
      map.pm.disableDraw();
      map.removeLayer(layer);

      // Monitoring creates points and road-status lines; existing areas remain viewable.
      if (e.shape === 'CircleMarker') {
        // Evacuation center marker
        const coords: [number, number] = [geojson.geometry.coordinates[0], geojson.geometry.coordinates[1]];
        openEvacuationCenterModal(coords);
      } else if ((e.shape === 'Marker' && geojson.geometry.type === 'Point') || (e.shape === 'Line' && geojson.geometry.type === 'LineString')) {
        // Incident, resource or road status
        openDropTagModal(geojson.geometry);
      }
    };
    map.on('pm:create', created);

    return () => {
      if (map.pm) {
        map.pm.disableDraw();
        if (map.pm.globalEditModeEnabled()) map.pm.disableGlobalEditMode();
        if (map.pm.globalDragModeEnabled()) map.pm.disableGlobalDragMode();
        if (map.pm.globalRemovalModeEnabled()) map.pm.disableGlobalRemovalMode();
        map.pm.removeControls();
      }
      map.off('pm:drawstart',beginDrawing);
      map.off('pm:drawend',endDrawing);
      endDrawing();
      map.off('pm:create', created);
    };
  }, [map, openDropTagModal, openEvacuationCenterModal, isMapAuthorized]);

  return null;
}

// Dims everything outside Camarines Norte so the province reads as the working area.
function ProvinceMask() {
  const map = useMap();
  const theme = useStore(state => state.theme);

  useEffect(() => {
    const controller = new AbortController();
    let mask: L.Polygon | undefined;
    const pane = map.getPane('provinceMask') ?? map.createPane('provinceMask');
    pane.style.zIndex = '350'; // above base tiles, below every data layer
    pane.style.pointerEvents = 'none';
    fetch('/reference/province.geojson', { signal: controller.signal }).then(response => response.json()).then(data => {
      // Each island's outer ring becomes a hole in a world-sized polygon.
      const holes = data.features[0].geometry.coordinates.map((polygon: number[][][]) => polygon[0].map(([lng, lat]) => [lat, lng]));
      mask = L.polygon([[[85, -180], [85, 180], [-85, 180], [-85, -180]], ...holes], {
        pane: 'provinceMask', interactive: false, pmIgnore: true,
        color: MAP_INK[theme].outline, weight: 1.5, opacity: 0.75, fillColor: MAP_INK[theme].mask, fillOpacity: MAP_INK[theme].maskOpacity,
      } as L.PolylineOptions).addTo(map);
    }).catch(() => {}); // ponytail: cosmetic layer, the map works without it
    return () => { controller.abort(); mask?.remove(); };
  }, [map, theme]);

  return null;
}

// Pins closer than a pin's width fan out in a ring around their shared spot, worst first at the top,
// each with a hairline and dot back to its true position (critic finding 4). Nothing moves on the
// map's coordinates; only the drawn icon is nudged, so clicks and the fan both follow the icon.
const FAN_GAP = 46; // px between pin centres in a fan; pins are 32–40 px wide, plus a gap
export function fanOffsets(points: { x: number; y: number }[], minDistance = 38) {
  // Single-linkage groups, then any two fans that would still touch merge into one bigger ring.
  const groupOf = points.map((_, i) => i);
  const root = (i: number): number => (groupOf[i] === i ? i : (groupOf[i] = root(groupOf[i])));
  const join = (a: number, b: number) => { groupOf[root(a)] = root(b); };
  points.forEach((p, i) => points.forEach((q, j) => { if (j > i && Math.hypot(p.x - q.x, p.y - q.y) < minDistance) join(i, j); }));
  let placed = points;
  // Every pass that merges leaves fewer groups, so this ends within points.length passes.
  for (let pass = 0; pass <= points.length; pass++) {
    const groups = new Map<number, number[]>();
    points.forEach((_, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), i]));
    placed = points.map(p => ({ ...p }));
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const cx = group.reduce((n, i) => n + points[i].x, 0) / group.length;
      const cy = group.reduce((n, i) => n + points[i].y, 0) / group.length;
      const radius = Math.max(32, (FAN_GAP * group.length) / (2 * Math.PI));
      group.forEach((i, k) => {
        const angle = -Math.PI / 2 + (k * 2 * Math.PI) / group.length;
        placed[i] = { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) };
      });
    }
    let merged = false;
    placed.forEach((p, i) => placed.forEach((q, j) => {
      if (j > i && root(i) !== root(j) && Math.hypot(p.x - q.x, p.y - q.y) < minDistance) { join(i, j); merged = true; }
    }));
    if (!merged) break;
  }
  return placed.map((p, i) => ({ x: p.x - points[i].x, y: p.y - points[i].y }));
}

function MarkerDeclutter() {
  const map = useMap();
  useEffect(() => {
    const pane = map.getPane('pinLeaders') ?? map.createPane('pinLeaders');
    pane.style.zIndex = '590'; // above paths, below the pins themselves
    pane.style.pointerEvents = 'none';
    const leaders = L.layerGroup();
    leaders.addTo(map);
    let frame = 0;
    const run = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        leaders.clearLayers();
        const pins: { marker: L.Marker; icon: HTMLElement; rank: number }[] = [];
        map.eachLayer(layer => {
          const rank = (layer as any).options?.declutter;
          const icon = (layer as any)._icon as HTMLElement | undefined;
          if (layer instanceof L.Marker && rank && icon) pins.push({ marker: layer, icon, rank });
        });
        // Worst first, so the critical pin takes the top of every fan.
        pins.sort((a, b) => b.rank - a.rank);
        // Measure from each icon's drawn centre: a teardrop's body sits above its point, a ring is centred on it.
        const points = pins.map(({ marker }) => {
          const { iconSize, iconAnchor } = (marker.options.icon?.options ?? {}) as L.DivIconOptions;
          const size = L.point((iconSize as L.PointExpression) ?? [0, 0]);
          const anchor = iconAnchor ? L.point(iconAnchor as L.PointExpression) : size.divideBy(2);
          return map.latLngToLayerPoint(marker.getLatLng()).add(size.divideBy(2)).subtract(anchor);
        });
        const offsets = fanOffsets(points);
        pins.forEach(({ marker, icon }, i) => {
          const { x, y } = offsets[i];
          icon.style.translate = x || y ? `${x}px ${y}px` : '';
          const tooltip = marker.getTooltip();
          if (tooltip) {
            const base = ((marker as any)._baseTooltipOffset ??= L.point(tooltip.options.offset ?? [0, 0]));
            tooltip.options.offset = L.point(base.x + x, base.y + y);
          }
          if (!x && !y) return;
          const tip = map.layerPointToLatLng(map.latLngToLayerPoint(marker.getLatLng()).add([x, y]));
          // Colours come from CSS (.pin-leader) so they follow the day/night palette without a redraw.
          L.polyline([marker.getLatLng(), tip], { pane: 'pinLeaders', className: 'pin-leader', weight: 1.25, opacity: 0.7, interactive: false, pmIgnore: true } as L.PolylineOptions).addTo(leaders);
          L.circleMarker(marker.getLatLng(), { pane: 'pinLeaders', className: 'pin-leader-dot', radius: 3, weight: 1.5, fillOpacity: 1, interactive: false, pmIgnore: true } as L.CircleMarkerOptions).addTo(leaders);
        });
      });
    };
    const onAdd = (event: L.LayerEvent) => { if ((event.layer as any).options?.declutter) run(); };
    map.on('zoomend viewreset', run).on('layeradd layerremove', onAdd);
    run();
    return () => { cancelAnimationFrame(frame); map.off('zoomend viewreset', run).off('layeradd layerremove', onAdd); leaders.remove(); };
  }, [map]);
  return null;
}

function EvacuationCenterMarkersHandler() {
  const map = useMap();
  const evacuationCentersVisible = useStore(state => state.evacuationCentersVisible);
  const evacuationCenters = useStore(state => state.evacuationCenters);
  const setSelectedEvacuationCenter = useStore(state => state.setSelectedEvacuationCenter);

  const markersRef = useRef<L.Marker[]>([]);

  useEffect(() => {
    if (!evacuationCentersVisible) return;
    loadEvacuationCenters().catch(()=>useStore.getState().setSyncError('Could not load evacuation centers'));
  }, [evacuationCentersVisible]);

  useEffect(() => {
    markersRef.current.forEach(marker => {
      map.removeLayer(marker);
    });
    markersRef.current = [];

    if (!evacuationCentersVisible) return;

    evacuationCenters.forEach((center) => {
      if (!Array.isArray(center.coordinates) || center.coordinates.length < 2 || !center.coordinates.every(Number.isFinite)) return;
      const marker = L.marker([center.coordinates[1], center.coordinates[0]], {
        icon: evacuationCenterIcon(centerOccupancyTone(center).color), pmIgnore: true, declutter: 1.5, recordId: center.id,
      } as L.MarkerOptions) as any;
      marker._evacuationCenterMarker = true;

      // The card shows the details; the marker only needs a name on hover so centers can be told apart.
      marker.bindTooltip(`<div class="map-label"><strong>${escapeHtml(String(center.name || 'Unnamed center'))}</strong><span>${escapeHtml(centerOccupancyTone(center).label)} · ${(center.personsNow ?? 0).toLocaleString()} of ${Number(center.capacity).toLocaleString()} persons</span></div>`, { direction: 'top', offset: [0, -30], className: 'location-tooltip' });

      marker.on('add', () => marker.getElement()?.setAttribute('aria-label', `${center.name || 'Unnamed center'} · ${centerOccupancyTone(center).label}`));
      marker.on('keydown', openOnEnter);
      marker.on('click', () => {
        setSelectedEvacuationCenter(center);
      });

      marker.addTo(map);
      markersRef.current.push(marker);
    });
    return ()=>{markersRef.current.forEach(marker=>map.removeLayer(marker));markersRef.current=[];};
  }, [evacuationCentersVisible, evacuationCenters, map, setSelectedEvacuationCenter]);

  return null;
}

export default function DangerMap() {
  const baseMap = useStore(state => state.baseMap) || 'street';
  const filteredHazards = useStore(state => state.filteredHazards);
  const hazards = useStore(state => state.hazards);
  const municipality = useStore(state => state.selectedMunicipality);
  const barangay = useStore(state => state.selectedBarangay);
  const resourcePins = filterMapRecords(hazards, ['resource', 'road'], municipality, barangay);
  const setSelectedHazard = useStore(state => state.setSelectedHazard);
  const selectedId = useStore(state => state.selectedHazard?.id);
  const incidentsVisible = useStore(state => state.incidentsVisible);
  const isPlanningMode = usePlanningStore(state => state.isPlanningMode);
  const moving = useStore(state => Boolean(state.movingRecord));
  const mapUrls = {
    street: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    topo: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
    satellite: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
  };

  const getStyle = (hazard: any) => {
    if (hazard.type === 'road') return { color: ROAD_STATUS[hazard.severity] ?? '#475569', weight: hazard.id === selectedId ? 10 : 6, opacity: 0.95, dashArray: hazard.severity === 'Not passable' ? '10 6' : undefined };
    const typeDef = hazardDefinition(hazard.type);
    const baseColor = typeDef?.color || 'var(--color-primary)';
    
    let opacity = 0.25;
    let weight = 2;
    
    switch (hazard.severity) {
      case 'Minor':
        opacity = 0.15;
        weight = 1;
        break;
      case 'Moderate':
        opacity = 0.35;
        weight = 2;
        break;
      case 'Severe':
        opacity = 0.6;
        weight = 3;
        break;
      case 'Critical':
        opacity = 0.85;
        weight = 4;
        break;
    }

    return {
      color: baseColor,
      weight: weight,
      opacity: 0.9,
      fillColor: baseColor,
      fillOpacity: opacity
    };
  };

  const onEachFeature = (feature: any, layer: L.Layer) => {
    const hazard = feature.properties.fullData as Hazard;
    // Built when it opens, so "12 minutes ago" is right even on a map that has been up all night.
    layer.bindTooltip(() => pinLabel(hazard), { direction: 'top', offset: layer instanceof L.Marker ? [0, -20] : [0, -6], sticky: !(layer instanceof L.Marker), className: 'location-tooltip' });
    layer.on('keydown', openOnEnter);
    layer.on('click', () => layer.closeTooltip()); // the card says all of it
    if (layer instanceof L.Marker) layer.on('add', () => layer.getElement()?.setAttribute('aria-label', pinName(hazard)));
    layer.on({
      mouseover: (e) => {
        const target = e.target;
        if (target instanceof L.Path) target.setStyle({
          fillOpacity: 0.5,
          weight: feature.properties.fullData.type === 'road' ? 10 : 4
        });
      },
      mouseout: (e) => {
        const target = e.target;
        if (target instanceof L.Path) target.setStyle({
          ...getStyle(feature.properties.fullData)
        });
      },
      click: (e) => {
        L.DomEvent.stopPropagation(e as any);
        const properties = feature.properties;
        setSelectedHazard(properties.fullData);
      }
    });
  };

  return (
    <div className="w-full h-full relative z-0 bg-surface">
      <MapContainer 
        center={MAP_CONFIG.PROVINCE_CENTER}
        zoom={MAP_CONFIG.DEFAULT_ZOOM} 
        style={{ height: "100%", width: "100%", background: 'transparent' }}
        zoomControl={false}
        // Quarter steps let the province fill the screen instead of jumping between half-empty whole zooms.
        zoomSnap={0.25}
        zoomDelta={0.5}
      >
        <TileLayer
          key={baseMap}
          className={`basemap-${baseMap}`}
          url={mapUrls[baseMap]}
          attribution={baseMap === "satellite" ? "Tiles © Esri and contributors" : baseMap === "topo" ? "© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)" : "© OpenStreetMap contributors"}
        />
        {!isPlanningMode && !moving && <MonitoringPins />}
        {isPlanningMode && <PlanningMapLayer />}
        {isPlanningMode && <PublishedPlanningLayers />}
        <ProvinceMask />
        <MapScaleControl /><MapResizeHandler />
        <ChartFrame />
        <FlyToHandler />
        <SmoothWheelZoom />
        <WholeShapesWhileZooming />
        <PinLinks />
        <EvacuationCenterMarkersHandler />
        <MarkerDeclutter />

        <ReferenceMapLayers />
        <LocationPicker interactive={!isPlanningMode && !moving} />
        <MapPointLayer interactive={!isPlanningMode} />
        <MovePinLayer />

        <FeatureGroup>
          {incidentsVisible && [...filteredHazards, ...resourcePins].filter(hazard => getCentroid(hazard.geometry)).map(hazard => {
            const geojson = {
              type: "Feature",
              properties: { fullData: hazard },
              geometry: hazard.geometry
            };
            return (
              <GeoJSON
                key={JSON.stringify(hazard)}
                pmIgnore={true}
                pointToLayer={(_feature,latlng)=>{
                  const isIncident=hazard.type!=='road' && hazard.type!=='resource';
                  return L.marker(latlng,{
                    alt:hazard.title || (hazard.type==='resource'?'Resource pin':'Incident'),
                    icon:incidentIcon(hazard.type,hazard.symbolKey,hazard.type==='road'?hazard.severity:undefined,isIncident?hazard.severity:undefined,Boolean(hazard.resolvedAt)),
                    // Worse incidents draw on top so a cluster never hides the critical one.
                    zIndexOffset:isIncident && !hazard.resolvedAt?(SEVERITY_STYLE[hazard.severity]?.rank ?? 0)*1000:0,
                    pmIgnore:true,
                    recordId:hazard.id,
                    declutter:isIncident?1 + (SEVERITY_STYLE[hazard.severity]?.rank ?? 0):1,
                  } as L.MarkerOptions);
                }}
                data={geojson as any}
                style={() => getStyle(hazard)}
                onEachFeature={onEachFeature}
              />
            );
          })}
        </FeatureGroup>
      </MapContainer>
      {!isPlanningMode && !moving && <LocationCard />}
    </div>
  );
}

function MapResizeHandler() {
  const map=useMap();
  useEffect(()=>{
    // A docked panel (Analytics on wide screens) narrows the map: at home, refit so the whole province stays in view.
    const observer=new ResizeObserver(()=>{
      // Only while the view is still the home fit (centred on the province); a map the operator has moved stays put.
      const bounds=L.latLngBounds(MAP_CONFIG.PROVINCE_BOUNDS);
      const home=map.getSize().x>0 && map.getCenter().distanceTo(bounds.getCenter())<50;
      map.invalidateSize({pan:true,animate:false});
      if(home && map.getSize().x) map.setView(bounds.getCenter(),Math.max(map.getBoundsZoom(bounds),MAP_CONFIG.DEFAULT_ZOOM-1),{animate:false});
    });
    observer.observe(map.getContainer());
    return ()=>observer.disconnect();
  },[map]);
  return null;
}
