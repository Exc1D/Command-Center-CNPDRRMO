import { createClient, type Client, type InValue, type Row } from '@libsql/client';
import path from 'node:path';

export type Database = Client;

const bind = (values: unknown[]): InValue[] => values.map(value => value === undefined ? null : value as InValue);

export const execute = (db: Database, sql: string, ...args: unknown[]) => db.execute({ sql, args: bind(args) });

export async function all<T extends Record<string, unknown>>(db: Database, sql: string, ...args: unknown[]): Promise<T[]> {
  return (await execute(db, sql, ...args)).rows as unknown as T[];
}

export async function one<T extends Record<string, unknown>>(db: Database, sql: string, ...args: unknown[]): Promise<T | undefined> {
  return (await execute(db, sql, ...args)).rows[0] as unknown as T | undefined;
}

export async function createDatabase(url?: string): Promise<Database> {
  const configuredUrl = url || process.env.TURSO_DATABASE_URL?.trim() || undefined;
  const localPath = process.env.DB_PATH ?? path.resolve(process.cwd(), 'camarines_drrmc.db');
  const remote = configuredUrl && configuredUrl !== ':memory:' && !configuredUrl.startsWith('file:');
  if (remote && !process.env.TURSO_AUTH_TOKEN) throw new Error('TURSO_AUTH_TOKEN is required with TURSO_DATABASE_URL');
  const db = createClient({
    url: configuredUrl ?? `file:${localPath}`,
    authToken: remote ? process.env.TURSO_AUTH_TOKEN : undefined,
  });

  const schema = [
    `CREATE TABLE IF NOT EXISTS private_reference_files (
      name TEXT PRIMARY KEY, content BLOB NOT NULL, sha256 TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS hazards (
      id TEXT PRIMARY KEY, type TEXT, severity TEXT, title TEXT, municipality TEXT,
      barangay TEXT, notes TEXT, geometry TEXT, dateAdded TEXT, version INTEGER NOT NULL DEFAULT 1
    )`,
    `CREATE TABLE IF NOT EXISTS evacuation_centers (
      id TEXT PRIMARY KEY, name TEXT, type TEXT, capacity INTEGER, municipality TEXT,
      barangay TEXT, coordinates TEXT, dateAdded TEXT, version INTEGER NOT NULL DEFAULT 1
    )`,
    `CREATE TABLE IF NOT EXISTS operations_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, method TEXT NOT NULL,
      path TEXT NOT NULL, created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS planning_scenarios (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, valid_from TEXT, valid_until TEXT,
      draft_version INTEGER NOT NULL, archived_at TEXT, updated_at TEXT NOT NULL, document TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS planning_revisions (
      id TEXT PRIMARY KEY, scenario_id TEXT NOT NULL, revision INTEGER NOT NULL,
      published_at TEXT NOT NULL, snapshot TEXT NOT NULL, UNIQUE(scenario_id, revision),
      FOREIGN KEY(scenario_id) REFERENCES planning_scenarios(id) ON DELETE CASCADE
    )`,
    `CREATE TABLE IF NOT EXISTS planning_templates (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, document TEXT NOT NULL, updated_at TEXT NOT NULL
    )`,
    // Shared state that serverless instances cannot keep in memory.
    `CREATE TABLE IF NOT EXISTS operations_sessions (
      token TEXT PRIMARY KEY, id TEXT NOT NULL, expires_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS pin_attempts (
      ip TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS planning_locks (
      scenario_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, expires_at INTEGER NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS planning_previews (
      scenario_id TEXT PRIMARY KEY, document TEXT NOT NULL
    )`,
    // Who did what, when (C11). Append-only: one row per change to an operational record.
    `CREATE TABLE IF NOT EXISTS operations_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, received_at TEXT NOT NULL,
      operator TEXT NOT NULL, role TEXT, signed_in_as TEXT, record_type TEXT NOT NULL,
      record_id TEXT NOT NULL, record_title TEXT, action TEXT NOT NULL, changes TEXT, note TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS operations_events_record ON operations_events (record_id, id)`,
    `CREATE INDEX IF NOT EXISTS operations_events_at ON operations_events (at)`,
    `CREATE TABLE IF NOT EXISTS displaced_outside (
      id TEXT PRIMARY KEY, municipality TEXT NOT NULL, barangay TEXT NOT NULL,
      familiesNow INTEGER NOT NULL DEFAULT 0, personsNow INTEGER NOT NULL DEFAULT 0,
      familiesCumulative INTEGER NOT NULL DEFAULT 0, personsCumulative INTEGER NOT NULL DEFAULT 0,
      updatedAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, UNIQUE (municipality, barangay)
    )`,
    // Room-wide settings an operator sets on purpose, such as the EOC alert status (Phase 6).
    `CREATE TABLE IF NOT EXISTS operations_settings (
      key TEXT PRIMARY KEY, value TEXT NOT NULL, note TEXT, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS sitreps (
      number INTEGER PRIMARY KEY, as_of TEXT NOT NULL, issued_at TEXT NOT NULL,
      issued_by TEXT NOT NULL, scope TEXT NOT NULL, snapshot TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS planning_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, scenario_id TEXT NOT NULL, event TEXT NOT NULL,
      data TEXT NOT NULL, created_at INTEGER NOT NULL
    )`,
  ];
  await db.batch(schema.map(sql => ({ sql, args: [] })), 'write');

  const migrations = [
    ['hazards', 'symbolKey', 'TEXT'],
    ['hazards', 'affectedPopulationBasis', "TEXT NOT NULL DEFAULT 'reported'"],
    ['hazards', 'affectedPopulation', 'INTEGER CHECK (affectedPopulation >= 0)'],
    ['hazards', 'title', 'TEXT'], ['hazards', 'municipality', 'TEXT'], ['hazards', 'barangay', 'TEXT'],
    ['hazards', 'version', 'INTEGER NOT NULL DEFAULT 1'], ['evacuation_centers', 'version', 'INTEGER NOT NULL DEFAULT 1'],
    ['evacuation_centers', 'status', "TEXT NOT NULL DEFAULT 'standby'"],
    ['evacuation_centers', 'familiesNow', 'INTEGER NOT NULL DEFAULT 0'], ['evacuation_centers', 'personsNow', 'INTEGER NOT NULL DEFAULT 0'],
    ['evacuation_centers', 'familiesCumulative', 'INTEGER NOT NULL DEFAULT 0'], ['evacuation_centers', 'personsCumulative', 'INTEGER NOT NULL DEFAULT 0'],
    ['evacuation_centers', 'occupancyUpdatedAt', 'TEXT'],
    ['operations_sessions', 'operator_name', 'TEXT'], ['operations_sessions', 'role', 'TEXT'],
    ['operations_sessions', 'started_at', 'INTEGER'],
    // Incident lifecycle (C11). Decision D3: records that predate it become Active, never Resolved by default.
    ['hazards', 'status', "TEXT NOT NULL DEFAULT 'active'"], ['hazards', 'statusUpdatedAt', 'TEXT'],
    // Acknowledgement of Severe and Critical reports (C12), shared by the whole room (decision D2).
    ['hazards', 'acknowledgedAt', 'TEXT'], ['hazards', 'acknowledgedBy', 'TEXT'],
  ];
  const added = new Set<string>();
  for (const [table, column, type] of migrations) {
    const columns = (await db.execute(`PRAGMA table_info(${table})`)).rows as Row[];
    if (!columns.some(item => item.name === column)) { await db.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`); added.add(`${table}.${column}`); }
  }
  // Reports that existed before acknowledgement was added are not new: never sound an alarm flood on upgrade.
  if (added.has('hazards.acknowledgedAt')) await db.execute("UPDATE hazards SET acknowledgedAt = ?, acknowledgedBy = 'Existing before alerts' WHERE acknowledgedAt IS NULL", [new Date().toISOString()]);

  await db.execute("UPDATE hazards SET affectedPopulationBasis = 'population_estimate' WHERE affectedPopulationBasis = 'household_estimate'");
  return db;
}
