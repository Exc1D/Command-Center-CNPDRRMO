import axios from 'axios';
import type { Table } from 'dexie';
import { db, type DisplacedCount, type EvacuationCenter, type Hazard, type SyncStatus } from './db';
import { useStore } from './store';

const OFFLINE_WARNING = 'Operating offline — changes are safely queued';
type SyncRecord = { id: string; version?: number; conflictData?: string; syncStatus?: SyncStatus; editedBy?: string; editedAt?: string; changeNote?: string };

const statusOf = (error: unknown) => axios.isAxiosError(error) ? error.response?.status : undefined;

export function retryable(error: unknown) {
  return axios.isAxiosError(error) && (!error.response || error.response.status === 429 || error.response.status >= 500);
}

function reportQueued(error: unknown) {
  if (!retryable(error)) {
    const message = axios.isAxiosError(error) && typeof error.response?.data?.error === 'string' ? error.response.data.error : 'The server rejected this change';
    useStore.getState().setSyncError(message);
    if (statusOf(error) === 401) useStore.getState().setMapAuthorized(false);
    throw error;
  }
  useStore.getState().setSyncError(OFFLINE_WARNING);
}

// Merges a server snapshot into the local table. `changedSince(id)` is true for a record written on this
// device after the snapshot was requested: the snapshot cannot know about that write, so it must neither
// overwrite the record nor delete it as missing. Runs in one transaction so no write can land mid-merge.
async function reconcile<T extends SyncRecord>(table: Table<T, string>, server: T[], changedSince: (id: string) => boolean = () => false) {
  return table.db.transaction('rw', table, () => merge(table, server, changedSince));
}

async function merge<T extends SyncRecord>(table: Table<T, string>, server: T[], changedSince: (id: string) => boolean) {
  const local = await table.toArray();
  const pending = local.filter(item => item.syncStatus?.startsWith('pending_'));
  const conflicts = new Map(local.filter(item => item.syncStatus === 'conflict').map(item => [item.id, item]));
  const pendingIds = new Set(pending.map(item => item.id));
  const serverIds = new Set(server.map(item => item.id));
  const stale = local.filter(item => !item.syncStatus?.startsWith('pending_') && item.syncStatus !== 'conflict' && !serverIds.has(item.id) && !changedSince(item.id)).map(item => item.id);
  const localById = new Map(local.map(item => [item.id, item]));
  // A record deleted here after the poll began is still in the snapshot; it must not come back.
  const merged = server.filter(item => !pendingIds.has(item.id) && (localById.has(item.id) || !changedSince(item.id))).map(item => {
    // A record saved here after the poll began, or already at a newer version, is kept rather than rolled
    // back to the older server snapshot.
    const known = localById.get(item.id);
    if (known && (changedSince(item.id) || (known.version ?? 0) > (item.version ?? 0))) return known;
    const conflict = conflicts.get(item.id);
    return conflict ? { ...item, conflictData: conflict.conflictData, syncStatus: 'conflict' } as T : item;
  });
  if (stale.length) await table.bulkDelete(stale);
  await table.bulkPut(merged);
  const staleIds = new Set(stale);
  const kept = local.filter(item => !serverIds.has(item.id) && !pendingIds.has(item.id) && !conflicts.has(item.id) && !staleIds.has(item.id));
  return [...merged, ...kept, ...pending.filter(item => item.syncStatus !== 'pending_delete'), ...[...conflicts.values()].filter(item => !serverIds.has(item.id))];
}

// Every local write carries its author and time, so a change queued offline is credited correctly.
function stamp<T extends object>(record: T): T {
  const operator = useStore.getState().operator?.name;
  return { ...record, editedBy: operator ?? (record as { editedBy?: string }).editedBy, editedAt: new Date().toISOString() };
}
const authorship = (record?: { editedBy?: string; editedAt?: string; changeNote?: string }) =>
  record ? { editedBy: record.editedBy, editedAt: record.editedAt, changeNote: record.changeNote } : {};

const comparable = (record: object, field: string) =>
  JSON.stringify((record as Record<string, unknown>)[field] ?? (field === 'affectedPopulationBasis' ? 'reported' : null));

