begin;
-- Preserve existing signed-in / worker access when removing inherited PUBLIC grants.
-- Skip extension-owned objects and the explicitly public semester calendar (0061).
do $$
declare f record;
begin
 for f in
  select oid::regprocedure signature,has_function_privilege('authenticated',oid,'execute') member_access,
         has_function_privilege('service_role',oid,'execute') worker_access
  from pg_proc p where pronamespace='public'::regnamespace and prokind='f'
  and p.oid <> 'public.get_counseling_semesters()'::regprocedure
  and not exists(select from pg_depend where classid='pg_proc'::regclass and objid=p.oid and deptype='e')
  and has_function_privilege('anon',oid,'execute')
 loop
  execute format('revoke execute on function %s from public,anon',f.signature);
  if f.member_access and f.signature::oid in (select oid from pg_proc where prorettype not in ('trigger'::regtype,'event_trigger'::regtype)) then
   execute format('grant execute on function %s to authenticated',f.signature);
  end if;
  if f.worker_access then execute format('grant execute on function %s to service_role',f.signature); end if;
 end loop;
end $$;

revoke truncate, references, trigger on all tables in schema public from public,anon,authenticated;
alter default privileges in schema public revoke truncate, references, trigger on tables from anon,authenticated;
revoke all on public.shift_requests from public,anon,authenticated;
grant select on public.shift_requests to authenticated;
drop policy if exists "requests own insert" on public.shift_requests;
drop policy if exists "requests own or staff update" on public.shift_requests;
drop policy if exists "requests self or staff" on public.shift_requests;
drop policy if exists "request participants and admins" on public.shift_requests;
create policy "request participants and admins" on public.shift_requests for select to authenticated
using (exists(select from public.profiles me where me.id=auth.uid() and me.active and me.onboarding_complete
 and (me.admin_level in ('ADMIN','SUPER_ADMIN') or requester_id=me.id or accepted_by=me.id)));

-- No direct API access to worker recipient lists or the internal resolver.
revoke all on schema request_private from public,anon,authenticated;
revoke all on all tables in schema request_private from public,anon,authenticated;
revoke execute on all functions in schema request_private from public,anon,authenticated;
revoke execute on function public.request_mail_candidates(uuid) from public,anon,authenticated;
grant execute on function public.request_mail_candidates(uuid) to service_role;
-- Require completed, active membership for cancellation and placement too.
create or replace function public.cancel_coverage_request(target_request_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 update public.shift_requests set status='CANCELLED',resolved_at=now(),resolved_by=auth.uid()
 where id=target_request_id and request_type='COVERAGE' and status='OPEN' and requester_id=auth.uid()
 and exists(select from public.profiles where id=auth.uid() and active and onboarding_complete);
 if not found then raise exception 'Only the requester may cancel an open coverage request';end if;
end $$;
create or replace function public.cancel_swap_request(target_request_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 update public.shift_requests set status='CANCELLED',resolved_at=now(),resolved_by=auth.uid()
 where id=target_request_id and request_type='SWAP' and status='OPEN' and requester_id=auth.uid()
 and exists(select from public.profiles where id=auth.uid() and active and onboarding_complete);
 if not found then raise exception 'Only the requester may cancel an open swap';end if;
end $$;
create or replace function public.admin_assign_coverage_request(target_request_id uuid,target_cadet_id uuid,new_admin_note text default null)
returns uuid language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.profiles where id=auth.uid() and active and onboarding_complete and admin_level='SUPER_ADMIN')
 then raise exception 'Super Admin access is required'; end if;
 return request_private.resolve(target_request_id,target_cadet_id,null,true,new_admin_note);
end $$;
commit;
