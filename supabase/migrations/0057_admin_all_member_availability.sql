-- Let administrators review every member-submitted availability record,
-- including records for months other than the month currently being edited.
create or replace function public.admin_get_all_member_availability()
returns table (
  member_id uuid,
  full_name text,
  cadet_type text,
  admin_level text,
  active boolean,
  month_start date,
  unavailable_dates date[],
  unavailable_slots jsonb,
  note text,
  revision smallint,
  submitted_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.active
      and p.admin_level in ('ADMIN', 'SUPER_ADMIN')
  ) then
    raise exception 'Administrator access is required';
  end if;

  return query
  select
    p.id,
    p.full_name,
    p.cadet_type::text,
    p.admin_level::text,
    p.active,
    a.month_start,
    coalesce(a.unavailable_dates, array[]::date[]),
    coalesce(a.unavailable_slots, '[]'::jsonb),
    a.note,
    a.revision,
    a.submitted_at,
    a.updated_at
  from public.member_availability a
  join public.profiles p on p.id = a.member_id
  order by a.month_start desc, p.full_name;
end;
$$;

revoke all on function public.admin_get_all_member_availability() from public, anon;
grant execute on function public.admin_get_all_member_availability() to authenticated;
notify pgrst, 'reload schema';
