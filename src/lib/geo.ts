// Shared geometry helpers for the browser and the server (server.ts and src/server import from src/lib).
// GeoJSON order throughout: a position is [lng, lat]. Only the haversine helper takes lat/lng arguments.

export type LngLat = [number, number];

const EARTH_RADIUS_KM = 6371;

/** Great-circle distance in kilometres between two lat/lng pairs. */
export function haversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Great-circle distance in metres between two GeoJSON [lng, lat] positions. */
export function distanceMeters(a: LngLat, b: LngLat) {
  return haversineDistance(a[1], a[0], b[1], b[0]) * 1000;
}

/** Ray casting over one ring of [lng, lat] positions. */
export function pointInRing(point: LngLat, ring: LngLat[]) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const [x, y] = ring[index];
    const [previousX, previousY] = ring[previous];
    if (y > point[1] !== previousY > point[1] && point[0] < ((previousX - x) * (point[1] - y)) / (previousY - y) + x) {
      inside = !inside;
    }
  }
  return inside;
}

/** Inside the outer ring and outside every hole. */
export function pointInPolygon(point: LngLat, rings: LngLat[][]) {
  return pointInRing(point, rings[0]) && !rings.slice(1).some(ring => pointInRing(point, ring));
}

/** Point in a GeoJSON Polygon or MultiPolygon geometry; a point inside a hole is outside the shape. */
export function pointInGeometry(point: LngLat, geometry: { type: string; coordinates: any }) {
  if (geometry.type === 'Polygon') return pointInPolygon(point, geometry.coordinates);
  if (geometry.type === 'MultiPolygon')
    return (geometry.coordinates as LngLat[][][]).some(polygon => pointInPolygon(point, polygon));
  return false;
}
