begin;
do $$
declare person uuid; job uuid:=gen_random_uuid(); ticket uuid:=gen_random_uuid(); s text; fresh text;
begin
 if has_function_privilege('authenticated','public.det_setup_access(text,text)','execute') or has_function_privilege('anon','public.det_issue_setup(uuid,uuid)','execute') then raise exception 'public access'; end if;
 select p.id into strict person from public.profiles p join auth.users u on u.id=p.id
 where p.active and not p.onboarding_complete and coalesce(u.encrypted_password,'')='' limit 1;
 insert into reminder_private.mail(id,member,kind,entity,category,priority,dedup,expires,due,lease)
 values(job,person,'INVITE',person,'PROFILE',3,job::text,now()+interval '1 hour',now()+interval '1 minute',ticket);
 s:=public.det_issue_setup(job,ticket);
 if length(s)<>64 or public.det_setup_access(s,'inspect') is null or public.det_setup_access(s,'inspect') is null then raise exception 'open'; end if;
 fresh:=public.det_issue_setup(job,ticket);
 if public.det_setup_access(s,'claim') is not null or public.det_setup_access(fresh,'claim') is null or public.det_setup_access(fresh,'claim') is not null then raise exception 'claim'; end if;
 perform public.det_setup_access(fresh,'release');
 if public.det_setup_access(fresh,'claim') is null then raise exception 'retry'; end if;
 update reminder_private.setup_links set expires=now() where member=person;
 if public.det_setup_access(fresh,'inspect') is not null then raise exception 'expired'; end if;
end $$;
select 'passed' as setup_tests;
rollback;
