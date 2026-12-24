begin;
-- Keep prior monthly rows for history. Only the newest submission is current,
-- including when its note has been cleared by a Super Admin.
alter table public.member_availability
  add column edits_month date,
  add column edits_used smallint not null default 0 check (edits_used between 0 and 2);
update public.member_availability set edits_month=month_start, edits_used=revision-1;

create or replace function public.get_my_month_availability(target_month date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.member_availability%rowtype;
  m date:=date_trunc('month',now() at time zone 'America/New_York')::date;
begin
  if not exists(select from public.profiles where id=auth.uid() and active) then
    raise exception 'Active membership required';
  end if;
  select * into a from public.member_availability where member_id=auth.uid()
    order by month_start desc limit 1;
  return jsonb_build_object('member_id',auth.uid(),'note',a.note,'updated_at',a.updated_at,
    'month_start',m,'revision',coalesce(a.revision,0),'remaining',case when a.edits_month=m then 2-a.edits_used else 2 end);
end $$;

create or replace function public.admin_get_all_member_availability()
returns table(member_id uuid,full_name text,cadet_type text,admin_level text,active boolean,
 month_start date,unavailable_dates date[],unavailable_slots jsonb,note text,revision smallint,
 submitted_at timestamptz,updated_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from public.profiles p where p.id=auth.uid() and p.active and p.admin_level in ('ADMIN','SUPER_ADMIN')) then
    raise exception 'Administrator required';
  end if;
  return query select a.member_id,p.full_name,p.cadet_type::text,p.admin_level::text,p.active,
    a.month_start,a.unavailable_dates,a.unavailable_slots,a.note,a.revision,a.submitted_at,a.updated_at
    from (select distinct on (v.member_id) v.* from public.member_availability v
          order by v.member_id,v.month_start desc) a join public.profiles p on p.id=a.member_id
    where nullif(trim(a.note),'') is not null order by p.full_name;
end $$;

create or replace function public.admin_get_month_availability(target_month date)
returns table(member_id uuid,full_name text,cadet_type text,admin_level text,unavailable_dates date[],
 unavailable_slots jsonb,note text,revision smallint,submitted_at timestamptz,updated_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from public.profiles p where p.id=auth.uid() and p.active and p.admin_level in ('ADMIN','SUPER_ADMIN')) then
    raise exception 'Administrator required';
  end if;
  return query select p.id,p.full_name,p.cadet_type::text,p.admin_level::text,
    coalesce(d.unavailable_dates,array[]::date[]),coalesce(d.unavailable_slots,'[]'::jsonb),
    a.note,coalesce(a.revision,0)::smallint,a.submitted_at,a.updated_at
    from public.profiles p left join public.admin_get_all_member_availability() a on a.member_id=p.id
    left join public.member_availability d on d.member_id=p.id and d.month_start=target_month
    where p.active order by p.full_name;
end $$;

-- Retire the monthly write path so a stale browser cannot bypass the limit.
revoke execute on function public.save_my_month_availability(date,jsonb,text) from public,anon,authenticated;
create function public.save_assignment_note(target_member uuid,expected_update timestamptz,
  note_text text,operation text)
returns void language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  a public.member_availability%rowtype;
  m date:=date_trunc('month',now() at time zone 'America/New_York')::date;
  used int:=0;
  cleaned text:=regexp_replace(note_text,'^\s+|\s+$','','g');
  staff boolean:=operation in ('correct','delete');
begin
  if operation is null or operation not in ('save','correct','delete') or
    not exists(select from public.profiles where id=actor and active and
      ((staff and admin_level='SUPER_ADMIN') or (not staff and actor=target_member))) then
    raise exception 'Not authorized' using errcode='42501';
  end if;
  if operation='delete' then cleaned:=null;
  elsif coalesce(char_length(cleaned),0) not between 1 and 300 then
    raise exception 'Enter a note of 1 to 300 characters.';
  end if;
  perform 1 from public.profiles where id=target_member for update;
  if not found then raise exception 'Member no longer available.';end if;
  select * into a from public.member_availability where member_id=target_member
    order by month_start desc limit 1 for update;
  if expected_update is distinct from a.updated_at or (staff and a.note is null) then
    raise exception 'This note changed. Refresh notes and try again.';
  end if;
  if cleaned is not distinct from a.note then return;end if;
  if a.edits_month=m then used:=a.edits_used;end if;
  if not staff and a.note is not null then
    if used>=2 then raise exception 'Both monthly changes have been used. Contact a Super Admin.';end if;
    used:=used+1;
  end if;
  if a.id is null then
    insert into public.member_availability(member_id,month_start,note,edits_month)
      values(target_member,m,cleaned,m) returning id into a.id;
  else
    update public.member_availability set note=cleaned,edits_month=m,edits_used=used,
      updated_at=clock_timestamp() where id=a.id;
  end if;
  insert into public.audit_events(actor_id,entity_type,entity_id,action,after_data)
    values(actor,'member_availability',a.id,'assignment_note_'||operation,
      jsonb_build_object('member_id',target_member,'full_name',(select full_name from public.profiles where id=target_member),
        'status',case operation when 'delete' then 'Note deleted' when 'correct' then 'Super Admin correction' else 'Member saved note' end));
end $$;
revoke all on function public.save_assignment_note(uuid,timestamptz,text,text) from public,anon;
grant execute on function public.save_assignment_note(uuid,timestamptz,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
