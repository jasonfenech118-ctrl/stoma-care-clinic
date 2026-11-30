-- Discharge letters: a nurse can change only the letters she/he saved.
-- Editing your OWN letter saves the changes into that same letter (allowed here).
-- The app saves an edit of another nurse's letter as a NEW letter signed by the
-- editor; this makes the database refuse any change to someone else's letter
-- too, so the original author's letter always stays exactly as saved.
-- Recommended. Safe to re-run. No patient data is read or changed, only
-- permissions. Deleting letters is not affected.
grant update on public.patient_discharge_letters to authenticated;
drop policy if exists clinic_edit_discharge_letters on public.patient_discharge_letters;
create policy clinic_edit_discharge_letters on public.patient_discharge_letters for update to authenticated using (created_by = (select auth.uid())) with check (created_by = (select auth.uid()));
