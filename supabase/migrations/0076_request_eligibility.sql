begin;
create schema if not exists request_private;
revoke all on schema request_private from public, anon, authenticated;

-- Shared source of eligible assignments for posting and exchanging.
create or replace view request_private.shifts as
select a.id,a.cadet_id,a.position,p.cadet_type,d.id detail_id,d.detail_date,d.detail_type,d.report_time,d.ceremony_time
from public.assignments a join public.profiles p on p.id=a.cadet_id
join public.details d on d.id=a.detail_id join public.schedules s on s.id=d.schedule_id
where p.active and p.onboarding_complete and a.removed_at is null and not d.blocked and s.status='PUBLISHED'
and ((p.cadet_type='GMC' and a.position='CADET') or (p.cadet_type='POC' and a.position='POC_LEAD'))
and (d.detail_date + d.ceremony_time) at time zone 'America/New_York' > now()
and not exists(select from public.attendance t where t.assignment_id=a.id and (t.self_checked_in_at is not null or t.confirmed_at is not null));

create or replace view request_private.open_requests as
select r.id,r.request_type,r.requester_id,a.id source_id,a.detail_date,a.cadet_type
from public.shift_requests r join request_private.shifts a on a.id=r.source_assignment_id and a.cadet_id=r.requester_id
where r.status='OPEN';

-- Coverage needs a free day. Swaps also require a free return day for the requester.
create or replace view request_private.options as
select r.id request_id,p.id member,b.id offer
from request_private.open_requests r
join public.profiles p on p.active and p.onboarding_complete and p.cadet_type=r.cadet_type and p.id<>r.requester_id
left join request_private.shifts b on r.request_type='SWAP' and b.cadet_id=p.id
where (r.request_type='COVERAGE' or b.id is not null)
and not exists(select from public.assignments a join public.details d on d.id=a.detail_id
 where a.removed_at is null and ((a.cadet_id=p.id and d.detail_date=r.detail_date)
 or (a.cadet_id=r.requester_id and d.detail_date=b.detail_date)));

create or replace function public.request_mail_candidates(target_request_id uuid)
returns table(id uuid) language sql security definer stable set search_path='' as $$
 select distinct member from request_private.options where request_id=target_request_id
$$;
revoke all on function public.request_mail_candidates(uuid) from public,anon,authenticated;
grant execute on function public.request_mail_candidates(uuid) to service_role;

CREATE OR REPLACE FUNCTION public.get_my_coverage_eligible_assignments()
 RETURNS TABLE(assignment_id uuid, detail_date date, detail_type text, report_time time without time zone, ceremony_time time without time zone, assignment_position text)
language sql stable security definer set search_path='' as $$
 select a.id,a.detail_date,a.detail_type::text,a.report_time,a.ceremony_time,a.position
 from request_private.shifts a where a.cadet_id=auth.uid()
 and not exists(select from public.shift_requests r where r.source_assignment_id=a.id and r.request_type='COVERAGE' and r.status='OPEN')
 order by a.detail_date,a.ceremony_time
$$;

CREATE OR REPLACE FUNCTION public.create_coverage_request(target_assignment_id uuid, request_reason text)
 RETURNS uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if nullif(trim(request_reason),'') is null then raise exception 'A reason is required'; end if;
 perform 1 from public.assignments where id=target_assignment_id and cadet_id=auth.uid() for update;
 if not exists(select from public.get_my_coverage_eligible_assignments() where assignment_id=target_assignment_id)
 then raise exception 'Choose your own upcoming published shift without an open coverage request'; end if;
 insert into public.shift_requests(request_type,requester_id,source_assignment_id,status,reason)
 values('COVERAGE',auth.uid(),target_assignment_id,'OPEN',trim(request_reason)) returning id into result;
 return result;
end $$;

CREATE OR REPLACE FUNCTION public.get_coverage_requests()
 RETURNS TABLE(id uuid, requester_id uuid, requester_name text, requester_type text, source_assignment_id uuid, detail_id uuid, detail_date date, detail_type text, report_time time without time zone, ceremony_time time without time zone, assignment_position text, reason text, status text, accepted_by uuid, accepted_by_name text, created_at timestamp with time zone, resolved_at timestamp with time zone, admin_note text, can_accept boolean)
