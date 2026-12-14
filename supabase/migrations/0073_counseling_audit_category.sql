begin;
create or replace function public.det_audit_page(page_size integer, start_row integer, search_text text, activity text, snapshot_id bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if not exists(select from public.profiles p where p.id=auth.uid() and p.active and p.admin_level='SUPER_ADMIN') then
   raise exception 'Super Admin access is required' using errcode='42501';
 end if;
 if page_size is null or page_size not in (10,50,100,250) or start_row is null or start_row<0 then
   raise exception 'Invalid page';
 end if;
 if snapshot_id is null then select coalesce(max(id),0) into snapshot_id from public.audit_events; end if;
 -- Normalize labels only in the audit view. Preserve the stored event and action.
 if activity='counseling_case' then activity:='counseling_cases'; end if;
 with events as not materialized (
   select id,created_at,actor_id,action,entity_id,after_data,before_data,
     case when entity_type='counseling_case' then 'counseling_cases' else entity_type end as entity_type
   from public.audit_events where id<=snapshot_id
 ), records as (
   select e.id,e.created_at,e.entity_type,e.action,e.entity_id,p.full_name actor_name,p.email actor_email,
     coalesce(e.after_data,e.before_data) as rec
   from events e left join public.profiles p on p.id=e.actor_id
   where activity='' or e.entity_type=activity
 ), summaries as (
   select r.id,r.created_at,r.entity_type,r.action,r.actor_name,r.actor_email,
     coalesce((select string_agg(t.val,' · ' order by t.i) from (
       select f.i,f.label||': '||(r.rec->>f.key) as val from (values
         (1,'full_name','Cadet'),(2,'email','Email'),(3,'detail_date','Detail date'),(4,'detail_type','Detail'),
         (5,'status','Status'),(6,'request_type','Request'),(7,'event_type','Notification'),(8,'blocked_reason','Reason'),(9,'position','Position')
       ) f(i,key,label) where nullif(r.rec->>f.key,'') is not null order by f.i limit 3
     ) t),'Record '||left(r.entity_id::text,8)) as summary
   from records r
 ), matches as materialized (
   select * from summaries s where search_text='' or strpos(lower(concat_ws(' ',s.actor_name,s.actor_email,
      s.entity_type,replace(s.entity_type,'_',' '),s.action,s.summary)),lower(search_text))>0
 )
 select jsonb_build_object('snapshot',snapshot_id::text,'total',(select count(*) from matches),
   'types',(select coalesce(jsonb_agg(distinct e.entity_type order by e.entity_type),'[]') from events e),
   'rows',(select coalesce(jsonb_agg(t order by t.created_at desc,t.id desc),'[]') from
      (select * from matches order by created_at desc,id desc limit page_size offset start_row) t)) into result;
 return result;
end $$;
revoke all on function public.det_audit_page(integer,integer,text,text,bigint) from public,anon,authenticated;
grant execute on function public.det_audit_page(integer,integer,text,text,bigint) to authenticated;
notify pgrst,'reload schema';
commit;
