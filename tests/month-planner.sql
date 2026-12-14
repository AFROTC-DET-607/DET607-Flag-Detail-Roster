begin;
do $$
declare j jsonb; q jsonb; n bigint; m date; d date; user_id uuid;
begin
 select id into user_id from public.profiles where active and admin_level='SUPER_ADMIN' limit 1;
 perform set_config('request.jwt.claim.sub',(select id::text from public.profiles where active and admin_level<>'SUPER_ADMIN' limit 1),true);
 begin perform public.det_month_plan('list'); raise exception 'role'; exception when insufficient_privilege then null; end;
 if has_function_privilege('authenticated','public.publish_month_schedule(date)','execute') then raise exception 'legacy publish access'; end if;
 perform set_config('request.jwt.claim.sub',user_id::text,true);
 select (x->>'month')::date into strict m from jsonb_array_elements(public.det_month_plan('list')) x where x->>'status'='NEW' limit 1;
 select count(*) into n from reminder_private.mail;
 j:=public.det_month_plan('open',m);
 d:=(j->'rows'->0->>'detail_date')::date;
 q:=public.det_month_plan('save',m,j->>'revision',jsonb_build_object('date',d,'blocked',true,'reason','Test'));
 if not (q->'rows'->1->>'blocked')::boolean then raise exception 'block'; end if;
 begin perform public.det_month_plan('publish',m,j->>'revision');raise exception 'stale version accepted';exception when others then if sqlerrm not like 'The draft changed%' then raise;end if;end;
 j:=public.det_month_plan('save',m,q->>'revision',jsonb_build_object('date',d,'blocked',false,
  'REVEILLE',jsonb_build_object('report','0715','ceremony','0720','note','Half-staff'),
  'RETREAT',jsonb_build_object('report','1525','ceremony','1530','note','')));
 if j<>public.det_month_plan('open',m) or j->'rows'->0->>'attention_note'<>'Half-staff' or j->'rows'->0->>'report_time'<>'07:15:00'
 or exists(select from jsonb_array_elements(public.get_live_schedule_roster()) x where x->>'detail_date'=d::text)
 or n<>(select count(*) from reminder_private.mail) then raise exception 'draft mismatch'; end if;
 q:=public.det_month_plan('save',m,j->>'revision',jsonb_build_object('date',(j->'rows'->2->>'detail_date')::date,'blocked',true,'reason','Test'));
 perform public.det_month_plan('publish',m,q->>'revision');
 if not exists(select from public.details t join public.schedules s on s.id=t.schedule_id where s.month=m and s.status='PUBLISHED' and t.attention_note='Half-staff')
 or (select count(*) from public.details t join public.schedules s on s.id=t.schedule_id where s.month=m and t.blocked)<>2
 or (select count(*) from reminder_private.mail)<=n then raise exception 'publish mismatch';end if;
end $$;
select 'passed' as planner_tests;
rollback;
