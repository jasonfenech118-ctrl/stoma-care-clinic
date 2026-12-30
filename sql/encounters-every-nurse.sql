-- Encounters: every nurse can save one, signed with their own name.
-- Run ALL of it in the Supabase SQL Editor. Safe to run again. Nothing already saved is changed.
do $do$
declare d text; u record; pat uuid; ep uuid; good int:=0; bad text:='';
begin
  -- The save function that is there keeps everything else it does.
  d:=pg_get_functiondef('public.save_jason_encounter(uuid,uuid,uuid,integer,jsonb,text,jsonb)'::regprocedure);
  if d ~ 'email\s*<>\s*''' then
    d:=regexp_replace(d,'email\s*<>\s*''[^'']*''','email = ''''');
    d:=replace(replace(d,'This encounter workflow is available to Jason only.','Sign in to record an encounter.'),'''Jason Fenech''','author');
    if d !~ '\mauthor text' then
      d:=regexp_replace(d,'(\n\s*email text :=[^;]+;)','\1 author text := initcap(regexp_replace(split_part(lower(coalesce(auth.jwt()->>''email'','''')),''@'',1),''[._-]+'','' '',''g''));');
    end if;
    execute d;
  end if;

  -- Try it as each person who can sign in, on an open admission. Every try is undone at once.
  select r.patient_id,r.id into pat,ep from public.clinical_records r join public.patients p on p.id=r.patient_id
    where r.kind='episode' and r.is_current and r.discharge_date is null limit 1;
  for u in select id,email,raw_app_meta_data as app from auth.users where email is not null and ep is not null order by email loop
    begin
      perform set_config('request.jwt.claims',jsonb_build_object('sub',u.id,'email',u.email,'role','authenticated','app_metadata',u.app)::text,true);
      perform set_config('request.jwt.claim.sub',u.id::text,true);
      execute 'set local role authenticated';
      perform public.save_jason_encounter(pat,ep,null,0,'{"stomas":[{"uid":"check"}],"scope":["check"],"notes":"Check"}','Check','{}');
      raise exception using errcode='UNDO1',message='undo';
    exception when sqlstate 'UNDO1' then good:=good+1;
      when others then bad:=bad||case when bad='' then '' else ' | ' end||u.email||': '||sqlerrm;
    end;
  end loop;
  perform set_config('clinic.enc_good',case when ep is null then 'No open admission to try it on' else good::text end,false);
  perform set_config('clinic.enc_bad',coalesce(nullif(bad,''),'Nobody'),false);
end $do$;
notify pgrst,'reload schema';
select 'Accounts that can save an encounter' as "check",current_setting('clinic.enc_good') as result
union all select 'Accounts that cannot',current_setting('clinic.enc_bad');
