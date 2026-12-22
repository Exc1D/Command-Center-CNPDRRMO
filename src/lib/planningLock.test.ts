import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPlanningScenario } from './planning';
import { PlanningAPI } from './planningApi';
import { canEditPlan, claimPlanLock } from './planningLock';
import { usePlanningStore } from './planningStore';

vi.mock('./planningApi', () => ({ PlanningAPI: { acquireLock: vi.fn(), releaseLock: vi.fn() } }));
const acquire = vi.mocked(PlanningAPI.acquireLock);
const release = vi.mocked(PlanningAPI.releaseLock);
const conflict = { response: { status: 409 } };
const granted = { sessionId: 's', expiresAt: 0 };

describe('plan edit lock', () => {
  beforeEach(() => {
    acquire.mockReset().mockResolvedValue(granted);
    release.mockReset().mockResolvedValue(undefined);
    usePlanningStore.setState(usePlanningStore.getInitialState());
    usePlanningStore.getState().load(createPlanningScenario('Typhoon Ada'));
    vi.stubGlobal('confirm', vi.fn().mockReturnValue(false));
  });

  it('needs both the PIN and the lock for a saved plan', () => {
    expect(canEditPlan(true, { temporary: false, lockAcquired: false }, true)).toBe(false);
    expect(canEditPlan(true, { temporary: false, lockAcquired: true }, true)).toBe(true);
    expect(canEditPlan(true, { temporary: true, lockAcquired: false }, true)).toBe(true);
    expect(canEditPlan(true, { temporary: false, lockAcquired: false }, false)).toBe(true);
    expect(canEditPlan(false, { temporary: true, lockAcquired: true }, true)).toBe(false);
  });

  it('stays read-only when another planner holds the lock and the takeover is declined', async () => {
    acquire.mockRejectedValue(conflict);
    await claimPlanLock();
    expect(acquire).toHaveBeenCalledTimes(1);
    expect(usePlanningStore.getState().lockAcquired).toBe(false);
  });

  it('takes the lock over only after confirmation', async () => {
    vi.mocked(confirm).mockReturnValue(true);
    acquire.mockRejectedValueOnce(conflict);
    await claimPlanLock();
    expect(acquire).toHaveBeenLastCalledWith(expect.any(String), expect.any(String), true);
    expect(usePlanningStore.getState().lockAcquired).toBe(true);
  });

  it('does not give a late lock to a different plan', async () => {
    let grant!: (value: typeof granted) => void;
    acquire.mockReturnValue(new Promise(resolve => { grant = resolve; }));
    const first = usePlanningStore.getState().history!.present.id;
    const pending = claimPlanLock();
    usePlanningStore.getState().load(createPlanningScenario('Another plan'));
    grant(granted);
    await pending;
    expect(usePlanningStore.getState().lockAcquired).toBe(false);
    expect(release).toHaveBeenCalledWith(first, expect.any(String));
  });
});
