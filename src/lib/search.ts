import type { EvacuationCenter, Hazard } from './db';
import { barangaysFor, hazardDefinition, isIncident, municipalities, REFERENCE_LAYERS, SEVERITY_STYLE } from './reference';
import { centerOccupancyTone } from './utils';

export type SearchKind = 'report' | 'center' | 'place' | 'layer' | 'facility';
export type SearchItem = {
  key: string;
  kind: SearchKind;
  title: string;
  detail: string;
  /** Extra words that should find the item without being shown. */
  words?: string;
  hazard?: Hazard;
  center?: EvacuationCenter;
  place?: { municipality: string; barangay: string };
  layerId?: string;
  point?: { lat: number; lng: number };
};

const SHORT_FORMS: Record<string, string> = { sto: 'santo', sta: 'santa', brgy: 'barangay', bgy: 'barangay', mun: 'municipality', ec: 'evacuation center', hs: 'high school', es: 'elementary school' };
// "Sto. Niño", "santo nino" and "STO NIÑO" are the same place to someone typing in a hurry.
export const normalizeText = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map(word => SHORT_FORMS[word] ?? word).join(' ');

function score(item: { title: string; all: string }, query: string, tokens: string[]) {
  const { title, all } = item;
  if (title === query) return 100;
  if (title.startsWith(query)) return 80;
  if (` ${title}`.includes(` ${query}`)) return 60;
  if (title.includes(query)) return 40;
  // Every word must start some word of the item, so "san roque mercedes" finds the one in Mercedes.
  return tokens.every(token => ` ${all}`.includes(` ${token}`)) ? 30 : 0;
}

const indexed = new WeakMap<SearchItem, { title: string; all: string }>();
const indexOf = (item: SearchItem) => {
  let entry = indexed.get(item);
  if (!entry) indexed.set(item, entry = { title: normalizeText(item.title), all: normalizeText(`${item.title} ${item.detail} ${item.words ?? ''}`) });
  return entry;
};

// Best matches first within each kind; each kind is capped so one long list cannot bury the others.
export function searchItems(items: SearchItem[], text: string, perKind = 6) {
  const query = normalizeText(text);
  if (!query) return [];
  const tokens = query.split(' ');
  const taken: Partial<Record<SearchKind, number>> = {};
  return items.map(item => ({ item, score: score(indexOf(item), query, tokens) }))
    .filter(entry => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.item.title.length - b.item.title.length || a.item.title.localeCompare(b.item.title))
    .filter(({ item }) => (taken[item.kind] = (taken[item.kind] ?? 0) + 1) <= perKind)
    .map(({ item }) => item);
}

function editDistance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
// Names come in by radio and get misspelled: offer the closest places when nothing matches.
export function closestPlaces(items: SearchItem[], text: string, limit = 3) {
  const query = normalizeText(text);
  if (query.length < 4) return [];
  const allowed = query.length > 7 ? 3 : 2;
  return items.filter(item => item.kind === 'place').map(item => ({ item, distance: editDistance(query, indexOf(item).title) }))
    .filter(entry => entry.distance <= allowed).sort((a, b) => a.distance - b.distance).slice(0, limit).map(entry => entry.item);
}

export const placeItems: SearchItem[] = municipalities.flatMap(municipality => [
  { key: `m:${municipality}`, kind: 'place' as const, title: municipality, detail: 'Municipality', place: { municipality, barangay: '' } },
  ...barangaysFor(municipality).map(barangay => ({ key: `b:${municipality}:${barangay.name}`, kind: 'place' as const, title: barangay.name, detail: `Barangay · ${municipality}`, place: { municipality, barangay: barangay.name }, point: { lat: barangay.lat, lng: barangay.lng } })),
]);
export const layerItems: SearchItem[] = REFERENCE_LAYERS.map(layer => ({ key: `l:${layer.id}`, kind: 'layer', title: layer.label, detail: 'Hazard zones on the map', words: 'layer show', layerId: layer.id }));

export const reportItem = (hazard: Hazard): SearchItem => ({
  key: `r:${hazard.id}`, kind: 'report', hazard,
  title: hazard.title || hazardDefinition(hazard.type)?.label || (hazard.type === 'resource' ? 'Resource pin' : 'Report'),
  detail: [hazard.resolvedAt ? 'Resolved' : hazard.type === 'resource' ? 'Resource' : hazard.severity, hazard.barangay, hazard.municipality].filter(Boolean).join(' · '),
  words: `${hazardDefinition(hazard.type)?.label ?? ''} ${hazard.notes ?? ''}`,
});
export const centerItem = (center: EvacuationCenter): SearchItem => ({
  key: `c:${center.id}`, kind: 'center', center, title: center.name || 'Unnamed center',
  detail: [centerOccupancyTone(center).label, center.barangay, center.municipality].filter(Boolean).join(' · '), words: 'evacuation center shelter',
});

const urgency = (hazard: Hazard) => hazard.resolvedAt ? 0 : isIncident(hazard) ? Math.max(0, (SEVERITY_STYLE[hazard.severity]?.rank ?? 0) - 2) * 2 : hazard.type === 'road' && hazard.severity === 'Not passable' ? 3 : 0;
/** What an operator most likely came to find: critical first, then closed roads, then severe; newest first. */
export const needsAttention = (hazards: Hazard[], limit = 6) => hazards.filter(hazard => urgency(hazard) > 0)
  .sort((a, b) => urgency(b) - urgency(a) || b.dateAdded.localeCompare(a.dateAdded)).slice(0, limit);

/** Reads "14.135, 122.985", "14°08.10'N 122°59.10'E", "14 08.10 122 59.10" and degrees-minutes-seconds. */
export function parseCoordinates(text: string): { lat: number; lng: number } | null {
  if (!/^[\d\s.,;:°º'’′"”″NSEWnsew+-]+$/.test(text)) return null;
  const numbers = text.match(/[+-]?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  const letters = text.toUpperCase().match(/[NSEW]/g) ?? [];
  if (![2, 4, 6].includes(numbers.length) || ![0, 2].includes(letters.length)) return null;
  if (numbers.length === 2 && !letters.length && !numbers.every(value => !Number.isInteger(value))) return null; // "12 5" is not a position
  const size = numbers.length / 2;
  const angle = (parts: number[]) => parts.slice(1).some(part => part < 0 || part >= 60) ? NaN
    : (parts[0] < 0 || Object.is(parts[0], -0) ? -1 : 1) * parts.reduce((sum, part, i) => sum + Math.abs(part) / 60 ** i, 0);
  let [first, second] = [angle(numbers.slice(0, size)), angle(numbers.slice(size))];
  if (letters.length) {
    if (/[SW]/.test(letters[0])) first = -Math.abs(first);
    if (/[SW]/.test(letters[1])) second = -Math.abs(second);
    if (/[NS]/.test(letters[0]) === /[NS]/.test(letters[1])) return null;
  }
  // Longitude first (as GeoJSON and some GPS units give it) is unambiguous here: 122 cannot be a latitude.
  const swapped = letters.length ? /[EW]/.test(letters[0]) : Math.abs(first) > 90;
  const [lat, lng] = swapped ? [second, first] : [first, second];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
