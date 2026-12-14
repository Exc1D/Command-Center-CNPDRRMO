import { Cloud, CloudOff, RefreshCw, TriangleAlert } from 'lucide-react';
import { useStore } from '../lib/store';
import { useOnlineStatus } from '../lib/useOnlineStatus';

const unsynced = (records: { syncStatus?: string }[]) =>
  records.filter(record => record.syncStatus && record.syncStatus !== 'synced').length;

/** Header pill for the connection and the offline queue; the icon and wording carry the state, not only the colour. */
export function ConnectionStatus() {
  const online = useOnlineStatus();
  const isSyncing = useStore(state => state.syncState.isSyncing);
  const queued = useStore(state => unsynced(state.hazards) + unsynced(state.evacuationCenters));
  const [Icon, text, tone] = !online
    ? [CloudOff, `Offline · ${queued} queued`, 'text-primary']
    : isSyncing
      ? [RefreshCw, 'Syncing…', 'text-tertiary']
      : queued
        ? [TriangleAlert, `Online · ${queued} not synced`, 'text-primary']
        : [Cloud, 'Online · Synced', 'text-on-surface/65'];
  return (
    <p
      role="status"
      aria-live="polite"
      title={text}
      className={`connection-status inline-flex items-center gap-1.5 min-h-9 px-3 rounded-full bg-surface-container text-xs font-semibold whitespace-nowrap ${tone}`}
    >
      <Icon size={15} aria-hidden="true" className={isSyncing && online ? 'animate-spin' : undefined} />
      <span className="max-sm:sr-only">{text}</span>
    </p>
  );
}
