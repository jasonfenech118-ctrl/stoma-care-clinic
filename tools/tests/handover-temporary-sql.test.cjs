// sql/add-handover-temporary-patients.sql in a throwaway database (PGlite): people on
// the Handover who are not in the registry, signed by the server. Synthetic data only.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const sql=fs.readFileSync(path.join(__dirname,'../../sql/add-handover-temporary-patients.sql'),'utf8');
const id=n=>String(n).padStart(8,'0')+'-0000-4000-8000-000000000000',NURSE=id(91),COLLEAGUE=id(92),T='public.handover_temporary_patients';
let db,seq=100;
// As the app calls it: the signed-in role, with the login's id and email.
async function as(uid,email,run,{role='authenticated',anonymous=false}={}){
  await db.query("select set_config('test.uid',$1,false),set_config('test.email',$2,false),set_config('test.anon',$3,false)",[uid,email,String(anonymous)]);
  await db.exec('set role '+role);try{return await run();}finally{await db.exec('reset role');}
}
const nurse=run=>as(NURSE,'staff.nurse-one@example.test',run),colleague=run=>as(COLLEAGUE,'colleague@example.test',run);
const add=async values=>{const row={id:id(++seq),surname:'Visitor',...values},k=Object.keys(row);
  return (await db.query(`insert into ${T}(${k.join(',')}) values(${k.map((_,i)=>'$'+(i+1)).join(',')}) returning *`,k.map(x=>row[x]))).rows[0];};
const change=async(rowId,values)=>{const k=Object.keys(values);
  return (await db.query(`update ${T} set ${k.map((x,i)=>x+'=$'+(i+2)).join(',')} where id=$1 returning *`,[rowId,...k.map(x=>values[x])])).rows[0];};
const now=x=>Math.abs(Date.now()-new Date(x))<60000;
const schema=`create schema auth;create role anon;create role authenticated;grant usage on schema public,auth to anon,authenticated;
    alter default privileges in schema public grant all on tables to anon,authenticated;
    alter default privileges in schema public grant execute on functions to anon,authenticated;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('email',current_setting('test.email',true),'is_anonymous',coalesce(nullif(current_setting('test.anon',true),''),'false')::boolean)$$;
    create table patients(id uuid primary key,first_name text,surname text,id_card text);`;
test.before(async()=>{
  db=new PGlite();await db.exec(schema);await db.query("insert into patients values($1,'Alex','Sample','1000001M')",[id(1)]);
  await db.exec(sql);await db.exec(sql);   // safe to run again
});
test.beforeEach(async()=>{await db.exec('reset role;truncate '+T);});
test.after(async()=>db.close());

test('one block, one command per line, a table of its own, and nothing already in the database is touched',async()=>{
  const commands=sql.split('\n').filter(l=>l.trim()&&!l.startsWith('--'));
  commands.forEach(l=>assert.match(l,/;$/,'a command runs over the end of its line: '+l.slice(0,70)));
  assert.doesNotMatch(sql.replace(/^--.*$/gm,''),/\b(?:alter|drop) table (?:if exists )?public\.(?!handover_temporary_patients)|\bdelete from\b|\btruncate\b|\bupdate public\.|public\.patients\b/i);
  const links=await db.query("select count(*)::int n from pg_constraint where contype='f' and conrelid=$1::regclass",[T]);
  assert.equal(links.rows[0].n,0,'no link to the registry');
  await nurse(()=>add({first_name:'Test',ward:'SW4'}));
  assert.deepEqual((await db.query('select surname from patients')).rows,[{surname:'Sample'}],'the registry is as it was');
});

test('a row is signed and timed by the server, whatever the page sends, and tidied as the Handover shows it',async()=>{
  const r=await nurse(()=>add({surname:' Visitor ',first_name:' Test ',id_card:' 9000001m ',ward:' sw4 ',bed:' 12 ',notes:'\n Two-piece, 57 mm.  \n',created_by_name:'Someone Else',created_by_email:'other@example.test',created_by:COLLEAGUE,created_at:'2020-01-01',updated_by_name:'Someone Else',removed_at:'2020-01-01',removed_reason:'taken_off'}));
  assert.deepEqual([r.surname,r.first_name,r.id_card,r.ward,r.bed,r.notes],['Visitor','Test','9000001M','SW4','12','Two-piece, 57 mm.']);
  assert.deepEqual([r.created_by_name,r.created_by_email,r.created_by,r.updated_by_name],['Staff Nurse One','staff.nurse-one@example.test',NURSE,'Staff Nurse One']);
  assert.ok(now(r.created_at));assert.deepEqual([r.removed_at,r.removed_by_name,r.removed_reason],[null,'',''],'a new row is on the Handover');
  await assert.rejects(nurse(()=>add({surname:'   '})),/check constraint/,'a surname is needed');
  await assert.rejects(nurse(()=>add({notes:'x'.repeat(8001)})),/check constraint/);
});

test('any nurse can correct a row; who added it, and when, stays',async()=>{
  const a=await nurse(()=>add({ward:'SW4'})),b=await colleague(()=>change(a.id,{ward:'mw5',bed:'3',notes:'Moved',created_by_name:'Someone Else',created_at:'2020-01-01',id:id(999)}));
  assert.deepEqual([b.id,b.ward,b.bed,b.notes],[a.id,'MW5','3','Moved']);assert.deepEqual([b.created_by_name,b.created_by_email,String(b.created_at)],['Staff Nurse One','staff.nurse-one@example.test',String(a.created_at)]);
  assert.equal(b.updated_by_name,'Colleague');assert.ok(new Date(b.updated_at)>=new Date(a.updated_at));
});

