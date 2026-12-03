-- Make Jacqueline Sammut an administrator whatever her login email is.
-- The app recognises an administrator by Jason's account, by the email
-- jacqueline.sammut@gov.mt, or by app_metadata.clinic_admin = true on the
-- account. app_metadata can only be changed here (by the database owner), never
-- by a nurse from the app, so the flag cannot be given to oneself.
-- Run in the Supabase SQL editor, one step at a time. It changes one account's
-- settings only; no patient or roster data is touched.

-- STEP 1 (read-only): find Jacqueline's account. Note her id.
select id, email, raw_user_meta_data ->> 'full_name' as display_name, last_sign_in_at, raw_app_meta_data -> 'clinic_admin' as clinic_admin from auth.users order by last_sign_in_at desc nulls last;

-- STEP 2: give her account the administrator flag. Paste her id from step 1 between the quotes.
update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"clinic_admin": true}'::jsonb where id = 'PASTE-HER-ID-HERE';

-- STEP 3 (read-only): check — her row should now show clinic_admin = true.
select id, email, raw_app_meta_data -> 'clinic_admin' as clinic_admin from auth.users where raw_app_meta_data ->> 'clinic_admin' = 'true';

-- STEP 4: let the server-protected App Access Audit accept the flag as well (Jason, the email, or the flag).
drop policy if exists app_access_admins on public.clinic_app_access;
create policy app_access_admins on public.clinic_app_access for select to authenticated using ((select auth.uid()) = 'dd084e24-e851-4243-883d-f6404299585c'::uuid or lower(coalesce((select auth.jwt() ->> 'email'), '')) = 'jacqueline.sammut@gov.mt' or coalesce((select auth.jwt() -> 'app_metadata' ->> 'clinic_admin'), '') = 'true');

-- Then Jacqueline signs out and in again (or presses Refresh) so the app and her session pick up the flag.

-- UNDO (only if needed): remove the flag from her account.
-- update auth.users set raw_app_meta_data = raw_app_meta_data - 'clinic_admin' where id = 'PASTE-HER-ID-HERE';
