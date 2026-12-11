-- Semester-scoped no-show progression and auditable Super Admin waivers.
create table public.counseling_semesters (
  id uuid primary key default gen_random_uuid(),
  label text not null unique check (length(trim(label)) between 3 and 80),
  start_date date not null,
  end_date date not null,
  active boolean not null default false,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create unique index one_active_counseling_semester on public.counseling_semesters(active) where active;

alter table public.counseling_cases
  add column if not exists semester_id uuid references public.counseling_semesters(id),
  add column if not exists stage smallint check (stage between 1 and 3),
  add column if not exists no_show_count smallint check (no_show_count between 1 and 32767),
  add column if not exists counseling_kind text;
create unique index if not exists one_progressive_counseling_per_attendance
  on public.counseling_cases(attendance_id) where attendance_id is not null and stage is not null;

create table public.counseling_waivers (
  id uuid primary key default gen_random_uuid(),
  attendance_id uuid not null unique references public.attendance(id) on delete cascade,
  semester_id uuid not null references public.counseling_semesters(id),
  cadet_id uuid not null references public.profiles(id),
  granted_by uuid not null references public.profiles(id),
  reason text not null check (length(trim(reason)) between 5 and 500),
  created_at timestamptz not null default now()
);

alter table public.counseling_semesters enable row level security;
alter table public.counseling_waivers enable row level security;
create policy "active members read counseling semesters" on public.counseling_semesters for select to authenticated
  using (exists(select 1 from public.profiles p where p.id=auth.uid() and p.active));
create policy "super admins read counseling waivers" on public.counseling_waivers for select to authenticated
  using (exists(select 1 from public.profiles p where p.id=auth.uid() and p.active and p.admin_level='SUPER_ADMIN'));
revoke all on public.counseling_semesters, public.counseling_waivers from public, anon, authenticated;
grant select on public.counseling_semesters to authenticated;
grant select on public.counseling_waivers to authenticated;

create or replace function public.create_counseling_semester(new_label text, new_start_date date, new_end_date date)
returns uuid language plpgsql security definer set search_path=public as $$
declare created_id uuid;
begin
  if not exists(select 1 from public.profiles p where p.id=auth.uid() and p.active and p.admin_level='SUPER_ADMIN') then
    raise exception 'Super Admin access is required to create semesters';
  end if;
  if nullif(trim(new_label),'') is null or length(trim(new_label))>80 or new_end_date<new_start_date then
    raise exception 'Enter a semester name and a valid date range';
  end if;
  insert into public.counseling_semesters(label,start_date,end_date,created_by)
  values(trim(new_label),new_start_date,new_end_date,auth.uid()) returning id into created_id;
  insert into public.audit_events(actor_id,entity_type,entity_id,action,after_data)
  values(auth.uid(),'counseling_semester',created_id,'CREATED',jsonb_build_object('label',trim(new_label),'start_date',new_start_date,'end_date',new_end_date));
  return created_id;
end $$;

create or replace function public.set_active_counseling_semester(target_semester_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare previous_id uuid;
begin
  if not exists(select 1 from public.profiles p where p.id=auth.uid() and p.active and p.admin_level='SUPER_ADMIN') then
    raise exception 'Super Admin access is required to change the active semester';
  end if;
  select id into previous_id from public.counseling_semesters where active;
  update public.counseling_semesters set active=false where active;
  update public.counseling_semesters set active=true where id=target_semester_id;
  if not found then raise exception 'Semester not found'; end if;
  insert into public.audit_events(actor_id,entity_type,entity_id,action,before_data,after_data)
  values(auth.uid(),'counseling_semester',target_semester_id,'ACTIVATED',
    case when previous_id is null then null else jsonb_build_object('active_semester_id',previous_id) end,
    jsonb_build_object('active_semester_id',target_semester_id));
end $$;

create or replace function public.grant_no_show_waiver(target_attendance_id uuid, waiver_reason text)
returns uuid language plpgsql security definer set search_path=public as $$
declare attendance_row public.attendance%rowtype; assignment_row public.assignments%rowtype; detail_day date; active_semester public.counseling_semesters%rowtype; waiver_id uuid;
begin
  if not exists(select 1 from public.profiles p where p.id=auth.uid() and p.active and p.admin_level='SUPER_ADMIN') then
    raise exception 'Only the Super Admin may grant no-show waivers';
  end if;
  if nullif(trim(waiver_reason),'') is null or length(trim(waiver_reason))>500 then raise exception 'Enter a waiver reason of 1 to 500 characters'; end if;
  select * into active_semester from public.counseling_semesters where active;
  if not found then raise exception 'Create and activate a counseling semester first'; end if;
  select * into attendance_row from public.attendance where id=target_attendance_id and status='NO_SHOW' and confirmed_at is not null;
  if not found then raise exception 'A confirmed no-show attendance record is required'; end if;
  select * into assignment_row from public.assignments where id=attendance_row.assignment_id;
  select detail_date into detail_day from public.details where id=assignment_row.detail_id;
  if detail_day not between active_semester.start_date and active_semester.end_date then raise exception 'The no-show is outside the active semester'; end if;
  insert into public.counseling_waivers(attendance_id,semester_id,cadet_id,granted_by,reason)
  values(attendance_row.id,active_semester.id,assignment_row.cadet_id,auth.uid(),trim(waiver_reason)) returning id into waiver_id;
  insert into public.audit_events(actor_id,entity_type,entity_id,action,after_data)
  values(auth.uid(),'counseling_waiver',waiver_id,'GRANTED',jsonb_build_object('attendance_id',attendance_row.id,'cadet_id',assignment_row.cadet_id,'semester_id',active_semester.id,'reason',trim(waiver_reason)));
  return waiver_id;
end $$;

create or replace function public.create_no_show_counseling(target_assignment_id uuid)
returns public.counseling_cases language plpgsql security definer set search_path=public as $$
declare actor public.profiles%rowtype; recipient public.profiles%rowtype; assignment_row public.assignments%rowtype;
  attendance_row public.attendance%rowtype; detail_row public.details%rowtype; semester_row public.counseling_semesters%rowtype;
  missed_dates text; count_no_shows integer; selected_stage smallint; created_case public.counseling_cases%rowtype;
  facts_text text; expected_text text; action_text text; notice_text text; case_kind text;
begin
  select * into actor from public.profiles where id=auth.uid() and active;
  if not found then raise exception 'An active roster account is required'; end if;
  if actor.cadet_type<>'POC' and actor.admin_level not in ('ADMIN','SUPER_ADMIN') then raise exception 'POC or administrator access is required'; end if;
  select * into assignment_row from public.assignments where id=target_assignment_id and removed_at is null;
  if not found then raise exception 'The assigned flag detail was not found'; end if;
  select * into recipient from public.profiles where id=assignment_row.cadet_id and active;
  if not found then raise exception 'The assigned member is not active'; end if;
  if recipient.cadet_type='POC' and actor.admin_level<>'SUPER_ADMIN' then raise exception 'Only the Super Admin may counsel a POC'; end if;
  if actor.cadet_type='POC' and actor.admin_level='NONE' then
    if recipient.id=actor.id or recipient.cadet_type<>'GMC' or not exists(
      select 1 from public.assignments lead where lead.detail_id=assignment_row.detail_id and lead.cadet_id=actor.id and lead.position='POC_LEAD' and lead.removed_at is null
    ) then raise exception 'POCs may counsel only GMCs on details they lead'; end if;
  elsif actor.admin_level not in ('ADMIN','SUPER_ADMIN') then raise exception 'Administrator access is required'; end if;

  select * into attendance_row from public.attendance where assignment_id=assignment_row.id and status='NO_SHOW' and confirmed_at is not null;
  if not found then raise exception 'Confirm the assignment as NO SHOW before generating counseling'; end if;
  select * into detail_row from public.details where id=assignment_row.detail_id;
  select * into semester_row from public.counseling_semesters where active;
  if not found then raise exception 'The Super Admin must activate the current semester before counseling can be generated'; end if;
  if detail_row.detail_date not between semester_row.start_date and semester_row.end_date then
    raise exception 'This missed detail is outside the active semester date range';
  end if;

  -- Serialize concurrent stage generation for the same member and semester.
  perform pg_advisory_xact_lock(hashtextextended(recipient.id::text||semester_row.id::text,0));
  select * into created_case from public.counseling_cases where attendance_id=attendance_row.id and stage is not null;
  if found then return created_case; end if;
  select count(*) into count_no_shows from public.attendance a
    join public.assignments prior_assignment on prior_assignment.id=a.assignment_id
    join public.details prior_detail on prior_detail.id=prior_assignment.detail_id
    where prior_assignment.cadet_id=recipient.id and prior_assignment.removed_at is null and a.status='NO_SHOW' and a.confirmed_at is not null
      and prior_detail.detail_date between semester_row.start_date and semester_row.end_date
      and not exists(select 1 from public.counseling_waivers w where w.attendance_id=a.id and w.semester_id=semester_row.id);
  if exists(select 1 from public.counseling_waivers w where w.attendance_id=attendance_row.id and w.semester_id=semester_row.id) then
    raise exception 'This no-show has a waiver and cannot generate progressive counseling';
  end if;
  selected_stage:=least(greatest(count_no_shows,1),3)::smallint;
  select string_agg(to_char(prior_detail.detail_date,'FMDay, FMMonth DD, YYYY'),' and ' order by prior_detail.detail_date)
    into missed_dates from public.attendance a join public.assignments prior_assignment on prior_assignment.id=a.assignment_id
    join public.details prior_detail on prior_detail.id=prior_assignment.detail_id
    where prior_assignment.cadet_id=recipient.id and prior_assignment.removed_at is null and a.status='NO_SHOW' and a.confirmed_at is not null
      and prior_detail.detail_date between semester_row.start_date and semester_row.end_date
      and not exists(select 1 from public.counseling_waivers w where w.attendance_id=a.id and w.semester_id=semester_row.id);
  case_kind:=case when recipient.cadet_type='POC' then 'POC_LEADERSHIP' else 'FLAG_DETAIL_NO_SHOW' end;
  facts_text:=case when recipient.cadet_type='POC' then
    'Leadership accountability: the POC did not report for an assigned flag detail on '||to_char(detail_row.detail_date,'FMDay, FMMonth DD, YYYY')||'.'
    else 'Confirmed unexcused absence from assigned '||case detail_row.detail_type when 'REVEILLE' then 'Reveille' else 'Retreat' end||' flag detail on '||to_char(detail_row.detail_date,'FMDay, FMMonth DD, YYYY')||'. Semester: '||semester_row.label||'. Unwaived no-shows this semester: '||count_no_shows||'.' end;
  expected_text:='Report at the published report time, remain accountable for the assigned detail, and arrange qualified coverage in advance when an unavoidable conflict arises.';
  if recipient.cadet_type='POC' then
    action_text:='As the detail lead, maintain the standard you enforce, notify the Wing Chief of Staff promptly, and complete a leadership follow-up before your next assigned detail.';
    notice_text:='This leadership counseling is a formal accountability record. Repeated failure to perform assigned POC duties may result in further Wing Leadership and cadre review.';
  elsif selected_stage=1 then
    action_text:='Review the semester flag-detail schedule and set reminders. If an unavoidable conflict arises, request qualified coverage or a swap at least 24 hours before the detail. Make up this missed shift by signing up for an open detail before the date set by the POC.';
    notice_text:='A second unexcused absence this semester will result in a formal written counseling routed through Wing Leadership.';
  elsif selected_stage=2 then
    action_text:='Schedule an in-person or virtual check-in with the Wing Chief of Staff, Vice Wing Commander, or Wing Commander within 48 hours or 3 duty days. Complete two make-up flag details by the date set by Wing Leadership and maintain full attendance for remaining details.';
    notice_text:='A further unexcused absence this semester will result in referral to Unit Cadre for formal administrative review.';
  else
    action_text:='Report to the POC in charge or the Wing Chief of Staff to meet with Unit Cadre. Bring any relevant context and follow all instructions provided.';
    notice_text:='This third unexcused absence is being referred to Unit Cadre. Prior counseling records and digital acknowledgments are part of the semester accountability record.';
  end if;
  if recipient.cadet_type='POC' then
    notice_text:=facts_text||E'\n\nRequired standard: '||expected_text||E'\n\nCorrective action: '||action_text||E'\n\nFurther failure to perform assigned leadership duties may be elevated to Wing Leadership and Unit Cadre.';
  elsif selected_stage=1 then
    notice_text:='FLAG DETAIL ATTENDANCE NOTICE — STAGE 1 (VERBAL COUNSELING RECORD)'||E'\n\nTo: '||recipient.full_name||E'\nDate: '||to_char(timezone('America/New_York',now())::date,'FMDay, FMMonth DD, YYYY')||E'\nMissed Detail: '||to_char(detail_row.detail_date,'FMDay, FMMonth DD, YYYY')||' — '||case detail_row.detail_type when 'REVEILLE' then 'Morning Reveille' else 'Afternoon Retreat' end||E'\n\n1. Summary of Counseling: This notice records verbal counseling regarding failure to report for assigned flag detail. Respect for the U.S. flag and accountability to the team are core expectations. An unfilled shift burdens fellow cadets.'||E'\n\n2. Corrective Action & Expectations: '||action_text||E'\n\n3. Consequences of Further Infractions: '||notice_text;
  elsif selected_stage=2 then
    notice_text:='LETTER OF COUNSELING — STAGE 2 (FLAG DETAIL ACCOUNTABILITY)'||E'\n\nTo: '||recipient.full_name||E'\nFrom: Flag Detail POC / Wing Leadership'||E'\nDate: '||to_char(timezone('America/New_York',now())::date,'FMDay, FMMonth DD, YYYY')||E'\nMissed Details: '||coalesce(missed_dates,to_char(detail_row.detail_date,'FMDay, FMMonth DD, YYYY'))||E'\n\n1. Reason for Counseling: This is your second unexcused absence this semester. Repeatedly missing assigned duties demonstrates a failure to meet reliability and personal accountability standards.'||E'\n\n2. Required Corrective Action: '||action_text||E'\n\n3. Cadre Escalation Warning: '||notice_text;
  else
    notice_text:='CADRE REFERRAL & FORMAL WARNING — STAGE 3'||E'\n\nTo: '||recipient.full_name||E'\nFrom: Wing Commander'||E'\nThrough: Detachment / Unit Cadre Advisor'||E'\nDate: '||to_char(timezone('America/New_York',now())::date,'FMDay, FMMonth DD, YYYY')||E'\nMissed Details: '||coalesce(missed_dates,to_char(detail_row.detail_date,'FMDay, FMMonth DD, YYYY'))||E'\n\n1. Summary of Pattern: After prior counseling and corrective action, you failed to report again for assigned flag detail. This matter is referred to Unit Cadre.'||E'\n\n2. Mandatory Action: '||action_text||E'\n\nPrior counseling records and digital sign-offs from this semester are attached to this referral.';
  end if;

  insert into public.counseling_cases(attendance_id,assignment_id,cadet_id,initiated_by,counselor_id,reason,facts,
    expected_standards,corrective_action,drafted_text,status,sent_at,semester_id,stage,no_show_count,counseling_kind)
  values(attendance_row.id,assignment_row.id,recipient.id,actor.id,actor.id,
    case when recipient.cadet_type='POC' then 'POC leadership accountability' else case selected_stage when 1 then 'Detail Documented Verbal Warning' when 2 then 'Detail 1ST Formal Written Counseling' else 'Detail 2ND Formal Written Counseling' end end,
    facts_text,expected_text,action_text,notice_text,'AWAITING_CADET_SIGNATURE',null,semester_row.id,selected_stage,count_no_shows,case_kind)
  returning * into created_case;
  insert into public.audit_events(actor_id,entity_type,entity_id,action,after_data)
  values(actor.id,'counseling_case',created_case.id,'NO_SHOW_COUNSELING_GENERATED',jsonb_build_object('attendance_id',attendance_row.id,'semester_id',semester_row.id,'stage',selected_stage,'no_show_count',count_no_shows,'recipient_id',recipient.id));
  return created_case;
end $$;

-- POC recipients require Super Admin (Wing Chief of Staff) authority, even if
-- another POC has Admin access. Ordinary POCs counsel GMCs only.
create or replace function public.enforce_counseling_initiator_scope()
returns trigger language plpgsql security definer set search_path=public as $$
declare actor public.profiles%rowtype; recipient public.profiles%rowtype;
begin
  select * into actor from public.profiles where id=auth.uid() and active;
  if not found or (actor.cadet_type<>'POC' and actor.admin_level not in ('ADMIN','SUPER_ADMIN')) then
    raise exception 'POC or administrator access is required to initiate counseling';
  end if;
  select * into recipient from public.profiles where id=new.cadet_id and active;
  if not found then raise exception 'The counseling recipient must have an active roster account'; end if;
  if recipient.cadet_type='POC' and actor.admin_level<>'SUPER_ADMIN' then raise exception 'Only the Super Admin may counsel a POC'; end if;
  if actor.cadet_type='POC' and actor.admin_level='NONE' and (recipient.cadet_type<>'GMC' or recipient.id=actor.id) then
    raise exception 'POCs may counsel GMC cadets only';
  end if;
  return new;
end $$;

-- Explanation is optional; the signature acknowledges receipt, not agreement.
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
  if nullif(trim(typed_name),'') is null then raise exception 'Typed acknowledgment is required'; end if;
  update public.counseling_cases set cadet_explanation=nullif(trim(explanation),''),cadet_dispute=nullif(trim(dispute),''),acknowledged=true,
    signed_name=trim(typed_name),signed_at=now(),signed_snapshot=to_jsonb(counseling_cases),status='SIGNED_AWAITING_REVIEW' where id=case_id;
end $$;

revoke execute on function public.create_counseling_semester(text,date,date), public.set_active_counseling_semester(uuid),
  public.grant_no_show_waiver(uuid,text), public.create_no_show_counseling(uuid) from public, anon;
grant execute on function public.create_counseling_semester(text,date,date), public.set_active_counseling_semester(uuid),
  public.grant_no_show_waiver(uuid,text), public.create_no_show_counseling(uuid), public.sign_my_counseling(uuid,text,text,text) to authenticated;

notify pgrst, 'reload schema';
