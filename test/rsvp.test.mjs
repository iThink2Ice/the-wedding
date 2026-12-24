import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import worker from '../worker.mjs';
import { normalizeName } from '../rsvp.mjs';

const origin = 'https://wedding.example';
const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'));
const headers = { origin, 'content-type': 'application/json' };

test('Portuguese lookup normalization', () => {
  assert.equal(normalizeName('  JOÃO   D’Água '), "joao d'agua");
  for (const bad of [12, 'João', 'A B', 'Sr. João', 'João %', 'Maria S.', 'a'.repeat(101)]) {
    assert.equal(normalizeName(bad), '');
  }
});

test('local Worker and D1 integration', async t => {
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: [config.main, './rsvp.mjs'].map(path => ({ type: 'ESModule', path })), compatibilityDate: config.compatibility_date,
    d1Databases: ['DB'],
    ratelimits: Object.fromEntries(config.ratelimits.map(({ name, namespace_id }) =>
      [name, { namespace_id, simple: { limit: 500, period: 60 } }])),
  }));
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('DB');
  const sql = query => db.prepare(query).run();
  const rows = async query => (await db.prepare(query).all()).results;
  for (const file of ['0001_rsvp', '0002_rsvp_sessions']) {
    const script = readFileSync('migrations/' + file + '.sql', 'utf8').replace(/^--.*$/gm,'');
    for (const s of script.split(';')) if (s.trim()) await sql(s);
  }
  await sql("INSERT INTO invitations VALUES ('I001',1),('I002',1),('I003',0)");
  await sql("INSERT INTO lookup_names VALUES ('joao silva','I001'),('luisa teste','I002'),('ana teste','I003')");
  await sql("INSERT INTO guests VALUES ('G001','I001','João Silva','Adulto'),('G002','I001','Maria','Criança'),('G003','I002','Luísa','Adulto'),('G004','I003','Ana','Adulto')");
  const post = (path, data, cookie = '', extra = {}) => mf.dispatchFetch(origin+'/api/rsvp/'+path, {
    method: 'POST', headers: { ...headers, cookie, ...extra }, body: JSON.stringify(data),
  });
  const lookup = (name = ' João  SILVA ') => post('lookup', { name });
  const session = async name => {
    const response = await lookup(name);
    assert.equal(response.status, 200);
    const cookie = response.headers.get('set-cookie');
    assert.match(cookie,/Secure; HttpOnly; SameSite=Strict/);
    assert.match(response.headers.get('cache-control'), /no-store/);
    const { members } = await response.json();
    return { cookie: cookie.split(';')[0], members };
  };
  const submit = (s, ...answers) => post('submit', { answers }, s.cookie);
  const answer = (s, i=0, attendance='yes', dietaryNotes='') =>
    ({ ref: s.members[i].ref, attendance, dietaryNotes });

  assert.equal((await mf.dispatchFetch(origin+'/api/iban')).status,503);
  assert.equal((await mf.dispatchFetch(origin+'/api/rsvp/lookup')).status,405);
  assert.equal((await post('lookup',{},'',{ origin:'https://other.example' })).status,403);
  assert.equal((await post('lookup',{},'',{'content-type':'text/plain'})).status,415);
  assert.equal((await lookup('a'.repeat(33000))).status,400);
  const unknown = await lookup('Nobody Here');
  assert.equal(unknown.status,404);
  const message = await unknown.text();
  for (const input of ['João','Ana Teste','João S','J% Silva']) {
    const r = await lookup(input);
    assert.equal(r.status,404);
    assert.equal(await r.text(), message);
  }
  const s = await session();
  const other = await session('Luisa Teste');
  assert.deepEqual(s.members.map(x=>x.name), ['João','Maria']);
  assert.deepEqual(Object.keys(s.members[0]).sort(), ['name','ref']);
  assert.equal((await post('submit',{})).status,401);
  for (const bad of [[],[answer(s),answer(s)],[answer(s,0,'maybe')],[answer(s,0,'no','notes')],
    [answer(s,0,'yes','a'.repeat(501))],[{...answer(s), guest_id:'G003'}]]) {
    assert.equal((await submit(s,...bad)).status,400);
  }
  assert.equal((await submit(s,answer(s),answer(other))).status,401);
  assert.deepEqual(await rows('SELECT * FROM responses'),[]);
  // Simulate a storage failure halfway through the batch. The same session must still work.
  await sql("CREATE TRIGGER fail_write BEFORE INSERT ON responses WHEN NEW.guest_id='G002' BEGIN SELECT RAISE(ABORT,'test'); END");
  assert.equal((await submit(s,answer(s),answer(s,1))).status,503);
  assert.deepEqual(await rows('SELECT * FROM responses'),[]);
  await sql('DROP TRIGGER fail_write');
  const first = await submit(s,answer(s,0,'yes',"Sem leite d'aveia"),answer(s,1,'no'));
  assert.equal(first.status,200);
  const ack = await first.text();
  assert.equal((await submit(s,answer(s))).status,401);
  for (const note of ["Sem leite d'aveia",'Changed','Changed']) {
    const retry = await session();
    assert.deepEqual(retry.members.map(x=>x.name), ['João','Maria']);
    assert.notEqual(retry.members[0].ref,s.members[0].ref);
    assert.equal(await (await submit(retry,answer(retry,0,'yes',note))).text(),ack);
  }
  assert.deepEqual(await rows('SELECT guest_id,attendance,dietary_notes FROM responses ORDER BY guest_id'),[
    { guest_id:'G001', attendance:'yes', dietary_notes:"Sem leite d'aveia" },
    { guest_id:'G002', attendance:'no', dietary_notes:'' },
  ]);
  assert.deepEqual(await rows('SELECT guest_id, proposed_notes FROM pending_rsvp_reviews'),
    [{guest_id:'G001',proposed_notes:'Changed'}]);
  const race = await Promise.all([submit(other,answer(other)),submit(other,answer(other,0,'no'))]);
  assert.deepEqual(race.map(r=>r.status).sort(),[200,401]);
  const old = await session();
  await sql('UPDATE rsvp_sessions SET expires=0');
  assert.equal((await submit(old,answer(old))).status,401);
  const disabled = await session();
  await sql("UPDATE invitations SET enabled=0 WHERE invitation_id='I001'");
  assert.equal((await submit(disabled,answer(disabled))).status,401);
  assert.equal((await rows('SELECT * FROM pending_rsvp_reviews')).length,1);
});