test('taken off: kept, with who and when from the server; put back again; the first reason stays',async()=>{
  const a=await nurse(()=>add({ward:'SW4'})),off=await colleague(()=>change(a.id,{removed_at:'2020-01-01',removed_by_name:'Someone Else'}));
  assert.ok(now(off.removed_at));assert.deepEqual([off.removed_by_name,off.removed_reason],['Colleague','taken_off']);
  const later=await nurse(()=>change(a.id,{notes:'Late',removed_at:new Date().toISOString(),removed_reason:'registered'}));
  assert.deepEqual([String(later.removed_at),later.removed_by_name,later.removed_reason],[String(off.removed_at),'Colleague','taken_off']);
  const back=await nurse(()=>change(a.id,{removed_at:null}));assert.deepEqual([back.removed_at,back.removed_by_name,back.removed_reason],[null,'','']);
  const reg=await nurse(()=>change(a.id,{removed_at:new Date().toISOString(),removed_reason:'registered'}));assert.deepEqual([reg.removed_by_name,reg.removed_reason],['Staff Nurse One','registered']);
  assert.equal((await db.query('select count(*)::int n from '+T)).rows[0].n,1,'nothing was deleted');
  await nurse(()=>change(a.id,{removed_at:null}));await assert.rejects(nurse(()=>change(a.id,{removed_at:new Date().toISOString(),removed_reason:'other'})),/check constraint/);
});

test('only signed-in staff can read, add or change; nobody can delete',async()=>{
  const a=await nurse(()=>add({ward:'SW4'})),all=()=>db.query('select * from '+T);
  await assert.rejects(nurse(()=>db.query('delete from '+T)),/permission denied/);
  await assert.rejects(as('','',all,{role:'anon'}),/permission denied/);await assert.rejects(as('','',()=>add({}),{role:'anon'}),/permission denied/);
  await assert.rejects(as('','',()=>add({})),/Sign in to change/);await assert.rejects(as(NURSE,'',()=>add({})),/Sign in to change/,'a session with no email cannot sign');
  await assert.rejects(as(NURSE,'guest@example.test',()=>add({}),{anonymous:true}),/Sign in to change/);
  assert.equal((await as(NURSE,'guest@example.test',all,{anonymous:true})).rows.length,0);assert.equal(await as(NURSE,'guest@example.test',()=>change(a.id,{notes:'x'}),{anonymous:true}),undefined);
  assert.equal((await colleague(all)).rows.length,1,'a colleague reads it');
  const t=await db.query("select grantee,privilege_type p from information_schema.table_privileges where table_name='handover_temporary_patients' and grantee in ('anon','authenticated','PUBLIC') order by 2");
  assert.deepEqual(t.rows,[{grantee:'authenticated',p:'INSERT'},{grantee:'authenticated',p:'SELECT'},{grantee:'authenticated',p:'UPDATE'}]);
});

test('the same request sent twice never adds the person twice',async()=>{
  await nurse(()=>add({id:id(500)}));await assert.rejects(nurse(()=>add({id:id(500)})),e=>e.code==='23505');
  assert.equal((await db.query('select count(*)::int n from '+T)).rows[0].n,1);
});

test('live updates: the trigger is added only where the clinic already has them, and sends no patient details',async()=>{
  const has=async()=>(await db.query("select count(*)::int n from pg_trigger where tgname='clinic_realtime_changed'")).rows[0].n;assert.equal(await has(),0);
  await db.exec(`create schema clinic_private;create table sent(t text);
    create function clinic_private.notify_realtime() returns trigger language plpgsql security definer set search_path='' as $$begin insert into public.sent values(tg_table_name);return null;end$$;`);
  await db.exec(sql);await db.exec(sql);assert.equal(await has(),1);
  const a=await nurse(()=>add({}));await nurse(()=>change(a.id,{bed:'4'}));
  assert.deepEqual((await db.query('select t from sent')).rows,[{t:'handover_temporary_patients'},{t:'handover_temporary_patients'}]);
});

test('the audit trail shows who added, changed and took off a temporary patient, without the note',async t=>{
  const d=new PGlite();t.after(()=>d.close());
  await d.exec(schema+`create schema private;grant usage on schema private to authenticated;create function private.is_clinic_member() returns boolean language sql stable as $$select auth.uid() is not null$$;
    create table public.audit_log(id uuid primary key default gen_random_uuid(),at timestamptz default clock_timestamp(),actor text,actor_email text,action text,entity text,entity_id text,patient_id text,patient_name text,summary text,details jsonb);`);
  await d.exec(fs.readFileSync(path.join(__dirname,'../../sql/add-audit-restore.sql'),'utf8'));await d.exec(sql);await d.exec(sql);
  await d.query("select set_config('test.uid',$1,false),set_config('test.email','colleague@example.test',false)",[COLLEAGUE]);await d.exec('set role authenticated');
  await d.query(`insert into ${T}(id,surname,first_name,ward,notes) values($1,'Visitor','Test','SW4','Private note')`,[id(1)]);
  await d.query(`update ${T} set removed_at=now() where id=$1`,[id(1)]);await d.exec('reset role');
  const log=(await d.query('select * from audit_log order by at')).rows;
  assert.deepEqual(log.map(r=>[r.summary,r.patient_name,r.actor_email]),[['Added handover temporary patients','Test Visitor','colleague@example.test'],['Edited handover temporary patients','Test Visitor','colleague@example.test']]);
  assert.doesNotMatch(JSON.stringify(log),/Private note/);
});
