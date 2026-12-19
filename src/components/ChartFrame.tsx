import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useMap } from 'react-leaflet';
import { useStore } from '../lib/store';

/*
 * The map drawn as a chart: a graduated border in alternating ink and paper, one band per interval of arc,
 * aligned to real latitude and longitude like the border of a nautical or NAMRIA topographic chart. It also gives
 * a pointer readout in degrees and decimal minutes, the form a position is read out over the radio.
 * Everything here is pointer-events: none, so it never takes a click from the map (C5).
 */

// Arc intervals in minutes, from one minute to one degree.
const STEPS = [1, 2, 5, 10, 15, 30, 60];
// The band is narrower on phones, where every pixel of map counts.
const bandFor = (width: number) => (width < 768 ? 4 : 6);

export function formatDegrees(value: number, axis: 'lat' | 'lng', decimals = 0) {
  const hemisphere = axis === 'lat' ? (value >= 0 ? 'N' : 'S') : (value >= 0 ? 'E' : 'W');
  const abs = Math.abs(value);
  let degrees = Math.floor(abs);
  let minutes = Number(((abs - degrees) * 60).toFixed(decimals));
  if (minutes >= 60) { degrees += 1; minutes = 0; }
  const minuteText = decimals ? minutes.toFixed(decimals).padStart(decimals + 3, '0') : String(Math.round(minutes)).padStart(2, '0');
  // ASCII apostrophe for minutes: the prime (′) is in none of the bundled faces and fell back to a system font,
  // while Atkinson Mono's straight apostrophe already reads as a prime.
  return `${degrees}°${minuteText}'${hemisphere}`;
}

