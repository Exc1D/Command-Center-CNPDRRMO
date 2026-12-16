import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { db, type Hazard } from './db';
import { EvacuationCenterAPI, HazardAPI } from './api';
import { useStore } from './store';

vi.mock('axios', async importActual => {
  const actual = await importActual<typeof import('axios')>();
  return { default: { ...actual.default, get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } };
});

const api = vi.mocked(axios);
const hazard = (id: string, syncStatus?: Hazard['syncStatus']): Hazard => ({
  id,
  type: 'flood',
  severity: 'Moderate',
  notes: '',
  geometry: { type: 'Point', coordinates: [122.98, 14.13] },
  dateAdded: '2026-04-15T08:00:00Z',
  version: 1,
  syncStatus,
});

beforeEach(async () => {
  await Promise.all([db.hazards.clear(), db.evacuationCenters.clear()]);
  vi.clearAllMocks();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  useStore.setState({ syncState: { isSyncing: false, lastSyncError: null } });
});

describe('freshness and ordering', () => {
  it('drops a slow, older poll that answers after a newer one', async () => {
    let answerOld!: (value: unknown) => void;
    api.get.mockImplementationOnce(() => new Promise(resolve => { answerOld = resolve; }));
    api.get.mockResolvedValueOnce({ data: [{ ...hazard('a'), version: 2, notes: 'newer' }] });
    const older = HazardAPI.getAllHazards();
    const newer = await HazardAPI.getAllHazards();
    expect(newer).toMatchObject([{ id: 'a', notes: 'newer' }]);
    answerOld({ data: [{ ...hazard('a'), version: 1, notes: 'older' }, hazard('gone')] });
    expect(await older).toMatchObject([{ id: 'a', notes: 'newer' }]);
    expect(await db.hazards.get('a')).toMatchObject({ notes: 'newer', version: 2 });
    expect(await db.hazards.get('gone')).toBeUndefined();
  });

  it('keeps a record saved at a newer version than the server snapshot', async () => {
    await db.hazards.put({ ...hazard('a', 'synced'), version: 3, notes: 'just edited' });
    api.get.mockResolvedValueOnce({ data: [{ ...hazard('a'), version: 2, notes: 'before the edit' }] });
    expect(await HazardAPI.getAllHazards()).toMatchObject([{ id: 'a', version: 3, notes: 'just edited' }]);
  });

  it('does not let a poll requested before a local save delete or overwrite it', async () => {
    let answer!: (value: unknown) => void;
    api.get.mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
    await db.hazards.put({ ...hazard('edited', 'synced'), notes: 'before' });
    await db.hazards.put(hazard('removed', 'synced'));
    const poll = HazardAPI.getAllHazards();
    // While the poll is in flight: one report is created, one edited and one deleted on this device.
    api.post.mockResolvedValueOnce({ data: { version: 1 } });
    await HazardAPI.addHazard({ ...hazard('created'), notes: 'new' });
    api.put.mockResolvedValueOnce({ data: { version: 1 } });
    await HazardAPI.updateHazard({ ...hazard('edited'), notes: 'after' });
    api.delete.mockResolvedValueOnce({});
    await HazardAPI.deleteHazard('removed');
    // The snapshot predates all three: no "created", old "edited" text, and "removed" still present.
    answer({ data: [{ ...hazard('edited'), notes: 'before' }, hazard('removed')] });
    const shown = await poll;
    expect(shown.map(h => h.id).sort()).toEqual(['created', 'edited']);
    expect(await db.hazards.get('created')).toMatchObject({ notes: 'new', syncStatus: 'synced' });
    expect(await db.hazards.get('edited')).toMatchObject({ notes: 'after' });
    expect(await db.hazards.get('removed')).toBeUndefined();
  });

  it('still removes a record the server deleted once a newer poll is requested', async () => {
    api.post.mockResolvedValueOnce({ data: { version: 1 } });
    await HazardAPI.addHazard(hazard('a'));
    api.get.mockResolvedValueOnce({ data: [] });
    expect(await HazardAPI.getAllHazards()).toEqual([]);
    expect(await db.hazards.get('a')).toBeUndefined();
  });

  it('marks a feed fresh only after its snapshot is saved', async () => {
    useStore.setState({ feedFetchedAt: {}, feedAnswered: {}, lastServerFetchAt: null });
    const put = vi.spyOn(db.hazards, 'bulkPut').mockRejectedValueOnce(new Error('quota exceeded'));
    api.get.mockResolvedValueOnce({ data: [hazard('a')] });
    await HazardAPI.getAllHazards();
    expect(useStore.getState().feedAnswered).toEqual({});
    expect(useStore.getState().lastServerFetchAt).toBeNull();
    put.mockRestore();
  });

  it('counts a feed that has never answered from when it was first asked', () => {
    useStore.setState({ feedFetchedAt: {}, feedAnswered: {}, lastServerFetchAt: null });
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(1_000); useStore.getState().markServerAsk('/api/evacuation-centers');
    now.mockReturnValue(2_000); useStore.getState().markServerAsk('/api/hazards');
    // Nothing has answered yet: still loading, not "fresh" and not "stale".
    expect(useStore.getState().lastServerFetchAt).toBeNull();
    now.mockReturnValue(3_000); useStore.getState().markServerFetch('/api/hazards');
    now.mockReturnValue(9_000); useStore.getState().markServerAsk('/api/evacuation-centers');
    // The silent centers feed holds the picture's age at its first ask.
    expect(useStore.getState().lastServerFetchAt).toBe(1_000);
    now.mockRestore();
  });

  it('reports the oldest feed time, so one fresh feed cannot hide a stale one', () => {
    useStore.setState({ feedFetchedAt: {}, feedAnswered: {}, lastServerFetchAt: null });
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(1_000); useStore.getState().markServerFetch('/api/hazards');
    now.mockReturnValue(2_000); useStore.getState().markServerFetch('/api/evacuation-centers');
    now.mockReturnValue(9_000); useStore.getState().markServerFetch('/api/evacuation-centers');
    expect(useStore.getState().lastServerFetchAt).toBe(1_000);
    now.mockRestore();
  });
});

