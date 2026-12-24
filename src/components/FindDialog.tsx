import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Building2, Crosshair, House, Layers, MapPin, Search, X } from 'lucide-react';
import { useStore } from '../lib/store';
import { usePlanningStore } from '../lib/planningStore';
import { formatPosition } from '../lib/chartFormat';
import { MAP_CONFIG } from '../lib/constants';
import { hazardIcon } from '../lib/hazardIcons';
import { pickLocation, showCenter, showHazard } from '../lib/mapActions';
import { ROAD_STATUS, SEVERITY_STYLE } from '../lib/reference';
import { centerItem, closestPlaces, layerItems, needsAttention, parseCoordinates, placeItems, reportItem, searchItems, type SearchItem, type SearchKind } from '../lib/search';

const GROUPS: Record<SearchKind, string> = { report: 'Reports', center: 'Evacuation centers', place: 'Places', layer: 'Hazard zones', facility: 'Facilities' };

let facilities: Promise<SearchItem[]> | null = null;
const loadFacilities = () => facilities ??= fetch('/reference/facilities.geojson').then(response => {
  if (!response.ok) throw new Error('Facilities unavailable');
  return response.json();
}).then(data => data.features.map((feature: any, index: number): SearchItem => {
  const { Name, SubCategor, Category, Municipali } = feature.properties;
  return {
    key: `f:${index}`, kind: 'facility', title: Name || SubCategor || 'Facility', detail: [SubCategor, Municipali].filter(Boolean).join(' · '), words: Category,
    point: { lat: feature.geometry.coordinates[1], lng: feature.geometry.coordinates[0] },
  };
})).catch(error => { facilities = null; throw error; });

function ItemIcon({ item }: { item: SearchItem }) {
  if (item.hazard) {
    const Icon = hazardIcon(item.hazard.type);
    const color = item.hazard.resolvedAt ? undefined : SEVERITY_STYLE[item.hazard.severity]?.color ?? ROAD_STATUS[item.hazard.severity];
    return <Icon size={18} aria-hidden="true" style={{ color }} />;
  }
  const Icon = { center: House, place: MapPin, layer: Layers, facility: Building2, report: MapPin }[item.kind];
  return <Icon size={18} aria-hidden="true" />;
}

function choose(item: SearchItem) {
  const s = useStore.getState();
  if (item.hazard) showHazard(item.hazard);
  else if (item.center) showCenter(item.center);
  else if (item.place) pickLocation(item.place.municipality, item.place.barangay);
  else if (item.layerId) { useStore.setState({ referenceLayers: [item.layerId] }); s.showToast(`Showing ${item.title}`); }
  else if (item.point) {
    s.setMapPoint({ ...item.point, label: item.title, detail: item.detail });
    s.flyTo([item.point.lat, item.point.lng], MAP_CONFIG.BARANGAY_ZOOM + 1);
  }
}

// One box for everything on the map: 282 barangays, every report and center, 1,540 facilities and raw coordinates.
export function FindDialog() {
  const open = useStore(state => state.isSearchOpen);
  return open ? <FindPanel /> : null;
}

