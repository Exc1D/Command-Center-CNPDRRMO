import { useEffect } from 'react';
import { useStore } from '../lib/store';
import { distanceText, nearestCenters } from '../lib/nearby';
import { showCenter } from '../lib/mapActions';

// The next question after "where is it?" is "where can they go?": the closest shelters that still have room.
export function NearestCenters({ from }: { from: { lat: number; lng: number } }) {
  const centers = useStore(state => state.evacuationCenters);
  const nearest = nearestCenters(from, centers);
  const setLink = useStore(state => state.setMapLink);
  useEffect(() => () => setLink(null), [setLink]);
  return (
    <section aria-label="Nearest centers with space">
      <p className="text-xs font-semibold text-on-surface/70 mb-1">Nearest centers with space <span className="font-normal">· straight-line distance</span></p>
      {nearest.length ? <ul className="nearest-list">
        {nearest.map(({ center, km, spaces, open }) => (
          <li key={center.id}><button type="button" onClick={() => { setLink(null); showCenter(center); }}
            onMouseEnter={() => setLink({ from, to: { lat: center.coordinates[1], lng: center.coordinates[0] }, centerId: center.id, km })} onMouseLeave={() => setLink(null)}
            onFocus={() => setLink({ from, to: { lat: center.coordinates[1], lng: center.coordinates[0] }, centerId: center.id, km })} onBlur={() => setLink(null)}>
            <span className="min-w-0"><strong>{center.name}</strong><small>{open ? 'Open' : 'Standby, not open yet'} · {spaces.toLocaleString()} {spaces === 1 ? 'space' : 'spaces'}</small></span>
            <span className="nearest-distance">{distanceText(km)}</span>
          </button></li>
        ))}
      </ul> : <p className="text-sm">No recorded center has space left.</p>}
    </section>
  );
}
