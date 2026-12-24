import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp, createDatabase } from '../../server';
import { one, type Database } from './database';

const hazard = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  type: 'flood',
  severity: 'Moderate',
  title: 'Test Hazard',
  municipality: 'Daet',
  barangay: 'Bagasbas',
  notes: '',
  geometry: { type: 'Point', coordinates: [122.98, 14.13] },
  dateAdded: '2026-04-15T08:00:00Z',
};

describe('production API', () => {
  let db: Database;
  let client: ReturnType<typeof request.agent>;

  beforeEach(async () => {
    db = await createDatabase(':memory:');
    client = request.agent(createApp(db, '1234'));
  });

  afterEach(() => db.close());

  const authorize = async () => {
    const response = await client.post('/api/verify-pin').send({ pin: '1234' });
    expect(response.status).toBe(200);
  };

  it('protects every operational mutation with an authenticated session', async () => {
    expect((await client.post('/api/hazards').send(hazard)).status).toBe(401);
    expect((await client.put(`/api/hazards/${hazard.id}`).send({ severity: 'Severe' })).status).toBe(401);
    expect((await client.delete(`/api/hazards/${hazard.id}`)).status).toBe(401);
    expect((await client.post('/api/evacuation-centers').send({})).status).toBe(401);
  });

  it('creates valid hazards, rejects duplicates, and records the mutation', async () => {
    await authorize();
    expect((await client.post('/api/hazards').send(hazard)).status).toBe(201);
    expect((await client.post('/api/hazards').send(hazard)).status).toBe(409);
    expect((await client.get('/api/hazards')).body).toHaveLength(1);
    expect((await one<{ count: number }>(db, "SELECT COUNT(*) AS count FROM operations_audit WHERE path = '/api/hazards'"))?.count).toBe(1);
  });

  it('resolves and reopens an incident, and records what changed for operators only', async () => {
    await authorize();
    const url = '/api/hazards/' + hazard.id, resolvedAt = '2026-04-16T08:00:00.000Z';
    await client.post('/api/hazards').send(hazard);
    expect((await client.put(url).send({ version: 1, resolvedAt })).status).toBe(200);
    expect((await client.get('/api/hazards')).body[0].resolvedAt).toBe(resolvedAt);
    // An older client that does not know the field must not reopen the incident.
    expect((await client.put(url).send({ version: 2, severity: 'Severe', notes: 'Private detail' })).status).toBe(200);
    expect((await client.get('/api/hazards')).body[0].resolvedAt).toBe(resolvedAt);
    expect((await client.put(url).send({ ...hazard, version: 3, severity: 'Severe', notes: 'Private detail', resolvedAt: null })).status).toBe(200);
    expect((await client.get('/api/hazards')).body[0].resolvedAt).toBeNull();

    const history = (await client.get(url + '/history')).body;
    expect(history.map((entry: { version: number; changes: unknown }) => [entry.version, entry.changes])).toEqual([
      [4, [{ field: 'resolvedAt', from: resolvedAt, to: null }]],
      [3, [{ field: 'severity', from: 'Moderate', to: 'Severe' }, { field: 'notes' }]],
      [2, [{ field: 'resolvedAt', from: null, to: resolvedAt }]],
    ]);
    expect(JSON.stringify(history)).not.toContain('Private detail');
    expect((await request(createApp(db, '1234')).get(url + '/history')).status).toBe(401);
    expect((await client.delete(url)).status).toBe(200);
    expect((await client.get(url + '/history')).body).toEqual([]);
  });

  it('refuses to resolve a road or a resource pin', async () => {
    await authorize();
    const resolvedAt = '2026-04-16T08:00:00.000Z';
    expect((await client.post('/api/hazards').send({ ...hazard, type: 'road', severity: 'Not passable', resolvedAt })).status).toBe(400);
    expect((await client.post('/api/hazards').send({ ...hazard, type: 'resource', symbolKey: 'ambulance', severity: 'Not applicable', resolvedAt })).status).toBe(400);
    expect((await client.post('/api/hazards').send({ ...hazard, resolvedAt: 'yesterday' })).status).toBe(400);
  });

  it('persists, updates and clears pin symbols while rejecting unknown symbols', async () => {
    await authorize();
    expect((await client.post('/api/hazards').send({...hazard,symbolKey:'unknown'})).status).toBe(400);
    expect((await client.post('/api/hazards').send({...hazard,symbolKey:'ambulance'})).status).toBe(201);
    expect((await client.get('/api/hazards')).body[0].symbolKey).toBe('ambulance');
    expect((await client.put('/api/hazards/'+hazard.id).send({version:1,symbolKey:'eoc'})).status).toBe(200);
    expect((await client.put('/api/hazards/'+hazard.id).send({version:2,title:'Updated title'})).status).toBe(200);
    expect((await client.get('/api/hazards')).body[0].symbolKey).toBe('eoc');
    expect((await client.put('/api/hazards/'+hazard.id).send({version:3,symbolKey:'<script>'})).status).toBe(400);
    expect((await client.put('/api/hazards/'+hazard.id).send({version:3,symbolKey:null})).status).toBe(200);
    expect((await client.get('/api/hazards')).body[0].symbolKey).toBeNull();
  });

  it('validates standalone resource pins on creation and partial updates', async () => {
    await authorize();
    const resource={...hazard,type:'resource',severity:'Not applicable',symbolKey:'ambulance',affectedPopulation:null};
    expect((await client.post('/api/hazards').send({...resource,symbolKey:null})).status).toBe(400);
    expect((await client.post('/api/hazards').send({...resource,affectedPopulation:10})).status).toBe(400);
    expect((await client.post('/api/hazards').send({...resource,severity:'Moderate'})).status).toBe(400);
    expect((await client.post('/api/hazards').send({...hazard,severity:'Not applicable'})).status).toBe(400);
    expect((await client.post('/api/hazards').send(resource)).status).toBe(201);
    expect((await client.put('/api/hazards/'+hazard.id).send({version:1,symbolKey:null})).status).toBe(400);
    expect((await client.put('/api/hazards/'+hazard.id).send({version:1,geometry:{type:'LineString',coordinates:[[123,14],[123.1,14.1]]}})).status).toBe(400);
    expect((await client.put('/api/hazards/'+hazard.id).send({version:1,affectedPopulation:10})).status).toBe(400);
    expect((await client.put('/api/hazards/'+hazard.id).send({version:1,symbolKey:'eoc',title:'Command post'})).status).toBe(200);
    expect((await client.get('/api/hazards')).body[0]).toMatchObject({type:'resource',symbolKey:'eoc',title:'Command post',affectedPopulation:null});
  });

  it('keeps road status apart from incident severity', async () => {
    await authorize();
    const road={...hazard,type:'road',severity:'Not passable',affectedPopulation:null,geometry:{type:'LineString',coordinates:[[123,14],[123.1,14.1]]}};
    expect((await client.post('/api/hazards').send({...road,severity:'Moderate'})).status).toBe(400);
    expect((await client.post('/api/hazards').send({...hazard,severity:'Passable'})).status).toBe(400);
    expect((await client.post('/api/hazards').send(road)).status).toBe(201);
    expect((await client.put('/api/hazards/'+hazard.id).send({version:1,severity:'Passable'})).status).toBe(200);
    expect((await client.get('/api/hazards')).body[0]).toMatchObject({type:'road',severity:'Passable'});
  });

  it('rejects missing dates and malformed geometry at the trust boundary', async () => {
    await authorize();
    const { dateAdded: _, ...missingDate } = hazard;
    expect((await client.post('/api/hazards').send(missingDate)).status).toBe(400);
    expect((await client.post('/api/hazards').send({ ...hazard, geometry: { type: 'Point', coordinates: [999, 999] } })).status).toBe(400);
    expect((await client.post('/api/hazards').set('Content-Type', 'application/json').send('{')).status).toBe(400);
  });

  it('rejects stale updates instead of overwriting newer operational data', async () => {
    await authorize();
    await client.post('/api/hazards').send(hazard);
    const updated = await client.put(`/api/hazards/${hazard.id}`).send({ severity: 'Severe', version: 1 });
    expect(updated.body.version).toBe(2);
    const stale = await client.put(`/api/hazards/${hazard.id}`).send({ severity: 'Critical', version: 1 });
    expect(stale.status).toBe(409);
    expect((await client.put(`/api/hazards/${hazard.id}`).send({ severity: 'Critical' })).status).toBe(400);
    expect(stale.body.current.severity).toBe('Severe');
  });

  it('rate-limits repeated PIN guesses', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) expect((await client.post('/api/verify-pin').set('X-Forwarded-For', '203.0.113.1').send({ pin: '0000' })).status).toBe(401);
    expect((await client.post('/api/verify-pin').set('X-Forwarded-For', '203.0.113.1').send({ pin: '0000' })).status).toBe(429);
    expect((await client.post('/api/verify-pin').set('X-Forwarded-For', '203.0.113.2').send({ pin: '0000' })).status).toBe(401);
    expect((await one<{ count: number }>(db, "SELECT COUNT(*) AS count FROM operations_audit WHERE path LIKE '/api/verify-pin:%'"))?.count).toBe(7);
  });

  it('uses the authenticated session—not a raw PIN header—for center deletion', async () => {
    const center = { id: crypto.randomUUID(), name: 'School', type: 'school', capacity: 100, municipality: 'Daet', barangay: 'Centro', coordinates: [122.98, 14.13], dateAdded: new Date().toISOString() };
    await authorize();
    expect((await client.post('/api/evacuation-centers').send(center)).status).toBe(201);
    expect((await client.delete(`/api/evacuation-centers/${center.id}`)).status).toBe(200);
  });

  it('defaults new centers to standby and keeps cumulative occupancy at or above current', async () => {
    const center = { id: crypto.randomUUID(), name: 'School', type: 'school', capacity: 100, coordinates: [122.98, 14.13], dateAdded: new Date().toISOString() };
    await authorize();
    expect((await client.post('/api/evacuation-centers').send(center)).status).toBe(201);
    expect((await client.get('/api/evacuation-centers')).body[0]).toMatchObject({ status: 'standby', personsNow: 0, personsCumulative: 0 });
    expect((await client.put(`/api/evacuation-centers/${center.id}`).send({ version: 1, personsNow: 40, personsCumulative: 30 })).status).toBe(400);
    expect((await client.put(`/api/evacuation-centers/${center.id}`).send({ version: 1, status: 'open', familiesNow: 10, personsNow: 40, familiesCumulative: 12, personsCumulative: 55 })).status).toBe(200);
    expect((await client.get('/api/evacuation-centers')).body[0]).toMatchObject({ status: 'open', familiesNow: 10, personsNow: 40, familiesCumulative: 12, personsCumulative: 55, version: 2 });
  });
});

