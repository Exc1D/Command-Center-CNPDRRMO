import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp, createDatabase } from '../../server';
import { one, type Database } from './database';
import { diffRecord } from './operations';

const hazard = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  type: 'road',
  severity: 'Not passable',
  title: 'Maharlika Highway',
  municipality: 'Daet',
  barangay: 'Bagasbas',
  notes: '',
  geometry: { type: 'Point', coordinates: [122.98, 14.13] },
  dateAdded: '2026-12-15T08:00:00Z',
};

describe('operator names and the operations log (C11)', () => {
  let db: Database;
  let client: ReturnType<typeof request.agent>;
  beforeEach(async () => {
    db = await createDatabase(':memory:');
    client = request.agent(createApp(db, '1234'));
  });
  afterEach(() => db.close());

  const signIn = (name = 'Juan Cruz', role = 'Operations') => client.post('/api/verify-pin').send({ pin: '1234', name, role });

  it('signs in by name and role and lists who is on shift', async () => {
    expect((await signIn()).body).toMatchObject({ valid: true, operator: { name: 'Juan Cruz', role: 'Operations' } });
    const other = request.agent(createApp(db, '1234'));
    await other.post('/api/verify-pin').send({ pin: '1234', name: 'Ana Reyes', role: 'Logistics' });
    const session = (await client.get('/api/session')).body;
    expect(session.operator).toMatchObject({ name: 'Juan Cruz', role: 'Operations' });
    expect(session.onShift.map((person: { name: string }) => person.name)).toEqual(['Ana Reyes', 'Juan Cruz']);
    expect((await request(createApp(db, '1234')).get('/api/session')).body).toEqual({ valid: false });
  });

  it('rejects an unusable name and keeps the name when the PIN is entered again for a delete', async () => {
    expect((await client.post('/api/verify-pin').send({ pin: '1234', name: '' })).status).toBe(400);
    await signIn('Ana Reyes', 'Planning');
    expect((await client.post('/api/verify-pin').send({ pin: '1234' })).body.operator).toEqual({ name: 'Ana Reyes', role: 'Planning' });
  });

  it('logs create, field-by-field update and delete with the author', async () => {
    await signIn();
    await client.post('/api/hazards').send(hazard);
    await client.put(`/api/hazards/${hazard.id}`).send({ version: 1, severity: 'Passable', notes: 'Cleared by DPWH', changeNote: 'Confirmed by radio' });
    await client.delete(`/api/hazards/${hazard.id}`);
    const log = (await client.get('/api/events')).body;
    expect(log.map((event: { action: string }) => event.action)).toEqual(['deleted', 'updated', 'created']);
    expect(log[1]).toMatchObject({ operator: 'Juan Cruz', role: 'Operations', recordTitle: 'Maharlika Highway', note: 'Confirmed by radio' });
    expect(log[1].changes).toEqual([{ field: 'severity', from: 'Not passable', to: 'Passable' }, { field: 'notes', from: '', to: 'Cleared by DPWH' }]);
    expect((await client.get(`/api/events?record=${hazard.id}&limit=1`)).body).toHaveLength(1);
  });

  it('writes no event for a stale update, so the log never shows a change that did not happen', async () => {
    await signIn();
    await client.post('/api/hazards').send(hazard);
    expect((await client.put(`/api/hazards/${hazard.id}`).send({ version: 7, severity: 'Passable' })).status).toBe(409);
    expect((await one<{ count: number }>(db, "SELECT COUNT(*) AS count FROM operations_events WHERE action = 'updated'"))?.count).toBe(0);
  });

  it('keeps the author and time of an edit made offline, and who was signed in when it synced', async () => {
    await signIn('Ana Reyes', 'Encoder');
    await client.post('/api/hazards').send({ ...hazard, editedBy: 'Ben Santos', editedAt: '2026-12-15T09:30:00Z' });
    const [event] = (await client.get('/api/events')).body;
    expect(event).toMatchObject({ operator: 'Ben Santos', at: '2026-12-15T09:30:00Z', signedInAs: 'Ana Reyes', role: null });
  });

  it('logs evacuation center occupancy changes', async () => {
    await signIn();
    const center = { id: '650e8400-e29b-41d4-a716-446655440000', name: 'Daet Elementary', type: 'school', capacity: 200, municipality: 'Daet', barangay: 'Bagasbas', coordinates: [122.98, 14.13], dateAdded: '2026-12-15T08:00:00Z' };
    await client.post('/api/evacuation-centers').send(center);
    await client.put(`/api/evacuation-centers/${center.id}`).send({ version: 1, status: 'open', personsNow: 40, personsCumulative: 40 });
    const [event] = (await client.get('/api/events')).body;
    expect(event.changes).toEqual([{ field: 'status', from: 'standby', to: 'open' }, { field: 'personsNow', from: 0, to: 40 }, { field: 'personsCumulative', from: 0, to: 40 }]);
  });

  it('starts new incidents as unconfirmed, logs status changes and stamps when the status changed', async () => {
    await signIn();
    const flood = { ...hazard, type: 'flood', severity: 'Severe' };
    await client.post('/api/hazards').send(flood);
    expect((await client.get('/api/hazards')).body[0]).toMatchObject({ status: 'reported' });
    await client.put(`/api/hazards/${hazard.id}`).send({ version: 1, status: 'resolved', editedAt: '2026-12-16T01:00:00Z' });
    const [row] = (await client.get('/api/hazards')).body;
    expect(row).toMatchObject({ status: 'resolved', statusUpdatedAt: '2026-12-16T01:00:00Z' });
    expect((await client.get('/api/events')).body[0].changes).toEqual([{ field: 'status', from: 'reported', to: 'resolved' }]);
    expect((await client.put(`/api/hazards/${hazard.id}`).send({ version: 2, status: 'closed' })).status).toBe(400);
  });

  it('gives roads no incident lifecycle', async () => {
    await signIn();
    await client.post('/api/hazards').send(hazard);
    expect((await client.get('/api/hazards')).body[0].status).toBe('active');
  });

  it('shows the log to signed-in staff only', async () => {
    expect((await client.get('/api/events')).status).toBe(401);
  });

  it('records a moved location without copying coordinates into the log', () => {
    expect(diffRecord({ geometry: '{"type":"Point","coordinates":[1,2]}' }, { geometry: { type: 'Point', coordinates: [1, 3] } }, ['geometry']))
      .toEqual([{ field: 'geometry', from: null, to: null }]);
    expect(diffRecord({ geometry: '{"type":"Point","coordinates":[1,2]}' }, { geometry: { type: 'Point', coordinates: [1, 2] } }, ['geometry'])).toEqual([]);
  });
});