describe('offline reconciliation', () => {
  it('syncs offline pin symbols and preserves conflicts that differ only by symbol', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false });
    const local = { ...hazard('pin'), symbolKey: 'rescue-boat' };
    await HazardAPI.addHazard(local);
    expect(await db.hazards.get(local.id)).toMatchObject({ symbolKey: 'rescue-boat', syncStatus: 'pending_add' });
    Object.defineProperty(navigator, 'onLine', { value: true });
    api.post.mockResolvedValueOnce({ data: { version: 1 } });
    await HazardAPI.syncPending();
    expect(api.post).toHaveBeenCalledWith('/api/hazards', expect.objectContaining({ symbolKey: 'rescue-boat' }));
    api.put.mockRejectedValueOnce(Object.assign(new Error('Conflict'), { isAxiosError: true, response: { status: 409, data: { current: { ...local, symbolKey: 'ambulance', version: 2 } } } }));
    await HazardAPI.updateHazard(local);
    const saved = await db.hazards.get(local.id);
    expect(saved).toMatchObject({ symbolKey: 'ambulance', syncStatus: 'conflict' });
    expect(JSON.parse(saved!.conflictData!)).toMatchObject({ symbolKey: 'rescue-boat' });
  });

  it('preserves pending work, removes stale cache entries, and hides pending deletes', async () => {
    await db.hazards.bulkPut([
      hazard('pending-update', 'pending_update'),
      hazard('pending-delete', 'pending_delete'),
      hazard('pending-add', 'pending_add'),
      hazard('stale', 'synced'),
    ]);
    api.get.mockResolvedValue({ data: [hazard('pending-update'), hazard('pending-delete'), hazard('server')] });

    const visible = await HazardAPI.getAllHazards();

    expect(visible.map(item => item.id).sort()).toEqual(['pending-add', 'pending-update', 'server']);
    expect((await db.hazards.get('pending-update'))?.syncStatus).toBe('pending_update');
    expect(await db.hazards.get('stale')).toBeUndefined();
  });

  it('does not show records queued for deletion while offline', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false });
    await db.hazards.bulkPut([hazard('visible', 'synced'), hazard('deleted', 'pending_delete')]);
    expect((await HazardAPI.getAllHazards()).map(item => item.id)).toEqual(['visible']);
  });

  it('keeps offline-created records pending for creation after edits', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false });
    await db.hazards.put(hazard('new', 'pending_add'));
    await HazardAPI.updateHazard({ ...hazard('new'), severity: 'Severe' });
    expect((await db.hazards.get('new'))?.syncStatus).toBe('pending_add');
  });

  it('posts an edited queued create instead of issuing a missing-record update', async () => {
    await db.hazards.put(hazard('new-online', 'pending_add'));
    api.post.mockResolvedValue({ data: { version: 1 } });
    await HazardAPI.updateHazard({ ...hazard('new-online'), severity: 'Severe' });
    expect(api.put).not.toHaveBeenCalled();
    expect(api.post).toHaveBeenCalledWith('/api/hazards', expect.objectContaining({ severity: 'Severe' }));
    expect(await db.hazards.get('new-online')).toMatchObject({ severity: 'Severe', syncStatus: 'synced' });
  });

  it('serializes concurrent sync calls through the real mutex', async () => {
    await db.hazards.put(hazard('pending', 'pending_add'));
    api.post.mockImplementation(() => new Promise(resolve => setTimeout(() => resolve({ data: { version: 1 } }), 30)));
    await Promise.all([HazardAPI.syncPending(), HazardAPI.syncPending()]);
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it('does not disguise validation failures as offline work', async () => {
    api.put.mockRejectedValue(Object.assign(new Error('Bad request'), { isAxiosError: true, response: { status: 400 } }));
    await expect(HazardAPI.updateHazard(hazard('invalid'))).rejects.toThrow('Bad request');
    expect(await db.hazards.get('invalid')).toBeUndefined();
  });

  it('does not queue non-network failures', async () => {
    api.post.mockRejectedValue(new Error('storage failed'));
    await expect(HazardAPI.addHazard(hazard('broken'))).rejects.toThrow('storage failed');
    expect(await db.hazards.get('broken')).toBeUndefined();
  });

  it('preserves a visible sync error when an item fails', async () => {
    await db.hazards.put(hazard('pending', 'pending_update'));
    api.put.mockRejectedValue(new Error('server unavailable'));
    await HazardAPI.syncPending();
    await EvacuationCenterAPI.syncPending();
    expect(useStore.getState().syncState.lastSyncError).toContain('1 item');
  });

  it('treats a duplicate queued add as an idempotent success', async () => {
    await db.hazards.put(hazard('duplicate', 'pending_add'));
    api.post.mockRejectedValue(Object.assign(new Error('Conflict'), { isAxiosError: true, response: { status: 409 } }));
    await HazardAPI.syncPending();
    expect((await db.hazards.get('duplicate'))?.syncStatus).toBe('synced');
  });

  it('resolves response-lost updates and preserves genuine conflicts', async () => {
    const replay = hazard('replay', 'pending_update');
    await db.hazards.put(replay);
    api.put.mockRejectedValueOnce(Object.assign(new Error('Conflict'), { isAxiosError: true, response: { status: 409, data: { current: { ...replay, version: 2 } } } }));
    await HazardAPI.syncPending();
    expect((await db.hazards.get('replay'))?.syncStatus).toBe('synced');

    const local = hazard('conflict', 'pending_update');
    await db.hazards.put(local);
    api.put.mockRejectedValueOnce(Object.assign(new Error('Conflict'), { isAxiosError: true, response: { status: 409, data: { current: { ...local, severity: 'Severe', version: 2 } } } }));
    await HazardAPI.syncPending();
    const saved = await db.hazards.get('conflict');
    expect(saved).toMatchObject({ severity: 'Severe', syncStatus: 'conflict' });
    expect(JSON.parse(saved?.conflictData ?? '{}')).toMatchObject({ severity: 'Moderate' });
    api.get.mockResolvedValue({ data: [{ ...local, severity: 'Severe', version: 2 }] });
    expect((await HazardAPI.getAllHazards()).find(item => item.id === 'conflict')).toMatchObject({ severity: 'Severe', syncStatus: 'conflict' });
    await HazardAPI.syncPending();
    expect(api.put).toHaveBeenCalledTimes(2);
    api.put.mockResolvedValueOnce({ data: { version: 3 } });
    await HazardAPI.applyHazardConflict('conflict');
    expect(await db.hazards.get('conflict')).toMatchObject({ severity: 'Moderate', version: 3, syncStatus: 'synced' });
  });

  it('preserves conflicts when only the pin symbol differs', async () => {
    const local={...hazard('symbol-conflict'),symbolKey:'ambulance'};
    api.put.mockRejectedValue(Object.assign(new Error('Conflict'),{isAxiosError:true,response:{status:409,data:{current:{...local,symbolKey:'eoc',version:2}}}}));
    await HazardAPI.updateHazard(local);
    const saved=await db.hazards.get(local.id);
    expect(saved).toMatchObject({symbolKey:'eoc',syncStatus:'conflict'});
    expect(JSON.parse(saved!.conflictData!)).toMatchObject({symbolKey:'ambulance'});
  });

  it('handles a live conflict so callers can immediately refresh the resolution UI', async () => {
    const local = hazard('live-conflict', 'synced');
    await db.hazards.put(local);
    api.put.mockRejectedValue(Object.assign(new Error('Conflict'), { isAxiosError: true, response: { status: 409, data: { current: { ...local, severity: 'Severe', version: 2 } } } }));

    await expect(HazardAPI.updateHazard(local)).resolves.toBeUndefined();
    expect(await db.hazards.get(local.id)).toMatchObject({ severity: 'Severe', syncStatus: 'conflict' });
  });

  it('reconciles evacuation centers with the same pending-work rules', async () => {
    const center = { id: 'center', name: 'School', type: 'school' as const, capacity: 10, municipality: 'Daet', barangay: 'Centro', coordinates: [122.98, 14.13] as [number, number], dateAdded: new Date().toISOString(), syncStatus: 'pending_add' as const };
    await db.evacuationCenters.put(center);
    api.get.mockResolvedValue({ data: [] });
    expect((await EvacuationCenterAPI.getAllCenters()).map(item => item.id)).toEqual(['center']);
  });
});
