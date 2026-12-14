import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { MAP_CONFIG } from './constants';
import { format } from 'date-fns';
import type { EvacuationCenter } from './db';
import { pointInsideProvince, type ProvinceGeometry } from './planning';
import { haversineDistance, pointInGeometry } from './geo';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(value: string | undefined, pattern: string, fallback = 'Unknown') {
  const date = new Date(value ?? '');
  return Number.isNaN(date.getTime()) ? fallback : format(date, pattern);
}

export const CENTER_STATUS = {
  standby: { label: 'Standby', color: '#64748b' },
  open: { label: 'Open', color: '#059669' },
  full: { label: 'Full', color: '#dc2626' },
  closed: { label: 'Closed', color: '#9ca3af' },
} as const;

// The declared status wins, except an open center reads as nearly full at 80% of capacity and at capacity from 100%.
export function centerOccupancyTone(center: Pick<EvacuationCenter, 'status' | 'personsNow' | 'capacity'>) {
  const status = center.status ?? 'standby';
  const persons = center.personsNow ?? 0;
  if (status === 'open' && persons >= center.capacity) return { label: 'At capacity', color: '#dc2626' };
  if (status === 'open' && persons >= center.capacity * 0.8) return { label: 'Nearly full', color: '#d97706' };
  return CENTER_STATUS[status] ?? CENTER_STATUS.standby;
}

// Province-wide headline counts for the Monitor view. Only open or full centers count as sheltering people.
export function monitorSummary(hazards: { type: string; severity: string }[], centers: Pick<EvacuationCenter, 'status' | 'personsNow' | 'familiesNow'>[]) {
  const sheltering = centers.filter(center => center.status === 'open' || center.status === 'full');
  return {
    incidents: hazards.filter(hazard => hazard.type !== 'resource' && hazard.type !== 'road').length,
    roadsClosed: hazards.filter(hazard => hazard.type === 'road' && hazard.severity === 'Not passable').length,
    openCenters: sheltering.length,
    totalCenters: centers.length,
    personsNow: sheltering.reduce((sum, center) => sum + (center.personsNow ?? 0), 0),
    familiesNow: sheltering.reduce((sum, center) => sum + (center.familiesNow ?? 0), 0),
  };
}

export interface DetectedLocation {
  municipality: string;
  barangay: string;
  isMultiple: boolean;
}

interface BarangayFeature {
  type: 'Feature';
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
  properties: {
    name: string;
    psgc: string;
    municipality: string;
    municipality_psgc: string;
    province: string;
  };
}

interface BarangayGeoJSON {
  type: 'FeatureCollection';
  features: BarangayFeature[];
}

export function getCentroid(geometry: any): { lat: number; lng: number } | null {
  if (!geometry) return null;
  if (geometry.type === 'Point') {
    if (!Array.isArray(geometry.coordinates) || geometry.coordinates.length < 2 || !geometry.coordinates.every(Number.isFinite)) return null;
    return { lat: geometry.coordinates[1], lng: geometry.coordinates[0] };
  }
  const coords = geometry.type === 'Polygon' ? geometry.coordinates?.[0] : geometry.type === 'LineString' ? geometry.coordinates : null;
  if (!Array.isArray(coords) || coords.length === 0 || !coords.every((c: unknown) => Array.isArray(c) && c.length >= 2 && c.slice(0, 2).every(Number.isFinite))) return null;
  return {
    lat: coords.reduce((sum: number, c: number[]) => sum + c[1], 0) / coords.length,
    lng: coords.reduce((sum: number, c: number[]) => sum + c[0], 0) / coords.length,
  };
}

// ponytail: reference files are static, so each loads once per page; a failed load is retried next time.
const jsonFiles = new Map<string, Promise<unknown>>();
export function loadJsonOnce<T>(url: string): Promise<T> {
  let file = jsonFiles.get(url);
  if (!file) {
    file = fetch(url)
      .then(response => {
        if (!response.ok) throw new Error(`Failed to load ${url}: ${response.status}`);
        return response.json();
      })
      .catch(error => {
        jsonFiles.delete(url);
        throw error;
      });
    jsonFiles.set(url, file);
  }
  return file as Promise<T>;
}

export const loadBarangayGeoJSON = () => loadJsonOnce<BarangayGeoJSON>('/baranggays.geojson');

interface BarangayBoundaries {
  features: Array<{ geometry: { type: string; coordinates: any }; properties: { name: string; municipality: string; psgc?: string } }>;
}
// Barangay outlines (PSA/NAMRIA via OCHA HDX); the map's location picker draws the same file.
export const loadBarangayBoundaries = () => loadJsonOnce<BarangayBoundaries>('/reference/barangay_boundaries.geojson');

// ponytail: municipal polygons are loaded once per page; a failed load is retried next time.
let municipalBoundaries: Promise<{ features: Array<{ geometry: ProvinceGeometry; properties: { ADM3_EN: string } }> }> | null = null;

async function municipalityAt(point: [number, number]): Promise<string | null> {
  municipalBoundaries ??= fetch('/reference/boundaries.geojson')
    .then(response => {
      if (!response.ok) throw new Error(`Failed to load municipal boundaries: ${response.status}`);
      return response.json();
    })
    .catch(error => {
      municipalBoundaries = null;
      throw error;
    });
  const { features } = await municipalBoundaries;
  const match = features.find(feature =>
    ['Polygon', 'MultiPolygon'].includes(feature.geometry?.type) && pointInsideProvince(point, { features: [feature] }));
  // NAMRIA labels the capital "Daet (Capital)"; the barangay list calls it "Daet".
  return match?.properties.ADM3_EN.replace(' (Capital)', '') ?? null;
}

// The barangay outline the pin sits in decides the location. Where no outline covers the spot (an outline file
// that failed to load, or a pin just offshore), the municipality comes from its boundary and the barangay is
// the nearest barangay centre inside it, which can be wrong near borders; the form lets people correct it.
export async function detectLocationFromGeometry(
  geometry: any
): Promise<DetectedLocation | null> {
  const centroid = getCentroid(geometry);
  if (!centroid) return null;

  const outlines = await loadBarangayBoundaries().catch(() => null);
  const outline = outlines?.features.find(feature =>
    feature.properties?.name && feature.properties.municipality && pointInGeometry([centroid.lng, centroid.lat], feature.geometry));
  if (outline) return { municipality: outline.properties.municipality.trim(), barangay: outline.properties.name.trim(), isMultiple: false };

  const [geojson, municipality] = await Promise.all([
    loadBarangayGeoJSON(),
    municipalityAt([centroid.lng, centroid.lat]).catch(() => null),
  ]);

  const candidates = municipality
    ? geojson.features.filter(feature => feature.properties.municipality === municipality)
    : geojson.features;
  // Outside every boundary (for example just offshore) only a barangay center within the threshold counts.
  const maxKm = municipality && candidates.length > 0 ? Infinity : MAP_CONFIG.DETECTION_THRESHOLD_KM;

  const detectedBarangays = (candidates.length > 0 ? candidates : geojson.features)
    .map(feature => ({
      name: feature.properties.name,
      municipality: feature.properties.municipality,
      distance: haversineDistance(centroid.lat, centroid.lng, feature.geometry.coordinates[1], feature.geometry.coordinates[0]),
    }))
    .filter(barangay => barangay.distance < maxKm)
    .sort((a, b) => a.distance - b.distance);

  if (detectedBarangays.length === 0) return null;

  return {
    municipality: detectedBarangays[0].municipality,
    barangay: detectedBarangays[0].name,
    isMultiple: detectedBarangays.length > 1,
  };
}
