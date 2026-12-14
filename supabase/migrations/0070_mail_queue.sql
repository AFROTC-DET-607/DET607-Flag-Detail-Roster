begin;
create table reminder_private.mail (
 id uuid primary key default gen_random_uuid(), member uuid not null,
 kind text not null, entity uuid not null, category text not null,
 subject text, html text, priority int not null, dedup text unique not null,
 created timestamptz default now() not null, due timestamptz default now() not null,
 expires timestamptz not null, state text not null default 'queued',
 lease uuid, attempts int not null default 0, failure text, accepted timestamptz
);
create index mail_ready on reminder_private.mail(priority,due) where state='queued';
create table reminder_private.budget (
 day date primary key, used int not null default 0, provider_daily int, provider_monthly int,
 checked timestamptz, paused_until timestamptz
);
alter table reminder_private.mail enable row level security;
alter table reminder_private.budget enable row level security;
revoke all on reminder_private.mail,reminder_private.budget from public,anon,authenticated;
-- Conservative carry-in for prior scheduled reminders. No double booking.
insert into reminder_private.budget(day,used)
select (scheduled_for at time zone 'UTC')::date,count(*) from public.notification_outbox
where scheduled_for>now() and delivered_at is null group by 1;

create function public.queue_det_mail(person uuid,kind_in text,category_in text,entity_in uuid,title text,body text)
returns void language plpgsql security definer set search_path='' as $$
declare urgent boolean:=kind_in in ('PASSWORD_RESET','INVITE','DETAIL_BLOCKED','DETAIL_TIME_UPDATED','DETAIL_ATTENTION_UPDATED','ASSIGNMENT_UPDATED','REQUEST_RESOLVED');
begin
 if not exists(select from public.profiles where id=person and active) then raise exception 'Recipient unavailable'; end if;
 if kind_in in ('INVITE','PASSWORD_RESET') and exists(select from reminder_private.mail where state='queued' and kind=kind_in and member=person and expires>now()) then return; end if;
 if kind_in not in ('PASSWORD_RESET','INVITE','DETAIL_BLOCKED','DETAIL_TIME_UPDATED','DETAIL_ATTENTION_UPDATED','ASSIGNMENT_UPDATED','REQUEST_CREATED','REQUEST_RESOLVED','COUNSELING_SIGNATURE_REQUEST') then raise exception 'Unknown message type'; end if;
 insert into reminder_private.mail(member,kind,category,entity,subject,html,priority,dedup,expires)
 values(person,kind_in,category_in,entity_in,title,body,
 case when kind_in='PASSWORD_RESET' then 1 when urgent and kind_in<>'INVITE' then 2 when kind_in='INVITE' then 3 when kind_in='REQUEST_CREATED' then 7 else 4 end,
 concat_ws('/',kind_in,entity_in,person,case when kind_in like 'REQUEST_%' then 'once' else md5(coalesce(body,''))||floor(extract(epoch from now())/120)::text end),
 now()+case when kind_in='PASSWORD_RESET' then interval '20 minutes' when kind_in='INVITE' then interval '7 days' else interval '3 days' end)
 on conflict do nothing;
end $$;

-- Generate publication and assignment mail transactionally, independent of browser connectivity.
create function reminder_private.on_roster() returns trigger language plpgsql security definer set search_path='' as $$
declare label text; slot public.details%rowtype;
begin
 if tg_table_name='schedules' then
  label:=to_char(new.month,'FMMonth YYYY');
  insert into reminder_private.mail(member,kind,category,entity,subject,html,priority,dedup,expires)
  select p.id,'SCHEDULE_PUBLISHED','SCHEDULE',new.id,'DET 607 '||label||' flag detail schedule is open',
   '<h2>'||label||' flag detail schedule is open</h2><p>GMC and POC positions are first come, first served. <a href="https://det607flagdetail.com/">View the schedule and sign up</a>.</p>',
   5,concat_ws('/','publish',new.id,new.published_at,p.id),least(now()+interval '7 days',(new.month+interval '1 month') at time zone 'America/New_York')
  from public.profiles p where p.active on conflict do nothing;
 else
  if new.removed_at is not null or new.source in ('COVERAGE','SWAP') then return new; end if;
  if tg_op='UPDATE' and old.removed_at is null and old.cadet_id=new.cadet_id and old.detail_id=new.detail_id then return new; end if;
  select * into slot from public.details where id=new.detail_id;
  label:=initcap(slot.detail_type::text)||', '||to_char(slot.detail_date,'FMDay, FMMonth FMDD, YYYY');
  insert into reminder_private.mail(member,kind,category,entity,subject,html,priority,dedup,expires)
  values(new.cadet_id,case when new.source='SELF' then 'ASSIGNMENT_CONFIRMATION' else 'ADMIN_ASSIGNMENT' end,'DETAIL',new.detail_id,
   'DET 607 flag detail confirmed — '||label,'<h2>Flag detail confirmed</h2><p>'||label||'</p><p>Report '||to_char(slot.report_time,'HH24MI')||' Eastern. Ceremony '||to_char(slot.ceremony_time,'HH24MI')||' Eastern.</p><p><a href="https://det607flagdetail.com/">Review your assignment</a>.</p>',
   4,concat_ws('/','assignment',new.id,new.cadet_id,new.assigned_at,txid_current()),now()+interval '7 days') on conflict do nothing;
 end if;
 return new;
