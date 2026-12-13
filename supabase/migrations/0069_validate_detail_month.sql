begin;
create or replace function public.validate_detail_month()
returns trigger language plpgsql set search_path = '' as $$
declare expected integer; actual integer;
begin
  if new.status <> 'PUBLISHED' then return new; end if;
  if old.status = 'PUBLISHED' then
    raise exception 'This schedule is already published';
  end if;
  select count(*) * 2 into expected
  from generate_series(new.month::timestamp,new.month + interval '1 month - 1 day',interval '1 day') day
  where extract(isodow from day) between 1 and 4;
  -- The unique (detail_date, detail_type) constraint permits exactly two ceremonies per day.
  select count(distinct (d.detail_date,d.detail_type)) into actual
  from public.details d where d.schedule_id=new.id and d.detail_date>=new.month
    and d.detail_date<new.month + interval '1 month' and extract(isodow from d.detail_date) between 1 and 4
    and d.detail_type in ('REVEILLE','RETREAT');
  if actual<>expected or exists (
    select 1 from public.details d where d.schedule_id=new.id and
      (d.detail_date<new.month or d.detail_date>=new.month + interval '1 month'
       or (not d.blocked and (extract(isodow from d.detail_date)>4 or d.report_time>=d.ceremony_time)))
  ) then
    raise exception 'Check schedule for % before publishing. Expected % weekday details, found %. Verify dates and times.',new.month,expected,actual;
  end if;
  return new;
end $$;
create or replace trigger validate_detail_month before update of status on public.schedules
for each row when (new.status='PUBLISHED') execute function public.validate_detail_month();
commit;
