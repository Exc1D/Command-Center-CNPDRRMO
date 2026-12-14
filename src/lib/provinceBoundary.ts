import { useEffect, useState } from 'react';
import provinceBoundaryUrl from '../../Municipal Boundary.geojson?url';
import type { ProvinceGeoJSON } from './planning';
import { usePlanningStore } from './planningStore';
import { loadJsonOnce } from './utils';

// Planning checks "inside Camarines Norte" against the same file the planning router validates with,
// so the browser and the server agree near the coast and borders. The simplified public/reference/province.geojson
// disagrees for about 1% of inland points, so it is only used for the map's cosmetic mask.
export const loadProvinceBoundary = () => loadJsonOnce<ProvinceGeoJSON>(provinceBoundaryUrl);

/** The province outline for planning checks; null while it loads (about 1.3 MB, fetched once per page). */
export function useProvinceBoundary() {
  const [province, setProvince] = useState<ProvinceGeoJSON | null>(null);
  useEffect(() => {
    let live = true;
    loadProvinceBoundary()
      .then(boundary => {
        if (live) setProvince(boundary);
      })
      .catch(() => {
        if (live) usePlanningStore.getState().setMessage('Province boundary could not be loaded');
      });
    return () => {
      live = false;
    };
  }, []);
  return province;
}
