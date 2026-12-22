import { PlanningAPI } from './planningApi';
import { usePlanningStore } from './planningStore';

/** A saved plan can be edited only while this screen holds its edit lock; the PIN alone is not enough. */
export function canEditPlan(authorized: boolean, plan: { temporary: boolean; lockAcquired: boolean }, online = navigator.onLine) {
  return authorized && (plan.temporary || plan.lockAcquired || !online);
}

/** Takes the edit lock for the open plan, asking before it is taken from another planner. */
export async function claimPlanLock() {
  const { history, temporary, sessionId } = usePlanningStore.getState();
  const id = history?.present.id;
  if (!id || temporary || !navigator.onLine) return;
  const claim = async (force = false) => {
    await PlanningAPI.acquireLock(id, sessionId, force);
    // The planner may have opened another plan while this was in flight: that plan must not inherit this lock.
    if (usePlanningStore.getState().history?.present.id === id) usePlanningStore.getState().setLockAcquired(true);
    else PlanningAPI.releaseLock(id, sessionId).catch(() => {});
  };
  const say = (message: string) => usePlanningStore.getState().setMessage(message);
  try {
    await claim();
  } catch (error) {
    if ((error as { response?: { status?: number } }).response?.status !== 409) return say('Could not get the edit lock, so this plan is read-only');
    if (!confirm('Another planner is editing this plan. Take over editing?')) return say('Opened read-only with the live preview');
    try { await claim(true); } catch { say('Could not take over the edit lock'); }
  }
}