exception when others then
 -- Email service failures must never prevent signup. The reminder plan reads assignments directly.
 raise warning 'Mail creation failed for % (%)',tg_table_name,sqlstate;
 return new;
end $$;
create trigger mail_publish after update of status on public.schedules for each row when(new.status='PUBLISHED' and old.status is distinct from new.status) execute function reminder_private.on_roster();
create trigger mail_assignment after insert or update of removed_at,cadet_id,detail_id on public.assignments for each row execute function reminder_private.on_roster();

create function reminder_private.ready(m reminder_private.mail) returns boolean language sql stable set search_path='' as $$
 select exists(select from public.profiles p where p.id=m.member and p.active and
 case m.kind
 when 'INVITE' then not p.onboarding_complete
 when 'PASSWORD_RESET' then p.onboarding_complete
 when 'SCHEDULE_PUBLISHED' then exists(select from public.schedules s where s.id=m.entity and s.status='PUBLISHED' and s.published_at<=m.created)
 when 'DETAIL_REMINDER' then exists(select from reminder_private.pending j where j.id=m.id)
 when 'COUNSELING_SIGNATURE_REQUEST' then exists(select from public.counseling_cases c where c.id=m.entity and c.status='AWAITING_CADET_SIGNATURE' and c.cadet_id=m.member)
 when 'REQUEST_CREATED' then exists(select from public.shift_requests r join public.assignments a on a.id=r.source_assignment_id join public.details d on d.id=a.detail_id join public.profiles owner on owner.id=r.requester_id
 where r.id=m.entity and r.status='OPEN' and owner.cadet_type=p.cadet_type and a.removed_at is null and not d.blocked and (d.detail_date+d.report_time) at time zone 'America/New_York'>now()
 and not exists(select from public.assignments x join public.details y on y.id=x.detail_id where x.cadet_id=p.id and x.removed_at is null and y.detail_date=d.detail_date))
 else case when m.kind in ('ASSIGNMENT_CONFIRMATION','ADMIN_ASSIGNMENT','DETAIL_TIME_UPDATED','DETAIL_ATTENTION_UPDATED') then
 exists(select from public.assignments a join public.details d on d.id=a.detail_id join public.schedules s on s.id=d.schedule_id where a.detail_id=m.entity and a.cadet_id=m.member and a.removed_at is null and not d.blocked and s.status='PUBLISHED' and a.assigned_at<=m.created)
 else true end end)
$$;

create or replace function reminder_private.tick(mode text default 'send')
returns bigint language plpgsql set search_path='' as $$
declare ticket uuid:=gen_random_uuid(); request_id bigint; today date:=(now() at time zone 'UTC')::date;
begin
 delete from reminder_private.tickets where expires<now();
 insert into reminder_private.jobs(detail_id,member,hours_before,due)
 select detail_id,member,hours_before,due from reminder_private.plan on conflict do nothing;
 insert into reminder_private.mail(id,member,kind,category,entity,priority,dedup,expires,due)
 select id,member,'DETAIL_REMINDER','DETAIL',detail_id,0,id::text,case when hours_before=1 then report_at else due+interval '22 hours' end,due from reminder_private.pending where due<=now() on conflict do nothing;
 update reminder_private.mail m set state=case when expires<=now() then 'expired' else 'cancelled' end,html=null,subject=null
 where state='queued' and (due<=now() or expires<=now()) and (expires<=now() or not reminder_private.ready(m));
 delete from reminder_private.mail where state<>'queued' and created<now()-interval '60 days';
 if mode='send' and not exists(select from reminder_private.mail m left join reminder_private.budget b on b.day=today
 where state='queued' and due<=now() and coalesce(b.paused_until,now())<=now() and coalesce(b.used,0)<case when priority=0 then 95 when priority<=2 then 79 else 74 end) then return null; end if;
 insert into reminder_private.tickets values(ticket,now()+interval '90 seconds',mode);
 select net.http_post(url:='https://vudktftqguxfosadufdh.supabase.co/functions/v1/detail-reminders',
 body:=jsonb_build_object('ticket',ticket),timeout_milliseconds:=50000) into request_id;
 return request_id;
end $$;

