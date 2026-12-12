create or replace function public.keep_invitation_status_consistent()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.active and new.active and old.onboarding_complete and not new.onboarding_complete then
    raise exception 'This member has already completed setup. Use password recovery if needed.';
  end if;

  if new.active and not new.onboarding_complete and new.id = auth.uid()
    and new.class_level is not null and length(regexp_replace(coalesce(new.phone,''),'[^0-9]','','g')) = 10
    and nullif(trim(new.school_code),'') is not null
    and (new.school_code <> 'OTHER' or nullif(trim(new.other_school_name),'') is not null) then
    new.onboarding_complete := true;
  end if;
  return new;
end;
$$;
drop trigger if exists keep_invitation_status_consistent on public.profiles;
create trigger keep_invitation_status_consistent before update of onboarding_complete,phone,class_level,school_code,other_school_name on public.profiles
for each row execute function public.keep_invitation_status_consistent();
