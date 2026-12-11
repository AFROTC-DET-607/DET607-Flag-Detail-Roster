-- Least-privilege hardening for attendance, counseling, roster mutations, and RPCs.
-- POCs can review all attendance and counseling records, initiate GMC counseling,
-- and confirm other members' attendance. They cannot confirm their own attendance.

create or replace function public.is_active_account()
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.profiles where id=auth.uid() and active)
$$;

-- The output adds `is_own`; PostgreSQL requires dropping the prior table-returning
-- signature before its result columns can change.
drop function if exists public.get_my_attendance_roster();
create function public.get_my_attendance_roster()
returns table(
  assignment_id uuid, detail_date date, detail_type public.detail_type,
  report_time time, ceremony_time time, cadet_id uuid, cadet_name text,
  cadet_type public.cadet_type, assignment_position text, status public.attendance_status,
  self_checked_in_at timestamptz, confirmed_at timestamptz, note text, is_own boolean
)
language plpgsql security definer set search_path=public as $$
declare actor public.profiles%rowtype;
begin
  select * into actor from public.profiles where id=auth.uid() and active;
  if not found then raise exception 'An active roster account is required'; end if;
  return query
  select a.id,d.detail_date,d.detail_type,d.report_time,d.ceremony_time,p.id,p.full_name,p.cadet_type,a.position,
    coalesce(att.status,'PENDING'::public.attendance_status),att.self_checked_in_at,att.confirmed_at,att.note,
    (a.cadet_id=actor.id)
  from public.assignments a
  join public.details d on d.id=a.detail_id
  join public.schedules s on s.id=d.schedule_id
  join public.profiles p on p.id=a.cadet_id
  left join public.attendance att on att.assignment_id=a.id
  where a.removed_at is null and (s.status='PUBLISHED' or actor.admin_level in ('ADMIN','SUPER_ADMIN')) and (
    a.cadet_id=actor.id or actor.cadet_type='POC' or actor.admin_level in ('ADMIN','SUPER_ADMIN')
  )
  order by d.detail_date desc,d.ceremony_time desc,p.full_name;
end $$;

