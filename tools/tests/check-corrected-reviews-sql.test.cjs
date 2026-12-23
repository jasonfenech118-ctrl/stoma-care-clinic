// sql/check-corrected-reviews.sql on synthetic records: lists only corrections that a Schedule 5 step held back.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const sql=fs.readFileSync(path.join(__dirname,'../../sql/check-corrected-reviews.sql'),'utf8');
const id=n=>String(n).padStart(8,'0')+'-0000-4000-8000-000000000000';
test('lists the held-back corrections, says which still need a look, and changes nothing',async()=>{
  assert.doesNotMatch(sql.replace(/--.*/g,''),/\b(insert|update\s+\w|delete|alter|create|drop|truncate)\b/i);
  const db=new PGlite();
  await db.exec(`create table patients(id uuid primary key,first_name text,surname text,id_card text);create table clinical_records(id uuid primary key,is_current boolean,discharge_date date);
    create table encounters(id uuid primary key,patient_id text,episode_id text,encounter_date date,created_at timestamptz,assessment jsonb,nursing_report text);`);
  let seq=100;
  const review=(n,at,versions,report='Reviewed.')=>db.query('insert into encounters values($1,$2,$3,$4,$5,$6,$7)',[id(++seq),id(n),id(50+n),at.slice(0,10),at,versions?{versions}:{},report]);
  const V=(...x)=>x.map(([saved_at,published],i)=>({version:i+1,saved_at,published_current_care:published,author_name:'Test Nurse'}));
  const patient=async(n,name,current=true)=>{await db.query('insert into patients values($1,$2,$3,$4)',[id(n),'Test',name,'C'+n]);await db.query('insert into clinical_records values($1,$2,$3)',[id(50+n),current,current?null:'2026-12-20']);};
  const step=(n,at)=>review(n,at,null,'Schedule 5 permit — Left in ward on 15 Dec 2026.');
  const bad=V(['2026-12-15T08:00:00Z',true],['2026-12-15T12:00:00Z',false]);
  await patient(1,'Check');await review(1,'2026-12-15T08:00:00Z',bad);await step(1,'2026-12-15T10:00:00Z');
  await patient(2,'Again');await review(2,'2026-12-15T08:00:00Z',bad);await step(2,'2026-12-15T10:00:00Z');await review(2,'2026-12-16T08:00:00Z',V(['2026-12-16T08:00:00Z',true]));
  await patient(3,'Home',false);await review(3,'2026-12-15T08:00:00Z',bad);await step(3,'2026-12-15T10:00:00Z');
  // Not listed: reached the patient; corrected before the step; a true later review held it back; corrected again and reached; outside the dates.
  await patient(4,'Fine');await review(4,'2026-12-15T08:00:00Z',V(['2026-12-15T08:00:00Z',true],['2026-12-15T12:00:00Z',true]));await step(4,'2026-12-15T13:00:00Z');
  await patient(5,'Later');await review(5,'2026-12-15T08:00:00Z',V(['2026-12-15T08:00:00Z',true],['2026-12-16T12:00:00Z',false]));await step(5,'2026-12-15T10:00:00Z');await review(5,'2026-12-16T08:00:00Z',V(['2026-12-16T08:00:00Z',true]));
  await patient(6,'Fixed');await review(6,'2026-12-15T08:00:00Z',V(['2026-12-15T08:00:00Z',true],['2026-12-15T12:00:00Z',false],['2026-12-15T13:00:00Z',true]));await step(6,'2026-12-15T10:00:00Z');
  await patient(7,'Old');await review(7,'2026-12-01T08:00:00Z',V(['2026-12-01T08:00:00Z',true],['2026-12-01T12:00:00Z',false]));await step(7,'2026-12-01T10:00:00Z');
  const rows=(await db.query(sql)).rows;
  assert.deepEqual(rows.map(r=>[r.patient,r.what_to_do.split(':')[0]]),[['Test Check','CHECK'],['Test Home','Discharged since'],['Test Again','Reviewed again since']]);
  assert.equal(rows[0].corrected_on,'15 Dec 2026 13:00');await db.close();
});