language sql stable security definer set search_path='' as $$
 select r.id,p.id,p.full_name,p.cadet_type::text,a.id,d.id,d.detail_date,d.detail_type::text,d.report_time,d.ceremony_time,
 a.position,r.reason,r.status::text,r.accepted_by,accepted.full_name,r.created_at,r.resolved_at,r.admin_note,eligible.ok
 from public.shift_requests r join public.assignments a on a.id=r.source_assignment_id
 join public.details d on d.id=a.detail_id join public.profiles p on p.id=r.requester_id
 left join public.profiles accepted on accepted.id=r.accepted_by
 cross join lateral (select exists(select from request_private.options o where o.request_id=r.id and o.member=auth.uid()) ok) eligible
 where r.request_type='COVERAGE' and exists(select from public.profiles me where me.id=auth.uid() and me.active and me.onboarding_complete)
 and (r.status<>'OPEN' or exists(select from request_private.open_requests q where q.id=r.id))
 and (public.is_admin() or r.requester_id=auth.uid() or r.accepted_by=auth.uid() or eligible.ok)
 order by (r.status='OPEN') desc,d.detail_date,d.ceremony_time,r.created_at
$$;

CREATE OR REPLACE FUNCTION public.get_my_swap_eligible_assignments()
 RETURNS TABLE(assignment_id uuid, detail_date date, detail_type text, report_time time without time zone, ceremony_time time without time zone)
language sql stable security definer set search_path='' as $$
 select a.id,a.detail_date,a.detail_type::text,a.report_time,a.ceremony_time
 from request_private.shifts a where a.cadet_id=auth.uid()
 and not exists(select from public.shift_requests r where r.source_assignment_id=a.id and r.request_type='SWAP' and r.status='OPEN')
 order by a.detail_date,a.ceremony_time
$$;

CREATE OR REPLACE FUNCTION public.create_swap_request(target_assignment_id uuid, request_reason text)
 RETURNS uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if nullif(trim(request_reason),'') is null then raise exception 'A reason is required'; end if;
 perform 1 from public.assignments where id=target_assignment_id and cadet_id=auth.uid() for update;
 if not exists(select from public.get_my_swap_eligible_assignments() where assignment_id=target_assignment_id)
 then raise exception 'Choose your own upcoming published shift without an open swap request'; end if;
 insert into public.shift_requests(request_type,requester_id,source_assignment_id,status,reason)
 values('SWAP',auth.uid(),target_assignment_id,'OPEN',trim(request_reason)) returning id into result;
 return result;
end $$;

CREATE OR REPLACE FUNCTION public.get_swap_requests()
 RETURNS TABLE(id uuid, requester_id uuid, requester_name text, requester_type text, detail_date date, detail_type text, report_time time without time zone, ceremony_time time without time zone, reason text, status text, can_accept boolean)
language sql stable security definer set search_path='' as $$
 select r.id,p.id,p.full_name,p.cadet_type::text,d.detail_date,d.detail_type::text,d.report_time,d.ceremony_time,
 r.reason,r.status::text,eligible.ok
 from public.shift_requests r join public.assignments a on a.id=r.source_assignment_id
 join public.details d on d.id=a.detail_id join public.profiles p on p.id=r.requester_id

 cross join lateral (select exists(select from request_private.options o where o.request_id=r.id and o.member=auth.uid()) ok) eligible
 where r.request_type='SWAP' and exists(select from public.profiles me where me.id=auth.uid() and me.active and me.onboarding_complete)
 and (r.status<>'OPEN' or exists(select from request_private.open_requests q where q.id=r.id))
 and (public.is_admin() or r.requester_id=auth.uid() or r.accepted_by=auth.uid() or eligible.ok)
 order by (r.status='OPEN') desc,d.detail_date,d.ceremony_time,r.created_at
$$;

CREATE OR REPLACE FUNCTION public.get_my_swap_offer_assignments(target_request_id uuid)
 RETURNS TABLE(assignment_id uuid, detail_date date, detail_type text, report_time time without time zone, ceremony_time time without time zone)
