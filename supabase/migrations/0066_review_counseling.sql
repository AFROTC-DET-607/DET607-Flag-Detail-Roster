begin;
-- Retire the direct-send API. Only the explicit reviewed submission inserts a notice.
revoke execute on function public.create_no_show_counseling(uuid) from public,anon,authenticated;
drop trigger if exists apply_stage_one_notice on public.counseling_cases;
create or replace function public.stage_one_notice(original text)
returns text language sql immutable strict set search_path='' as $$
  select split_part(original, E'\n\n1. Summary of Counseling:', 1) || E'\n\n' || $notice$1. Summary of Counseling:
This notice records verbal counseling regarding failure to report for assigned flag detail. Respect for the U.S. flag and honoring your commitments are foundational expectations in Air Force ROTC. Showing up on time to a scheduled flag detail is a simple, straightforward task—yet it directly reflects the time management, self-discipline, and accountability required of a future Air Force officer. When a cadet misses a detail without arranging a replacement in advance, it places an unfair burden on fellow cadets.

2. Corrective Action & Expectations:
a. Review the monthly flag detail schedule as soon as it is published and manage your calendar effectively. Request qualified coverage or a swap at least 24 hours before the detail or find a replacement.

b. If an unavoidable conflict arises in the future, you are required to find a qualified replacement and notify the Flag Detail POC at least 24 hours in advance.

3. Consequences of Further Infractions:
a. A second unexcused absence this semester will result in a formal written counseling routed through Wing Leadership.

b. A second unexcused absence also requires an in-person meeting with the Flag Detail POC or Chief of Staff and results in priority manual assignment on next month's schedule.

Accountability Rule: Submitting a swap or coverage request does not relieve you of duty. You remain personally responsible for the shift and must secure your own replacement until another cadet officially accepts and fills the slot.$notice$;
$$;

create or replace function public.review_no_show_counseling(
  target_assignment_id uuid, reviewed_notice text default null, expected_template text default null,
  expected_draft text default null)
returns public.counseling_cases language plpgsql security definer set search_path=public as $$
declare actor public.profiles%rowtype; recipient public.profiles%rowtype; assignment_row public.assignments%rowtype;
  attendance_row public.attendance%rowtype; detail_row public.details%rowtype; semester_row public.counseling_semesters%rowtype;
  missed_dates text; count_no_shows integer; selected_stage smallint; created_case public.counseling_cases%rowtype;
  facts_text text; expected_text text; action_text text; notice_text text; case_kind text;
