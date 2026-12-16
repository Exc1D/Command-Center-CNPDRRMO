import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Search as SearchIcon } from 'lucide-react';
import { useStore } from '../lib/store';
import { barangaysFor, hazardDefinition, municipalities } from '../lib/reference';
import { getCentroid } from '../lib/utils';
import { MAP_CONFIG } from '../lib/constants';

// Phase 5 (G11): one box finds a place, a report or an evacuation center. "/" focuses it, as in most map tools.

type Result = { key: string; label: string; detail: string; go: () => void };
const fold = (value = '') => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function searchEverything(query: string): Result[] {
  const q = fold(query);
  if (q.length < 2) return [];
  const s = useStore.getState();
  const hit = (text?: string) => fold(text).includes(q);
  const rank = (text: string) => (fold(text).startsWith(q) ? 0 : 1);
  const places: (Result & { r: number })[] = [];
  for (const m of municipalities) {
    if (hit(m)) places.push({ key: `m:${m}`, label: m, detail: 'Municipality', r: rank(m), go: () => s.setLocationFilter(m, '') });
    for (const b of barangaysFor(m)) if (hit(b.name)) places.push({ key: `b:${m}:${b.name}`, label: b.name, detail: `Barangay, ${m}`, r: rank(b.name), go: () => { s.setLocationFilter(m, b.name); s.flyTo([b.lat, b.lng], MAP_CONFIG.BARANGAY_ZOOM); } });
  }
  const reports: (Result & { r: number })[] = s.hazards.filter(h => h.syncStatus !== 'pending_delete' && (hit(h.title) || hit(h.barangay))).map(h => ({
    key: `h:${h.id}`, label: h.title || hazardDefinition(h.type)?.label || 'Report', r: rank(h.title || ''),
    detail: [hazardDefinition(h.type)?.label, h.severity !== 'Not applicable' ? h.severity : '', [h.barangay, h.municipality].filter(Boolean).join(', ')].filter(Boolean).join(' · '),
    go: () => { s.setSelectedHazard(h); const point = getCentroid(h.geometry); if (point) s.flyTo([point.lat, point.lng], MAP_CONFIG.BARANGAY_ZOOM); },
  }));
  const centers: (Result & { r: number })[] = s.evacuationCenters.filter(c => c.syncStatus !== 'pending_delete' && hit(c.name)).map(c => ({
    key: `c:${c.id}`, label: c.name, detail: `Evacuation center · ${[c.barangay, c.municipality].filter(Boolean).join(', ')}`, r: rank(c.name),
    go: () => { if (!s.evacuationCentersVisible) s.toggleEvacuationCenters(); s.setSelectedEvacuationCenter(c); s.flyTo([c.coordinates[1], c.coordinates[0]], MAP_CONFIG.BARANGAY_ZOOM); },
  }));
  const byRank = (a: { r: number; label: string }, b: { r: number; label: string }) => a.r - b.r || a.label.localeCompare(b.label);
  return [...places.sort(byRank).slice(0, 5), ...reports.sort(byRank).slice(0, 5), ...centers.sort(byRank).slice(0, 3)];
}

export function MapSearch() {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const hazards = useStore(state => state.hazards);
  const results = useMemo(() => searchEverything(query), [query, hazards]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key !== '/' || event.metaKey || event.ctrlKey || target.closest('input, textarea, select, [contenteditable="true"]')) return;
      // Rendered in the header on wide screens and in the side panel on phones; only the visible one takes "/".
      if (!input.current || input.current.offsetParent === null) return;
      event.preventDefault();
      input.current.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const choose = (result?: Result) => { if (!result) return; result.go(); setQuery(''); setOpen(false); input.current?.blur(); };
  const showList = open && query.trim().length >= 2;
  return (
    <div className="map-search" role="search">
      <SearchIcon size={16} aria-hidden="true" className="map-search-icon" />
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-label="Search places, reports and evacuation centers"
        aria-expanded={showList}
        aria-controls={`${id}-list`}
        aria-activedescendant={showList && results[active] ? `${id}-${active}` : undefined}
        aria-autocomplete="list"
        placeholder="Search  /"
        value={query}
        onChange={event => { setQuery(event.target.value); setActive(0); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={event => {
          if (event.key === 'ArrowDown') { event.preventDefault(); setActive(i => Math.min(i + 1, results.length - 1)); }
          else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(i => Math.max(i - 1, 0)); }
          else if (event.key === 'Enter') { event.preventDefault(); choose(results[active]); }
          else if (event.key === 'Escape') { setQuery(''); input.current?.blur(); }
        }}
      />
      {showList && <ul id={`${id}-list`} role="listbox" className="map-search-list">
        {results.length ? results.map((result, index) => (
          <li key={result.key} id={`${id}-${index}`} role="option" aria-selected={index === active} onMouseDown={event => { event.preventDefault(); choose(result); }} onMouseEnter={() => setActive(index)}>
            <strong>{result.label}</strong><small>{result.detail}</small>
          </li>
        )) : <li role="option" aria-selected={false} aria-disabled="true" className="map-search-empty">No matches</li>}
      </ul>}
    </div>
  );
}
