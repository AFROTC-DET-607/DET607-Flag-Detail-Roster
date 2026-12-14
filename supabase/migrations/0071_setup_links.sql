begin;
-- Only a hash is persisted. Each new delivery replaces the previous invitation.
create table reminder_private.setup_links (
 member uuid primary key references public.profiles(id) on delete cascade,
 email text not null, token_digest bytea unique not null,
 expires timestamptz not null, busy_until timestamptz
);
alter table reminder_private.setup_links enable row level security;
revoke all on reminder_private.setup_links from public, anon, authenticated;

create function public.det_issue_setup(job_id uuid, job_lease uuid)
returns text language plpgsql security definer set search_path='' as $$
declare recipient record; secret text;
begin
 select p.id, lower(p.email) as email, coalesce(u.encrypted_password,'') <> '' as has_password
 into strict recipient from reminder_private.mail m join public.profiles p on p.id=m.member
 join auth.users u on u.id=p.id and lower(u.email)=lower(p.email)
 where m.id=job_id and m.lease=job_lease and m.state='queued' and m.kind='INVITE'
 and m.due>now() and p.active and not p.onboarding_complete for update of p;
 if recipient.has_password then return 'resume'; end if;
 secret:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 insert into reminder_private.setup_links as s(member,email,token_digest,expires)
 values(recipient.id,recipient.email,sha256(convert_to(secret,'UTF8')),now()+interval '7 days')
 on conflict(member) do update set token_digest=excluded.token_digest,email=excluded.email,
 expires=excluded.expires,busy_until=null where s.busy_until is null or s.busy_until<=now();
 if not found then raise exception 'Setup in progress'; end if;
 return secret;
end $$;

create function public.det_setup_access(secret text, operation text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare info record;
begin
 if operation not in ('inspect','claim','release') or secret !~ '^[a-f0-9]{64}$' then return null; end if;
 select s.member,s.email,s.busy_until into info from reminder_private.setup_links s
 join public.profiles p on p.id=s.member and p.active and not p.onboarding_complete
 join auth.users u on u.id=p.id and lower(u.email)=s.email and coalesce(u.encrypted_password,'')=''
 where lower(p.email)=s.email and s.expires>now() and s.token_digest=sha256(convert_to(secret,'UTF8'))
 for update of s;
 if not found then return null; end if;
 if operation='release' then
   update reminder_private.setup_links set busy_until=null where member=info.member;
 elsif operation='claim' then
   if info.busy_until>now() then return null; end if;
   update reminder_private.setup_links set busy_until=now()+interval '90 seconds' where member=info.member;
 end if;
 return jsonb_build_object('id',info.member,'email',info.email);
end $$;

-- Invalidate on completion, address changes or deactivation. Password presence is checked at redemption.
create function reminder_private.invalidate_setup() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 delete from reminder_private.setup_links where member=new.id;
 return new;
end $$;
create trigger det_setup_closed after update of onboarding_complete,active,email on public.profiles
for each row when (new.onboarding_complete or not new.active or new.email is distinct from old.email)
execute function reminder_private.invalidate_setup();

revoke all on function public.det_setup_access(text,text), public.det_issue_setup(uuid,uuid), reminder_private.invalidate_setup() from public,anon,authenticated;
grant execute on function public.det_setup_access(text,text), public.det_issue_setup(uuid,uuid) to service_role;
commit;
