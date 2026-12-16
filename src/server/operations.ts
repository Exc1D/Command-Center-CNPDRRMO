import express from 'express';
import { z } from 'zod';
import { all, type Database } from './database';

// Roles an operator can sign in under (Phase 1, decision D1: name and role after the shared PIN).
export const OPERATOR_ROLES = ['Operations', 'Planning', 'Logistics', 'Encoder'] as const;
export const operatorName = z.string().trim().min(1).max(60);
export const operatorRole = z.enum(OPERATOR_ROLES);

// Every operational write may say who made it and when, so an edit made offline is logged under the
// person and time it happened, not whoever was signed in when it finally synced (C11).
export const editFields = {
  editedBy: operatorName.optional(),
  editedAt: z.string().datetime().optional(),
  changeNote: z.string().trim().max(500).optional(),
};

export type SessionRow = { id: string; operator_name: string | null; role: string | null; started_at: number | null };
export type Change = { field: string; from: unknown; to: unknown };
type Statement = { sql: string; args: (string | number | null)[] };

const UNNAMED = 'Unnamed operator';
// Big or noisy values are logged as "changed" rather than copied into the log.
const OPAQUE = new Set(['geometry', 'coordinates']);

const normalize = (value: unknown) => {
  if (value === undefined || value === '') return null;
  if (typeof value === 'string' && /^[[{]/.test(value)) { try { return JSON.stringify(JSON.parse(value)); } catch { return value; } }
  return typeof value === 'object' && value !== null ? JSON.stringify(value) : value;
};

/** Field-by-field differences between the stored row and the fields an update sends. */
export function diffRecord(before: Record<string, unknown>, after: Record<string, unknown>, fields: readonly string[]): Change[] {
  const changes: Change[] = [];
  for (const field of fields) {
    if (!(field in after) || after[field] === undefined) continue;
    const from = normalize(before[field]), to = normalize(after[field]);
    if (from === to) continue;
    changes.push(OPAQUE.has(field) ? { field, from: null, to: null } : { field, from: before[field] ?? null, to: after[field] ?? null });
  }
  return changes;
}

export function eventStatement(session: SessionRow | undefined, event: {
  recordType: string; recordId: string; recordTitle?: string | null; action: string;
  changes?: Change[] | null; editedBy?: string; editedAt?: string; note?: string;
  // Write the event only if the statement before it changed a row (same batch, so both or neither).
  onlyIfChanged?: boolean;
}): Statement {
  const signedIn = session?.operator_name ?? null;
  const operator = event.editedBy || signedIn || UNNAMED;
  const role = operator === signedIn ? session?.role ?? null : null;
  const now = new Date().toISOString();
  const args = [event.editedAt ?? now, now, operator, role, signedIn, event.recordType, event.recordId, event.recordTitle ?? null, event.action, event.changes?.length ? JSON.stringify(event.changes) : null, event.note || null];
  const columns = '(at, received_at, operator, role, signed_in_as, record_type, record_id, record_title, action, changes, note)';
  return event.onlyIfChanged
    ? { sql: `INSERT INTO operations_events ${columns} SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() > 0`, args }
    : { sql: `INSERT INTO operations_events ${columns} VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, args };
}

export type EventRow = {
  id: number; at: string; received_at: string; operator: string; role: string | null; signed_in_as: string | null;
  record_type: string; record_id: string; record_title: string | null; action: string; changes: string | null; note: string | null;
};

export const parseEvent = (row: EventRow) => ({
  id: Number(row.id), at: row.at, receivedAt: row.received_at, operator: row.operator, role: row.role,
  signedInAs: row.signed_in_as, recordType: row.record_type, recordId: row.record_id, recordTitle: row.record_title,
  action: row.action, changes: row.changes ? JSON.parse(row.changes) as Change[] : [], note: row.note,
});

/** The log is staff-only: names of operators are not published with the public map. */
export function eventsRouter(db: Database, sessionOf: (request: express.Request) => Promise<SessionRow | undefined>) {
  const router = express.Router();
  router.get('/', async (request, response, next) => {
    try {
      response.setHeader('Cache-Control', 'no-store');
      if (!await sessionOf(request)) return response.status(401).json({ error: 'Unlock editing to see the operations log' });
      const query = z.object({
        record: z.string().max(64).optional(),
        since: z.string().datetime().optional(),
        limit: z.coerce.number().int().min(1).max(500).default(200),
      }).safeParse(request.query);
      if (!query.success) return response.status(400).json({ error: 'Invalid log query' });
      const { record, since, limit } = query.data;
      const where: string[] = [], args: unknown[] = [];
      if (record) { where.push('record_id = ?'); args.push(record); }
      if (since) { where.push('at >= ?'); args.push(since); }
      const rows = await all<EventRow>(db, `SELECT * FROM operations_events ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY at DESC, id DESC LIMIT ?`, ...args, limit);
      response.json(rows.map(parseEvent));
    } catch (error) { next(error); }
  });
  return router;
}
