begin;
-- Drafts are read through the planner only, including when existing policies permit staff reads.
create policy planner_schedule_visibility on public.schedules as restrictive for select to authenticated,anon
 using (status='PUBLISHED');
create policy planner_detail_visibility on public.details as restrictive for select to authenticated,anon
 using (exists(select from public.schedules s where s.id=schedule_id and s.status='PUBLISHED'));
-- Preserve the legacy roster response shape but only include published rows.
do $$
declare src text:=pg_get_functiondef('public.get_schedule_roster()'::regprocedure);
begin
 execute replace(src,'public.is_staff() or s.status','s.status');
end $$;
-- Legacy publication is now called only after a versioned draft review.
revoke execute on function public.publish_month_schedule(date) from public,anon,authenticated;

create function public.det_month_plan(op text, target date default null, revision text default null, changes jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 sid uuid; state text; rows_json jsonb; stamp text; day_key date; item jsonb; reason text;
 today date:=(now() at time zone 'America/New_York')::date;
begin
 if not exists(select from public.profiles p where p.id=auth.uid() and p.active and p.admin_level='SUPER_ADMIN') then
  raise exception 'Super Admin access required' using errcode='42501';
 end if;
 if op='list' then
   return (select coalesce(jsonb_agg(t order by t.month),'[]') from (
    select distinct on (m.dt) m.dt::date as month,c.label,coalesce(s.status,'NEW') as status
    from public.counseling_semesters c
    cross join lateral generate_series(date_trunc('month',greatest(today,c.start_date)::timestamp),c.end_date::timestamp,interval '1 month') m(dt)
    left join public.schedules s on s.month=m.dt::date
    where c.start_date<=m.dt::date and c.end_date>=(m.dt+interval '1 month - 1 day')::date
    order by m.dt,c.active desc,c.label
   ) t);
 end if;
 if op is null or op not in ('open','save','publish') or target is null or target<date_trunc('month',today::timestamp)::date
   or target<>date_trunc('month',target::timestamp)::date or not exists(
   select from public.counseling_semesters c where c.start_date<=target and c.end_date>=(target+interval '1 month - 1 day')::date)
 then raise exception 'Select a current or future full month in a configured semester.'; end if;
 if op='open' then
   insert into public.schedules(month,status,created_by) values(target,'DRAFT',auth.uid()) on conflict(month) do nothing;
 end if;
 select s.id,s.status into sid,state from public.schedules s where s.month=target for update;
 if state is distinct from 'DRAFT' then raise exception 'This month is not a draft. Refresh the planner.'; end if;
 perform 1 from public.details d where d.schedule_id=sid order by d.id for update;
 if exists(select from public.assignments a join public.details d on a.detail_id=d.id where d.schedule_id=sid and a.removed_at is null)
 then raise exception 'This month still has assignments. Review the roster before planning.'; end if;
 if op='open' then
   -- Historical Friday rows stay in the database but cannot become open positions.
   update public.details set blocked=true,blocked_reason='No Friday flag detail'
   where schedule_id=sid and extract(isodow from detail_date)=5 and not blocked;
   insert into public.details(schedule_id,detail_date,detail_type,report_time,ceremony_time)
   select sid,dt::date,k.kind,case when k.kind='REVEILLE' then s.reveille_report else s.retreat_report end,
     case when k.kind='REVEILLE' then s.reveille_time else s.retreat_time end
   from public.schedules s cross join generate_series(target::timestamp,target+interval '1 month - 1 day',interval '1 day') dt
   cross join (values ('REVEILLE'::public.detail_type),('RETREAT'::public.detail_type)) k(kind)
   where s.id=sid and extract(isodow from dt) between 1 and 4 on conflict(detail_date,detail_type) do nothing;
 end if;
 if (select count(*) from public.details d where d.schedule_id=sid and d.detail_date>=target and d.detail_date<target+interval '1 month'
     and extract(isodow from d.detail_date) between 1 and 4) <>
    (select count(*)*2 from generate_series(target::timestamp,target+interval '1 month - 1 day',interval '1 day') dt where extract(isodow from dt) between 1 and 4)
 then raise exception 'Draft has missing details. Reopen the planner.'; end if;
 loop
   select jsonb_agg(to_jsonb(d) order by d.detail_date,d.detail_type::text desc) into rows_json from public.details d
    where d.schedule_id=sid and extract(isodow from d.detail_date) between 1 and 4;
   stamp:=md5(rows_json::text);
   exit when op='open';
   if revision is distinct from stamp then raise exception 'The draft changed. Reopen it before saving or publishing.'; end if;
   if op='publish' then
     if not exists(select from public.details where schedule_id=sid and not blocked and extract(isodow from detail_date) between 1 and 4)
     then raise exception 'Unblock a date before publishing.'; end if;
     perform public.publish_month_schedule(target);
     return jsonb_build_object('status','PUBLISHED','month',target);
   end if;
   day_key:=(changes->>'date')::date;
   if day_key is null or day_key<target or day_key>=target+interval '1 month' or extract(isodow from day_key)>4
    or jsonb_typeof(changes->'blocked') is distinct from 'boolean' then raise exception 'Choose a scheduled day.'; end if;
   reason:=nullif(trim(changes->>'reason'),'');
   if (changes->>'blocked')::boolean then
     if reason is null or length(reason)>250 then raise exception 'Enter a reason of up to 250 characters.'; end if;
     update public.details set blocked=true,blocked_reason=reason where schedule_id=sid and detail_date=day_key;
   else
     foreach item in array array[changes->'REVEILLE',changes->'RETREAT'] loop
       if coalesce(item->>'report','') !~ '^([01][0-9]|2[0-3])[0-5][0-9]$' or coalesce(item->>'ceremony','') !~ '^([01][0-9]|2[0-3])[0-5][0-9]$'
         or item->>'report'>=item->>'ceremony' or length(item->>'note')>500 then
         raise exception 'Use four-digit times with report before ceremony and notes of up to 500 characters.';
       end if;
     end loop;
     update public.details d set blocked=false,blocked_reason=null,
       report_time=(changes->(d.detail_type::text)->>'report')::time,
       ceremony_time=(changes->(d.detail_type::text)->>'ceremony')::time,
       attention_note=nullif(trim(changes->(d.detail_type::text)->>'note'),'')
       where d.schedule_id=sid and d.detail_date=day_key;
   end if;
   op:='open';
 end loop;
 return jsonb_build_object('month',target,'status','DRAFT','revision',stamp,'rows',rows_json);
end $$;
revoke all on function public.det_month_plan(text,date,text,jsonb) from public,anon,authenticated;
grant execute on function public.det_month_plan(text,date,text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
