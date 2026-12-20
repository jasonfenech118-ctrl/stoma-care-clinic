// sql/connect-live.sql in PGlite, with real row-level security: only Jason until
// the rollout switch allows members; pilot vs all; read-only auditor; CommCare roles
// refused; optimistic version lock; append-only audit; idempotent.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const root=path.join(__dirname,'../..');
const sql=fs.readFileSync(path.join(root,'sql/connect-live.sql'),'utf8').replace(/^notify .*$/m,'');
const JASON='dd084e24-e851-4243-883d-f6404299585c',NURSE='00000000-0000-0000-0000-0000000000a1',AUD='00000000-0000-0000-0000-0000000000a2',OTHER='00000000-0000-0000-0000-0000000000a3';
const PT='10000000-0000-0000-0000-000000000001',EP='20000000-0000-0000-0000-000000000001';
let db;
async function as(uid,fn){await db.exec(`RESET ROLE; SELECT set_config('test.uid','${uid}',false); SET ROLE authenticated;`);try{return await fn();}finally{await db.exec('RESET ROLE;');}}
const q=(s,p)=>db.query(s,p);
test.before(async()=>{
  db=new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text);
    INSERT INTO auth.users VALUES ('${JASON}','jason@example.test'),('${NURSE}','nurse@example.test'),('${AUD}','aud@example.test'),('${OTHER}','other@example.test');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
    GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
    CREATE TABLE public.patients(id uuid PRIMARY KEY,first_name text);
    INSERT INTO patients VALUES ('${PT}','Test');
    GRANT USAGE ON SCHEMA public TO authenticated;`);
  await db.exec(sql);await db.exec(sql);
});
test.after(async()=>{await db?.close();});
const role=uid=>as(uid,async()=>(await q('select public.connect_access() r')).rows[0].r);
const addEp=(ref='COM-2027-000001',id=EP)=>q(`insert into connect_episodes(id,ref,patient_id,category,status,record) values ($1,$2,$3,'leakage','draft','{}')`,[id,ref,PT]);

test('Jason is seeded as administrator; others have no access while rollout is owner',async()=>{
  assert.equal(await role(JASON),'stoma_admin');
  await as(JASON,()=>q(`select connect_add_member('nurse@example.test','Test Nurse','stoma_nurse',true)`));
  await as(JASON,()=>q(`select connect_add_member('aud@example.test','Test Auditor','auditor',false)`));
  assert.equal(await role(NURSE),null,'member blocked while owner-only');
  assert.equal((await as(NURSE,()=>q('select * from connect_episodes'))).rows.length,0);
  await assert.rejects(as(NURSE,()=>addEp()),/row-level security/);
});
test('only Jason adds members or changes the rollout; CommCare roles are refused',async()=>{
  await assert.rejects(as(NURSE,()=>q(`select connect_add_member('other@example.test','X','stoma_nurse',true)`)),/Only Jason/);
  await assert.rejects(as(JASON,()=>q(`select connect_add_member('other@example.test','X','cc_charge',true)`)),/check constraint/);
  await assert.rejects(as(JASON,()=>q(`select connect_add_member('nobody@example.test','X','stoma_nurse',true)`)),/No Stoma Roster account/);
  const r=await as(NURSE,()=>q(`update connect_settings set rollout='all' where id=1`));assert.equal(r.affectedRows,0,'nurse cannot change rollout');
});
test('pilot lets pilot members in; all lets every active member in',async()=>{
  await as(JASON,()=>q(`update connect_settings set rollout='pilot' where id=1`));
  assert.equal(await role(NURSE),'stoma_nurse');assert.equal(await role(AUD),null,'non-pilot waits');
  await as(JASON,()=>q(`update connect_settings set rollout='all' where id=1`));
  assert.equal(await role(AUD),'auditor');assert.equal(await role(OTHER),null,'non-member never');
});
test('nurse writes; auditor reads only; anyone without access sees nothing',async()=>{
  await as(NURSE,()=>addEp());
  await as(NURSE,()=>q(`insert into connect_audit(action,target) values ('episode.opened','COM-2027-000001')`));
  assert.equal((await as(AUD,()=>q('select * from connect_episodes'))).rows.length,1);
  await assert.rejects(as(AUD,()=>addEp('COM-2027-000002','20000000-0000-0000-0000-000000000002')),/row-level security/);
  assert.equal((await as(OTHER,()=>q('select * from connect_episodes'))).rows.length,0);
  assert.equal((await as(OTHER,()=>q('select * from connect_audit'))).rows.length,0);
  const a=(await as(AUD,()=>q('select user_id from connect_audit'))).rows[0];assert.equal(a.user_id,NURSE,'audit actor is the signed-in user');
});
test('version lock refuses a stale save; reference and patient cannot change',async()=>{
  await as(NURSE,()=>q(`update connect_episodes set status='escalated',version=2 where id=$1 and version=1`,[EP]));
  await assert.rejects(as(JASON,()=>q(`update connect_episodes set status='submitted',version=2 where id=$1`,[EP])),/connect_conflict/);
  const stale=await as(JASON,()=>q(`update connect_episodes set status='submitted',version=2 where id=$1 and version=1`,[EP]));assert.equal(stale.affectedRows,0);
  await assert.rejects(as(NURSE,()=>q(`update connect_episodes set ref='COM-2027-000009',version=3 where id=$1`,[EP])),/keeps its reference/);
  const row=(await q('select updated_by,version from connect_episodes where id=$1',[EP])).rows[0];assert.deepEqual([row.updated_by,row.version],[NURSE,2]);
});
test('audit trail cannot be edited or deleted, even by Jason',async()=>{
  await assert.rejects(as(JASON,()=>q(`update connect_audit set action='x'`)),/./);
  await assert.rejects(q(`delete from connect_audit`),/cannot be changed or deleted/);
});
test('removing a member or switching back to owner closes access again',async()=>{
  await as(JASON,()=>q(`update connect_members set active=false where user_id=$1`,[AUD]));assert.equal(await role(AUD),null);
  await as(JASON,()=>q(`update connect_settings set rollout='owner' where id=1`));assert.equal(await role(NURSE),null);assert.equal(await role(JASON),'stoma_admin');
  const me=(await as(NURSE,()=>q('select connect_me() m'))).rows[0].m;assert.equal(me.role,null);assert.equal(me.display_name,'Test Nurse');
});
