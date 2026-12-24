import { Fragment, useEffect, useState } from 'react';
import { useMap } from 'react-leaflet';
import L from 'leaflet';
import { X } from 'lucide-react';
import { useStore } from '../lib/store';
import { pickLocation, stepOut } from '../lib/mapActions';
import { rememberPlaceBounds } from '../lib/liveMap';
import { PhoneLinks } from './PhoneLinks';
import { placeFacts } from '../lib/placeFacts';
import { MAP_INK } from '../lib/palette';
import { loadBarangayOutlines } from '../lib/utils';
import { barangaysFor, municipalityFromBoundary, nearestBarangay, pointInShape, REFERENCE_LAYERS, SUSCEPTIBILITY_KEY } from '../lib/reference';
import profiles from '../lib/barangayProfiles.json';

type Shape = { name: string; bounds: L.LatLngBounds; geometry: any };

// Clicking the map picks a location, so nobody has to use the dropdowns.
// One map-level handler with a point-in-shape test, so the outlines never block clicks on pins or hazard zones.
// Municipal and barangay outlines always show; `interactive` adds hover and click (off on the Planning page).
export function LocationPicker({ interactive = true }: { interactive?: boolean }) {
  const map = useMap();
  const municipality = useStore(s => s.selectedMunicipality);
  const barangay = useStore(s => s.selectedBarangay);
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [barangayShapes, setBarangayShapes] = useState<(Shape & { municipality: string })[]>([]);

  useEffect(() => {
    fetch('/reference/boundaries.geojson').then(r => r.json()).then(data => setShapes(data.features.map((f: any) => ({
      name: municipalityFromBoundary(f.properties.ADM3_EN), bounds: L.geoJSON(f).getBounds(), geometry: f.geometry,
    })).filter((s: Shape) => s.name))).catch(() => {});
    // Barangay outlines: PSA/NAMRIA via OCHA HDX (CC BY-IGO, credit required). See scripts/extract-barangay-boundaries.py.
    loadBarangayOutlines().then(outlines => setBarangayShapes(outlines.map(outline => ({
      ...outline, bounds: L.geoJSON(outline.geometry as any).getBounds(),
    })))).catch(() => {});
  }, []);

  useEffect(() => {
    if (!barangayShapes.length || !map.attributionControl) return;
    const credit = 'Barangay boundaries: PSA, NAMRIA via OCHA HDX';
    map.attributionControl.addAttribution(credit);
    return () => { map.attributionControl?.removeAttribution(credit); };
  }, [map, barangayShapes]);

  // Outlines are built once per data load; picking a location only restyles them (rebuilding ~300 layers per click was slow).
  const [drawn, setDrawn] = useState<{ layer: L.Path; municipality: string; name: string; kind: 'barangay' | 'municipality' | 'dot' }[]>([]);
  useEffect(() => {
    if (!shapes.length) return;
    if (!map.getPane('locations')) { const pane = map.createPane('locations'); pane.style.zIndex = '360'; pane.style.pointerEvents = 'none'; }
    const group = L.layerGroup().addTo(map);
    const opts = { pane: 'locations', interactive: false, pmIgnore: true } as any;
    const outlined = new Set(barangayShapes.map(b => `${b.municipality}|${b.name}`));
    const items: typeof drawn = [];
    const add = (layer: L.Path, municipality: string, name: string, kind: 'barangay' | 'municipality' | 'dot') => { layer.addTo(group); items.push({ layer, municipality, name, kind }); };
    barangayShapes.forEach(b => add(L.geoJSON(b.geometry, { ...opts, style: { fill: false } }) as unknown as L.Path, b.municipality, b.name, 'barangay'));
    shapes.forEach(s => add(L.geoJSON(s.geometry, { ...opts, style: { fill: false } }) as unknown as L.Path, s.name, s.name, 'municipality'));
    // Dots only for barangays with no outline (or while the outline file is loading or missing).
    shapes.forEach(s => barangaysFor(s.name).filter(b => !outlined.has(`${s.name}|${b.name}`)).forEach(b => add(L.circleMarker([b.lat, b.lng], { ...opts, color: '#fff' }), s.name, b.name, 'dot')));
    setDrawn(items);
    return () => { group.remove(); };
  }, [map, shapes, barangayShapes]);

  useEffect(() => {
    shapes.forEach(s => rememberPlaceBounds(s.name, '', s.bounds));
    barangayShapes.forEach(b => rememberPlaceBounds(b.municipality, b.name, b.bounds));
  }, [shapes, barangayShapes]);

  const theme = useStore(s => s.theme);
  // The picked place stays lit and the rest of the base map steps back, so a filtered map looks filtered (C6).
  // Hazard zones and pins sit above this layer and keep their full colour.
  useEffect(() => {
    if (!interactive || !municipality) return;
    const shape = (barangay && barangayShapes.find(b => b.municipality === municipality && b.name === barangay)) || (!barangay && shapes.find(s => s.name === municipality));
    if (!shape) return;
    const pane = map.getPane('spotlight') ?? map.createPane('spotlight');
    pane.style.zIndex = '355'; // over the base map and province mask, under outlines and every data layer
    pane.style.pointerEvents = 'none';
    const polygons = shape.geometry.type === 'Polygon' ? [shape.geometry.coordinates] : shape.geometry.coordinates;
    const holes = polygons.map((rings: number[][][]) => rings[0].map(([lng, lat]) => [lat, lng]));
    const shade = L.polygon([[[85, -180], [85, 180], [-85, 180], [-85, -180]], ...holes] as any, { pane: 'spotlight', className: 'place-spotlight', interactive: false, pmIgnore: true, stroke: false } as L.PolylineOptions).addTo(map);
    return () => { shade.remove(); };
  }, [map, shapes, barangayShapes, municipality, barangay, interactive]);

  useEffect(() => {
    const ink = MAP_INK[theme];
    drawn.forEach(({ layer, municipality: m, name, kind }) => {
      const picked = m === municipality, exact = picked && name === barangay;
      if (kind === 'barangay') layer.setStyle({ color: picked ? ink.picked : ink.outlineSoft, weight: exact ? 3 : picked ? 1.2 : 0.6, opacity: picked ? 0.9 : 0.6 });
      else if (kind === 'municipality') layer.setStyle({ color: picked ? ink.picked : ink.outline, weight: picked ? 3 : 1.5, opacity: 0.85 });
      else { (layer as L.CircleMarker).setRadius(exact ? 7 : picked ? 4 : 2.5); layer.setStyle({ color: ink.dotRing, weight: picked ? 1.5 : 1, fillColor: picked ? ink.picked : ink.dot, fillOpacity: picked ? 1 : 0.7 }); }
    });
  }, [drawn, municipality, barangay, theme]);

  useEffect(() => {
    if (!shapes.length || !interactive) return;

    const tooltip = L.tooltip({ direction: 'top', offset: [0, -10], className: 'location-tooltip' });
    const busy = (e: L.LeafletMouseEvent) => e.sourceTarget !== map || (map as any).pm?.globalDrawModeEnabled?.();
    const inside = (latlng: L.LatLng, s: Shape) => s.bounds.contains(latlng) && pointInShape([latlng.lng, latlng.lat], s.geometry);
    const hit = (latlng: L.LatLng) => {
      const s = shapes.find(s => inside(latlng, s));
      if (!s) return null;
      if (s.name !== useStore.getState().selectedMunicipality) return { shape: s, barangay: null };
      const outline = barangayShapes.find(b => b.municipality === s.name && inside(latlng, b));
      const point = outline && barangaysFor(s.name).find(b => b.name === outline.name);
      return { shape: s, barangay: point ?? nearestBarangay(s.name, latlng.lat, latlng.lng), outline };
    };
    type Hit = NonNullable<ReturnType<typeof hit>>;
    const keyOf = (h: Hit | null) => h ? `${h.shape.name}|${h.barangay?.name ?? ''}` : '';
    // The place under the pointer lights up, so it is clear what a click will pick before clicking.
    const paint = (h: Hit, className: string) => L.geoJSON(h.barangay ? h.outline?.geometry : h.shape.geometry, { pane: 'locations', interactive: false, pmIgnore: true, style: { className, weight: 2.5 } } as any);
    let lit: L.GeoJSON | undefined, litKey = '';
    const unlight = () => { lit?.remove(); lit = undefined; litKey = ''; tooltip.remove(); map.getContainer().classList.remove('over-place'); };
    const label = (h: Hit) => {
      const s = useStore.getState(), name = h.barangay?.name ?? h.shape.name;
      const facts = placeFacts(h.shape.name, h.barangay?.name ?? '', s.hazards, s.evacuationCenters);
      const element = document.createElement('div');
      element.className = 'map-label';
      element.append(Object.assign(document.createElement('strong'), { textContent: name }));
      facts.lines.forEach((line, i) => element.append(Object.assign(document.createElement('span'), { textContent: line, className: i === 0 && facts.urgent ? `map-label--${facts.urgent}` : '' })));
      return element;
    };
    const onMove = (e: L.LeafletMouseEvent) => {
      // A pin under the pointer has its own label; two stacked labels read as one muddle.
      const overPin = (e.originalEvent.target as Element | null)?.closest?.('.leaflet-marker-icon, .leaflet-interactive');
      const h = busy(e) || overPin || (map as any).dragging?.moving?.() ? null : hit(e.latlng);
      if (!h) { unlight(); return; }
      if (keyOf(h) !== litKey) {
        unlight();
        litKey = keyOf(h);
        // The place already picked is lit by the spotlight; tinting it again would only grey the map being read.
        const s = useStore.getState();
        if (!(h.shape.name === s.selectedMunicipality && h.barangay?.name === s.selectedBarangay)) lit = paint(h, 'place-hover').addTo(map);
        tooltip.setContent(label(h));
        map.getContainer().classList.add('over-place');
      }
      // Near the top edge the label opens downwards, or the summary strip would cover it.
      tooltip.options.direction = e.containerPoint.y < 190 ? 'bottom' : 'top';
      tooltip.options.offset = L.point(0, e.containerPoint.y < 190 ? 22 : -10);
      tooltip.setLatLng(e.latlng);
      if (!map.hasLayer(tooltip)) tooltip.addTo(map);
    };
    // A double-click is a zoom, not two picks. Waiting out the whole double-click window made every pick feel dead for
    // half a second, so the press shows at once, the pick follows quickly, and a slower double-click undoes it.
    let pending: ReturnType<typeof setTimeout> | undefined, before: { municipality: string; barangay: string } | undefined, forget: ReturnType<typeof setTimeout> | undefined;
    let pressed: L.LayerGroup | undefined;
    const release = () => { pressed?.remove(); pressed = undefined; };
    const press = (e: L.LeafletMouseEvent, h: Hit) => {
      release();
      const ripple = L.marker(e.latlng, { interactive: false, keyboard: false, pmIgnore: true, icon: L.divIcon({ className: 'map-ripple', html: '<span></span>', iconSize: [56, 56], iconAnchor: [28, 28] }) } as L.MarkerOptions);
      pressed = L.layerGroup([paint(h, 'place-press'), ripple]).addTo(map);
    };
    const onClick = (e: L.LeafletMouseEvent) => {
      clearTimeout(pending);
      if (e.originalEvent.detail > 1) { release(); return; } // second click of a double-click
      const first = busy(e) ? null : hit(e.latlng);
      if (!first) return;
      press(e, first);
      pending = setTimeout(() => {
        // Hit-test now, not at click time, so a draw started or a dropdown pick made meanwhile wins.
        const h = busy(e) ? null : hit(e.latlng);
        setTimeout(release, 350);
        if (!h) return;
        const s = useStore.getState();
        before = { municipality: s.selectedMunicipality, barangay: s.selectedBarangay };
        clearTimeout(forget);
        forget = setTimeout(() => { before = undefined; }, 500);
        unlight();
        pickLocation(h.shape.name, h.barangay?.name ?? '');
      }, 240);
    };
    const onDoubleClick = () => {
      clearTimeout(pending); release();
      if (before) { useStore.getState().setLocationFilter(before.municipality, before.barangay); before = undefined; }
    };
    // movestart: a click flies the map without a mousemove, which left the label stuck on the old spot.
    map.on('mousemove', onMove).on('click', onClick).on('dblclick', onDoubleClick).on('mouseout', unlight).on('movestart', unlight);
    return () => { clearTimeout(pending); clearTimeout(forget); release(); unlight(); map.off('mousemove', onMove).off('click', onClick).off('dblclick', onDoubleClick).off('mouseout', unlight).off('movestart', unlight); };
  }, [map, shapes, barangayShapes, interactive]);

  return null;
}

