-- Expose semester labels and date ranges to authenticated users. The data is
-- non-sensitive; all semester writes remain server-owned and admin-only.
-- Define the account helper here as well so this migration is self-contained
-- when production has not yet received the broader access-control migration.
create or replace function public.is_active_account()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and active
  );
$$;

revoke all on function public.is_active_account() from public, anon, authenticated;
grant execute on function public.is_active_account() to authenticated;

alter table public.counseling_semesters enable row level security;
drop policy if exists "active members read counseling semesters" on public.counseling_semesters;
drop policy if exists "authenticated members read counseling semesters" on public.counseling_semesters;
create policy "authenticated members read counseling semesters"
  on public.counseling_semesters for select to authenticated
  using (auth.uid() is not null);
grant select on public.counseling_semesters to authenticated;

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

notify pgrst, 'reload schema';