test('rate limit and challenge fail closed', async () => {
  const limit = success => ({ limit:async()=>({success}) });
  const request = () => new Request(origin+'/api/rsvp/lookup',{ method:'POST',headers,body:'{"name":"Ana Teste"}' });
  const env = { RSVP_LIMIT:limit(false), RSVP_CHALLENGE:limit(false) };
  assert.equal((await worker.fetch(request(),env)).status,429);
  env.RSVP_LIMIT=limit(true);
  assert.equal((await worker.fetch(request(),env)).status,429);
  env.TURNSTILE_SECRET='fake';
  assert.equal((await worker.fetch(request(),env)).status,403);
});

test('challenge verification is bound to this hostname and action', async t => {
  const valid = { success: true, action: 'rsvp_lookup', hostname: 'wedding.example' };
  let result;
  const verify = t.mock.method(globalThis, 'fetch', async () => Response.json(result));
  const env = {
    RSVP_LIMIT: { limit: async () => ({ success:true }) },
    RSVP_CHALLENGE: { limit: async () => ({ success:false }) },
    TURNSTILE_SECRET:'fake',
    DB: { prepare: () => ({ bind: () => ({ all: async () => ({ results:[] }) }) }) },
  };
  const lookup = () => worker.fetch(new Request(origin+'/api/rsvp/lookup', {
    method:'POST', headers, body:JSON.stringify({name:'Ana Teste',turnstileToken:'test'}),
  }),env);
  for (const bad of [{success:false},{action:'wrong'},{hostname:'other.example'}]) {
    result = {...valid,...bad};
    assert.equal((await lookup()).status,403);
  }
  result = valid;
  assert.equal((await lookup()).status,404);
  assert.equal(verify.mock.callCount(),4);
});