describe('acknowledging severe and critical reports (C12)', () => {
  let db: Database;
  let client: ReturnType<typeof request.agent>;
  const flood = { ...hazard, type: 'flood', severity: 'Moderate', title: 'Flooding in Bagasbas' };
  beforeEach(async () => {
    db = await createDatabase(':memory:');
    client = request.agent(createApp(db, '1234'));
    await client.post('/api/verify-pin').send({ pin: '1234', name: 'Juan Cruz', role: 'Operations' });
  });
  afterEach(() => db.close());

  const ackState = () => one<{ acknowledgedAt: string | null; acknowledgedBy: string | null }>(db, 'SELECT acknowledgedAt, acknowledgedBy FROM hazards WHERE id = ?', hazard.id);

  it('acknowledges once for the whole room and logs who did it', async () => {
    await client.post('/api/hazards').send({ ...flood, severity: 'Critical' });
    expect((await ackState())?.acknowledgedAt).toBeNull();
    const first = await client.post(`/api/hazards/${hazard.id}/ack`).send({});
    expect(first.body).toMatchObject({ acknowledgedBy: 'Juan Cruz' });
    const again = await client.post(`/api/hazards/${hazard.id}/ack`).send({ editedBy: 'Ana Reyes' });
    expect(again.body).toEqual(first.body);
    expect((await one<{ count: number }>(db, "SELECT COUNT(*) AS count FROM operations_events WHERE action = 'acknowledged'"))?.count).toBe(1);
  });

  it('asks for acknowledgement again when a report is raised to Severe or Critical', async () => {
    await client.post('/api/hazards').send(flood);
    await client.post(`/api/hazards/${hazard.id}/ack`).send({});
    await client.put(`/api/hazards/${hazard.id}`).send({ version: 1, severity: 'Severe' });
    expect((await ackState())?.acknowledgedAt).toBeNull();
    await client.post(`/api/hazards/${hazard.id}/ack`).send({});
    await client.put(`/api/hazards/${hazard.id}`).send({ version: 2, severity: 'Moderate' });
    expect((await ackState())?.acknowledgedBy).toBe('Juan Cruz');
  });

  it('needs a session and an existing report', async () => {
    expect((await request(createApp(db, '1234')).post(`/api/hazards/${hazard.id}/ack`).send({})).status).toBe(401);
    expect((await client.post(`/api/hazards/${hazard.id}/ack`).send({})).status).toBe(404);
  });
});
