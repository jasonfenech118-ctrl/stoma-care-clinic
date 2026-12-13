-- Siting sessions: the nurse chosen to do the siting.
-- Stores the nurse column picked in the booking form so the Daily Clinic shows the
-- siting under that nurse. Safe to re-run; nothing is deleted.
-- HOW TO RUN: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run.
ALTER TABLE public.siting_sessions ADD COLUMN IF NOT EXISTS nurse_id text;