begin
  select * into actor from public.profiles where id=auth.uid() and active;
  if not found then raise exception 'An active roster account is required'; end if;
  if actor.cadet_type<>'POC' and actor.admin_level not in ('ADMIN','SUPER_ADMIN') then raise exception 'POC or administrator access is required'; end if;
  select * into assignment_row from public.assignments where id=target_assignment_id and removed_at is null for share;
  if not found then raise exception 'The assigned flag detail was not found'; end if;
  select * into recipient from public.profiles where id=assignment_row.cadet_id and active;
  if not found then raise exception 'The assigned member is not active'; end if;
  if recipient.cadet_type='POC' and actor.admin_level<>'SUPER_ADMIN' then raise exception 'Only the Super Admin may counsel a POC'; end if;
  if actor.cadet_type='POC' and actor.admin_level='NONE' then
    if recipient.id=actor.id or recipient.cadet_type<>'GMC' or not exists(
      select 1 from public.assignments lead where lead.detail_id=assignment_row.detail_id and lead.cadet_id=actor.id and lead.position='POC_LEAD' and lead.removed_at is null
    ) then raise exception 'POCs may counsel only GMCs on details they lead'; end if;
  elsif actor.admin_level not in ('ADMIN','SUPER_ADMIN') then raise exception 'Administrator access is required'; end if;

  select * into attendance_row from public.attendance where assignment_id=assignment_row.id and status='NO_SHOW' and confirmed_at is not null for update;
  if not found then raise exception 'Confirm the assignment as NO SHOW before generating counseling'; end if;
  select * into detail_row from public.details where id=assignment_row.detail_id;
  select * into strict semester_row from public.counseling_semesters
    where detail_row.detail_date between start_date and end_date;

  -- Serialize concurrent stage generation for the same member and semester.
  perform pg_advisory_xact_lock(hashtextextended(recipient.id::text||semester_row.id::text,0));
  select * into created_case from public.counseling_cases where attendance_id=attendance_row.id and stage is not null;
  if found and created_case.status <> 'DRAFT' then
    if reviewed_notice is not null then raise exception 'This case already exists. Refresh the case list.'; end if;
    return created_case;
  end if;
  if actor.id=recipient.id then raise exception 'You cannot issue your own counseling'; end if;
  select count(*) into count_no_shows from public.attendance a
    join public.assignments prior_assignment on prior_assignment.id=a.assignment_id
    join public.details prior_detail on prior_detail.id=prior_assignment.detail_id
    where prior_assignment.cadet_id=recipient.id and prior_assignment.removed_at is null and a.status='NO_SHOW' and a.confirmed_at is not null
      and prior_detail.detail_date between semester_row.start_date and semester_row.end_date
      and (prior_detail.detail_date, prior_detail.ceremony_time, prior_detail.id)
       <= (detail_row.detail_date, detail_row.ceremony_time, detail_row.id)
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
      and (prior_detail.detail_date, prior_detail.ceremony_time, prior_detail.id)
       <= (detail_row.detail_date, detail_row.ceremony_time, detail_row.id)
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
    action_text:=null;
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
    notice_text:='FLAG DETAIL ATTENDANCE NOTICE — STAGE 1 (VERBAL COUNSELING RECORD)'||E'\n\nTo: '||recipient.full_name||E'\nDate: '||to_char(timezone('America/New_York',now())::date,'FMDay, FMMonth DD, YYYY')||E'\nMissed Detail: '||to_char(detail_row.detail_date,'FMDay, FMMonth DD, YYYY')||' — '||case detail_row.detail_type when 'REVEILLE' then 'Morning Reveille' else 'Afternoon Retreat' end||E'\n\n1. Summary of Counseling:';
  elsif selected_stage=2 then
    notice_text:='LETTER OF COUNSELING — STAGE 2 (FLAG DETAIL ACCOUNTABILITY)'||E'\n\nTo: '||recipient.full_name||E'\nFrom: Flag Detail POC / Wing Leadership'||E'\nDate: '||to_char(timezone('America/New_York',now())::date,'FMDay, FMMonth DD, YYYY')||E'\nMissed Details: '||coalesce(missed_dates,to_char(detail_row.detail_date,'FMDay, FMMonth DD, YYYY'))||E'\n\n1. Reason for Counseling: This is your second unexcused absence this semester. Repeatedly missing assigned duties demonstrates a failure to meet reliability and personal accountability standards.'||E'\n\n2. Required Corrective Action: '||action_text||E'\n\n3. Cadre Escalation Warning: '||notice_text;
  else
    notice_text:='CADRE REFERRAL & FORMAL WARNING — STAGE 3'||E'\n\nTo: '||recipient.full_name||E'\nFrom: Wing Commander'||E'\nThrough: Detachment / Unit Cadre Advisor'||E'\nDate: '||to_char(timezone('America/New_York',now())::date,'FMDay, FMMonth DD, YYYY')||E'\nMissed Details: '||coalesce(missed_dates,to_char(detail_row.detail_date,'FMDay, FMMonth DD, YYYY'))||E'\n\n1. Summary of Pattern: After prior counseling and corrective action, you failed to report again for assigned flag detail. This matter is referred to Unit Cadre.'||E'\n\n2. Mandatory Action: '||action_text||E'\n\nPrior counseling records and digital sign-offs from this semester are attached to this referral.';
  end if;

  if selected_stage=1 and case_kind='FLAG_DETAIL_NO_SHOW' then
    notice_text:=public.stage_one_notice(notice_text);
  end if;
  if reviewed_notice is null then
    created_case.assignment_id:=assignment_row.id;
    created_case.cadet_id:=recipient.id;
    created_case.status:='DRAFT';
    created_case.semester_id:=semester_row.id;
    created_case.no_show_count:=count_no_shows;
    created_case.stage:=selected_stage;
    created_case.counseling_kind:=case_kind;
    created_case.drafted_text:=notice_text;
    return created_case;
  end if;
  if expected_template is distinct from (semester_row.id::text||':'||count_no_shows::text||':'||notice_text) or expected_draft is distinct from created_case.id::text then
    raise exception 'The case or template changed. Reopen the preview before sending.';
  end if;
  if reviewed_notice !~ '[^[:space:]]' or length(reviewed_notice)>16000 then
    raise exception 'Enter a notice of up to 16000 characters';
  end if;
  if created_case.id is not null then
    update public.counseling_cases set drafted_text=reviewed_notice,stage=selected_stage,
        semester_id=semester_row.id,no_show_count=count_no_shows,counseling_kind=case_kind,
        initiated_by=actor.id,counselor_id=actor.id,status='AWAITING_CADET_SIGNATURE',
        expected_standards=null,corrective_action=null,facts=facts_text,
        reason=case when case_kind='POC_LEADERSHIP' then 'POC leadership accountability'
          when selected_stage=1 then 'Detail Documented Verbal Warning'
          when selected_stage=2 then 'Detail 1ST Formal Written Counseling' else 'Detail 2ND Formal Written Counseling' end
      where id=created_case.id and status='DRAFT' and signed_at is null
      returning * into created_case;
    if not found then raise exception 'This draft has changed. Refresh the case list.'; end if;
    return created_case;
  end if;
  insert into public.counseling_cases(attendance_id,assignment_id,cadet_id,initiated_by,counselor_id,reason,facts,
    expected_standards,corrective_action,drafted_text,status,sent_at,semester_id,stage,no_show_count,counseling_kind)
  values(attendance_row.id,assignment_row.id,recipient.id,actor.id,actor.id,
    case when recipient.cadet_type='POC' then 'POC leadership accountability' else case selected_stage when 1 then 'Detail Documented Verbal Warning' when 2 then 'Detail 1ST Formal Written Counseling' else 'Detail 2ND Formal Written Counseling' end end,
    facts_text,null,null,reviewed_notice,'AWAITING_CADET_SIGNATURE',null,semester_row.id,selected_stage,count_no_shows,case_kind)
  returning * into created_case;
  insert into public.audit_events(actor_id,entity_type,entity_id,action,after_data)
  values(actor.id,'counseling_case',created_case.id,'NO_SHOW_COUNSELING_GENERATED',jsonb_build_object('attendance_id',attendance_row.id,'semester_id',semester_row.id,'stage',selected_stage,'no_show_count',count_no_shows,'recipient_id',recipient.id));
  return created_case;
