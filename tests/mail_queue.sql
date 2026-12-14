-- Append in place of the migration COMMIT, only on a database without an existing mail queue.
-- The transaction is rolled back and never dispatches to the provider.
do $test$
declare u uuid; t uuid; r jsonb; n int:=0; today date:=(now() at time zone 'UTC')::date;
begin
 if has_function_privilege('authenticated','public.queue_det_mail(uuid,text,text,uuid,text,text)','execute') or has_function_privilege('anon','public.det_email_usage()','execute') then raise exception 'unsafe grants'; end if;
 select id into u from public.profiles where active limit 1;
 insert into reminder_private.budget(day,used) values(today,0) on conflict(day) do update set used=0,paused_until=null;
 insert into reminder_private.mail(member,kind,category,entity,priority,dedup,expires)
 select u,'TEST','TEST',gen_random_uuid(),case when i<=16 then 0 else 5 end,'probe'||i,now()+interval '1 day' from generate_series(1,196)i;
 for i in 1..15 loop
  t:=gen_random_uuid();
  insert into reminder_private.tickets values(t,now()+interval '90 seconds','send');
  r:=public.claim_detail_reminders(t);
  if i<=2 and exists(select from jsonb_array_elements(r->'jobs') j where j->>'priority'<>'0') then raise exception 'priority'; end if;
  n:=n+jsonb_array_length(r->'jobs');
  if i=1 then
   perform public.complete_det_mail((r->'jobs'->0->>'id')::uuid,t,'provider 429',1,10);
   perform public.complete_det_mail((r->'jobs'->1->>'id')::uuid,t,null,2,11);
  end if;
 end loop;
 if n<>74 then raise exception 'expected 74 claims, got %',n; end if;
 if (select sum(attempts) from reminder_private.mail where kind='TEST')<>74 then raise exception 'retry count'; end if;
 update reminder_private.mail set priority=0 where kind='TEST' and attempts=0;
 for i in 1..5 loop
  t:=gen_random_uuid();
  insert into reminder_private.tickets values(t,now()+interval '90 seconds','send');
  r:=public.claim_detail_reminders(t);
  n:=n+jsonb_array_length(r->'jobs');
 end loop;
 if n<>95 then raise exception 'expected 95, got %',n; end if;
 begin perform public.det_email_usage(); raise exception 'authorization failed'; exception when others then if sqlerrm<>'Super Admin access required' then raise; end if; end;
 perform set_config('request.jwt.claim.sub',(select id::text from public.profiles where active and admin_level<>'SUPER_ADMIN' limit 1),true);
 begin perform public.det_email_usage(); raise exception 'cadet allowed'; exception when others then if sqlerrm<>'Super Admin access required' then raise; end if; end;
 perform set_config('request.jwt.claim.sub',(select id::text from public.profiles where active and admin_level='SUPER_ADMIN' limit 1),true);
 r:=public.det_email_usage();
 if (r->>'used')::int<>95 then raise exception 'dashboard'; end if;
end $test$;
create temporary table schedules as select * from public.schedules order by month desc limit 1;
create temporary table assignments as select * from public.assignments limit 0;
create trigger probe_publish after update of status on schedules for each row execute function reminder_private.on_roster();
create trigger probe_assign after insert on assignments for each row execute function reminder_private.on_roster();
update schedules set status='PUBLISHED',published_at=now();
insert into assignments select * from public.assignments where removed_at is null and source in ('SELF','ADMIN') limit 1;
do $hooks$ begin
 if (select count(*) from reminder_private.mail where kind='SCHEDULE_PUBLISHED')<>(select count(*) from public.profiles where active) then raise exception 'publication hook failed'; end if;
 if not exists(select from reminder_private.mail where kind in ('ADMIN_ASSIGNMENT','ASSIGNMENT_CONFIRMATION')) then raise exception 'assignment hook failed'; end if;
end $hooks$;
select 'budget, priority, retries, role and dashboard checks passed' as result;
rollback;