-- Serialize claims on one UTC day row. Every attempt holds a slot before network I/O.
create or replace function public.claim_detail_reminders(ticket uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare task text; today date:=(now() at time zone 'UTC')::date; spent integer; batch jsonb:='[]'; item record;
begin
 delete from reminder_private.tickets where token=ticket and expires>=now() returning mode into task;
 if task is null then raise exception 'Invalid scheduler request'; end if;
 if task<>'send' then return jsonb_build_object('mode',task,'jobs',batch); end if;
 insert into reminder_private.budget(day) values(today) on conflict do nothing;
 select used into spent from reminder_private.budget where day=today and coalesce(paused_until,now())<=now() for update;
 if found and (now() at time zone 'UTC')::time < time '23:59:00' then
  for item in select m.*,p.email,j.hours_before,j.detail_type,j.detail_date,j.report_time,j.ceremony_time
    from reminder_private.mail m join public.profiles p on p.id=m.member
    left join reminder_private.pending j on j.id=m.id
    where m.state='queued' and m.due<=now() and m.expires>now() and reminder_private.ready(m)
    order by m.priority,m.expires,m.created,m.id limit 8 for update of m skip locked
  loop
   exit when spent>=(case when item.priority=0 then 95 when item.priority<=2 then 79 else 74 end);
   update reminder_private.mail set lease=ticket,due=now()+interval '2 minutes',attempts=attempts+1 where id=item.id;
   batch:=batch||jsonb_build_array(to_jsonb(item));
   spent:=spent+1;
  end loop;
  update reminder_private.budget set used=spent where day=today;
 end if;
 return jsonb_build_object('mode',task,'jobs',batch);
end $$;

create function public.complete_det_mail(job uuid,ticket uuid,failure text,daily integer,monthly integer)
returns void language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare saved reminder_private.mail%rowtype; today date:=(now() at time zone 'UTC')::date; pause timestamptz;
begin
 if failure='daily_quota_exceeded' or daily>=100 then pause:=(today+1)::timestamp at time zone 'UTC';
 elsif failure='monthly_quota_exceeded' or monthly>=3000 then pause:=(today+1)::timestamp at time zone 'UTC';
 end if;
 update reminder_private.budget set used=greatest(used,coalesce(daily,0)),
 provider_daily=greatest(provider_daily,daily),provider_monthly=greatest(provider_monthly,monthly),
 checked=case when daily is not null then now() else checked end,paused_until=greatest(paused_until,pause) where day=today;
 update reminder_private.mail set
 state=case when failure is null then 'accepted' when pause is not null then 'queued'
 when failure in ('provider 400','provider 422') or attempts>=8 then 'failed' else 'queued' end,
 accepted=case when failure is null then now() end, lease=null, failure=left(complete_det_mail.failure,80),
 due=coalesce(pause,now()+make_interval(mins=>least(10,attempts))),
 html=case when failure is null then null else html end,subject=case when failure is null then null else subject end
 where id=job and lease=ticket returning * into saved;
 if found and failure is null then
  if saved.kind='DETAIL_REMINDER' then update reminder_private.jobs set accepted=now() where id=job; end if;
  if saved.kind='COUNSELING_SIGNATURE_REQUEST' then update public.counseling_cases set sent_at=now() where id=saved.entity; end if;
  begin
   insert into public.notification_outbox(recipient_id,event_type,entity_type,entity_id,scheduled_for,delivered_at)
   values(saved.member,saved.kind,saved.category,saved.entity,coalesce((select due from reminder_private.jobs where id=job),saved.created),now());
  exception when others then raise warning 'Mail log error %',sqlstate;
  end;
 end if;
end $$;

create function public.det_email_usage() returns jsonb language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'UTC')::date; result jsonb;
begin
 if not exists(select from public.profiles where id=auth.uid() and active and admin_level='SUPER_ADMIN') then raise exception 'Super Admin access required'; end if;
 select jsonb_build_object('day',today,'used',coalesce(b.used,0),'provider',b.provider_daily,
 'monthly',(select max(provider_monthly) from reminder_private.budget where day>=date_trunc('month',today::timestamp)::date and day<=today),'checked',b.checked,'paused',b.paused_until>now(),
 'accepted',count(*) filter(where accepted>=today::timestamp at time zone 'UTC'),
 'queued',count(*) filter(where state='queued'),
 'failed',count(*) filter(where state in ('failed','expired') and created>=now()-interval '7 days'),
 'reminders',(select count(*) from reminder_private.plan where due>now() and due<=now()+interval '24 hours'),
 'groups',(select coalesce(jsonb_agg(to_jsonb(t)),'[]') from (
 select kind,count(*) filter(where state='queued') waiting,count(*) filter(where accepted>=today::timestamp at time zone 'UTC') sent,
 count(*) filter(where state in ('expired','failed')) errors,max(failure) filter(where state in ('queued','failed')) issue
 from reminder_private.mail where state='queued' or created>=now()-interval '7 days' group by kind order by kind) t))
 into result from (select today as dt) x left join reminder_private.budget b on b.day=x.dt left join reminder_private.mail m on true group by b.day;
 return result;
end $$;
revoke all on function public.queue_det_mail(uuid,text,text,uuid,text,text),public.complete_det_mail(uuid,uuid,text,integer,integer),public.det_email_usage() from public,anon,authenticated;
grant execute on function public.queue_det_mail(uuid,text,text,uuid,text,text),public.complete_det_mail(uuid,uuid,text,integer,integer) to service_role;
grant execute on function public.det_email_usage() to authenticated;
notify pgrst,'reload schema';
commit;
