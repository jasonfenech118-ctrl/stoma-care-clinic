// sql/add-annual-report-saved.sql in a throwaway database (PGlite): what a nurse
// saves for the annual report is theirs alone. Synthetic data only.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const sql=fs.readFileSync(path.join(__dirname,'../../sql/add-annual-report-saved.sql'),'utf8');
const A='00000091-0000-4000-8000-000000000000',B='00000092-0000-4000-8000-000000000000',T='public.annual_report_saved';
let db;
async function as(uid,run,{role='authenticated',anonymous=false}={}){
  await db.query("select set_config('test.uid',$1,false),set_config('test.anon',$2,false)",[uid,String(anonymous)]);
  await db.exec('set role '+role);try{return await run();}finally{await db.exec('reset role');}
}
const add=(key,more={})=>{const row={key,section:JSON.stringify({title:key}),...more},k=Object.keys(row);return db.query(`insert into ${T}(${k.join(',')}) values(${k.map((_,i)=>'$'+(i+1)).join(',')}) returning *`,Object.values(row)).then(r=>r.rows[0]);};
const list=()=>db.query(`select key,owner from ${T} order by position`).then(r=>r.rows.map(x=>x.key));
test.before(async()=>{
  db=new PGlite();
  await db.exec(`create schema auth;create role anon;create role authenticated;grant usage on schema public,auth to anon,authenticated;
    alter default privileges in schema public grant all on tables to anon,authenticated;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('is_anonymous',coalesce(nullif(current_setting('test.anon',true),''),'false')::boolean)$$;`);
  await db.exec(sql);const r=await db.exec(sql);assert.deepEqual(r[r.length-1].rows,[{table_name:'annual_report_saved',protected:true}],'safe to run again; the check line');
});
test.after(async()=>db.close());
test('each nurse sees, changes and removes only their own; nobody else, signed out or anonymous, reads anything',async()=>{
  const one=await as(A,()=>add('stomas'));assert.equal(one.owner,A,'signed by the login');
  await as(A,()=>add('sex',{position:1}));await as(B,()=>add('stomas'));
  assert.deepEqual(await as(A,list),['sex','stomas']);assert.deepEqual(await as(B,list),['stomas']);
  await assert.rejects(as(A,()=>add('stomas')),/unique/,'one section once');
  await assert.rejects(as(B,()=>add('x',{owner:A})),/row-level security/,'not in a colleague’s name');
  assert.equal((await as(B,()=>db.query(`update ${T} set key='y' where id=$1`,[one.id]))).affectedRows,0);
  assert.equal((await as(B,()=>db.query(`delete from ${T} where id=$1`,[one.id]))).affectedRows,0);
  assert.equal((await as(A,()=>db.query(`delete from ${T} where id=$1`,[one.id]))).affectedRows,1);
  assert.deepEqual(await as(A,list,{anonymous:true}),[]);await assert.rejects(as('',list,{role:'anon'}),/permission denied/);
});
test('adds one table only, one command per line',()=>{
  const lines=sql.split('\n').filter(l=>l.trim()&&!l.startsWith('--'));lines.forEach(l=>assert.match(l,/;$/));
  assert.ok(lines.every(l=>/annual_report_saved|^notify/.test(l)));
});
