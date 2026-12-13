begin;
-- Only render new previews. Never rewrite a reviewed or signed notice.
create or replace function public.format_detail_notice(
  level_no integer, member_name text, issue_date date, missed text, leadership boolean
) returns text language plpgsql stable strict set search_path='' as $fn$
declare
  heading text;
  summary text;
  actions text;
  consequences text;
  standard text := replace(public.stage_one_notice(''),chr(13),'');
begin
  if level_no not between 1 and 3 then raise exception 'Invalid counseling stage'; end if;
  heading := 'FLAG DETAIL ATTENDANCE NOTICE — STAGE ' || level_no ||
    case level_no
      when 1 then ' (VERBAL COUNSELING RECORD)'
      when 2 then ' (1ST FORMAL WRITTEN COUNSELING)'
      else ' (2ND FORMAL WRITTEN COUNSELING AND CADRE REFERRAL)' end ||
    E'\n\nTo: ' || member_name ||
    case when leadership then E'\nFrom: Wing Chief of Staff'
      when level_no=2 then E'\nFrom: Flag Detail POC / Wing Leadership'
      when level_no=3 then E'\nFrom: Wing Commander' else '' end ||
    case when level_no=3 then E'\nThrough: Detachment / Unit Cadre Advisor' else '' end ||
    E'\nDate: ' || to_char(issue_date,'FMDay, FMMonth DD, YYYY') ||
    case when level_no=1 then E'\nMissed Detail: ' else E'\nMissed Details:\n' end || missed;

  if level_no=1 and not leadership then return heading || standard; end if;

  if level_no=1 then
    summary := 'This notice records verbal counseling for failing to report as the assigned flag detail lead. Your absence left the team without its designated leader.';
    actions := $body$a. Notify the Wing Chief of Staff promptly and complete a leadership follow-up before your next assigned detail.

b. Review the monthly schedule when published. If a conflict arises, notify the Wing Chief of Staff and arrange qualified POC coverage at least 24 hours in advance.$body$;
    consequences := $body$a. A second unexcused absence this semester will result in formal written counseling through Wing Leadership.

b. Further failure to meet your leadership responsibilities may result in review by Unit Cadre.$body$;
  elsif level_no=2 then
    summary := 'This is your first formal written counseling for a second unexcused absence from flag detail this semester. Missing an assigned detail leaves other cadets to cover your duties and undermines team accountability.';
    actions := $body$a. Meet in person with the Flag Detail POC or Wing Chief of Staff. Schedule the meeting within 48 hours of receiving this notice, or within three duty days if directed by Wing Leadership.

b. Complete two make-up flag details by the deadline set by Wing Leadership. You will receive priority for manual assignment on next month's schedule.

c. Report on time for every remaining detail this semester. If a conflict arises, notify the Flag Detail POC and arrange qualified coverage or a swap at least 24 hours in advance.$body$;
    consequences := $body$a. A third unexcused absence this semester will result in a second formal written counseling and immediate referral to Unit Cadre.

b. Failure to complete the required corrective actions will also result in referral to Unit Cadre for administrative review.$body$;
  else
    summary := 'This is your second formal written counseling. You have three or more unexcused absences from flag detail this semester. Wing Leadership is referring your attendance record to Unit Cadre for formal review.';
    actions := $body$a. Report to the POC in charge or the Wing Chief of Staff to arrange a meeting with Unit Cadre about your third counseling.

b. Attend the meeting as directed. Be prepared to explain the missed details and describe how you will meet your remaining obligations.

c. Follow all instructions from Unit Cadre and report on time for every remaining assigned detail.$body$;
    consequences := $body$a. Any additional unexcused absence this semester will be documented for Unit Cadre review.

b. Failure to report for the meeting or complete directed corrective actions may result in further administrative action.$body$;
  end if;

  if leadership then
    summary := summary || ' As the POC, you are responsible for leading the team and meeting the same attendance standards you enforce.';
    if level_no>1 then
      actions := actions || E'\n\nd. Notify the Wing Chief of Staff promptly and complete a leadership follow-up before your next assigned detail. Only a qualified POC may replace you as lead.';
    end if;
  end if;
  return replace(heading || E'\n\n1. Summary of Counseling:\n' || summary ||
    E'\n\n2. Corrective Action & Expectations:\n' || actions ||
    E'\n\n3. Consequences of Further Infractions:\n' || consequences ||
    E'\n\nAccountability Rule: ' || split_part(standard,'Accountability Rule: ',2),chr(13),'');
end $fn$;
revoke all on function public.format_detail_notice(integer,text,date,text,boolean) from public, anon, authenticated;

create or replace function public.review_no_show_counseling(
  target_assignment_id uuid, reviewed_notice text default null, expected_template text default null,
  expected_draft text default null)
returns public.counseling_cases language plpgsql security definer set search_path=public as $$
declare actor public.profiles%rowtype; recipient public.profiles%rowtype; assignment_row public.assignments%rowtype;
  attendance_row public.attendance%rowtype; detail_row public.details%rowtype; semester_row public.counseling_semesters%rowtype;
  missed_dates text; count_no_shows integer; selected_stage smallint; created_case public.counseling_cases%rowtype;
  facts_text text; notice_text text; case_kind text;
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
  select string_agg(to_char(prior_detail.detail_date,'FMDay, FMMonth DD, YYYY') ||
      case prior_detail.detail_type when 'REVEILLE' then ' — Morning Reveille' else ' — Afternoon Retreat' end,
      E'\n' order by prior_detail.detail_date,prior_detail.ceremony_time,prior_detail.id)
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
  notice_text:=public.format_detail_notice(selected_stage,recipient.full_name,
    timezone('America/New_York',now())::date,missed_dates,case_kind='POC_LEADERSHIP');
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

-- Check each rendered notice, including the POC leadership variants, before committing.
do $test$
declare body text; lead_role boolean;
begin
  foreach lead_role in array array[false,true] loop
    for n in 1..3 loop
      body:=public.format_detail_notice(n,'Test Member',date '2026-12-13','Test detail',lead_role);
      if body is null or body not like '%STAGE '||n||' %' or
        body not like E'%\n\n1. Summary of Counseling:\n%\n\n2. Corrective Action & Expectations:\na. %\n\nb. %\n\n3. Consequences of Further Infractions:\na. %\n\nb. %\n\nAccountability Rule: Submitting%' or
        array_length(string_to_array(body,'Accountability Rule:'),1)<>2 or
        (lead_role and strpos(body,'Wing Chief of Staff')=0) or
        (n=2 and strpos(body,'two make-up')=0) or
        (n=3 and strpos(body,'Report to the POC in charge or the Wing Chief of Staff')=0)
      then raise exception 'Invalid stage % layout (POC %)',n,lead_role; end if;
    end loop;
  end loop;
end $test$;
commit;
