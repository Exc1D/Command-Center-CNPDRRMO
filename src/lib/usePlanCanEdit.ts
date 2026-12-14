import { useStore } from './store';
import { usePlanningStore } from './planningStore';
import { useOnlineStatus } from './useOnlineStatus';

/**
 * Whether this screen may change the open plan: editing must be unlocked with the PIN, and online
 * that also takes the plan's edit lock. New unsaved plans need no lock, and offline edits are saved locally.
 */
export function usePlanCanEdit() {
  const authorized = useStore(state => state.isMapAuthorized);
  const temporary = usePlanningStore(state => state.temporary);
  const lockAcquired = usePlanningStore(state => state.lockAcquired);
  const online = useOnlineStatus();
  return authorized && (temporary || lockAcquired || !online);
}
