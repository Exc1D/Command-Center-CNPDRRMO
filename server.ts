import { estimateExposure } from './src/server/population';
import { analyzeLayerExposure } from './src/server/layerExposure';
import { privateDir, restorePrivateReferenceFiles } from './src/server/privateReferenceFiles';
import 'dotenv/config';
import express from "express";
import path from "path";
import fs from "fs";
import { z } from "zod";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { createPlanningRouter } from "./src/server/planning";
import { all, createDatabase, execute, one, type Database } from "./src/server/database";
import { diffRecord, editFields, eventStatement, eventsRouter, operatorName, operatorRole, type SessionRow } from "./src/server/operations";

import { HAZARD_TYPES, INCIDENT_STATUSES, LEGACY_TYPES, ROAD_STATUS, LIFELINE_STATUS, LIFELINES, STATUS_PIN_TYPES, ALERT_LEVELS, alertLevel, type AlertLevel, canonicalLocation, municipalities, EXPOSURE_LAYERS, FLOOD_COLORS } from './src/lib/reference';
import { PLANNING_SYMBOLS } from './src/lib/planning';

export { createDatabase } from "./src/server/database";

const PORT = parseInt(process.env.PORT || '3000', 10);

function generateErrorId() {
  return `ERR-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

// API Routes
const longitude = z.number().finite().min(-180).max(180);
const latitude = z.number().finite().min(-90).max(90);
const coordinate = z.tuple([longitude, latitude]);
const geometrySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('Point'), coordinates: coordinate }),
  z.object({ type: z.literal('LineString'), coordinates: z.array(coordinate).min(2).max(20_000) }),
  z.object({ type: z.literal('Polygon'), coordinates: z.array(z.array(coordinate).min(4).max(20_000)).min(1).max(32) }),
]);

const hazardSchema = z.object({
  id: z.string().uuid(),
  type: z.string().refine(value => STATUS_PIN_TYPES.includes(value) || [...HAZARD_TYPES,...LEGACY_TYPES].some(t => t.id === value)),
  symbolKey: z.string().refine(value => PLANNING_SYMBOLS.some(symbol => symbol.key === value) || LIFELINES.some(l => l.id === value)).nullable().optional(),
  affectedPopulationBasis: z.enum(['reported','population_estimate','household_estimate']).transform(value => value === 'household_estimate' ? 'population_estimate' : value).optional(),
  affectedPopulation: z.number().int().min(0).max(100_000_000).nullable().optional(),
  severity: z.enum(['Minor', 'Moderate', 'Severe', 'Critical', 'Not applicable', ...Object.keys(ROAD_STATUS), ...Object.keys(LIFELINE_STATUS)] as [string, ...string[]]),
  title: z.string().trim().max(120).optional(),
  municipality: z.string().trim().max(120).optional(),
  barangay: z.string().trim().max(500).optional(),
  notes: z.string().max(4_000).default(''),
  geometry: geometrySchema,
  dateAdded: z.string().datetime(),
  version: z.number().int().nonnegative().optional(),
  status: z.enum(INCIDENT_STATUSES).optional(),
  ...editFields,
});
const HAZARD_FIELDS = ['type', 'symbolKey', 'severity', 'status', 'title', 'municipality', 'barangay', 'notes', 'geometry', 'affectedPopulation', 'affectedPopulationBasis'] as const;
const CENTER_FIELDS = ['name', 'type', 'capacity', 'municipality', 'barangay', 'coordinates', 'status', 'familiesNow', 'personsNow', 'familiesCumulative', 'personsCumulative'] as const;

// Resource pins and road status reuse operational storage and offline sync without becoming incidents.
function validPinKind(record: { type: unknown; severity: unknown; symbolKey?: unknown; geometry?: { type?: string }; affectedPopulation?: unknown; affectedPopulationBasis?: unknown }) {
  const noPopulation = record.affectedPopulation == null && record.affectedPopulationBasis !== 'population_estimate';
  const roadStatus = Object.hasOwn(ROAD_STATUS, String(record.severity));
  if (record.type === 'resource') return record.geometry?.type === 'Point' && Boolean(record.symbolKey) && record.severity === 'Not applicable' && noPopulation;
  if (record.type === 'road') return (record.geometry?.type === 'Point' || record.geometry?.type === 'LineString') && roadStatus && noPopulation;
  const lifelineStatus = Object.hasOwn(LIFELINE_STATUS, String(record.severity));
  if (record.type === 'lifeline') return record.geometry?.type !== 'LineString' && LIFELINES.some(l => l.id === record.symbolKey) && lifelineStatus && noPopulation;
  return record.severity !== 'Not applicable' && !roadStatus && !lifelineStatus;
}

const headcount = z.number().int().nonnegative().max(1_000_000);
const evacuationCenterSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  type: z.enum(['school', 'barangay_hall', 'church', 'covered_court', 'other']),
  capacity: z.number().int().positive().max(1_000_000),
  municipality: z.string().trim().max(120).optional(),
  barangay: z.string().trim().max(500).optional(),
  coordinates: coordinate,
  dateAdded: z.string().datetime(),
  version: z.number().int().nonnegative().optional(),
  status: z.enum(['standby', 'open', 'full', 'closed']).optional(),
  familiesNow: headcount.optional(),
  personsNow: headcount.optional(),
  familiesCumulative: headcount.optional(),
  personsCumulative: headcount.optional(),
  occupancyUpdatedAt: z.string().datetime().optional(),
  ...editFields,
});
// DROMIC cumulative counts include everyone currently inside. ponytail: checked only when both sides are sent; the card always sends both.
// Families and persons displaced but staying outside evacuation centers, per barangay (G6, C13; DROMIC "outside ECs").
const displacedSchema = z.object({
  id: z.string().uuid(),
  municipality: z.string().trim().min(1).max(120),
  barangay: z.string().trim().min(1).max(500),
  familiesNow: headcount.default(0),
  personsNow: headcount.default(0),
  familiesCumulative: headcount.default(0),
  personsCumulative: headcount.default(0),
  updatedAt: z.string().datetime().optional(),
  version: z.number().int().nonnegative().optional(),
  ...editFields,
});
const DISPLACED_FIELDS = ['familiesNow', 'personsNow', 'familiesCumulative', 'personsCumulative'] as const;

// Sitreps are numbered by the server and keep the figures they were issued with, so any number can be reissued as it was (C13).
const sitrepSchema = z.object({
  asOf: z.string().datetime(),
  scope: z.string().trim().max(200),
  snapshot: z.record(z.string(), z.unknown()),
  ...editFields,
});

const cumulativeCoversNow = (center: { familiesNow?: number; personsNow?: number; familiesCumulative?: number; personsCumulative?: number }) =>
  (center.familiesNow == null || center.familiesCumulative == null || center.familiesCumulative >= center.familiesNow)
  && (center.personsNow == null || center.personsCumulative == null || center.personsCumulative >= center.personsNow);

// libsql rejects undefined; a missing optional value is stored as NULL.
const bindAll = (...values: unknown[]) => values.map(value => value === undefined ? null : value) as (string | number | null)[];

const ALARM_RANK: Record<string, number> = { Minor: 1, Moderate: 2, Severe: 3, Critical: 4 };

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createApp(db: Database, correctPin: string, provinceBoundary?: Parameters<typeof createPlanningRouter>[2]) {
  if (!/^\d{4}$/.test(correctPin)) throw new Error('PIN_SECRET must contain exactly four digits');
  const app = express();
  // Vercel's edge sets X-Forwarded-For itself, so trust it there; elsewhere only trust local proxies.
  app.set('trust proxy', process.env.VERCEL ? true : 'loopback, linklocal, uniquelocal');

  // Sessions and PIN attempts live in the database so every serverless instance sees the same state.
  // ponytail: sessions are the audit identity; add named accounts when distinct operator roles are required.
  const recordAudit = (sessionId: string, method: string, route: string) => {
    void execute(db, 'INSERT INTO operations_audit (session_id, method, path, created_at) VALUES (?, ?, ?, ?)', sessionId, method, route, new Date().toISOString()).catch(error => {
      console.error('Failed to record operations audit entry:', error);
    });
  };
  const tokenFrom = (request: express.Request) => request.headers.cookie?.match(/(?:^|;\s*)operationsToken=([^;]+)/)?.[1];
  const operationsSession = async (request: express.Request) => {
    const token = tokenFrom(request);
    if (!token) return undefined;
    return one<SessionRow>(db, 'SELECT id, operator_name, role, started_at FROM operations_sessions WHERE token = ? AND expires_at > ?', token, Date.now());
  };
  const operationsSessionId = async (request: express.Request) => (await operationsSession(request))?.id;
  const sessionOf = (response: express.Response) => response.locals.session as SessionRow | undefined;
  const hasOperationsSession = async (request: express.Request) => Boolean(await operationsSessionId(request));

  app.post('/api/verify-pin', (request, response, next) => {
    const identity = `ip:${request.ip || 'unknown'}`;
    response.on('finish', () => recordAudit(identity, request.method, `${request.path}:${response.statusCode}`));
    next();
  }, express.json({ limit: '1kb' }), async (request, response, next) => {
    try {
      const key = request.ip || 'unknown';
      const now = Date.now();
      const { pin } = request.body;
      if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) return response.status(400).json({ error: 'Invalid PIN format' });
      // Name and role are optional on the wire so an older cached client can still sign in; the current
      // client always sends them. A repeat PIN (for a delete) keeps the name of the session it replaces.
      const name = operatorName.safeParse(request.body.name), role = operatorRole.safeParse(request.body.role);
      if (request.body.name !== undefined && !name.success) return response.status(400).json({ error: 'Enter a name of up to 60 characters' });
      // Count the attempt atomically before checking, so parallel requests across instances can't slip past the limit.
      const attempt = await one<{ count: number }>(db, `INSERT INTO pin_attempts (ip, count, reset_at) VALUES (?, 1, ?)
        ON CONFLICT(ip) DO UPDATE SET
          count = CASE WHEN pin_attempts.reset_at > ? THEN pin_attempts.count + 1 ELSE 1 END,
          reset_at = CASE WHEN pin_attempts.reset_at > ? THEN pin_attempts.reset_at ELSE excluded.reset_at END
        RETURNING count`, key, now + 15 * 60 * 1000, now, now);
      if (!attempt || attempt.count > 5) return response.status(429).json({ error: 'Too many attempts. Try again later.' });
      const digest = (value: string) => createHash('sha256').update(value).digest();
      if (!timingSafeEqual(digest(pin), digest(correctPin))) {
        return response.status(401).json({ valid: false });
      }
      const token = randomUUID();
      const previous = await operationsSession(request);
      const operator = name.success ? name.data : previous?.operator_name ?? null;
      const operatorRoleValue = role.success ? role.data : name.success ? null : previous?.role ?? null;
      await db.batch([
        { sql: 'DELETE FROM pin_attempts WHERE ip = ? OR reset_at <= ?', args: [key, now] },
        { sql: 'DELETE FROM operations_sessions WHERE expires_at <= ?', args: [now] },
        { sql: 'INSERT INTO operations_sessions (token, id, expires_at, operator_name, role, started_at) VALUES (?, ?, ?, ?, ?, ?)', args: [token, randomUUID(), now + 8 * 60 * 60 * 1000, operator, operatorRoleValue, previous?.operator_name === operator && previous?.started_at ? previous.started_at : now] },
      ], 'write');
      response.setHeader('Set-Cookie', `operationsToken=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
      response.json({ valid: true, operator: operator ? { name: operator, role: operatorRoleValue } : null });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/reference/population/:municipality', async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    if (!await hasOperationsSession(request)) return response.status(401).json({error:'Authorization required'});
    const municipality = request.params.municipality;
    if (!municipalities.includes(municipality)) return response.status(404).json({error:'Municipality not found'});
    try {
      const contents = await fs.promises.readFile(path.join(privateDir, 'population', municipality + '.geojson'), 'utf8');
      response.type('json').send(contents);
    } catch {
      response.status(404).json({error:'Population data unavailable for this municipality'});
    }
  });

  // Who is signed in here, and who else is on shift (names are shown only to signed-in staff).
  app.get('/api/session', async (request, response, next) => {
    try {
      response.setHeader('Cache-Control', 'no-store');
      const session = await operationsSession(request);
      if (!session) return response.json({ valid: false });
      const onShift = await all<{ name: string; role: string | null; started_at: number | null }>(db,
        'SELECT operator_name AS name, MAX(role) AS role, MIN(started_at) AS started_at FROM operations_sessions WHERE expires_at > ? AND operator_name IS NOT NULL GROUP BY operator_name ORDER BY operator_name', Date.now());
      response.json({
        valid: true,
        operator: session.operator_name ? { name: session.operator_name, role: session.role, startedAt: session.started_at } : null,
        onShift: onShift.map(row => ({ name: row.name, role: row.role, startedAt: row.started_at })),
      });
    } catch (error) { next(error); }
  });
  app.post('/api/logout', (request, response, next) => {
    const token = tokenFrom(request);
    (token ? execute(db, 'DELETE FROM operations_sessions WHERE token = ?', token) : Promise.resolve()).then(() => {
      response.setHeader('Set-Cookie', 'operationsToken=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
      response.json({ success: true });
    }, next);
  });

  // Protect every current and future mutation at one boundary; public reads opt in inside their routers.
  app.use((request, response, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method) || request.path === '/api/verify-pin') return next();
    operationsSession(request).then(session => {
      const sessionId = session?.id;
      if (!sessionId) return response.status(401).json({ error: 'Authorization required' });
      response.locals.session = session;
      response.on('finish', () => {
        if (response.statusCode < 400 && request.path !== '/api/logout') {
          recordAudit(sessionId, request.method, request.path);
        }
      });
      next();
    }, next);
  });
  app.use(express.json({ limit: '6mb' }));

  app.post('/api/reference/layer-exposure', async (request,response) => {
    response.setHeader('Cache-Control','no-store');
    const parsed=z.object({
      layers:z.array(z.string().refine(id=>EXPOSURE_LAYERS.some(l=>l.id===id))).min(1).max(EXPOSURE_LAYERS.length),
      floodClasses:z.array(z.string().refine(value=>Object.hasOwn(FLOOD_COLORS,value))).max(4).default([]),
      municipality:z.string().refine(value=>value==='' || municipalities.includes(value)).default(''),
      barangay:z.string().max(120).default(''),
    }).strict().safeParse(request.body);
    if(!parsed.success || (parsed.data.barangay && !canonicalLocation(parsed.data.municipality,parsed.data.barangay))) return response.status(400).json({error:'Choose valid hazard layers and a municipality/barangay from the location list.'});
    if(parsed.data.barangay) parsed.data.barangay=canonicalLocation(parsed.data.municipality,parsed.data.barangay)!.barangay;
    try {response.json(await analyzeLayerExposure(parsed.data));}
    catch {response.status(503).json({error:'Hazard–population analysis is unavailable. Prepare the private population exposure dataset on the server, then retry.'});}
  });

  app.post('/api/reference/population-exposure', async (request,response) => {
    response.setHeader('Cache-Control','no-store');
    const parsed=z.object({geometry:geometrySchema, radiusMetres:z.number().min(1).max(50000).optional()}).safeParse(request.body);
    if(!parsed.success) return response.status(400).json({error:'Invalid exposure area'});
    if(parsed.data.geometry.type==='LineString') return response.status(400).json({error:'Use a polygon area or a point with an explicit radius'});
    if(parsed.data.geometry.type==='Point' && parsed.data.radiusMetres===undefined) return response.status(400).json({error:'Choose a radius for the incident point'});
    if(parsed.data.geometry.type==='Polygon' && parsed.data.geometry.coordinates.some(ring => {
      const first=ring[0], last=ring.at(-1)!;
      return first[0]!==last[0] || first[1]!==last[1] || new Set(ring.map(point=>point.join(','))).size<3;
    })) return response.status(400).json({error:'Population analysis requires closed polygon rings with at least three distinct vertices'});
    if(parsed.data.geometry.type==='Polygon' && parsed.data.geometry.coordinates.flat().length>2000) return response.status(400).json({error:'Use an incident area with at most 2,000 vertices for population analysis'});
    try {response.json(await estimateExposure(parsed.data.geometry as Parameters<typeof estimateExposure>[0],parsed.data.radiusMetres));}
    catch {response.status(503).json({error:'Population analysis unavailable. Source files may be missing or invalid.'});}
  });

  app.use('/api/planning', createPlanningRouter(db, hasOperationsSession, provinceBoundary));
  app.use('/api/events', eventsRouter(db, operationsSession));

  // One 500 shape for every record route; each failure gets an id that operators can quote from the logs.
  const route = (what: string, handler: express.RequestHandler, duplicate?: string): express.RequestHandler => async (req, res, next) => {
    try {
      await handler(req, res, next);
    } catch (error) {
      if (duplicate && (error as Error).message.includes('UNIQUE')) return res.status(409).json({ error: duplicate });
      const errorId = generateErrorId();
      console.error(`[${errorId}] Failed to ${what}:`, error);
      res.status(500).json({ error: `Failed to ${what}`, errorId });
    }
  };
  // A versioned UPDATE that touched nothing either lost a race (409 with the current row) or hit a deleted record.
  const staleOrMissing = async (res: express.Response, table: string, id: string, label: string) => {
    const current = await one<Record<string, unknown>>(db, `SELECT * FROM ${table} WHERE id = ?`, id);
    return current ? res.status(409).json({ error: `${label} changed`, current }) : res.status(404).json({ error: `${label} not found` });
  };

  for (const [base, table, label] of [['/api/hazards', 'hazards', 'Hazard'], ['/api/evacuation-centers', 'evacuation_centers', 'Evacuation center'], ['/api/displaced', 'displaced_outside', 'Displaced count']]) {
    const noun = label.toLowerCase();
    app.get(base, route(`fetch ${noun}s`, async (_req, res) => {
      res.json(await all(db, `SELECT * FROM ${table}`));
    }));
    app.delete(`${base}/:id`, route(`delete ${noun}`, async (req, res) => {
      const { id } = req.params;
      if (!uuidRegex.test(id)) return res.status(400).json({ error: `Invalid ${noun} ID format` });
      const edit = z.object(editFields).safeParse(req.body ?? {});
      const current = await one<{ title?: string; name?: string; barangay?: string; municipality?: string }>(db, `SELECT * FROM ${table} WHERE id = ?`, id);
      const [result] = await db.batch([
        { sql: `DELETE FROM ${table} WHERE id = ?`, args: [id] },
        eventStatement(sessionOf(res), { recordType: table, recordId: id, recordTitle: current?.title ?? current?.name ?? (current?.barangay ? `Outside centers: ${current.barangay}, ${current.municipality}` : undefined), action: 'deleted', onlyIfChanged: true, ...(edit.success ? { editedBy: edit.data.editedBy, editedAt: edit.data.editedAt, note: edit.data.changeNote } : {}) }),
      ], 'write');
      if (result.rowsAffected === 0) return res.status(404).json({ error: `${label} not found` });
      res.json({ success: true });
    }));
  }

  app.post("/api/hazards", route('save hazard', async (req, res) => {
    const parsed = hazardSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid hazard data', details: parsed.error.flatten() });
    const { id, type, symbolKey, severity, title, notes, geometry, dateAdded, affectedPopulation, affectedPopulationBasis } = parsed.data;
    if (!validPinKind(parsed.data)) return res.status(400).json({error:'Resource pins need a point and symbol; road status needs a point or line and a road status; neither takes incident severity or population'});
    const location = canonicalLocation(parsed.data.municipality,parsed.data.barangay);
    if (!location) return res.status(400).json({error:'Select a valid municipality and barangay'});
    const {municipality,barangay} = location;
    // A new incident is unconfirmed until someone verifies it (C11); roads and resources have no lifecycle.
    const status = parsed.data.status ?? (STATUS_PIN_TYPES.includes(type) ? 'active' : 'reported');
    await db.batch([
      { sql: `INSERT INTO hazards (id, type, severity, title, municipality, barangay, notes, geometry, dateAdded, affectedPopulation, affectedPopulationBasis, symbolKey, status, statusUpdatedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [id, type, severity, title || '', municipality || '', barangay || '', notes, JSON.stringify(geometry), dateAdded, affectedPopulation ?? null, affectedPopulationBasis ?? 'reported', symbolKey ?? null, status, parsed.data.editedAt ?? new Date().toISOString()] },
      eventStatement(sessionOf(res), { recordType: 'hazards', recordId: id, recordTitle: title, action: 'created', editedBy: parsed.data.editedBy, editedAt: parsed.data.editedAt ?? dateAdded, note: parsed.data.changeNote }),
    ], 'write');
    res.status(201).json({ success: true, id, version: 1 });
  }, 'Hazard already exists'));

  app.put("/api/hazards/:id", route('update hazard', async (req, res) => {
    const { id } = req.params;
    if (!uuidRegex.test(id)) return res.status(400).json({ error: 'Invalid hazard ID format' });
    const updateSchema = hazardSchema.partial().omit({ id: true, version: true }).extend({ version: z.number().int().positive() });
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid update data', details: parsed.error.flatten() });

    let { type, symbolKey, severity, title, municipality, barangay, notes, geometry, dateAdded, version, affectedPopulation, affectedPopulationBasis, status } = parsed.data;
    const current = await one<Record<string, unknown>>(db, 'SELECT * FROM hazards WHERE id = ?', id);
    if (!current) return res.status(404).json({error:'Hazard not found'});
    if (!validPinKind({ ...current, ...parsed.data, type: type ?? current.type, severity: severity ?? current.severity, geometry: geometry ?? JSON.parse(String(current.geometry)) })) return res.status(400).json({error:'Invalid incident or resource pin fields'});
    if ((municipality !== undefined && municipality !== current.municipality) || (barangay !== undefined && barangay !== current.barangay)) {
      if (!canonicalLocation(municipality ?? String(current.municipality || ''), barangay ?? String(current.barangay || ''))) return res.status(400).json({error:'Select a valid municipality and barangay'});
    }

    if (geometry && JSON.stringify(geometry) !== current.geometry && (affectedPopulationBasis ?? current.affectedPopulationBasis) === 'population_estimate') {
      affectedPopulation = null;
      affectedPopulationBasis = 'reported';
    }

    const changes = diffRecord(current, { ...parsed.data, affectedPopulation, affectedPopulationBasis }, HAZARD_FIELDS);
    // A report raised into Severe or Critical is new again and waits for acknowledgement (C12).
    const rank = (value: unknown) => ALARM_RANK[String(value)] ?? 0;
    const escalated = severity !== undefined && rank(severity) > rank(current.severity) && rank(severity) >= ALARM_RANK.Severe;
    const [result] = await db.batch([{ sql: `
      UPDATE hazards
      SET affectedPopulationBasis = COALESCE(?, affectedPopulationBasis),
          affectedPopulation = CASE WHEN ? THEN ? ELSE affectedPopulation END,
          type = COALESCE(?, type),
          symbolKey = CASE WHEN ? THEN ? ELSE symbolKey END,
          acknowledgedAt = CASE WHEN ? THEN NULL ELSE acknowledgedAt END,
          acknowledgedBy = CASE WHEN ? THEN NULL ELSE acknowledgedBy END,
          severity = COALESCE(?, severity),
          statusUpdatedAt = CASE WHEN ? THEN ? ELSE statusUpdatedAt END,
          status = COALESCE(?, status),
          title = COALESCE(?, title),
          municipality = COALESCE(?, municipality),
          barangay = COALESCE(?, barangay),
          notes = COALESCE(?, notes),
          geometry = COALESCE(?, geometry),
          dateAdded = COALESCE(?, dateAdded),
          version = version + 1
      WHERE id = ? AND version = ?
    `, args: bindAll(
      affectedPopulationBasis,
      affectedPopulation !== undefined ? 1 : 0,
      affectedPopulation ?? null,
      type,
      symbolKey !== undefined ? 1 : 0,
      symbolKey ?? null,
      escalated ? 1 : 0,
      escalated ? 1 : 0,
      severity,
      (status !== undefined && status !== current.status) || (current.type === 'lifeline' && severity !== undefined && severity !== current.severity) ? 1 : 0,
      parsed.data.editedAt ?? new Date().toISOString(),
      status,
      title,
      municipality,
      barangay,
      notes,
      geometry ? JSON.stringify(geometry) : undefined,
      dateAdded,
      id,
      version,
    ) }, eventStatement(sessionOf(res), { recordType: 'hazards', recordId: id, recordTitle: title ?? String(current.title ?? ''), action: 'updated', changes, editedBy: parsed.data.editedBy, editedAt: parsed.data.editedAt, note: parsed.data.changeNote, onlyIfChanged: true })], 'write');
    if (result.rowsAffected === 0) return staleOrMissing(res, 'hazards', id, 'Hazard');
    res.json({ success: true, id, version: version + 1 });
  }));

  // Acknowledge a Severe or Critical report for the whole room (C12, decision D2). Idempotent.
  app.post('/api/hazards/:id/ack', route('acknowledge hazard', async (req, res) => {
    const { id } = req.params;
    if (!uuidRegex.test(id)) return res.status(400).json({ error: 'Invalid hazard ID format' });
    const edit = z.object(editFields).safeParse(req.body ?? {});
    if (!edit.success) return res.status(400).json({ error: 'Invalid acknowledgement' });
    const session = sessionOf(res);
    const by = edit.data.editedBy || session?.operator_name || 'Unnamed operator';
    const at = edit.data.editedAt ?? new Date().toISOString();
    const current = await one<{ title: string }>(db, 'SELECT title FROM hazards WHERE id = ?', id);
    if (!current) return res.status(404).json({ error: 'Hazard not found' });
    await db.batch([
      { sql: 'UPDATE hazards SET acknowledgedAt = ?, acknowledgedBy = ? WHERE id = ? AND acknowledgedAt IS NULL', args: [at, by, id] },
      eventStatement(session, { recordType: 'hazards', recordId: id, recordTitle: current.title, action: 'acknowledged', editedBy: edit.data.editedBy, editedAt: at, onlyIfChanged: true }),
    ], 'write');
    res.json(await one(db, 'SELECT acknowledgedAt, acknowledgedBy FROM hazards WHERE id = ?', id));
  }));

  app.post("/api/evacuation-centers", route('save evacuation center', async (req, res) => {
    const parsed = evacuationCenterSchema.refine(cumulativeCoversNow, 'Cumulative counts cannot be below current counts').safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid evacuation center data', details: parsed.error.flatten() });
    const { id, name, type, capacity, municipality, barangay, coordinates, dateAdded, status, familiesNow, personsNow, familiesCumulative, personsCumulative, occupancyUpdatedAt } = parsed.data;
    await db.batch([
      { sql: `INSERT INTO evacuation_centers (id, name, type, capacity, municipality, barangay, coordinates, dateAdded, status, familiesNow, personsNow, familiesCumulative, personsCumulative, occupancyUpdatedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: bindAll(id, name, type, capacity, municipality || '', barangay || '', JSON.stringify(coordinates), dateAdded, status ?? 'standby', familiesNow ?? 0, personsNow ?? 0, familiesCumulative ?? 0, personsCumulative ?? 0, occupancyUpdatedAt) },
      eventStatement(sessionOf(res), { recordType: 'evacuation_centers', recordId: id, recordTitle: name, action: 'created', editedBy: parsed.data.editedBy, editedAt: parsed.data.editedAt ?? dateAdded, note: parsed.data.changeNote }),
    ], 'write');
    res.status(201).json({ success: true, id, version: 1 });
  }, 'Evacuation center already exists'));

  app.put("/api/evacuation-centers/:id", route('update evacuation center', async (req, res) => {
    const { id } = req.params;
    if (!uuidRegex.test(id)) return res.status(400).json({ error: 'Invalid evacuation center ID format' });
    const updateSchema = evacuationCenterSchema.partial().omit({ id: true, version: true }).extend({ version: z.number().int().positive() }).refine(cumulativeCoversNow, 'Cumulative counts cannot be below current counts');
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid update data', details: parsed.error.flatten() });
    const { name, type, capacity, municipality, barangay, coordinates, dateAdded, status, familiesNow, personsNow, familiesCumulative, personsCumulative, occupancyUpdatedAt, version } = parsed.data;
    const current = await one<Record<string, unknown>>(db, 'SELECT * FROM evacuation_centers WHERE id = ?', id);
    const changes = current ? diffRecord(current, parsed.data, CENTER_FIELDS) : [];
    const [result] = await db.batch([{ sql: `
      UPDATE evacuation_centers
      SET name = COALESCE(?, name),
          type = COALESCE(?, type),
          capacity = COALESCE(?, capacity),
          municipality = COALESCE(?, municipality),
          barangay = COALESCE(?, barangay),
          coordinates = COALESCE(?, coordinates),
          dateAdded = COALESCE(?, dateAdded),
          status = COALESCE(?, status),
          familiesNow = COALESCE(?, familiesNow),
          personsNow = COALESCE(?, personsNow),
          familiesCumulative = COALESCE(?, familiesCumulative),
          personsCumulative = COALESCE(?, personsCumulative),
          occupancyUpdatedAt = COALESCE(?, occupancyUpdatedAt),
          version = version + 1
      WHERE id = ? AND version = ?
    `, args: bindAll(
      name,
      type,
      capacity,
      municipality,
      barangay,
      coordinates ? JSON.stringify(coordinates) : undefined,
      dateAdded,
      status,
      familiesNow,
      personsNow,
      familiesCumulative,
      personsCumulative,
      occupancyUpdatedAt,
      id,
      version,
    ) }, eventStatement(sessionOf(res), { recordType: 'evacuation_centers', recordId: id, recordTitle: name ?? String(current?.name ?? ''), action: 'updated', changes, editedBy: parsed.data.editedBy, editedAt: parsed.data.editedAt, note: parsed.data.changeNote, onlyIfChanged: true })], 'write');
    if (result.rowsAffected === 0) return staleOrMissing(res, 'evacuation_centers', id, 'Evacuation center');
    res.json({ success: true, id, version: version + 1 });
  }));

  const displacedTitle = (row: { barangay?: unknown; municipality?: unknown }) => `Outside centers: ${row.barangay}, ${row.municipality}`;
  app.post('/api/displaced', route('save displaced count', async (req, res) => {
    const parsed = displacedSchema.refine(cumulativeCoversNow, 'Cumulative counts cannot be below current counts').safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid displaced count', details: parsed.error.flatten() });
    const place = canonicalLocation(parsed.data.municipality, parsed.data.barangay);
    if (!place) return res.status(400).json({ error: 'Select a valid municipality and barangay' });
    const { id, familiesNow, personsNow, familiesCumulative, personsCumulative } = parsed.data;
    const at = parsed.data.updatedAt ?? parsed.data.editedAt ?? new Date().toISOString();
    await db.batch([
      { sql: 'INSERT INTO displaced_outside (id, municipality, barangay, familiesNow, personsNow, familiesCumulative, personsCumulative, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        args: [id, place.municipality, place.barangay, familiesNow, personsNow, familiesCumulative, personsCumulative, at] },
      eventStatement(sessionOf(res), { recordType: 'displaced_outside', recordId: id, recordTitle: displacedTitle(place), action: 'created', editedBy: parsed.data.editedBy, editedAt: parsed.data.editedAt, note: parsed.data.changeNote }),
    ], 'write');
    res.status(201).json({ success: true, id, version: 1 });
  }, 'This barangay already has a count; update it instead'));

  app.put('/api/displaced/:id', route('update displaced count', async (req, res) => {
    const { id } = req.params;
    if (!uuidRegex.test(id)) return res.status(400).json({ error: 'Invalid displaced count ID format' });
    const parsed = displacedSchema.pick({ familiesNow: true, personsNow: true, familiesCumulative: true, personsCumulative: true, updatedAt: true, editedBy: true, editedAt: true, changeNote: true })
      .extend({ version: z.number().int().positive() }).refine(cumulativeCoversNow, 'Cumulative counts cannot be below current counts').safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid update data', details: parsed.error.flatten() });
    const current = await one<Record<string, unknown>>(db, 'SELECT * FROM displaced_outside WHERE id = ?', id);
    const changes = current ? diffRecord(current, parsed.data, DISPLACED_FIELDS) : [];
    const { familiesNow, personsNow, familiesCumulative, personsCumulative, version } = parsed.data;
    const [result] = await db.batch([
      { sql: 'UPDATE displaced_outside SET familiesNow = ?, personsNow = ?, familiesCumulative = ?, personsCumulative = ?, updatedAt = ?, version = version + 1 WHERE id = ? AND version = ?',
        args: [familiesNow, personsNow, familiesCumulative, personsCumulative, parsed.data.updatedAt ?? parsed.data.editedAt ?? new Date().toISOString(), id, version] },
      eventStatement(sessionOf(res), { recordType: 'displaced_outside', recordId: id, recordTitle: current ? displacedTitle(current) : null, action: 'updated', changes, editedBy: parsed.data.editedBy, editedAt: parsed.data.editedAt, note: parsed.data.changeNote, onlyIfChanged: true }),
    ], 'write');
    if (result.rowsAffected === 0) return staleOrMissing(res, 'displaced_outside', id, 'Displaced count');
    res.json({ success: true, id, version: version + 1 });
  }));

  // EOC alert status (Phase 6). Anyone may read it; changing it needs a session and is logged.
  app.get('/api/alert-status', route('read alert status', async (_req, res) => {
    const row = await one<{ value: string; note: string | null; updated_at: string; updated_by: string }>(db, "SELECT * FROM operations_settings WHERE key = 'alert_status'");
    res.json(row ? { level: row.value, note: row.note, updatedAt: row.updated_at, updatedBy: row.updated_by } : { level: 'white', note: null, updatedAt: null, updatedBy: null });
  }));
  app.post('/api/alert-status', route('set alert status', async (req, res) => {
    const parsed = z.object({ level: z.enum(ALERT_LEVELS.map(l => l.id) as [AlertLevel, ...AlertLevel[]]), note: z.string().trim().max(300).optional(), ...editFields }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Choose an alert level' });
    const session = sessionOf(res);
    const by = parsed.data.editedBy || session?.operator_name || 'Unnamed operator';
    const at = new Date().toISOString();
    const before = await one<{ value: string }>(db, "SELECT value FROM operations_settings WHERE key = 'alert_status'");
    await db.batch([
      { sql: "INSERT INTO operations_settings (key, value, note, updated_at, updated_by) VALUES ('alert_status', ?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, note = excluded.note, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
        args: [parsed.data.level, parsed.data.note ?? null, at, by] },
      eventStatement(session, { recordType: 'settings', recordId: 'alert_status', recordTitle: 'EOC alert status', action: 'alert_status', changes: [{ field: 'alertLevel', from: alertLevel(before?.value).label, to: alertLevel(parsed.data.level).label }], editedBy: parsed.data.editedBy, note: parsed.data.note }),
    ], 'write');
    res.json({ level: parsed.data.level, note: parsed.data.note ?? null, updatedAt: at, updatedBy: by });
  }));

  // Numbered situation reports (G5, C13). Staff only; the number comes from the server so two desks never issue the same one.
  app.get('/api/sitreps', route('list situation reports', async (req, res) => {
    if (!(await operationsSession(req))) return res.status(401).json({ error: 'Authorization required' });
    const rows = await all<{ id: number; number: number; as_of: string; issued_at: string; issued_by: string; scope: string; snapshot: string }>(db, 'SELECT * FROM sitreps ORDER BY number DESC LIMIT 50');
    res.json(rows.map(row => ({ number: row.number, asOf: row.as_of, issuedAt: row.issued_at, issuedBy: row.issued_by, scope: row.scope, snapshot: JSON.parse(row.snapshot) })));
  }));
  app.post('/api/sitreps', route('issue situation report', async (req, res) => {
    const parsed = sitrepSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid situation report', details: parsed.error.flatten() });
    const session = sessionOf(res);
    const by = parsed.data.editedBy || session?.operator_name || 'Unnamed operator';
    const issuedAt = new Date().toISOString();
    const [inserted] = await db.batch([
      { sql: 'INSERT INTO sitreps (number, as_of, issued_at, issued_by, scope, snapshot) SELECT COALESCE(MAX(number), 0) + 1, ?, ?, ?, ?, ? FROM sitreps RETURNING number',
        args: [parsed.data.asOf, issuedAt, by, parsed.data.scope, JSON.stringify(parsed.data.snapshot)] },
    ], 'write');
    const number = Number(inserted.rows[0]?.number);
    await db.batch([eventStatement(session, { recordType: 'sitreps', recordId: String(number), recordTitle: `Situation report no. ${number}`, action: 'issued', editedBy: parsed.data.editedBy, note: parsed.data.scope })], 'write');
    res.status(201).json({ number, asOf: parsed.data.asOf, issuedAt, issuedBy: by, scope: parsed.data.scope });
  }));

  app.use((error: unknown, _request: express.Request, response: express.Response, next: express.NextFunction) => {
    if (error instanceof SyntaxError && 'body' in error) return response.status(400).json({ error: 'Invalid JSON body' });
    next(error);
  });

  return app;
}

export async function createConfiguredApp() {
  const correctPin = process.env.PIN_SECRET;
  if (!correctPin) throw new Error('PIN_SECRET environment variable is required');
  const db = await createDatabase();
  await restorePrivateReferenceFiles(db);
  const provinceBoundary = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'Municipal Boundary.geojson'), 'utf8'));
  return createApp(db, correctPin, provinceBoundary);
}

async function startServer() {
  const app = await createConfiguredApp();

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

// On Vercel, api/index.ts serves the app instead of a listening server.
if (!process.env.VITEST && !process.env.VERCEL) {
  startServer().catch(error => {
    console.error(error);
    process.exit(1);
  });
}