create or replace function public.check_in_to_my_detail(target_assignment_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare target public.assignments%rowtype; detail_row public.details%rowtype;
  now_eastern timestamp without time zone;
begin
  if not exists(select 1 from public.profiles where id=auth.uid() and active) then
    raise exception 'An active roster account is required';
  end if;
  select * into target from public.assignments where id=target_assignment_id and cadet_id=auth.uid() and removed_at is null;
  if not found then raise exception 'This assignment is not available for check-in'; end if;
  select * into detail_row from public.details where id=target.detail_id and not blocked;
  if not found then raise exception 'This flag detail is unavailable'; end if;
  now_eastern := timezone('America/New_York', now());
  if not exists(select 1 from public.schedules s join public.details d on d.schedule_id=s.id
    where d.id=detail_row.id and s.status='PUBLISHED') then
    raise exception 'This flag detail is not published';
  end if;
  if now_eastern < (detail_row.detail_date + detail_row.report_time - interval '1 hour') then
    raise exception 'Check-in opens one hour before the report time';
  end if;
  insert into public.attendance(assignment_id,status,clocked_at,self_checked_in_at,updated_at)
  values(target_assignment_id,'PENDING',now(),now(),now())
  on conflict (assignment_id) do update set status='PENDING',clocked_at=now(),self_checked_in_at=now(),updated_at=now()
  where public.attendance.confirmed_at is null;
  if not found then raise exception 'Attendance has already been confirmed'; end if;
end $$;

create or replace function public.confirm_detail_attendance(target_assignment_id uuid, new_status public.attendance_status, new_note text default null)
returns void language plpgsql security definer set search_path=public as $$
declare actor public.profiles%rowtype; target public.assignments%rowtype; subject public.profiles%rowtype; detail_day date;
begin
  select * into actor from public.profiles where id=auth.uid() and active;
  if not found then raise exception 'An active roster account is required'; end if;
  if new_status not in ('ATTENDED','LATE','NO_SHOW','EXCUSED') then raise exception 'Select a valid final attendance status'; end if;
  if length(coalesce(new_note,'')) > 500 then raise exception 'Attendance notes must be 500 characters or fewer'; end if;
  select * into target from public.assignments where id=target_assignment_id and removed_at is null;
  if not found then raise exception 'This assignment is no longer active'; end if;
  select detail_date into detail_day from public.details where id=target.detail_id;
  if detail_day > timezone('America/New_York', now())::date then
    raise exception 'Attendance cannot be confirmed before the scheduled flag-detail date';
  end if;
  select * into subject from public.profiles where id=target.cadet_id and active;
  if not found then raise exception 'The roster member is not active'; end if;

  if actor.admin_level in ('ADMIN','SUPER_ADMIN') then
    null;
  elsif actor.cadet_type='POC' then
    if subject.id=actor.id then raise exception 'A POC cannot confirm their own attendance; a Super Admin must confirm it'; end if;
  else
    raise exception 'POC or administrator access is required to confirm attendance';
  end if;

  insert into public.attendance(assignment_id,status,recorded_by,confirmed_by,confirmed_at,note,updated_at)
  values(target_assignment_id,new_status,actor.id,actor.id,now(),nullif(trim(new_note),''),now())
  on conflict (assignment_id) do update set status=excluded.status,recorded_by=actor.id,confirmed_by=actor.id,confirmed_at=now(),note=excluded.note,updated_at=now();
end $$;

create or replace function public.get_counseling_assignments()
returns table(assignment_id uuid, cadet_id uuid, full_name text, cadet_type public.cadet_type,
  detail_date date, detail_type public.detail_type, assignment_position text)
language plpgsql security definer set search_path=public as $$
declare actor public.profiles%rowtype;
begin
  select * into actor from public.profiles where id=auth.uid() and active;
  if not found then raise exception 'An active roster account is required'; end if;
  return query
    select a.id,p.id,p.full_name,p.cadet_type,d.detail_date,d.detail_type,a.position
    from public.assignments a join public.profiles p on p.id=a.cadet_id
    join public.details d on d.id=a.detail_id join public.schedules s on s.id=d.schedule_id
    where a.removed_at is null and s.status='PUBLISHED'
      and (actor.cadet_type='POC' or actor.admin_level in ('ADMIN','SUPER_ADMIN') or a.cadet_id=actor.id)
    order by d.detail_date desc,d.ceremony_time desc;
end $$;

-- Close legacy NULL-comparison authorization bypasses. An inactive profile
-- yields a NULL level; `NULL NOT IN (...)` is not true in PL/pgSQL.
create or replace function public.admin_update_cadet_name(target_id uuid, new_name text)
returns text language plpgsql security definer set search_path=public as $$
declare caller_level public.admin_level; target_level public.admin_level; saved_name text;
begin
  select admin_level into caller_level from public.profiles where id=auth.uid() and active;
  if caller_level is null or caller_level not in ('ADMIN','SUPER_ADMIN') then
    raise exception 'Administrator access is required';
  end if;
  select admin_level into target_level from public.profiles where id=target_id;
  if not found then raise exception 'Roster account not found'; end if;
  if caller_level='ADMIN' and target_level='SUPER_ADMIN' then raise exception 'Admins cannot manage Super Admin accounts'; end if;
  if nullif(trim(new_name),'') is null or length(trim(new_name))>120 then raise exception 'Enter a name no longer than 120 characters'; end if;
  update public.profiles set full_name=trim(new_name) where id=target_id returning full_name into saved_name;
  return saved_name;
end $$;

create or replace function public.update_my_profile_name(new_name text)
returns text language plpgsql security definer set search_path=public as $$
declare saved_name text;
begin
  if not exists(select 1 from public.profiles where id=auth.uid() and active) then raise exception 'An active roster account is required'; end if;
  if nullif(trim(new_name),'') is null or length(trim(new_name))>120 then raise exception 'Enter a name no longer than 120 characters'; end if;
  update public.profiles set full_name=trim(new_name) where id=auth.uid() returning full_name into saved_name;
  return saved_name;
end $$;

create or replace function public.update_my_profile_details(
  new_phone text, new_class_level smallint, new_flight_name text, new_school_code text, new_other_school_name text
) returns table (phone text, class_level smallint, flight_name text, school_code text, other_school_name text)
language plpgsql security definer set search_path=public as $$
declare normalized_phone text;
begin
  if not exists(select 1 from public.profiles where id=auth.uid() and active) then raise exception 'An active roster account is required'; end if;
  normalized_phone := public.normalize_us_phone(new_phone);
  if new_class_level is not null and new_class_level not in (100,150,200,250,300,400,500,600) then raise exception 'Invalid class level'; end if;
  if new_flight_name is not null and new_flight_name not in ('Alpha Flight','Bravo Flight','Charlie Flight','Delta Flight','Echo Flight','Foxtrot Flight','Golf Flight','POC Flight') then raise exception 'Invalid flight'; end if;
  if new_school_code is not null and new_school_code not in ('FSU','UNCP','MU','FTCC','CU','OTHER') then raise exception 'Invalid school'; end if;
  if new_school_code='OTHER' and nullif(trim(new_other_school_name),'') is null then raise exception 'Enter the name of the other school'; end if;
  update public.profiles set phone=normalized_phone,class_level=new_class_level,flight_name=nullif(trim(new_flight_name),''),
    school_code=nullif(trim(new_school_code),''),other_school_name=case when new_school_code='OTHER' then nullif(trim(new_other_school_name),'') else null end
    where id=auth.uid();
  return query select p.phone,p.class_level,p.flight_name,p.school_code,p.other_school_name from public.profiles p where p.id=auth.uid();
end $$;

create or replace function public.admin_update_cadet_profile(
  target_id uuid, new_name text, new_phone text, new_cadet_type public.cadet_type, new_class_level smallint,
  new_flight_name text, new_school_code text, new_other_school_name text, new_active boolean
) returns void language plpgsql security definer set search_path=public as $$
declare caller_level public.admin_level; target_level public.admin_level; normalized_phone text;
begin
  select admin_level into caller_level from public.profiles where id=auth.uid() and active;
  if caller_level is null or caller_level not in ('ADMIN','SUPER_ADMIN') then raise exception 'Administrator access is required'; end if;
  if not new_active and nullif(trim(new_phone),'') is null then normalized_phone:=null; else normalized_phone:=public.normalize_us_phone(new_phone); end if;
  select admin_level into target_level from public.profiles where id=target_id;
  if not found then raise exception 'Roster account not found'; end if;
  if caller_level='ADMIN' and target_level='SUPER_ADMIN' then raise exception 'Admins cannot manage Super Admin accounts'; end if;
  if nullif(trim(new_name),'') is null or length(trim(new_name))>120 then raise exception 'Enter a name no longer than 120 characters'; end if;
  if new_class_level is not null and new_class_level not in (100,150,200,250,300,400,500,600) then raise exception 'Invalid class level'; end if;
  if new_flight_name is not null and new_flight_name not in ('Alpha Flight','Bravo Flight','Charlie Flight','Delta Flight','Echo Flight','Foxtrot Flight','Golf Flight','POC Flight') then raise exception 'Invalid flight'; end if;
  if new_school_code is not null and new_school_code not in ('FSU','UNCP','MU','FTCC','CU','OTHER') then raise exception 'Invalid school'; end if;
  if new_school_code='OTHER' and nullif(trim(new_other_school_name),'') is null then raise exception 'Enter the name of the other school'; end if;
  update public.profiles set full_name=trim(new_name),phone=normalized_phone,cadet_type=new_cadet_type,
    role=case new_cadet_type when 'GMC' then 'GMC'::public.user_role when 'POC' then 'POC'::public.user_role when 'CADRE' then 'CADRE'::public.user_role end,
    admin_level=case when new_cadet_type='GMC' then 'NONE'::public.admin_level else admin_level end,
    class_level=new_class_level,flight_name=nullif(trim(new_flight_name),''),school_code=nullif(trim(new_school_code),''),
    other_school_name=case when new_school_code='OTHER' then nullif(trim(new_other_school_name),'') else null end,active=new_active
    where id=target_id;
end $$;

create or replace function public.sign_my_counseling(case_id uuid, explanation text, dispute text, typed_name text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not exists(select 1 from public.profiles where id=auth.uid() and active) then raise exception 'An active roster account is required'; end if;
  if length(coalesce(explanation,''))>5000 or length(coalesce(dispute,''))>5000 or length(coalesce(typed_name,''))>120 then
    raise exception 'Counseling response exceeds the allowed length';
  end if;
  if not exists(select 1 from public.counseling_cases c where c.id=case_id and c.cadet_id=auth.uid() and c.status='AWAITING_CADET_SIGNATURE') then
    raise exception 'Counseling is not available for this cadet';
  end if;
  if nullif(trim(explanation),'') is null or nullif(trim(typed_name),'') is null then raise exception 'Explanation and typed acknowledgment are required'; end if;
  update public.counseling_cases set cadet_explanation=trim(explanation),cadet_dispute=nullif(trim(dispute),''),acknowledged=true,
    signed_name=trim(typed_name),signed_at=now(),signed_snapshot=to_jsonb(counseling_cases),status='SIGNED_AWAITING_REVIEW' where id=case_id;
end $$;

create or replace function public.mark_counseling_email_sent(target_case_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare actor public.profiles%rowtype; case_row public.counseling_cases%rowtype;
begin
  select * into actor from public.profiles where id=auth.uid() and active;
  if not found then raise exception 'An active roster account is required'; end if;
  select * into case_row from public.counseling_cases where id=target_case_id and status='AWAITING_CADET_SIGNATURE';
  if not found then raise exception 'This counseling is not awaiting a cadet signature'; end if;
  if actor.admin_level not in ('ADMIN','SUPER_ADMIN') and not (actor.cadet_type='POC' and case_row.initiated_by=actor.id) then
    raise exception 'Only the initiating POC or an administrator may send this counseling notice';
  end if;
  update public.counseling_cases set sent_at=now() where id=case_row.id;
end $$;

-- Request workflow entry points must re-check active membership on the server;
-- an old authenticated session is not sufficient after an account is disabled.
create or replace function public.create_coverage_request(target_assignment_id uuid, request_reason text)
returns uuid language plpgsql security definer set search_path=public as $$
declare source public.assignments%rowtype; detail_row public.details%rowtype; created_id uuid;
begin
  if not public.is_active_account() then raise exception 'An active roster account is required'; end if;
  if nullif(trim(request_reason),'') is null or length(request_reason)>500 then raise exception 'Enter a brief coverage reason of 500 characters or fewer'; end if;
  select * into source from public.assignments where id=target_assignment_id and cadet_id=auth.uid() and removed_at is null;
  if not found then raise exception 'You may request coverage only for your own active assignment'; end if;
  select d.* into detail_row from public.details d join public.schedules s on s.id=d.schedule_id
    where d.id=source.detail_id and not d.blocked and s.status='PUBLISHED';
  if not found or detail_row.detail_date<timezone('America/New_York',now())::date then raise exception 'Coverage may be requested only for an available current or future published detail'; end if;
  if exists(select 1 from public.shift_requests where source_assignment_id=source.id and request_type='COVERAGE'::public.request_type and status='OPEN'::public.request_status) then
    raise exception 'A coverage request is already open for this assignment';
  end if;
  insert into public.shift_requests(request_type,requester_id,source_assignment_id,status,reason)
  values('COVERAGE'::public.request_type,auth.uid(),source.id,'OPEN'::public.request_status,trim(request_reason)) returning id into created_id;
  return created_id;
end $$;

create or replace function public.cancel_coverage_request(target_request_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_active_account() then raise exception 'An active roster account is required'; end if;
  update public.shift_requests set status='CANCELLED'::public.request_status,resolved_at=now(),resolved_by=auth.uid()
    where id=target_request_id and request_type='COVERAGE'::public.request_type and status='OPEN'::public.request_status and requester_id=auth.uid();
  if not found then raise exception 'Only the requester may cancel an open coverage request'; end if;
end $$;

create or replace function public.create_swap_request(target_assignment_id uuid, request_reason text)
returns uuid language plpgsql security definer set search_path=public as $$
declare source_row public.assignments%rowtype; detail_row public.details%rowtype; request_id uuid;
begin
  if not public.is_active_account() then raise exception 'An active roster account is required'; end if;
  if nullif(trim(request_reason),'') is null or length(request_reason)>500 then raise exception 'Enter a brief swap reason of 500 characters or fewer'; end if;
  select * into source_row from public.assignments where id=target_assignment_id and cadet_id=auth.uid() and removed_at is null;
  if not found then raise exception 'You may offer only your own active assignment'; end if;
  select d.* into detail_row from public.details d join public.schedules s on s.id=d.schedule_id
    where d.id=source_row.detail_id and not d.blocked and s.status='PUBLISHED';
  if not found or detail_row.detail_date<timezone('America/New_York',now())::date then raise exception 'Only available current or future published shifts can be offered'; end if;
  if exists(select 1 from public.shift_requests where source_assignment_id=source_row.id and request_type='SWAP'::public.request_type and status='OPEN'::public.request_status) then raise exception 'A swap request is already open for this shift'; end if;
  insert into public.shift_requests(request_type,requester_id,source_assignment_id,status,reason)
    values('SWAP'::public.request_type,auth.uid(),source_row.id,'OPEN'::public.request_status,trim(request_reason)) returning id into request_id;
  return request_id;
end $$;

create or replace function public.cancel_swap_request(target_request_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.is_active_account() then raise exception 'An active roster account is required'; end if;
  update public.shift_requests set status='CANCELLED'::public.request_status,resolved_at=now(),resolved_by=auth.uid()
    where id=target_request_id and request_type='SWAP'::public.request_type and status='OPEN'::public.request_status and requester_id=auth.uid();
  if not found then raise exception 'Only the requester may cancel an open swap'; end if;
end $$;

create or replace function public.accept_swap_request(target_request_id uuid, offered_assignment_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare req public.shift_requests%rowtype; source_row public.assignments%rowtype; offered_row public.assignments%rowtype;
  requester public.profiles%rowtype; actor public.profiles%rowtype; source_date date; offered_date date;
begin
  select * into actor from public.profiles where id=auth.uid() and active;
  if not found then raise exception 'An active roster account is required'; end if;
  select * into req from public.shift_requests where id=target_request_id and request_type='SWAP'::public.request_type and status='OPEN'::public.request_status for update;
  if not found or req.requester_id=actor.id then raise exception 'This swap request is unavailable'; end if;
  select * into requester from public.profiles where id=req.requester_id and active;
  if not found or requester.cadet_type<>actor.cadet_type then raise exception 'Only a matching active cadet classification may accept this swap'; end if;
  select * into source_row from public.assignments where id=req.source_assignment_id and removed_at is null for update;
  if not found then raise exception 'The requested assignment is no longer active'; end if;
  select * into offered_row from public.assignments where id=offered_assignment_id and cadet_id=actor.id and removed_at is null for update;
  if not found then raise exception 'Choose one of your own active assignments'; end if;
  select detail_date into source_date from public.details where id=source_row.detail_id and not blocked;
  select detail_date into offered_date from public.details where id=offered_row.detail_id and not blocked;
  if source_date is null or offered_date is null or source_date<timezone('America/New_York',now())::date or offered_date<timezone('America/New_York',now())::date or source_date=offered_date then raise exception 'Both shifts must be available current or future shifts on different days'; end if;
  if source_row.position<>offered_row.position then raise exception 'Swap assignments must have the same position type'; end if;
  update public.assignments set cadet_id=actor.id,source='SWAP',assigned_by=actor.id,assigned_at=now() where id=source_row.id;
  update public.assignments set cadet_id=requester.id,source='SWAP',assigned_by=actor.id,assigned_at=now() where id=offered_row.id;
  update public.shift_requests set status='ACCEPTED'::public.request_status,accepted_by=actor.id,resolved_at=now(),resolved_by=actor.id where id=req.id;
end $$;

create or replace function public.get_my_coverage_eligible_assignments()
returns table(assignment_id uuid, detail_date date, detail_type text, report_time time, ceremony_time time, assignment_position text)
language sql stable security definer set search_path=public as $$
  select a.id,d.detail_date,d.detail_type::text,d.report_time,d.ceremony_time,a.position
  from public.assignments a join public.details d on d.id=a.detail_id join public.schedules s on s.id=d.schedule_id
  where public.is_active_account() and a.cadet_id=auth.uid() and a.removed_at is null and s.status='PUBLISHED'
    and not d.blocked and d.detail_date>=timezone('America/New_York',now())::date
    and not exists(select 1 from public.shift_requests r where r.source_assignment_id=a.id
      and r.request_type='COVERAGE'::public.request_type and r.status='OPEN'::public.request_status)
  order by d.detail_date,d.ceremony_time
$$;

create or replace function public.get_my_swap_eligible_assignments()
returns table(assignment_id uuid, detail_date date, detail_type text, report_time time, ceremony_time time)
language sql stable security definer set search_path=public as $$
  select a.id,d.detail_date,d.detail_type::text,d.report_time,d.ceremony_time
  from public.assignments a join public.details d on d.id=a.detail_id join public.schedules s on s.id=d.schedule_id
  where public.is_active_account() and a.cadet_id=auth.uid() and a.removed_at is null and s.status='PUBLISHED'
    and not d.blocked and d.detail_date>=timezone('America/New_York',now())::date
    and not exists(select 1 from public.shift_requests r where r.source_assignment_id=a.id
      and r.request_type='SWAP'::public.request_type and r.status='OPEN'::public.request_status)
  order by d.detail_date,d.ceremony_time
$$;

create or replace function public.get_swap_requests()
returns table(id uuid, requester_id uuid, requester_name text, requester_type text, detail_date date,
  detail_type text, report_time time, ceremony_time time, reason text, status text, can_accept boolean)
language sql stable security definer set search_path=public as $$
  select r.id,p.id,p.full_name,p.cadet_type::text,d.detail_date,d.detail_type::text,d.report_time,d.ceremony_time,
    r.reason,r.status::text,
    (r.status='OPEN'::public.request_status and r.requester_id<>auth.uid()
      and p.cadet_type=(select me.cadet_type from public.profiles me where me.id=auth.uid() and me.active)
      and exists(select 1 from public.assignments mine join public.details mine_detail on mine_detail.id=mine.detail_id
        join public.schedules mine_schedule on mine_schedule.id=mine_detail.schedule_id
        where mine.cadet_id=auth.uid() and mine.removed_at is null and mine_schedule.status='PUBLISHED'
          and mine_detail.detail_date>=timezone('America/New_York',now())::date and not mine_detail.blocked and mine_detail.detail_date<>d.detail_date))
  from public.shift_requests r join public.assignments a on a.id=r.source_assignment_id
    join public.details d on d.id=a.detail_id join public.schedules s on s.id=d.schedule_id
    join public.profiles p on p.id=r.requester_id
  where public.is_active_account() and r.request_type='SWAP'::public.request_type and s.status='PUBLISHED'
    and (r.requester_id=auth.uid() or r.accepted_by=auth.uid()
      or (r.status='OPEN'::public.request_status and p.cadet_type=(select me.cadet_type from public.profiles me where me.id=auth.uid() and me.active)))
  order by case when r.status='OPEN'::public.request_status then 0 else 1 end,d.detail_date,d.ceremony_time
$$;

create or replace function public.get_my_swap_offer_assignments(target_request_id uuid)
returns table(assignment_id uuid, detail_date date, detail_type text, report_time time, ceremony_time time)
language plpgsql security definer set search_path=public as $$
declare req public.shift_requests%rowtype; requester public.profiles%rowtype; requested_date date;
begin
  if not public.is_active_account() then raise exception 'An active roster account is required'; end if;
  select * into req from public.shift_requests where id=target_request_id and request_type='SWAP'::public.request_type and status='OPEN'::public.request_status;
  if not found then raise exception 'This swap request is no longer open'; end if;
  select * into requester from public.profiles where id=req.requester_id and active;
  if not found or requester.cadet_type<>(select me.cadet_type from public.profiles me where me.id=auth.uid() and me.active) then raise exception 'Only a matching active cadet classification may offer a swap'; end if;
  select d.detail_date into requested_date from public.assignments a join public.details d on d.id=a.detail_id
    where a.id=req.source_assignment_id and a.removed_at is null;
  return query select a.id,d.detail_date,d.detail_type::text,d.report_time,d.ceremony_time
    from public.assignments a join public.details d on d.id=a.detail_id join public.schedules s on s.id=d.schedule_id
    where a.cadet_id=auth.uid() and a.removed_at is null and s.status='PUBLISHED' and not d.blocked
      and d.detail_date>=timezone('America/New_York',now())::date and d.detail_date<>requested_date
    order by d.detail_date,d.ceremony_time;
end $$;

-- POCs must not get broad write access to assignments, attendance, requests, or
-- counseling just because they can review those workflows in the portal.
drop policy if exists "assignments staff management" on public.assignments;
drop policy if exists "assignments admin management" on public.assignments;
create policy "assignments admin management" on public.assignments for all
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "profiles self or staff" on public.profiles;
drop policy if exists "profiles self or admin" on public.profiles;
drop policy if exists "profiles self or administrator read" on public.profiles;
create policy "profiles self or administrator read" on public.profiles for select
  using ((id=auth.uid() and public.is_active_account()) or public.is_admin());

drop policy if exists "schedules signed in read" on public.schedules;
drop policy if exists "details signed in read" on public.details;
create policy "published schedules and admin drafts" on public.schedules for select to authenticated
  using (exists(select 1 from public.profiles actor where actor.id=auth.uid() and actor.active)
    and (status='PUBLISHED' or public.is_admin()));
create policy "published details and admin drafts" on public.details for select to authenticated
  using (exists(select 1 from public.profiles actor where actor.id=auth.uid() and actor.active)
    and (exists(select 1 from public.schedules s where s.id=schedule_id and s.status='PUBLISHED') or public.is_admin()));

drop policy if exists "attendance self or staff" on public.attendance;
drop policy if exists "attendance staff management" on public.attendance;
drop policy if exists "attendance self and staff read" on public.attendance;
create policy "attendance self and staff read" on public.attendance for select
  using (
    exists(select 1 from public.profiles actor where actor.id=auth.uid() and actor.active)
    and (public.is_staff() or exists(select 1 from public.assignments a where a.id=assignment_id and a.cadet_id=auth.uid()))
  );
revoke insert, update, delete on public.attendance from public, anon, authenticated;
grant select on public.attendance to authenticated;

drop policy if exists "cases involved or staff" on public.counseling_cases;
drop policy if exists "cases staff management" on public.counseling_cases;
drop policy if exists "counseling visible to recipient and POC" on public.counseling_cases;
drop policy if exists "counseling initiated by active POC or admin" on public.counseling_cases;
drop policy if exists "counseling administrator review" on public.counseling_cases;
create policy "counseling visible to recipient and POC" on public.counseling_cases for select
  using (
    exists(select 1 from public.profiles actor where actor.id=auth.uid() and actor.active)
    and (cadet_id=auth.uid() or public.is_staff())
  );
create policy "counseling initiated by active POC or admin" on public.counseling_cases for insert
  with check (
    initiated_by=auth.uid()
    and exists(select 1 from public.profiles actor where actor.id=auth.uid() and actor.active
      and (actor.cadet_type='POC' or actor.admin_level in ('ADMIN','SUPER_ADMIN')))
  );
create policy "counseling administrator review" on public.counseling_cases for update
  using (public.is_admin()) with check (public.is_admin());
revoke update on public.counseling_cases from public, anon, authenticated;
grant update (status, supervisor_remarks, void_reason, reviewed_by, closed_at) on public.counseling_cases to authenticated;
revoke insert, update, delete on public.assignments, public.shift_requests, public.profiles from public, anon, authenticated;
grant select on public.assignments, public.shift_requests, public.profiles to authenticated;

-- SECURITY DEFINER/RPC entry points are private to signed-in callers. Existing
-- per-function checks continue to authorize the permitted roles and records.
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;
grant execute on function public.get_my_attendance_roster(), public.check_in_to_my_detail(uuid),
  public.confirm_detail_attendance(uuid,public.attendance_status,text), public.mark_counseling_email_sent(uuid)
  , public.get_counseling_assignments()
  to authenticated;

notify pgrst, 'reload schema';
