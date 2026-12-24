import type { EvacuationCenter, Hazard } from './db';
import profiles from './barangayProfiles.json';
import { getCentroid, haversineDistance } from './utils';

type Point = { lat: number; lng: number };

export const distanceText = (km: number) => km < 1 ? `${Math.max(10, Math.round(km * 100) * 10)} m` : `${km.toFixed(1)} km`;

/** Centers that can still take people, closest first. Distances are straight lines, not travel distances. */
export function nearestCenters(from: Point, centers: EvacuationCenter[], limit = 3) {
  return centers
    .filter(center => center.syncStatus !== 'pending_delete' && !['full', 'closed'].includes(center.status ?? 'standby') && Array.isArray(center.coordinates) && center.coordinates.every(Number.isFinite))
    .map(center => ({
      center,
      km: haversineDistance(from.lat, from.lng, center.coordinates[1], center.coordinates[0]),
      spaces: center.capacity - (center.personsNow ?? 0),
      open: center.status === 'open',
    }))
    .filter(entry => entry.spaces > 0)
    .sort((a, b) => a.km - b.km)
    .slice(0, limit);
}

const DUPLICATE_KM = 0.5;
const DUPLICATE_MS = 24 * 60 * 60_000;
/** An active report of the same kind close by in the last day: probably the same event phoned in twice. */
export function likelyDuplicate(geometry: unknown, type: string, hazards: Hazard[], now = Date.now()) {
  const from = getCentroid(geometry);
  if (!from) return null;
  return hazards
    .filter(hazard => hazard.type === type && !hazard.resolvedAt && hazard.syncStatus !== 'pending_delete' && Math.abs(now - new Date(hazard.dateAdded).getTime()) < DUPLICATE_MS)
    .map(hazard => { const at = getCentroid(hazard.geometry); return { hazard, km: at ? haversineDistance(from.lat, from.lng, at.lat, at.lng) : Infinity }; })
    .filter(entry => entry.km <= DUPLICATE_KM)
    .sort((a, b) => a.km - b.km)[0] ?? null;
}

const key = (municipality = '', barangay = '') => `${municipality.trim().toLowerCase()}|${barangay.trim().toLowerCase()}`;
const contacts = new Map(profiles.map(profile => [key(profile.municipality, profile.barangay), { captain: profile.captain, contact: profile.contact }]));
/** The barangay captain on file, so whoever reads a report can call the place it happened. */
export const barangayContact = (municipality?: string, barangay?: string) => contacts.get(key(municipality, barangay)) ?? null;
export const phoneNumbers = (contact: string) => contact.split('/').map(number => number.trim()).filter(Boolean);
export const telHref = (contact: string) => `tel:${contact.replace(/[^\d+]/g, '')}`;
