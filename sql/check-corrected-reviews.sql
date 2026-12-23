-- =============================================================================
-- READ-ONLY CHECK: reviews corrected after a Schedule 5 step, 12–22 December 2026
-- =============================================================================
-- Between 12 and 22 December a Schedule 5 step ticked after a review stopped a correction of that
-- review from updating the patient's current appliance, complications and rod (fixed in build 1097).
-- The correction itself was saved. This lists those reviews; it changes nothing. "No rows" means none.
-- The list has patient names: read it in Supabase only, do not copy or photograph it.

select concat_ws(' ',p.first_name,p.surname) as patient, p.id_card, e.encounter_date as review_date,
 to_char((v.last->>'saved_at')::timestamptz at time zone 'Europe/Malta','DD Mon YYYY HH24:MI') as corrected_on, v.last->>'author_name' as corrected_by,
 case when not coalesce(ep.is_current,false) or ep.discharge_date is not null then 'Discharged since: nothing to update on the Handover'
  when exists(select 1 from public.encounters n where n.episode_id=e.episode_id and n.id<>e.id and n.created_at>(v.last->>'saved_at')::timestamptz and coalesce(n.nursing_report,'') !~* '^\s*schedule\s*(5|v)\s*permit\M[^\n]*$') then 'Reviewed again since: probably up to date'
  else 'CHECK: compare the appliance, complications and rod with this review' end as what_to_do
from public.encounters e
cross join lateral (select e.assessment->'versions'->-1 as last) v
join public.patients p on p.id::text=e.patient_id::text
left join public.clinical_records ep on ep.id::text=e.episode_id::text
where jsonb_typeof(e.assessment->'versions')='array' and jsonb_array_length(e.assessment->'versions')>1
 and (v.last->>'published_current_care')='false'
 and (v.last->>'saved_at')::timestamptz>='2026-12-12 00:00 Europe/Malta' and (v.last->>'saved_at')::timestamptz<'2026-12-23 00:00 Europe/Malta'
 and exists(select 1 from public.encounters s where s.episode_id=e.episode_id and s.id<>e.id and s.created_at>e.created_at and s.created_at<(v.last->>'saved_at')::timestamptz and coalesce(s.nursing_report,'') ~* '^\s*schedule\s*(5|v)\s*permit\M[^\n]*$')
 and not exists(select 1 from public.encounters s where s.episode_id=e.episode_id and s.id<>e.id and s.created_at>e.created_at and s.created_at<(v.last->>'saved_at')::timestamptz and coalesce(s.nursing_report,'') !~* '^\s*schedule\s*(5|v)\s*permit\M[^\n]*$')
order by what_to_do, patient;
