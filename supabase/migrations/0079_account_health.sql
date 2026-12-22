begin;
-- Give the sender only the context needed for an authorized request notice.
create or replace function public.det_request_notice(request_id uuid, event_action text)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',r.id,'request_type',r.request_type,'requester_id',r.requester_id,
  'accepted_by',r.accepted_by,'status',r.status,'reason',r.reason,'full_name',p.full_name,
  'detail_date',d.detail_date,'detail_type',d.detail_type,'report_time',d.report_time,'ceremony_time',d.ceremony_time)
 from public.shift_requests r join public.assignments a on a.id=r.source_assignment_id
 join public.details d on d.id=a.detail_id join public.profiles p on p.id=r.requester_id
 join public.profiles me on me.id=auth.uid() and me.active and me.onboarding_complete
 where r.id=request_id and (
  (event_action='CREATED' and r.status='OPEN' and r.requester_id=me.id and a.cadet_id=me.id and a.removed_at is null)
  or (event_action='RESOLVED' and r.status in ('ACCEPTED','APPROVED') and r.resolved_by=me.id
    and (r.accepted_by=me.id or me.admin_level='SUPER_ADMIN')))
$$;
revoke all on function public.det_request_notice(uuid,text) from public,anon;
grant execute on function public.det_request_notice(uuid,text) to authenticated;

-- This is read-only. Never include addresses, tokens or the mail body.
create or replace function public.det_access_health()
returns jsonb language plpgsql security definer set search_path='' as $$
declare missing int; last_run timestamptz;
begin
 if not exists(select from public.profiles where id=auth.uid() and active and onboarding_complete and admin_level='SUPER_ADMIN')
 then raise exception 'Super Admin access required' using errcode='42501'; end if;
 select count(*) into missing from (values
 ('authenticated','get_my_profile'),('authenticated','get_live_schedule_roster'),
 ('authenticated','admin_create_invited_cadet_profile'),('authenticated','complete_my_onboarding'),
 ('authenticated','super_admin_update_cadet_email'),('authenticated','det_request_notice'),
 ('supabase_auth_admin','det_auth_email'),('service_role','queue_det_mail'),('service_role','det_reset_allowed'),
 ('service_role','request_mail_candidates'),('service_role','claim_detail_reminders'),('service_role','complete_det_mail'),
 ('service_role','det_issue_setup'),('service_role','det_setup_access'),('service_role','det_abandon_invitation')
 ) expected(who,fn)
 where not exists(select from pg_proc p where p.pronamespace='public'::regnamespace and p.proname=fn
 and has_function_privilege(who,p.oid,'EXECUTE'));
 if not has_table_privilege('authenticated','public.profiles','select') or
 not has_table_privilege('authenticated','public.counseling_cases','select') then missing:=missing+1;end if;
 select max(h.end_time) into last_run from cron.job j join cron.job_run_details h on h.jobid=j.jobid
 where j.jobname='det607-detail-reminders' and j.active and h.status='succeeded';
 return jsonb_build_object('permissions',missing,
  'scheduler',coalesce(last_run>now()-interval '5 minutes',false),
  'mismatches',(select count(*) from public.profiles p left join auth.users u on u.id=p.id
    where p.active and (u.id is null or lower(u.email) is distinct from lower(p.email) or u.deleted_at is not null
    or u.banned_until>now() or (p.onboarding_complete and u.email_confirmed_at is null))),
  'unlinked',(select count(*) from auth.users u where u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
    and u.created_at<now()-interval '10 minutes' and not exists(select from public.profiles p where p.id=u.id and p.active)),
  'delayed',(select count(*) from reminder_private.mail where kind in ('INVITE','PASSWORD_RESET') and state='queued'
   and created<now()-interval '10 minutes'),
  'failed',(select count(*) from reminder_private.mail where kind in ('INVITE','PASSWORD_RESET') and state in ('failed','expired')
   and created>now()-interval '24 hours'));
end $$;
revoke all on function public.det_access_health() from public,anon;
grant execute on function public.det_access_health() to authenticated;
notify pgrst,'reload schema';
commit;
