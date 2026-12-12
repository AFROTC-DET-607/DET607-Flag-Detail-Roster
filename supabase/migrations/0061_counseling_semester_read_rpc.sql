-- Return semester labels to active portal members through a narrowly scoped RPC.
-- This avoids the browser's direct table read being silently filtered by RLS,
-- while retaining the active-account boundary and keeping writes server-owned.
create or replace function public.get_counseling_semesters()
returns table (
  id uuid,
  label text,
  start_date date,
  end_date date,
  active boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or not public.is_active_account() then
    raise exception 'An active DET 607 account is required to view semesters'
      using errcode = '42501';
  end if;

  return query
    select cs.id, cs.label, cs.start_date, cs.end_date, cs.active
    from public.counseling_semesters cs
    order by cs.start_date desc, cs.created_at desc;
end;
$$;

revoke all on function public.get_counseling_semesters() from public, anon, authenticated;
grant execute on function public.get_counseling_semesters() to authenticated;