function FindPanel() {
  const hazards = useStore(state => state.hazards);
  const centers = useStore(state => state.evacuationCenters);
  const isPlanningMode = usePlanningStore(state => state.isPlanningMode);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const [places, setPlaces] = useState<SearchItem[]>([]);
  const listId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const close = () => useStore.getState().setSearchOpen(false);

  useEffect(() => { let on = true; loadFacilities().then(items => { if (on) setPlaces(items); }).catch(() => { /* the other results still work */ }); return () => { on = false; }; }, []);
  // Give focus back to wherever it was, so keyboard users continue where they left off.
  useEffect(() => { const before = document.activeElement as HTMLElement | null; return () => before?.focus?.(); }, []);

  const items = useMemo(() => [
    ...hazards.filter(hazard => hazard.syncStatus !== 'pending_delete').map(reportItem),
    ...centers.filter(center => center.syncStatus !== 'pending_delete').map(centerItem),
    // A plan stores its own hazard layers, so they are chosen in the plan rather than from here.
    ...placeItems, ...(isPlanningMode ? [] : layerItems), ...places,
  ], [hazards, centers, places, isPlanningMode]);

  const query = text.trim();
  const coordinates = parseCoordinates(query);
  const { sections, note } = useMemo(() => {
    if (!query) {
      const urgent = needsAttention(hazards).map(reportItem);
      return { sections: urgent.length ? [['Needs attention', urgent] as [string, SearchItem[]]] : [], note: '' };
    }
    if (coordinates) return { sections: [['Position', [{ key: 'xy', kind: 'facility', title: formatPosition(coordinates.lat, coordinates.lng), detail: `${coordinates.lat.toFixed(5)}, ${coordinates.lng.toFixed(5)}`, point: coordinates } as SearchItem]] as [string, SearchItem[]]], note: '' };
    const found = searchItems(items, query);
    // The group holding the best match comes first, so Enter on a barangay's name opens the barangay, not a report in it.
    if (found.length) return { sections: [...new Set(found.map(item => item.kind))].map(kind => [GROUPS[kind], found.filter(item => item.kind === kind)] as [string, SearchItem[]]), note: '' };
    const close = closestPlaces(items, query);
    return { sections: close.length ? [['Did you mean', close] as [string, SearchItem[]]] : [], note: `Nothing matches “${query}”.` };
  }, [items, query, hazards, coordinates?.lat, coordinates?.lng]);

  const flat = sections.flatMap(([, list]) => list);
  const current = Math.min(active, Math.max(0, flat.length - 1));
  const pick = (item?: SearchItem) => { if (!item) return; close(); choose(item); };
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' }); }, [current, sections]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
    else if (event.key === 'ArrowDown' && flat.length) { event.preventDefault(); setActive((current + 1) % flat.length); }
    else if (event.key === 'ArrowUp' && flat.length) { event.preventDefault(); setActive((current - 1 + flat.length) % flat.length); }
    else if (event.key === 'Enter') { event.preventDefault(); pick(flat[current]); }
    else if (event.key === 'Tab') event.preventDefault(); // the field is the only stop: arrows move through results
  };

  let index = -1;
  return (
    <div className="find-backdrop backdrop-in" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
      <div role="dialog" aria-modal="true" aria-label="Find" className="find-panel" onKeyDown={onKeyDown}>
        <div className="find-field">
          <Search size={20} aria-hidden="true" />
          <input autoFocus type="text" enterKeyHint="search" autoComplete="off" spellCheck={false} value={text} onChange={event => { setText(event.target.value); setActive(0); }}
            role="combobox" aria-expanded={flat.length > 0} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={flat.length ? `${listId}-${current}` : undefined}
            aria-label="Find a barangay, report, center, facility or coordinates" placeholder="Barangay, report, center, facility…" />
          <button type="button" className="find-close" aria-label="Close search" onClick={close}><X size={20} aria-hidden="true" /></button>
        </div>
        <div id={listId} role="listbox" aria-label="Results" ref={listRef} className="find-results">
          {sections.map(([label, list]) => (
            <div key={label} role="group" aria-label={label}>
              <p className="find-group" aria-hidden="true">{label}</p>
              {list.map(item => {
                const position = ++index;
                return <div key={item.key} id={`${listId}-${position}`} role="option" aria-selected={position === current} className="find-option"
                  onMouseMove={() => { if (position !== current) setActive(position); }} onClick={() => pick(item)}>
                  <span className="find-icon">{item.key === 'xy' ? <Crosshair size={18} aria-hidden="true" /> : <ItemIcon item={item} />}</span>
                  <span className="min-w-0"><span className="find-title">{item.title}</span><span className="find-detail">{item.detail}</span></span>
                </div>;
              })}
            </div>
          ))}
        </div>
        <p role="status" className="find-note">{note || (!query ? 'Also takes coordinates, such as 14.135, 122.985' : '')}</p>
      </div>
    </div>
  );
}
