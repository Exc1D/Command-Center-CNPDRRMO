import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { MAP_CONFIG } from './constants';
import { format } from 'date-fns';
import type { EvacuationCenter } from './db';
import { pointInsideProvince, type ProvinceGeometry } from './planning';
import { CSS_INK } from './palette';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(value: string | undefined, pattern: string, fallback = 'Unknown') {
  const date = new Date(value ?? '');
  return Number.isNaN(date.getTime()) ? fallback : format(date, pattern);
}

export const CENTER_STATUS = {
  // Full is orange, not red: red is kept for danger to life, and a full centre sits next to critical rings (C2).
  standby: { label: 'Standby', color: CSS_INK.minor },
  open: { label: 'Open', color: CSS_INK.ok },
  full: { label: 'Full', color: CSS_INK.warn },
  closed: { label: 'Closed', color: CSS_INK.muted },
} as const;

// The declared status wins, except an open center reads as nearly full at 80% of capacity and at capacity from 100%.
export function centerOccupancyTone(center: Pick<EvacuationCenter, 'status' | 'personsNow' | 'capacity'>) {
  const status = center.status ?? 'standby';
  const persons = center.personsNow ?? 0;
  if (status === 'open' && persons >= center.capacity) return { label: 'At capacity', color: CSS_INK.warn };
  if (status === 'open' && persons >= center.capacity * 0.8) return { label: 'Nearly full', color: CSS_INK.caution };
  return CENTER_STATUS[status] ?? CENTER_STATUS.standby;
}

// Province-wide headline counts for the Monitor view. Only open or full centers count as sheltering people.
export function monitorSummary(hazards: { type: string; severity: string; resolvedAt?: string | null }[], centers: (Pick<EvacuationCenter, 'status' | 'personsNow' | 'familiesNow'> & { capacity?: number })[]) {
  const sheltering = centers.filter(center => center.status === 'open' || center.status === 'full');
  const incidents = hazards.filter(hazard => hazard.type !== 'resource' && hazard.type !== 'road' && !hazard.resolvedAt);
  return {
    incidents: incidents.length,
    critical: incidents.filter(hazard => hazard.severity === 'Critical').length,
    severe: incidents.filter(hazard => hazard.severity === 'Severe').length,
    roadsClosed: hazards.filter(hazard => hazard.type === 'road' && hazard.severity === 'Not passable').length,
    roadsLimited: hazards.filter(hazard => hazard.type === 'road' && hazard.severity === 'Limited access').length,
    fullCenters: sheltering.filter(center => center.status === 'full' || (center.capacity != null && (center.personsNow ?? 0) >= center.capacity)).length,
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

// ponytail: the barangay file is static, so load it once per page; a failed load is retried next time.
let barangays: Promise<BarangayGeoJSON> | null = null;

export function haversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) *
      Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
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

export function loadBarangayGeoJSON(): Promise<BarangayGeoJSON> {
  return barangays ??= fetch('/baranggays.geojson')
    .then(response => {
      if (!response.ok) throw new Error(`Failed to load barangay data: ${response.status}`);
      return response.json();
    })
    .catch(error => {
      barangays = null;
      throw error;
    });
}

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

export interface BarangayOutline { name: string; municipality: string; geometry: ProvinceGeometry }
let barangayOutlines: Promise<BarangayOutline[]> | null = null;

// Barangay outlines (PSA/NAMRIA). 25 of the source names end in a space ("Barangay I "), which stopped them
// matching the barangay list, so names are trimmed once here for everyone.
export function loadBarangayOutlines(): Promise<BarangayOutline[]> {
  return barangayOutlines ??= fetch('/reference/barangay_boundaries.geojson')
    .then(response => {
      if (!response.ok) throw new Error(`Failed to load barangay outlines: ${response.status}`);
      return response.json();
    })
    .then(data => (data.features as { geometry: ProvinceGeometry; properties: { name?: string; municipality?: string } }[])
      .filter(({ geometry, properties }) => properties?.name && properties.municipality && ['Polygon', 'MultiPolygon'].includes(geometry?.type))
      .map(({ geometry, properties }) => ({ name: properties.name!.trim(), municipality: properties.municipality!, geometry })))
    .catch(error => {
      barangayOutlines = null;
      throw error;
    });
}

// The barangay is the outline the pin sits in. Guessing by the nearest barangay center was wrong for
// about 29% of points on land, so that is only the fallback: offshore, or while the outlines cannot be loaded.
// The form still lets people correct it.
export async function detectLocationFromGeometry(
  geometry: any
): Promise<DetectedLocation | null> {
  const centroid = getCentroid(geometry);
  if (!centroid) return null;

  const inside = (await loadBarangayOutlines().catch(() => [] as BarangayOutline[]))
    .find(outline => pointInsideProvince([centroid.lng, centroid.lat], { features: [outline] }));
  if (inside) return { municipality: inside.municipality, barangay: inside.name, isMultiple: false };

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
