begin;
-- First check-in is the actual submission time, even for a prior day.
create or replace function public.check_in_to_my_detail(target_assignment_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare opens timestamp with time zone;
begin
  select ((d.detail_date+d.report_time) at time zone 'America/New_York') - interval '1 hour'
  into opens from public.assignments a
    join public.profiles p on p.id=a.cadet_id and p.active
    join public.details d on d.id=a.detail_id and not d.blocked
    join public.schedules s on s.id=d.schedule_id and s.status='PUBLISHED'
  where a.id=target_assignment_id and a.cadet_id=auth.uid() and a.removed_at is null
  for share of a,d,s;
  if not found then raise exception 'This assignment is unavailable for check-in.'; end if;
  if now()<opens then raise exception 'Check-in opens at % ET.',to_char(opens at time zone 'America/New_York','Dy Mon DD HH24MI');end if;
  insert into public.attendance as att(assignment_id,status,clocked_at,self_checked_in_at,updated_at)
    values(target_assignment_id,'PENDING',now(),now(),now())
    on conflict(assignment_id) do update set status='PENDING',clocked_at=now(),self_checked_in_at=now(),updated_at=now()
    where att.confirmed_at is null and att.self_checked_in_at is null;
  if not found then raise exception 'Already checked in or confirmed. Refresh attendance.';end if;
end $$;
revoke execute on function public.check_in_to_my_detail(uuid) from public,anon;
grant execute on function public.check_in_to_my_detail(uuid) to authenticated;
commit;
