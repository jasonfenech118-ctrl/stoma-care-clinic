-- Appointments: when a booking was moved to another date/time or set back to
-- Booked (e.g. a DNTU rebooked on the same appointment). The Postop Discharges
-- list uses it to treat such a booking as made after the discharge.
-- Safe to re-run. No patient data is read or changed.
alter table public.appointments add column if not exists rescheduled_at timestamptz;
notify pgrst, 'reload schema';
