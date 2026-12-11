-- Track availability against the actual daily detail (Reveille or Retreat).
-- Existing whole-day records continue to display as unavailable for both details.
alter table public.member_availability
  add column if not exists unavailable_slots jsonb not null default '[]'::jsonb;

drop function if exists public.admin_get_month_availability(date);
create function public.admin_get_month_availability(target_month date)
returns table (
  member_id uuid, full_name text, cadet_type text, admin_level text,
  unavailable_dates date[], unavailable_slots jsonb, note text, revision smallint,
  submitted_at timestamptz, updated_at timestamptz
)
language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.active and p.admin_level in ('ADMIN', 'SUPER_ADMIN')
  ) then
    raise exception 'Administrator access is required';
  end if;
  if target_month is null or date_trunc('month', target_month)::date <> target_month then
    raise exception 'Select the first day of a month';
  end if;
  return query
  select p.id, p.full_name, p.cadet_type::text, p.admin_level::text,
    coalesce(a.unavailable_dates, array[]::date[]), coalesce(a.unavailable_slots, '[]'::jsonb),
    a.note, coalesce(a.revision, 0), a.submitted_at, a.updated_at
  from public.profiles p
  left join public.member_availability a on a.member_id = p.id and a.month_start = target_month
  where p.active
  order by p.full_name;
end;
$$;

drop function if exists public.save_my_month_availability(date, date[], text);
create function public.save_my_month_availability(
  target_month date,
  new_unavailable_slots jsonb,
  new_note text default null
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  current_record public.member_availability%rowtype;
  clean_slots jsonb;
  clean_dates date[];
  clean_note text;
  before_value jsonb;
  after_value jsonb;
  action_name text;
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.active) then
    raise exception 'An active DET 607 roster account is required';
  end if;
  if target_month is null or date_trunc('month', target_month)::date <> target_month then
    raise exception 'Select the first day of a month';
  end if;
  if target_month < date_trunc('month', (now() at time zone 'America/New_York')::date)::date then
    raise exception 'Availability can only be updated for the current or a future month';
  end if;
  if jsonb_typeof(coalesce(new_unavailable_slots, '[]'::jsonb)) <> 'array' then
    raise exception 'Availability entries must be a list';
  end if;
  if exists (
    select 1 from jsonb_array_elements(coalesce(new_unavailable_slots, '[]'::jsonb)) as requested(item)
    where jsonb_typeof(item) <> 'object'
      or coalesce(item->>'date', '') !~ '^\d{4}-\d{2}-\d{2}$'
      or coalesce(item->>'detail', '') not in ('Reveille', 'Retreat')
  ) then
    raise exception 'Each entry needs a valid date and Reveille or Retreat';
  end if;
  if exists (
    select 1 from jsonb_array_elements(coalesce(new_unavailable_slots, '[]'::jsonb)) as requested(item)
    where date_trunc('month', (item->>'date')::date)::date <> target_month
      or extract(isodow from (item->>'date')::date) > 5
  ) then
    raise exception 'Choose weekdays within the selected month';
  end if;

  clean_note := nullif(trim(coalesce(new_note, '')), '');
  if char_length(coalesce(clean_note, '')) > 300 then
    raise exception 'Availability note must be 300 characters or fewer';
  end if;
  select
    coalesce(jsonb_agg(jsonb_build_object('date', entries.slot_date, 'detail', entries.detail)
      order by entries.slot_date, entries.detail), '[]'::jsonb),
    coalesce(array_agg(distinct entries.slot_date order by entries.slot_date), array[]::date[])
  into clean_slots, clean_dates
  from (
    select distinct (item->>'date')::date as slot_date, item->>'detail' as detail
    from jsonb_array_elements(coalesce(new_unavailable_slots, '[]'::jsonb)) as requested(item)
  ) entries;

  select * into current_record from public.member_availability a
  where a.member_id = auth.uid() and a.month_start = target_month for update;
  if not found then
    insert into public.member_availability(member_id, month_start, unavailable_dates, unavailable_slots, note)
    values (auth.uid(), target_month, clean_dates, clean_slots, clean_note)
    returning * into current_record;
    action_name := 'availability_submitted';
  else
    if current_record.revision >= 2 then
      raise exception 'You have used your one availability update for this month. Contact an administrator if a correction is necessary';
    end if;
    before_value := to_jsonb(current_record);
    update public.member_availability
    set unavailable_dates = clean_dates, unavailable_slots = clean_slots, note = clean_note,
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

revoke all on function public.admin_get_month_availability(date) from public, anon;
revoke all on function public.save_my_month_availability(date, jsonb, text) from public, anon;
grant execute on function public.admin_get_month_availability(date) to authenticated;
grant execute on function public.save_my_month_availability(date, jsonb, text) to authenticated;
notify pgrst, 'reload schema';
