-- Member supplied availability is planning guidance. It does not block assignments.
create table public.member_availability (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles(id) on delete cascade,
  month_start date not null check (date_trunc('month', month_start)::date = month_start),
  unavailable_dates date[] not null default array[]::date[],
  note text,
  revision smallint not null default 1 check (revision in (1, 2)),
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (member_id, month_start),
  check (note is null or char_length(note) <= 300)
);

alter table public.member_availability enable row level security;
revoke all on table public.member_availability from anon, authenticated;

create or replace function public.get_my_month_availability(target_month date)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare result jsonb;
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.active) then
    raise exception 'An active DET 607 roster account is required';
  end if;
  if target_month is null or date_trunc('month', target_month)::date <> target_month then
    raise exception 'Select the first day of a month';
  end if;
  select to_jsonb(a) into result from public.member_availability a
  where a.member_id = auth.uid() and a.month_start = target_month;
  return coalesce(result, jsonb_build_object(
    'member_id', auth.uid(), 'month_start', target_month,
    'unavailable_dates', array[]::date[], 'note', null, 'revision', 0,
    'submitted_at', null, 'updated_at', null
  ));
end;
$$;

create or replace function public.admin_get_month_availability(target_month date)
returns table (
  member_id uuid, full_name text, cadet_type text, admin_level text,
  unavailable_dates date[], note text, revision smallint,
  submitted_at timestamptz, updated_at timestamptz
)
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.active and p.admin_level in ('ADMIN', 'SUPER_ADMIN')) then
    raise exception 'Administrator access is required';
  end if;
  if target_month is null or date_trunc('month', target_month)::date <> target_month then
    raise exception 'Select the first day of a month';
  end if;
  return query
  select p.id, p.full_name, p.cadet_type::text, p.admin_level::text,
    coalesce(a.unavailable_dates, array[]::date[]), a.note, coalesce(a.revision, 0),
    a.submitted_at, a.updated_at
  from public.profiles p
  left join public.member_availability a on a.member_id = p.id and a.month_start = target_month
  where p.active
  order by p.full_name;
end;
$$;

create or replace function public.save_my_month_availability(
  target_month date,
  new_unavailable_dates date[],
  new_note text default null
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  actor public.profiles%rowtype;
  current_record public.member_availability%rowtype;
  clean_dates date[];
  clean_note text;
  before_value jsonb;
  after_value jsonb;
  action_name text;
begin
  select * into actor from public.profiles p where p.id = auth.uid() and p.active;
  if not found then raise exception 'An active DET 607 roster account is required'; end if;
  if target_month is null or date_trunc('month', target_month)::date <> target_month then
    raise exception 'Select the first day of a month';
  end if;
  if target_month < date_trunc('month', (now() at time zone 'America/New_York')::date)::date then
    raise exception 'Availability can only be updated for the current or a future month';
  end if;
  clean_note := nullif(trim(coalesce(new_note, '')), '');
  if char_length(coalesce(clean_note, '')) > 300 then raise exception 'Availability note must be 300 characters or fewer'; end if;
  if exists (
    select 1 from unnest(coalesce(new_unavailable_dates, array[]::date[])) requested(day)
    where requested.day is null or date_trunc('month', requested.day)::date <> target_month or extract(isodow from requested.day) > 5
  ) then raise exception 'Unavailable dates must be weekdays in the selected month'; end if;
  select coalesce(array_agg(distinct requested.day order by requested.day), array[]::date[])
  into clean_dates from unnest(coalesce(new_unavailable_dates, array[]::date[])) requested(day);

  select * into current_record from public.member_availability a
  where a.member_id = auth.uid() and a.month_start = target_month for update;
  if not found then
    insert into public.member_availability(member_id, month_start, unavailable_dates, note)
    values (auth.uid(), target_month, clean_dates, clean_note)
    returning * into current_record;
    action_name := 'availability_submitted';
  else
    if current_record.revision >= 2 then
      raise exception 'You have used your one availability update for this month. Contact an administrator if a correction is necessary';
    end if;
    before_value := to_jsonb(current_record);
    update public.member_availability set unavailable_dates = clean_dates, note = clean_note,
      revision = 2, updated_at = now()
    where id = current_record.id returning * into current_record;
    action_name := 'availability_updated';
  end if;

  after_value := to_jsonb(current_record);
  insert into public.audit_events(actor_id, entity_type, entity_id, action, before_data, after_data)
  values (auth.uid(), 'member_availability', current_record.id, action_name, before_value, after_value);
  return after_value;
end;
$$;

revoke all on function public.get_my_month_availability(date) from public, anon;
revoke all on function public.admin_get_month_availability(date) from public, anon;
revoke all on function public.save_my_month_availability(date, date[], text) from public, anon;
grant execute on function public.get_my_month_availability(date) to authenticated;
grant execute on function public.admin_get_month_availability(date) to authenticated;
grant execute on function public.save_my_month_availability(date, date[], text) to authenticated;
notify pgrst, 'reload schema';