end $$;

revoke all on function public.review_no_show_counseling(uuid,text,text,text) from public,anon;
grant execute on function public.review_no_show_counseling(uuid,text,text,text) to authenticated;
-- Never show a recipient an unsent draft, including POC recipients.
drop policy if exists "private counseling drafts" on public.counseling_cases;
create policy "private counseling drafts" on public.counseling_cases as restrictive for select to authenticated
  using (status <> 'DRAFT' or (cadet_id <> auth.uid() and public.is_staff()));
drop policy if exists "manual counseling only" on public.counseling_cases;
create policy "manual counseling only" on public.counseling_cases as restrictive for insert to authenticated
  with check (stage is null and attendance_id is null and cadet_id<>auth.uid());
-- Legacy unsigned notices should contain exactly the wording the cadet will acknowledge.
update public.counseling_cases set drafted_text=public.stage_one_notice(drafted_text),corrective_action=null,expected_standards=null
where stage=1 and counseling_kind='FLAG_DETAIL_NO_SHOW' and signed_at is null
  and status in ('DRAFT','AWAITING_CADET_SIGNATURE')
  and drafted_text like '%An unfilled shift burdens fellow cadets.%'
  and strpos(drafted_text,E'\n\n1. Summary of Counseling:')>0;
create or replace function public.issue_manual_draft(target_id uuid,previous_body text,reviewed_body text)
returns public.counseling_cases language plpgsql security definer set search_path=public as $$
declare saved public.counseling_cases%rowtype;
begin
  if not exists(select 1 from public.profiles where id=auth.uid() and active and admin_level='SUPER_ADMIN') then
    raise exception 'Super Admin access required';
  end if;
  if reviewed_body is null or reviewed_body !~ '[^[:space:]]' or length(reviewed_body)>16000 then
    raise exception 'A notice is required';
  end if;
  update public.counseling_cases set drafted_text=reviewed_body, facts=reviewed_body,
    expected_standards=null,corrective_action=null,counseling_kind='MANUAL_NOTICE',status='AWAITING_CADET_SIGNATURE'
    where id=target_id and status='DRAFT' and stage is null and cadet_id<>auth.uid() and signed_at is null
      and jsonb_build_array(facts,expected_standards,corrective_action,reason)=previous_body::jsonb
      and exists(select 1 from public.profiles p where p.id=counseling_cases.cadet_id and p.active)
    returning * into saved;
  if not found then raise exception 'Draft changed or recipient unavailable. Refresh before sending.'; end if;
  return saved;
end $$;
revoke execute on function public.super_admin_send_counseling_draft(uuid) from public,anon,authenticated;
revoke all on function public.issue_manual_draft(uuid,text,text) from public,anon;
grant execute on function public.issue_manual_draft(uuid,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
