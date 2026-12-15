begin;
do $$
declare past_id uuid; member uuid; reviewer uuid; result public.attendance%rowtype;
begin
 select a.id,a.cadet_id into strict past_id,member from public.assignments a join public.details d on d.id=a.detail_id
 join public.profiles p on p.id=a.cadet_id and p.active join public.schedules s on s.id=d.schedule_id and s.status='PUBLISHED'
 left join public.attendance t on t.assignment_id=a.id where t.confirmed_at is null and t.self_checked_in_at is null
 and a.removed_at is null and not d.blocked and d.detail_date<(now() at time zone 'America/New_York')::date limit 1;
 select id into strict reviewer from public.profiles where active and admin_level='SUPER_ADMIN' and id<>member limit 1;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 begin perform public.check_in_to_my_detail(past_id);raise exception 'ownership failed';
 exception when others then if sqlerrm not like 'This assignment is unavailable%' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',member::text,true);
 perform public.check_in_to_my_detail(past_id);
 select * into strict result from public.attendance where assignment_id=past_id;
 if result.status<>'PENDING' or result.self_checked_in_at is distinct from now() or result.confirmed_at is not null then raise exception 'pending check failed';end if;
 begin perform public.check_in_to_my_detail(past_id);raise exception 'duplicate accepted';
 exception when others then if sqlerrm not like 'Already checked in%' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',reviewer::text,true);
 if not exists(select from public.get_my_attendance_roster() where assignment_id=past_id and self_checked_in_at=now()) then raise exception 'reviewer visibility failed';end if;
 perform public.confirm_detail_attendance(past_id,'ATTENDED',null);
 perform set_config('request.jwt.claim.sub',member::text,true);
 begin perform public.check_in_to_my_detail(past_id);raise exception 'confirmed record changed';
 exception when others then if sqlerrm not like 'Already checked in%' then raise;end if;end;
end $$;
select 'passed' as late_checkin;
rollback;