// Mono gives ° and ' a full cell; tuck them in so "14°07'N" reads as one figure, as a chart engraver sets it.
function Degrees({ text }: { text: string }) {
  return <>{text.split(/([°'])/).map((part, i) => part === '°' || part === "'" ? <span key={i} className="chart-sym">{part}</span> : part)}</>;
}

/** The smallest step whose band is at least `minPx` wide on screen. */
export function pickStep(pxPerMinute: number, minPx: number) {
  return STEPS.find(step => step * pxPerMinute >= minPx) ?? 60;
}

type Tick = { at: number; value: number; index: number };

function ticks(from: number, to: number, stepMinutes: number) {
  const step = stepMinutes / 60;
  const out: Tick[] = [];
  const start = Math.floor(Math.min(from, to) / step);
  const end = Math.ceil(Math.max(from, to) / step);
  if (end - start > 400) return out;
  for (let i = start; i <= end; i++) out.push({ at: 0, value: Number((i * step).toFixed(6)), index: i });
  return out;
}

export function ChartFrame() {
  const map = useMap();
  const [, setVersion] = useState(0);
  const [pointer, setPointer] = useState<{ lat: number; lng: number } | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  // Panels that float over the map change what a label would sit under, so they trigger a fresh check.
  const overlays = useStore(s => `${Boolean(s.selectedHazard)}${Boolean(s.selectedEvacuationCenter)}${s.isAnalyticsOpen}${s.filteredHazards.length}`);

  // A coordinate label half under a panel reads as a glitch, so a label shows only where the map is clear
  // at both of its ends. elementFromPoint skips this layer, which is pointer-events: none.
  useLayoutEffect(() => {
    const check = () => frameRef.current?.querySelectorAll<HTMLElement>('.chart-label').forEach(label => {
      label.style.visibility = 'visible';
      const r = label.getBoundingClientRect();
      const clear = [[r.left + 1, r.top + r.height / 2], [r.right - 1, r.top + r.height / 2], [r.left + r.width / 2, r.bottom - 1]].every(([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        // Clear means the map itself is underneath: a tile, the map background or a map shape, not a panel or control.
        return hit && map.getContainer().contains(hit) && (hit === map.getContainer() || Boolean(hit.closest('.leaflet-pane')));
      });
      label.style.visibility = clear ? 'visible' : 'hidden';
    });
    check();
    const later = window.setTimeout(check, 450); // after panels finish arriving
    return () => window.clearTimeout(later);
  });

  useEffect(() => {
    let frame = 0;
    const redraw = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => setVersion(v => v + 1)); };
    const move = (event: { latlng: { lat: number; lng: number } }) => setPointer({ lat: event.latlng.lat, lng: event.latlng.lng });
    const leave = () => setPointer(null);
    map.on('move zoom resize viewreset', redraw);
    map.on('mousemove', move);
    map.on('mouseout', leave);
    return () => { cancelAnimationFrame(frame); map.off('move zoom resize viewreset', redraw); map.off('mousemove', move); map.off('mouseout', leave); };
  }, [map]);
  void overlays;

  const container = map.getContainer();
  const size = map.getSize();
  if (!size.x || !size.y) return null;
  const BAND = bandFor(size.x);
  const bounds = map.getBounds();
  const center = map.getCenter();
  const origin = map.latLngToContainerPoint(center);
  const pxPerMinuteX = Math.abs(map.latLngToContainerPoint([center.lat, center.lng + 1 / 60]).x - origin.x);
  const pxPerMinuteY = Math.abs(map.latLngToContainerPoint([center.lat + 1 / 60, center.lng]).y - origin.y);
  const bandStep = pickStep(Math.min(pxPerMinuteX, pxPerMinuteY), 34);
  const labelStep = pickStep(Math.min(pxPerMinuteX, pxPerMinuteY), 120);

  const lngTicks = ticks(bounds.getWest(), bounds.getEast(), bandStep).map(t => ({ ...t, at: map.latLngToContainerPoint([center.lat, t.value]).x }));
  const latTicks = ticks(bounds.getSouth(), bounds.getNorth(), bandStep).map(t => ({ ...t, at: map.latLngToContainerPoint([t.value, center.lng]).y }));
  const isLabel = (value: number) => Math.abs(Math.round(value * 60) % labelStep) === 0;

  const segments: ReactNode[] = [];
  lngTicks.forEach((tick, i) => {
    const next = lngTicks[i + 1];
    if (!next || tick.index % 2) return;
    const x = Math.max(0, tick.at), w = Math.min(size.x, next.at) - x;
    if (w <= 0) return;
    segments.push(<rect key={`t${tick.index}`} x={x} y={0} width={w} height={BAND} />, <rect key={`b${tick.index}`} x={x} y={size.y - BAND} width={w} height={BAND} />);
  });
  latTicks.forEach((tick, i) => {
    const next = latTicks[i + 1];
    if (!next || tick.index % 2) return;
    const y = Math.max(0, next.at), h = Math.min(size.y, tick.at) - y;
    if (h <= 0) return;
    segments.push(<rect key={`l${tick.index}`} x={0} y={y} width={BAND} height={h} />, <rect key={`r${tick.index}`} x={size.x - BAND} y={y} width={BAND} height={h} />);
  });

  return createPortal(<div ref={frameRef} className="chart-frame" aria-hidden="true">
    <svg width={size.x} height={size.y} className="chart-frame-border">
      <rect x={0} y={0} width={size.x} height={size.y} className="chart-frame-paper" style={{ strokeWidth: BAND * 2 }} />
      <g className="chart-frame-ink">{segments}</g>
      <rect x={0.5} y={0.5} width={size.x - 1} height={size.y - 1} className="chart-frame-neatline" />
      <rect x={BAND + 0.5} y={BAND + 0.5} width={size.x - 2 * BAND - 1} height={size.y - 2 * BAND - 1} className="chart-frame-neatline" />
    </svg>
    {lngTicks.filter(t => isLabel(t.value) && t.at > 60 && t.at < size.x - 60).map(t => <span key={`lx${t.index}`} className="chart-label chart-label--lng" style={{ left: t.at }} aria-label={formatDegrees(t.value, 'lng')}><Degrees text={formatDegrees(t.value, 'lng')} /></span>)}
    {latTicks.filter(t => isLabel(t.value) && t.at > 60 && t.at < size.y - 60).map(t => <span key={`ly${t.index}`} className="chart-label chart-label--lat" style={{ top: t.at }} aria-label={formatDegrees(t.value, 'lat')}><Degrees text={formatDegrees(t.value, 'lat')} /></span>)}
    {pointer && <span className="chart-pointer"><Degrees text={formatDegrees(pointer.lat, 'lat', 2)} />&ensp;<Degrees text={formatDegrees(pointer.lng, 'lng', 2)} /></span>}
  </div>, container);
}
