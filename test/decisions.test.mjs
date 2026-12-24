import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Miniflare,convertV4MiniflareOptions } from 'miniflare';

test('Private Sheets decisions and history on local D1',async t=>{
  const read='a'.repeat(64), write='b'.repeat(64);
  const mf=new Miniflare(convertV4MiniflareOptions({
    modules:[{type:'ESModule',path:'./sheets/export.mjs'}], compatibilityDate:'2026-11-28',
    d1Databases:['DB'],bindings:{SYNC_KEY:read,DECISION_KEY:write}
  }));
  t.after(()=>mf.dispose());
  const db=await mf.getD1Database('DB');
  const sql=s=>db.prepare(s).run();
  for(const name of ['0001_rsvp','0002_rsvp_sessions','0003_rsvp_decisions']){
    const script=readFileSync('migrations/'+name+'.sql','utf8').replace(/^--.*$/gm,'');
    const [ddl,trigger]=script.split('CREATE TRIGGER');
    for(const s of ddl.split(';')) if(s.trim())await sql(s);
    if(trigger)await sql('CREATE TRIGGER'+trigger);
  }
  await sql("INSERT INTO invitations VALUES ('TEST-PHONE',1)");
  await sql("INSERT INTO guests VALUES ('A','TEST-PHONE','Ana','Adulto'),('B','TEST-PHONE','Rui','Adulto')");
  await sql("INSERT INTO responses(guest_id,attendance,dietary_notes) VALUES ('A','yes','original'),('B','no','')");
  await sql("INSERT INTO response_conflicts(guest_id,proposed_attendance,proposed_notes) VALUES ('A','yes',''),('B','yes','new'),('B','yes','other')");
  const call=(path,key,data)=>mf.dispatchFetch('https://test.example/'+path,{
    method:data?'POST':'GET',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(data)
  });
  const snapshot=async()=> (await call('snapshot',read)).json();
  const accept={id:2,guest_id:'B',revision:1,action:'accept'};
  assert.equal((await call('resolve',read,accept)).status,404);
  assert.equal((await call('snapshot',write)).status,404);
  assert.equal((await call('verify',write,{})).status,200);
  assert.equal((await call('resolve',write,{...accept,guest_id:'A'})).status,409);
  assert.equal((await call('resolve',write,{...accept,action:'edit'})).status,400);
  assert.equal((await snapshot()).reviews.length,3);
  assert.equal((await call('resolve',write,{id:1,guest_id:'A',revision:1,action:'keep'})).status,200);
  const attempts=await Promise.all([call('resolve',write,accept),call('resolve',write,accept)]);
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409]);
  assert.equal((await call('resolve',write,{...accept,id:3})).status,409);
  const result=await snapshot();
  assert.equal(result.history.length,2);
  assert.equal(result.history.find(h=>h.action==='accept').previous_attendance,'no');
  assert.equal(result.history.find(h=>h.action==='keep').previous_notes,'original');
  assert.equal(result.reviews.length,1);
  assert.equal(result.reviews[0].revision,2);
  assert.deepEqual(result.tests.map(t=>[t.attendance,t.dietary_notes]),[['yes','original'],['yes','new']]);
  assert.deepEqual(result.replies,[]);
});
