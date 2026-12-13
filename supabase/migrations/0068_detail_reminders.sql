begin;
create extension if not exists pg_cron;
create extension if not exists pg_net;
create schema if not exists reminder_private;
revoke all on schema reminder_private from public,anon,authenticated;
create table if not exists reminder_private.jobs (
 id uuid primary key default gen_random_uuid(), detail_id uuid not null, member uuid not null,
 hours_before int not null check(hours_before in (1,24)), due timestamptz not null,
 lease uuid, retry_at timestamptz, attempts int not null default 0, accepted timestamptz, last_error text,
 unique(detail_id,member,hours_before,due)
);
create table if not exists reminder_private.tickets (
 token uuid primary key, expires timestamptz not null, mode text not null
);
alter table reminder_private.jobs enable row level security;
alter table reminder_private.tickets enable row level security;
-- Refresh against active assignments every minute. Calendar changes and transfers
-- invalidate the old job immediately, including between dispatch and claim.
create or replace view reminder_private.plan as
 select distinct a.detail_id,a.cadet_id member,h.hours_before,
 r.report_at-make_interval(hours=>h.hours_before) due,r.report_at,
 d.detail_date,d.detail_type,d.report_time,d.ceremony_time,p.email
 from public.assignments a join public.details d on a.detail_id=d.id
 join public.schedules s on d.schedule_id=s.id join public.profiles p on a.cadet_id=p.id
 cross join (values (24),(1)) h(hours_before)
 cross join lateral (select (d.detail_date+d.report_time) at time zone 'America/New_York' report_at) r
 where a.removed_at is null and p.active and not d.blocked and s.status='PUBLISHED'
 and r.report_at>now() and a.assigned_at <= r.report_at-make_interval(hours=>h.hours_before)
 and (r.report_at-make_interval(hours=>h.hours_before)>now()-interval '22 hours')
 and (h.hours_before=1 or now()<r.report_at-interval '1 hour');

create or replace view reminder_private.pending as
 select j.id,j.attempts,j.retry_at,p.* from reminder_private.jobs j
 join reminder_private.plan p using(detail_id,member,hours_before,due)
 where j.accepted is null and not exists (
 select 1 from public.notification_outbox n where n.entity_id=j.detail_id and n.recipient_id=j.member
 and n.event_type='DETAIL_REMINDER' and n.scheduled_for=j.due);

create or replace function reminder_private.tick(mode text default 'send')
returns bigint language plpgsql set search_path='' as $$
declare ticket uuid:=gen_random_uuid(); request_id bigint;
begin
 delete from reminder_private.tickets where expires<now();
 insert into reminder_private.jobs(detail_id,member,hours_before,due)
 select detail_id,member,hours_before,due from reminder_private.plan
 on conflict do nothing;
 if mode='send' and not exists(select 1 from reminder_private.pending where due<=now() and coalesce(retry_at,due)<=now()) then return null; end if;
 insert into reminder_private.tickets values(ticket,now()+interval '90 seconds',mode);
 select net.http_post(url:='https://vudktftqguxfosadufdh.supabase.co/functions/v1/detail-reminders',
 body:=jsonb_build_object('ticket',ticket),timeout_milliseconds:=50000) into request_id;
 return request_id;
end $$;

create or replace function public.claim_detail_reminders(ticket uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare task text; rows_json jsonb;
begin
 delete from reminder_private.tickets where token=ticket and expires>=now() returning mode into task;
 if task is null then raise exception 'Invalid scheduler request'; end if;
 if task='send' then
  with batch as (select id from reminder_private.pending where due<=now() and coalesce(retry_at,due)<=now()
   order by due limit 8),
  claimed as (update reminder_private.jobs j set lease=ticket,attempts=j.attempts+1,
   retry_at=now()+interval '2 minutes' from batch b where j.id=b.id and coalesce(j.retry_at,j.due)<=now()
   and j.accepted is null returning j.id)
  select jsonb_agg(to_jsonb(p)) into rows_json from claimed join reminder_private.pending p using(id);
 elsif task='reconcile' then
  select jsonb_agg(to_jsonb(p)) into rows_json from reminder_private.pending p where due>now();
 end if;
 return jsonb_build_object('mode',task,'jobs',coalesce(rows_json,'[]'::jsonb));
end $$;

create or replace function public.finish_detail_reminder(job uuid,ticket uuid,failure text)
returns void language plpgsql security definer set search_path='' as $$
declare saved reminder_private.jobs%rowtype;
begin
 update reminder_private.jobs set accepted=case when failure is null then now() end,
 last_error=left(failure,100),lease=null,
 retry_at=now()+make_interval(mins=>least(10,attempts))
 where id=job and lease=ticket and accepted is null returning * into saved;
 if found and failure is null then
  insert into public.notification_outbox(recipient_id,event_type,entity_type,entity_id,scheduled_for,delivered_at)
  values(saved.member,'DETAIL_REMINDER','DETAIL',saved.detail_id,saved.due,now());
 end if;
end $$;

create or replace function public.import_detail_reminders(job_ids uuid[])
returns int language plpgsql security definer set search_path='' as $$
declare total int;
begin
 insert into public.notification_outbox(recipient_id,event_type,entity_type,entity_id,scheduled_for)
 select member,'DETAIL_REMINDER','DETAIL',detail_id,due from reminder_private.pending where id=any(job_ids) and due>now();
 get diagnostics total=row_count;
 return total;
end $$;
revoke all on function public.claim_detail_reminders(uuid),public.finish_detail_reminder(uuid,uuid,text),public.import_detail_reminders(uuid[]) from public,anon,authenticated;
grant execute on function public.claim_detail_reminders(uuid),public.finish_detail_reminder(uuid,uuid,text),public.import_detail_reminders(uuid[]) to service_role;
notify pgrst,'reload schema';
-- Verify any legacy provider bookings before enabling cron. Reconciliation requires provider read access.
select reminder_private.tick();
select cron.schedule('det607-detail-reminders','* * * * *','select reminder_private.tick()');
commit;