const number = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

// The on-map card for the picked location (review 3.1 / 10.1).
export function LocationCard() {
  const m = useStore(s => s.selectedMunicipality);
  const b = useStore(s => s.selectedBarangay);
  const layers = useStore(s => s.referenceLayers);
  if (!m) return null;
  const rows = profiles.filter(p => p.municipality === m && (!b || p.barangay === b));
  const p = b ? rows[0] : undefined;
  const hazards = REFERENCE_LAYERS.filter(l => layers.includes(l.id));
  return <div className="location-card" role="region" aria-label="Selected location">
    <div className="flex items-start gap-2">
      <div className="flex-1 min-w-0">
        <p className="text-xs font-medium text-on-surface/70">{b ? `Barangay · ${m}` : "Municipality"}</p>
        <h3 className="place-name text-xl leading-tight">{b || m}</h3>
      </div>
      <button type="button" className="location-card-close" aria-label={b ? `Back to ${m}` : 'Back to province'} onClick={stepOut}><X size={18} aria-hidden="true" /></button>
    </div>
    <dl className="location-card-facts">
      {!b && <><dt>Barangays</dt><dd>{rows.length}</dd></>}
      <dt>Area</dt><dd>{number(rows.reduce((n, r) => n + r.areaKm2, 0))} km²</dd>
      <dt>Population</dt><dd>{rows.reduce((n, r) => n + r.population, 0).toLocaleString()}</dd>
      {p && <><dt>Kapitan</dt><dd>{p.captain || 'Not supplied'}{p.contact && <PhoneLinks contact={p.contact} />}</dd><dt>DRRM contact</dt><dd>Not supplied</dd></>}
      {p && hazards.map(h => {
        // Storm surge and NOAH flood have no per-barangay table, so say so rather than drop the row.
        const key = SUSCEPTIBILITY_KEY[h.id];
        const levels = key ? (p.susceptibility as Record<string, string[]>)[key] ?? [] : [];
        return <Fragment key={h.id}><dt>{h.label}</dt><dd>{key ? levels.join(', ') || 'Not Susceptible' : 'No barangay data. Click a zone on the map.'}</dd></Fragment>;
      })}
    </dl>
    {p && Object.values(p.demographics).some(v => v !== null) && <dl className="location-card-facts">
      {Object.entries(p.demographics).map(([label, value]) => <Fragment key={label}><dt>{label}</dt><dd>{value === null ? 'Not supplied' : (value as number).toLocaleString()}</dd></Fragment>)}
    </dl>}
    {p && !layers.some(id => REFERENCE_LAYERS.some(l => l.id === id)) && <p className="text-xs text-on-surface/60 mt-2">Pick a layer under Hazard zones to see this barangay's susceptibility.</p>}
    {!b && <p className="text-xs text-on-surface/60 mt-2">Click inside {m} to pick a barangay.</p>}
  </div>;
}
