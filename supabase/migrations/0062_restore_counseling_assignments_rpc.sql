-- Restore the authenticated counseling assignment read RPC used by the live
-- counseling page. Keep its visibility rules enforced inside the function.
create or replace function public.get_counseling_assignments()
returns table (
  assignment_id uuid,
  cadet_id uuid,
  full_name text,
  cadet_type public.cadet_type,
  detail_date date,
  detail_type public.detail_type,
  assignment_position text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  actor public.profiles%rowtype;
begin
  select * into actor
  from public.profiles
  where id = auth.uid() and active;

  if not found then
    raise exception 'An active roster account is required';
  end if;

  return query
    select a.id, p.id, p.full_name, p.cadet_type,
           d.detail_date, d.detail_type, a.position
    from public.assignments a
    join public.profiles p on p.id = a.cadet_id
    join public.details d on d.id = a.detail_id
    join public.schedules s on s.id = d.schedule_id
    where a.removed_at is null
      and s.status = 'PUBLISHED'
      and (
        actor.cadet_type = 'POC'
        or actor.admin_level in ('ADMIN', 'SUPER_ADMIN')
        or a.cadet_id = actor.id
      )
    order by d.detail_date desc, d.ceremony_time desc;
end;
$$;

revoke all on function public.get_counseling_assignments() from public, anon;
grant execute on function public.get_counseling_assignments() to authenticated;

notify pgrst, 'reload schema';
