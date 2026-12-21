begin;
do $$
declare p record; caller uuid;
begin
 if exists(select from pg_proc where pronamespace='public'::regnamespace and prosecdef
 and oid<>'public.get_counseling_semesters()'::regprocedure and has_function_privilege('anon',oid,'execute'))
 then raise exception 'anonymous function access';end if;
 if exists(select from pg_class where relnamespace='public'::regnamespace and relkind='r' and
 (not relrowsecurity or has_table_privilege('anon',oid,'select,insert,update,delete,truncate,trigger,references')
 or has_table_privilege('authenticated',oid,'truncate,trigger,references'))) then raise exception 'table grants';end if;
 if has_table_privilege('authenticated','public.shift_requests','insert,update,delete')
 or has_schema_privilege('authenticated','request_private','usage')
 or has_function_privilege('authenticated','public.request_mail_candidates(uuid)','execute')
 or not has_function_privilege('service_role','public.request_mail_candidates(uuid)','execute')
 then raise exception 'request boundaries';end if;
 if exists(select from pg_proc where pronamespace='public'::regnamespace and proname ~ '(coverage|swap)'
 and not has_function_privilege('authenticated',oid,'execute')) then raise exception 'missing member access'; end if;
 for p in select id,admin_level from public.profiles where active and onboarding_complete loop
  perform set_config('request.jwt.claim.sub',p.id::text,true);
  set local role authenticated;
  perform * from public.get_my_profile();
  perform * from public.get_live_schedule_roster();
  perform * from public.get_coverage_requests();
  perform * from public.get_swap_requests();
  if p.admin_level='NONE' and exists(select from public.shift_requests where requester_id<>p.id and accepted_by is distinct from p.id)
  then raise exception 'nonparticipant access';end if;
  reset role;
 end loop;
end $$;
select 'passed' as request_access;
rollback;