language sql stable security definer set search_path='' as $$
 select a.id,a.detail_date,a.detail_type::text,a.report_time,a.ceremony_time
 from request_private.options o join request_private.shifts a on o.offer=a.id
 where o.member=auth.uid() and o.request_id=target_request_id
 order by a.detail_date,a.ceremony_time
$$;

CREATE OR REPLACE FUNCTION public.get_coverage_assignment_candidates(target_request_id uuid)
 RETURNS TABLE(id uuid, full_name text, cadet_type text, monthly_shift_count bigint)
language sql stable security definer set search_path='' as $$
 select p.id,p.full_name,p.cadet_type::text,
 (select count(*) from public.assignments a join public.details d on d.id=a.detail_id
 where a.cadet_id=p.id and a.removed_at is null and not d.blocked
 and date_trunc('month',d.detail_date)=date_trunc('month',r.detail_date))
 from request_private.options o join public.profiles p on p.id=o.member
 join request_private.open_requests r on r.id=o.request_id
 where o.request_id=target_request_id and r.request_type='COVERAGE'
 and exists(select from public.profiles me where me.id=auth.uid() and me.active and me.admin_level='SUPER_ADMIN')
 order by 4,2
$$;

-- Serialize overlapping trades, then recheck eligibility after taking locks.
create or replace function request_private.resolve(req_id uuid, volunteer uuid, offered uuid, placement boolean, note text)
returns uuid language plpgsql set search_path='' as $$
declare req public.shift_requests%rowtype; result uuid;
begin
 if placement and not exists(select from public.profiles where id=auth.uid() and active and admin_level='SUPER_ADMIN')
 then raise exception 'Super Admin access is required'; end if;
 select * into req from public.shift_requests where id=req_id and status='OPEN';
 if not found then raise exception 'Request no longer open'; end if;
 perform 1 from public.profiles where id in (req.requester_id,volunteer) order by id for update;
 perform 1 from public.assignments where id in (req.source_assignment_id,offered) order by id for update;
 perform 1 from public.shift_requests where source_assignment_id in (req.source_assignment_id,offered) and status='OPEN' order by id for update;
 if not exists(select from request_private.options o where o.request_id=req_id and o.member=volunteer and o.offer is not distinct from offered)
 then raise exception 'Request unavailable or schedule conflict. Refresh requests.'; end if;
 if offered is null then
  update public.assignments set removed_at=now() where id=req.source_assignment_id;
  insert into public.assignments(detail_id,cadet_id,position,source,assigned_by)
  select detail_id,volunteer,position,'COVERAGE',auth.uid() from public.assignments where id=req.source_assignment_id returning id into result;
 else
  update public.assignments set cadet_id=case when id=offered then req.requester_id else volunteer end,
   source='SWAP',assigned_by=auth.uid(),assigned_at=now() where id in (offered,req.source_assignment_id);
 end if;
 update public.shift_requests set status=(case when placement then 'APPROVED' else 'ACCEPTED' end)::public.request_status,
 accepted_by=volunteer,resolved_at=now(),resolved_by=auth.uid(),admin_note=nullif(trim(note),'') where id=req_id;
 update public.shift_requests set status='CANCELLED',resolved_at=now(),resolved_by=auth.uid()
 where status='OPEN' and source_assignment_id in (req.source_assignment_id,offered);
 return result;
end $$;

CREATE OR REPLACE FUNCTION public.accept_swap_request(target_request_id uuid, offered_assignment_id uuid)
 RETURNS void
language plpgsql security definer set search_path='' as $$
begin
 if offered_assignment_id is null then raise exception 'Choose a shift to exchange'; end if;
 perform request_private.resolve(target_request_id,auth.uid(),offered_assignment_id,false,null);
end $$;

CREATE OR REPLACE FUNCTION public.accept_coverage_request(target_request_id uuid)
 RETURNS uuid
language sql security definer set search_path='' as $$
 select request_private.resolve(target_request_id,auth.uid(),null,false,null)
$$;

CREATE OR REPLACE FUNCTION public.admin_assign_coverage_request(target_request_id uuid, target_cadet_id uuid, new_admin_note text DEFAULT NULL::text)
 RETURNS uuid
language sql security definer set search_path='' as $$
 select request_private.resolve(target_request_id,target_cadet_id,null,true,new_admin_note)
$$;
commit;