// One offline-first client per table: write through when online, queue in IndexedDB otherwise.
function syncedTable<T extends SyncRecord>({ table, endpoint, fields, fromServer, label, resetsError }: {
  table: Table<T, string>;
  endpoint: string;
  fields: string[];
  fromServer: (row: T) => T;
  label: string;
  // The first sync of a refresh clears the old error; later ones keep it so they don't hide it.
  resetsError: boolean;
}) {
  type Draft = Omit<T, 'syncStatus'>;
  let running: Promise<void> | null = null;
  // Polls can overlap on a slow link. Each fetch takes a ticket; a response older than one already
  // applied is dropped, so a slow earlier poll can never restore older reports over newer ones.
  let issued = 0, applied = 0;
  // The poll count at each record's last local write. A poll whose ticket is not newer than that write
  // was requested before it, so its snapshot may predate the record.
  const touched = new Map<string, number>();
  const touch = (id: string) => touched.set(id, issued);
  // A change note belongs to one change: once it reaches the server it is not sent again.
  const save = (record: Draft, syncStatus: SyncStatus, version = record.version) => { touch(record.id); return table.put({ ...record, version, syncStatus, changeNote: syncStatus === 'synced' ? undefined : (record as SyncRecord).changeNote } as T); };
  const markSynced = (id: string, version: number | undefined) => { touch(id); return table.update(id, record => {
    record.version = version;
    record.syncStatus = 'synced';
    delete record.changeNote;
  }); };

  async function resolveConflict(error: unknown, local: Draft) {
    if (!axios.isAxiosError(error) || error.response?.status !== 409 || !error.response.data?.current) return 'unhandled' as const;
    const current = fromServer(error.response.data.current);
    if (fields.every(field => comparable(current, field) === comparable(local, field))) {
      touch(current.id);
      await table.put(current);
      return 'idempotent' as const;
    }
    touch(current.id);
    await table.put({ ...current, conflictData: JSON.stringify(local), syncStatus: 'conflict' });
    return 'conflict' as const;
  }

  const api = {
    async getAll(): Promise<T[]> {
      try {
        if (navigator.onLine) {
          const ticket = ++issued;
          useStore.getState().markServerAsk?.(endpoint);
          const response = await axios.get(endpoint);
          if (ticket > applied) {
            applied = ticket;
            const records = await reconcile(table, (response.data as T[]).map(fromServer), id => (touched.get(id) ?? -1) >= ticket);
            // Fresh only once the snapshot is actually on screen and in the cache.
            useStore.getState().markServerFetch?.(endpoint);
            return records;
          }
        }
      } catch (error) {
        console.warn(`Failed to fetch ${label.toLowerCase()}s; using the local cache.`, error);
        useStore.getState().setSyncError(OFFLINE_WARNING);
      }
      return (await table.toArray()).filter(record => record.syncStatus !== 'pending_delete');
    },

    async add(input: Draft) {
      const record = stamp(input);
      try {
        if (navigator.onLine) {
          const response = await axios.post(endpoint, record);
          await save(record, 'synced', response.data.version);
          return;
        }
      } catch (error) {
        // Already on the server (an earlier attempt landed), so there is nothing to queue.
        if (statusOf(error) === 409) {
          await save(record, 'synced', record.version ?? 1);
          return;
        }
        reportQueued(error);
      }
      await save(record, 'pending_add');
    },

    async update(input: Draft) {
      const record = stamp(input);
      if ((await table.get(record.id))?.syncStatus === 'pending_add') {
        await save(record, 'pending_add');
        if (navigator.onLine) await api.syncPending();
        return;
      }
      try {
        if (navigator.onLine) {
          const response = await axios.put(`${endpoint}/${record.id}`, record);
          await save(record, 'synced', response.data.version);
          return;
        }
      } catch (error) {
        if (await resolveConflict(error, record) !== 'unhandled') return;
        reportQueued(error);
      }
      await save(record, 'pending_update');
    },

    async remove(id: string) {
      const author = stamp({});
      try {
        if (navigator.onLine) {
          await axios.delete(`${endpoint}/${id}`, { data: author });
          touch(id);
          await table.delete(id);
          return;
        }
      } catch (error) {
        if (statusOf(error) === 404) {
          touch(id);
          await table.delete(id);
          return;
        }
        reportQueued(error);
      }
      const existing = await table.get(id);
      if (existing) await save({ ...existing, ...author }, 'pending_delete');
    },

    async acceptConflict(id: string) {
      const existing = await table.get(id);
      if (existing?.syncStatus !== 'conflict') return;
      delete existing.conflictData;
      await save(existing, 'synced');
    },

    async applyConflict(id: string) {
      const existing = await table.get(id);
      if (!existing?.conflictData) return;
      await api.update({ ...JSON.parse(existing.conflictData), version: existing.version });
    },

    syncPending() {
      if (!navigator.onLine) return Promise.resolve();
      if (running) return running;
      running = (async () => {
        const priorError = resetsError ? null : useStore.getState().syncState.lastSyncError;
        useStore.getState().setSyncState({ isSyncing: true, lastSyncError: priorError });
        const failures: string[] = [];
        const process = async (status: SyncStatus, action: (record: T) => Promise<unknown>) => {
          for (const record of await table.where('syncStatus').equals(status).toArray()) {
            try { await action(record); } catch (error) { failures.push(`${record.id}: ${(error as Error).message}`); }
          }
        };
        try {
          await process('pending_add', async record => {
            try {
              const response = await axios.post(endpoint, record);
              await markSynced(record.id, response.data.version);
            } catch (error) {
              if (statusOf(error) !== 409) throw error;
              await markSynced(record.id, record.version ?? 1);
            }
          });
          await process('pending_update', async record => {
            try {
              const response = await axios.put(`${endpoint}/${record.id}`, record);
              await markSynced(record.id, response.data.version);
            } catch (error) {
              if (await resolveConflict(error, record) !== 'idempotent') throw error;
            }
          });
          await process('pending_delete', async record => {
            try { await axios.delete(`${endpoint}/${record.id}`, { data: authorship(record) }); }
            catch (error) { if (statusOf(error) !== 404) throw error; }
            touch(record.id);
            await table.delete(record.id);
          });
        } finally {
          useStore.getState().setSyncState({ isSyncing: false, lastSyncError: failures.length ? `${label} sync failed for ${failures.length} item(s)` : priorError });
        }
      })().finally(() => { running = null; });
      return running;
    },
  };
  return api;
}