it('validates population estimates and persists nullable population and its basis through optimistic updates', async()=>{
  const db=await createDatabase(':memory:');
  try {
    const client=request.agent(createApp(db,'2468'));
    expect((await client.get('/api/reference/population/Daet')).status).toBe(401);
    expect((await client.post('/api/reference/population-exposure').send({})).status).toBe(401);
    await client.post('/api/verify-pin').send({pin:'2468'});
    expect((await client.get('/api/reference/population/Unknown')).status).toBe(404);
    expect((await client.post('/api/reference/population-exposure').send({geometry:hazard.geometry})).status).toBe(400);
    expect((await client.post('/api/hazards').send({...hazard,barangay:'Angas'})).status).toBe(400);
    expect((await client.post('/api/hazards').send({...hazard,affectedPopulation:-1})).status).toBe(400);
    expect((await client.post('/api/hazards').send({...hazard,type:'rain_induced_landslide',affectedPopulation:0})).status).toBe(201);
    expect((await client.get('/api/hazards')).body[0].affectedPopulation).toBe(0);
    expect((await client.put('/api/hazards/'+hazard.id).send({version:1,affectedPopulation:52,affectedPopulationBasis:'population_estimate'})).status).toBe(200);
    expect((await client.get('/api/hazards')).body[0]).toMatchObject({affectedPopulation:52,affectedPopulationBasis:'population_estimate'});
    expect((await client.put('/api/hazards/'+hazard.id).send({version:2,municipality:'Basud'})).status).toBe(400);
    expect((await client.put('/api/hazards/'+hazard.id).send({version:2,affectedPopulation:null})).status).toBe(200);
    expect((await client.get('/api/hazards')).body[0].affectedPopulation).toBeNull();
  } finally {db.close();}
});

