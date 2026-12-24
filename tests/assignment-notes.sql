begin;
do $$
declare boss uuid:=gen_random_uuid(); person uuid:=gen_random_uuid(); m date:=date_trunc('month',now() at time zone 'America/New_York')::date;
 stamp timestamptz; i int;
begin
 insert into auth.users(id,email,email_confirmed_at,created_at) values(boss,boss||'@example.invalid',now(),now()),(person,person||'@example.invalid',now(),now());
 insert into public.profiles(id,full_name,email,role,cadet_type,admin_level,active,onboarding_complete)
 values(boss,'Test issuer',boss||'@example.invalid','SUPER_ADMIN','POC','SUPER_ADMIN',true,true),
 (person,'Test member',person||'@example.invalid','GMC','GMC','NONE',true,true);
 insert into public.member_availability(member_id,month_start,note) values(person,m-interval '2 months','old'),(person,m-interval '1 month','current');
 if has_function_privilege('authenticated','public.save_my_month_availability(date,jsonb,text)','execute') or
 has_function_privilege('anon','public.save_assignment_note(uuid,timestamptz,text,text)','execute') then raise exception 'grants';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',person)::text,true);
 set local role authenticated;
 if public.get_my_month_availability(m)->>'note' is distinct from 'current' then raise exception 'carry';end if;
 begin perform public.save_assignment_note(person,now(),null,'delete');raise exception 'delete granted';exception when insufficient_privilege then null;end;
 begin perform public.save_assignment_note(boss,null,'bad','save');raise exception 'write granted';exception when insufficient_privilege then null;end;
 for i in 1..2 loop
   stamp:=(public.get_my_month_availability(m)->>'updated_at')::timestamptz;
   perform public.save_assignment_note(person,stamp,'change'||i,'save');
 end loop;
 stamp:=(public.get_my_month_availability(m)->>'updated_at')::timestamptz;
 begin perform public.save_assignment_note(person,stamp,'third','save');raise exception 'third allowed';
 exception when others then if sqlerrm not like 'Both monthly%' then raise;end if;end;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',boss)::text,true);
 perform public.save_assignment_note(person,stamp,'corrected','correct');
 begin perform public.save_assignment_note(person,stamp,null,'delete');raise exception 'stale allowed';
 exception when others then if sqlerrm not like 'This note changed%' then raise;end if;end;
 select updated_at into stamp from public.admin_get_all_member_availability() where member_id=person and note='corrected';
 if stamp is null then raise exception 'missing correction';end if;
 reset role;
 update public.member_availability set edits_month=m-interval '1 month' where member_id=person;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',person)::text,true);
 if public.get_my_month_availability(m)->>'remaining' is distinct from '2' then raise exception 'reset';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',boss)::text,true);
 perform public.save_assignment_note(person,stamp,null,'delete');
 if exists(select from public.admin_get_all_member_availability() where member_id=person) then raise exception 'resurrected';end if;
 if (select count(*) from public.audit_events where actor_id=boss and action like 'assignment_note_%')<>2 then raise exception 'audit';end if;
end $$;
select 'passed' as assignment_notes;
rollback;
