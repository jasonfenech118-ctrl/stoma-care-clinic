-- Postop Discharges: "Set follow-up & remove" — when a discharge was taken off
-- the list by setting the patient's nurse owner and due month instead of
-- booking a postop appointment.
-- Supabase Dashboard -> SQL Editor -> paste -> Run. Safe to re-run.
-- No patient data is read or changed.
alter table public.clinical_records add column if not exists postop_followup_set_at timestamptz;
notify pgrst, 'reload schema';