it('invalidates stored population estimates when an API client changes the incident geometry',async()=>{
  const db=await createDatabase(':memory:');
  try{
    const client=request.agent(createApp(db,'2468'));
    await client.post('/api/verify-pin').send({pin:'2468'});
    await client.post('/api/hazards').send({...hazard,affectedPopulation:123,affectedPopulationBasis:'population_estimate'});
    expect((await client.put('/api/hazards/'+hazard.id).send({version:1,geometry:{type:'Point',coordinates:[123,14]}})).status).toBe(200);
    expect((await client.get('/api/hazards')).body[0]).toMatchObject({affectedPopulation:null,affectedPopulationBasis:'reported'});
  }finally{db.close();}
});

it('upgrades an older database even when two servers start on it at once',async()=>{
  const folder=mkdtempSync(path.join(tmpdir(),'cnpdrrmo-')),url='file:'+path.join(folder,'old.db');
  try{
    const old=await createDatabase(url);
    await old.execute('ALTER TABLE hazards DROP COLUMN resolvedAt');
    old.close();
    const servers=await Promise.all([createDatabase(url),createDatabase(url)]);
    const columns=(await servers[0].execute('PRAGMA table_info(hazards)')).rows.map(row=>row.name);
    expect(columns).toContain('resolvedAt');
    servers.forEach(server=>server.close());
  }finally{rmSync(folder,{recursive:true,force:true});}
});