const parsed = <V>(value: V | string): V => typeof value === 'string' ? JSON.parse(value) : value;

const hazards = syncedTable<Hazard>({
  table: db.hazards,
  endpoint: '/api/hazards',
  fields: ['type', 'symbolKey', 'severity', 'status', 'title', 'municipality', 'barangay', 'notes', 'geometry', 'dateAdded', 'affectedPopulation', 'affectedPopulationBasis'],
  fromServer: hazard => ({ ...hazard, geometry: parsed(hazard.geometry), syncStatus: 'synced' }),
  label: 'Hazard',
  resetsError: true,
});

const centers = syncedTable<EvacuationCenter>({
  table: db.evacuationCenters,
  endpoint: '/api/evacuation-centers',
  fields: ['name', 'type', 'capacity', 'municipality', 'barangay', 'coordinates', 'dateAdded', 'status', 'familiesNow', 'personsNow', 'familiesCumulative', 'personsCumulative', 'occupancyUpdatedAt'],
  fromServer: center => ({ ...center, coordinates: parsed(center.coordinates), syncStatus: 'synced' }),
  label: 'Evacuation center',
  resetsError: false,
});

export const HazardAPI = {
  getAllHazards: hazards.getAll,
  addHazard: hazards.add,
  updateHazard: hazards.update,
  deleteHazard: hazards.remove,
  acceptHazardConflict: hazards.acceptConflict,
  applyHazardConflict: hazards.applyConflict,
  syncPending: hazards.syncPending,
};

// Acknowledgement is shared by the whole room, so it needs the server; it is never queued offline (C12).
export async function acknowledgeHazard(id: string) {
  const operator = useStore.getState().operator?.name;
  const response = await axios.post(`/api/hazards/${id}/ack`, { editedBy: operator, editedAt: new Date().toISOString() });
  await db.hazards.update(id, { acknowledgedAt: response.data.acknowledgedAt, acknowledgedBy: response.data.acknowledgedBy });
  return response.data as { acknowledgedAt: string; acknowledgedBy: string };
}

export const EvacuationCenterAPI = {
  getAllCenters: centers.getAll,
  addCenter: centers.add,
  updateCenter: centers.update,
  deleteCenter: centers.remove,
  acceptCenterConflict: centers.acceptConflict,
  applyCenterConflict: centers.applyConflict,
  syncPending: centers.syncPending,
};

const displaced = syncedTable<DisplacedCount>({
  table: db.displacedOutside,
  endpoint: '/api/displaced',
  fields: ['municipality', 'barangay', 'familiesNow', 'personsNow', 'familiesCumulative', 'personsCumulative'],
  fromServer: row => ({ ...row, syncStatus: 'synced' }),
  label: 'Displaced count',
  resetsError: false,
});

export const DisplacedAPI = {
  getAll: displaced.getAll,
  add: displaced.add,
  update: displaced.update,
  remove: displaced.remove,
  syncPending: displaced.syncPending,
};

export type SitrepRecord = { number: number; asOf: string; issuedAt: string; issuedBy: string; scope: string; snapshot?: unknown };
// A number is only given out by the server, so issuing a situation report needs a connection (C13).
export const SitrepAPI = {
  async list(): Promise<SitrepRecord[]> { return (await axios.get('/api/sitreps')).data; },
  async issue(input: { asOf: string; scope: string; snapshot: object }): Promise<SitrepRecord> {
    return (await axios.post('/api/sitreps', { ...input, editedBy: useStore.getState().operator?.name })).data;
  },
};
