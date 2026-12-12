create or replace function public.stage_one_notice(original text)
returns text language sql immutable strict set search_path='' as $$
  select split_part(original, E'\n\n1. Summary of Counseling:', 1) || E'\n\n' || $notice$1. Summary of Counseling:
This notice records verbal counseling regarding failure to report for assigned flag detail. Respect for the U.S. flag and honoring your commitments are foundational expectations in Air Force ROTC. Showing up on time to a scheduled flag detail is a simple, straightforward task—yet it directly reflects the time management, self-discipline, and accountability required of a future Air Force officer. When a cadet misses a detail without arranging a replacement in advance, it places an unfair burden on fellow cadets.

2. Corrective Action & Expectations:
a. Review the monthly flag detail schedule as soon as it is published and manage your calendar effectively. Request qualified coverage or a swap at least 24 hours before the detail or find a replacement.

b. If an unavoidable conflict arises in the future, you are required to find a qualified replacement and notify the Flag Detail POC at least 24 hours in advance.

3. Consequences of Further Infractions:
a. A second unexcused absence this semester will result in a formal written counseling routed through Wing Leadership.

b. A second unexcused absence also requires an in-person meeting with the Flag Detail POC or Chief of Staff and results in priority manual assignment on next month's schedule.

Accountability Rule: Submitting a swap or coverage request does not relieve you of duty. You remain personally responsible for the shift and must secure your own replacement until another cadet officially accepts and fills the slot.$notice$;
$$;

create or replace function public.apply_stage_one_notice()
returns trigger language plpgsql set search_path='' as $$
begin
  new.drafted_text := public.stage_one_notice(new.drafted_text);
  return new;
end;
$$;

create trigger apply_stage_one_notice before insert on public.counseling_cases
for each row when (new.stage=1 and new.counseling_kind='FLAG_DETAIL_NO_SHOW')
execute function public.apply_stage_one_notice();

update public.counseling_cases
set drafted_text=public.stage_one_notice(drafted_text)
where stage=1 and counseling_kind='FLAG_DETAIL_NO_SHOW' and signed_at is null
  and status in ('DRAFT','AWAITING_CADET_SIGNATURE')
  and strpos(drafted_text,E'\n\n1. Summary of Counseling:')>0;
