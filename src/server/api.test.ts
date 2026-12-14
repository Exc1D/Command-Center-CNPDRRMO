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

  it('lets polling clients revalidate the record lists with ETags', async () => {
    for (const path of ['/api/hazards', '/api/evacuation-centers']) {
      const first = await client.get(path);
      expect(first.headers['cache-control']).toBe('no-cache');
      expect(first.headers.etag).toBeTruthy();
      expect((await client.get(path).set('If-None-Match', first.headers.etag)).status).toBe(304);
    }
  });

  it('rate-limits repeated PIN guesses', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) expect((await client.post('/api/verify-pin').set('X-Forwarded-For', '203.0.113.1').send({ pin: '0000' })).status).toBe(401);
    expect((await client.post('/api/verify-pin').set('X-Forwarded-For', '203.0.113.1').send({ pin: '0000' })).status).toBe(429);
    expect((await client.post('/api/verify-pin').set('X-Forwarded-For', '203.0.113.2').send({ pin: '0000' })).status).toBe(401);
    expect((await one<{ count: number }>(db, "SELECT COUNT(*) AS count FROM operations_audit WHERE path LIKE '/api/verify-pin:%'"))?.count).toBe(7);
  });

  it('uses the authenticated session—not a raw PIN header—for center deletion', async () => {
    const center = { id: crypto.randomUUID(), name: 'School', type: 'school', capacity: 100, municipality: 'Daet', barangay: 'Bagasbas', coordinates: [122.98, 14.13], dateAdded: new Date().toISOString() };
    await authorize();
    expect((await client.post('/api/evacuation-centers').send(center)).status).toBe(201);
    expect((await client.delete(`/api/evacuation-centers/${center.id}`)).status).toBe(200);
  });

  it('defaults new centers to standby and keeps cumulative occupancy at or above current', async () => {
    const center = { id: crypto.randomUUID(), name: 'School', type: 'school', capacity: 100, municipality: 'Daet', barangay: 'Bagasbas', coordinates: [122.98, 14.13], dateAdded: new Date().toISOString() };
    await authorize();
    expect((await client.post('/api/evacuation-centers').send(center)).status).toBe(201);
    expect((await client.get('/api/evacuation-centers')).body[0]).toMatchObject({ status: 'standby', personsNow: 0, personsCumulative: 0 });
    expect((await client.put(`/api/evacuation-centers/${center.id}`).send({ version: 1, personsNow: 40, personsCumulative: 30 })).status).toBe(400);
    expect((await client.put(`/api/evacuation-centers/${center.id}`).send({ version: 1, status: 'open', familiesNow: 10, personsNow: 40, familiesCumulative: 12, personsCumulative: 55 })).status).toBe(200);
    expect((await client.get('/api/evacuation-centers')).body[0]).toMatchObject({ status: 'open', familiesNow: 10, personsNow: 40, familiesCumulative: 12, personsCumulative: 55, version: 2 });
  });

  it('stores evacuation-center locations from the reference list and checks only changed locations on update', async () => {
    await authorize();
    const center = { id: crypto.randomUUID(), name: 'School', type: 'school', capacity: 100, municipality: 'daet ', barangay: 'bagasbas', coordinates: [122.98, 14.13], dateAdded: new Date().toISOString() };
    expect((await client.post('/api/evacuation-centers').send({ ...center, id: crypto.randomUUID(), barangay: 'Centro' })).status).toBe(400);
    expect((await client.post('/api/evacuation-centers').send({ ...center, id: crypto.randomUUID(), municipality: undefined, barangay: undefined })).status).toBe(400);
    expect((await client.post('/api/evacuation-centers').send(center)).status).toBe(201);
    expect((await client.get('/api/evacuation-centers')).body[0]).toMatchObject({ municipality: 'Daet', barangay: 'Bagasbas' });
    expect((await client.put(`/api/evacuation-centers/${center.id}`).send({ version: 1, municipality: 'Daet', barangay: 'Nowhere' })).status).toBe(400);
    expect((await client.put(`/api/evacuation-centers/${center.id}`).send({ version: 1, barangay: 'alawihao' })).status).toBe(200);
    expect((await client.get('/api/evacuation-centers')).body[0]).toMatchObject({ municipality: 'Daet', barangay: 'Alawihao', version: 2 });

    // A center saved before the location list was enforced keeps its text when only occupancy changes.
    const legacyId = crypto.randomUUID();
    await db.execute({ sql: "INSERT INTO evacuation_centers (id, name, type, capacity, municipality, barangay, coordinates, dateAdded) VALUES (?, 'Old hall', 'other', 50, 'Daet Capital', 'Poblacion', '[122.98,14.13]', ?)", args: [legacyId, new Date().toISOString()] });
    expect((await client.put(`/api/evacuation-centers/${legacyId}`).send({ version: 1, municipality: 'Daet Capital', barangay: 'Poblacion', status: 'open', personsNow: 5, personsCumulative: 5 })).status).toBe(200);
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
