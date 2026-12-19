-- Let 🗑 delete a BOOKED appointment even if it was cancelled before and the
-- cancellation was undone. An appointment that is CANCELLED right now is still
-- kept (use Undo cancellation). The deletion itself is kept in the Audit Trail.
-- Safe to run more than once. Run each line in the Supabase SQL editor.
drop trigger if exists appointments_cancellation_history on public.appointments;
create trigger appointments_cancellation_history before insert or update on public.appointments for each row execute function public.keep_appointment_cancellation_history();
create or replace function public.keep_cancelled_appointment_on_delete() returns trigger language plpgsql security invoker set search_path=pg_catalog,public as $$ begin if OLD.status='cancelled' then raise exception 'A cancelled appointment is kept. Use Undo cancellation if it was cancelled by mistake.'; end if; return OLD; end $$;
drop trigger if exists appointments_keep_cancelled_on_delete on public.appointments;
create trigger appointments_keep_cancelled_on_delete before delete on public.appointments for each row execute function public.keep_cancelled_appointment_on_delete();
notify pgrst, 'reload schema';
