// sql/allow-delete-booked-appointment.sql: a booked appointment whose earlier
// cancellation was undone can be deleted; a cancelled one is still kept.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const root=path.join(__dirname,'../..');
const base=fs.readFileSync(path.join(root,'sql/add-appointment-cancellations.sql'),'utf8');
const change=fs.readFileSync(path.join(root,'sql/allow-delete-booked-appointment.sql'),'utf8').replace(/^notify .*$/m,'');
const pid='00000000-0000-0000-0000-000000000001';
const id=n=>`20000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
let db;
test.before(async()=>{
  db=new PGlite();
  await db.exec(`CREATE SCHEMA auth;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"email":"nurse@example.invalid"}'::jsonb $$;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT '${pid}'::uuid $$;
    CREATE TABLE public.patients(id uuid PRIMARY KEY,followup_status text,followup_due_month int,followup_year int);
    INSERT INTO patients VALUES ('${pid}','active',12,2026);
    CREATE TABLE public.appointments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),patient_id uuid REFERENCES patients(id),appt_date date,appt_slot text,status text,assigned_to uuid,bank_staff_id uuid,appliances jsonb DEFAULT '[]');`);
  await db.exec(base);await db.exec(change);await db.exec(change);
});
test.after(async()=>{await db?.close();});
const add=n=>db.query(`INSERT INTO appointments(id,patient_id,appt_date,appt_slot,status) VALUES ($1,$2,'2025-02-01',$3,'booked')`,[id(n),pid,`${String(n).padStart(2,'0')}:00`]);
const cancel=n=>db.query(`UPDATE appointments SET status='cancelled',cancellation_source='clinic',cancellation_reason='availability',cancellation_date='2025-01-15' WHERE id=$1`,[id(n)]);
const exists=async n=>(await db.query('SELECT 1 FROM appointments WHERE id=$1',[id(n)])).rows.length===1;
test('plain booking deletes',async()=>{await add(1);await db.query('DELETE FROM appointments WHERE id=$1',[id(1)]);assert.equal(await exists(1),false);});
test('booking with an undone cancellation now deletes',async()=>{
  await add(2);await cancel(2);await db.query("UPDATE appointments SET status='booked' WHERE id=$1",[id(2)]);
  assert.ok((await db.query('SELECT jsonb_array_length(cancellation_history) n FROM appointments WHERE id=$1',[id(2)])).rows[0].n>0);
  await db.query('DELETE FROM appointments WHERE id=$1',[id(2)]);assert.equal(await exists(2),false);
});
test('a cancelled appointment is still kept',async()=>{
  await add(3);await cancel(3);
  await assert.rejects(db.query('DELETE FROM appointments WHERE id=$1',[id(3)]),/cancelled appointment is kept/);assert.equal(await exists(3),true);
});
test('insert and update rules still apply',async()=>{
  await add(4);await cancel(4);
  await assert.rejects(db.query("UPDATE appointments SET appt_date='2025-06-01' WHERE id=$1",[id(4)]),/original cancelled/);
  const r=(await db.query('SELECT cancellation_revision FROM appointments WHERE id=$1',[id(4)])).rows[0];assert.ok(r.cancellation_revision>0);
});
