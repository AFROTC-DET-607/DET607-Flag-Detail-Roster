begin;
create table reminder_private.recovery_codes(
 member uuid primary key references auth.users(id) on delete cascade,
 issuer uuid not null, digest text, expires timestamptz not null, tries int not null default 0,
 claimed timestamptz, issued timestamptz not null default now()
);
create table reminder_private.recovery_limits(
 bucket text primary key, started timestamptz not null, used int not null
);
create table reminder_private.recovered_members(
 member uuid primary key references auth.users(id) on delete cascade
);
alter table reminder_private.recovery_codes enable row level security;
alter table reminder_private.recovery_limits enable row level security;
alter table reminder_private.recovered_members enable row level security;
revoke all on reminder_private.recovery_codes,reminder_private.recovery_limits,reminder_private.recovered_members from public,anon,authenticated,service_role;

create function reminder_private.take_attempt(k text, maximum int, duration interval)
returns boolean language plpgsql set search_path='' as $$
declare n int;
begin
 insert into reminder_private.recovery_limits as l values(k,clock_timestamp(),1)
 on conflict(bucket) do update set used=case when l.started+duration<=now() then 1 else l.used+1 end,
 started=case when l.started+duration<=now() then now() else l.started end returning used into n;
 return n<=maximum;
end $$;
create function reminder_private.recovery_eligible(person uuid, admin_account boolean)
returns boolean language sql stable set search_path='' as $$
 select exists(select from public.profiles p where p.id=person and public.det_reset_allowed(p.id,p.email)
 and (p.admin_level='SUPER_ADMIN')=admin_account)
$$;

-- No password, code or digest in audit entries. Reauthentication uses a separate, short-lived Auth session.
create function public.det_issue_code(actor uuid,person uuid,login_id uuid,proof_id uuid,code_digest text,verified boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare recipient text;
begin
 if verified is not true or actor=person or login_id=proof_id or code_digest is null or code_digest !~ '^[a-f0-9]{64}$'
 or not reminder_private.recovery_eligible(actor,true)
 or not exists(select from auth.sessions where id=login_id and user_id=actor)
 or not exists(select from auth.sessions s join auth.mfa_amr_claims m on m.session_id=s.id
 where s.user_id=actor and s.id=proof_id and m.authentication_method='password' and m.created_at>now()-interval '90 seconds')
 then return false; end if;
 select email into recipient from public.profiles where id=person for update;
 if not reminder_private.recovery_eligible(person,false) then return false; end if;
 if not reminder_private.take_attempt('issue/'||actor,12,interval '1 hour')
 or not reminder_private.take_attempt('recipient/'||person,3,interval '1 hour')
 or exists(select from reminder_private.recovery_codes where member=person and claimed>now()-interval '1 minute')
 then return false; end if;
 insert into reminder_private.recovery_codes(member,issuer,digest,expires)
 values(person,actor,code_digest,clock_timestamp()+interval '10 minutes')
 on conflict(member) do update set issuer=actor,digest=code_digest,expires=excluded.expires,tries=0,issued=now(),claimed=null;
 insert into public.audit_events(actor_id,entity_type,entity_id,action,after_data)
 values(actor,'account_recovery',person,'ISSUED',jsonb_build_object('email',recipient,'status','In-person ID check confirmed'));
 return true;
end $$;

create function public.det_claim_code(address text,code_digest text)
returns uuid language plpgsql security definer set search_path='' as $$
declare person uuid; c reminder_private.recovery_codes%rowtype;
begin
 if not reminder_private.take_attempt('redemption',100,interval '1 minute') then return null;end if;
 select id into person from public.profiles where lower(email)=lower(trim(address)) and active and onboarding_complete;
 if not found then return null;end if;
 select * into c from reminder_private.recovery_codes where member=person for update;
 if not found or c.claimed is not null or c.tries>=5 or c.digest is null then return null;end if;
 if c.expires<=clock_timestamp() or not reminder_private.recovery_eligible(person,false)
 or not reminder_private.recovery_eligible(c.issuer,true) then
  delete from reminder_private.recovery_codes where member=person;
  return null;
 end if;
 if code_digest is distinct from c.digest then
  update reminder_private.recovery_codes set tries=tries+1,digest=case when tries>=4 then null else digest end where member=person;
  insert into public.audit_events(entity_type,entity_id,action,after_data)
  values('account_recovery',person,case when c.tries>=4 then 'LOCKED' else 'INVALID' end,jsonb_build_object('email',address));
  return null;
 end if;
 update reminder_private.recovery_codes set claimed=clock_timestamp(),digest=null where member=person;
 insert into public.audit_events(entity_type,entity_id,action,after_data)
 values('account_recovery',person,'CLAIMED',jsonb_build_object('email',address));
 return person;
end $$;

create function reminder_private.clear_codes()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from reminder_private.recovery_codes where member=old.id or issuer=old.id;
 return null;
end $$;
create trigger invalidate_recovery_on_roster after update of email,admin_level,active,onboarding_complete or delete on public.profiles
 for each row execute function reminder_private.clear_codes();

-- Finish revocation in the password transaction, even if the browser disconnects.
create function reminder_private.finish_recovery()
returns trigger language plpgsql security definer set search_path='' as $$
declare c reminder_private.recovery_codes%rowtype;
begin
 delete from reminder_private.recovery_codes where member=new.id returning * into c;
 delete from reminder_private.recovery_codes where issuer=new.id;
 if c.claimed is not null then
  if not reminder_private.recovery_eligible(new.id,false) or not reminder_private.recovery_eligible(c.issuer,true)
   then raise exception 'Account status changed'; end if;
  insert into reminder_private.recovered_members values(new.id) on conflict do nothing;
  delete from auth.sessions where user_id=new.id;
  delete from auth.one_time_tokens where user_id=new.id and token_type::text='recovery_token';
  update reminder_private.mail set state='cancelled',subject=null,html=null where member=new.id and kind='PASSWORD_RESET' and state='queued';
  insert into public.audit_events(entity_type,entity_id,action,after_data)
  values('account_recovery',new.id,'COMPLETED',jsonb_build_object('email',new.email,'status','Previous sessions revoked'));
 end if;
 return null;
end $$;
create trigger det_finish_recovery after update of encrypted_password on auth.users
 for each row when (new.encrypted_password is distinct from old.encrypted_password) execute function reminder_private.finish_recovery();

-- Reject unexpired JWTs tied to revoked sessions on the data API.
create function public.det_session_guard() returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.role()='authenticated' and exists(select from reminder_private.recovered_members where member=auth.uid())
 and not exists(select from auth.sessions where user_id=auth.uid() and id=(auth.jwt()->>'session_id')::uuid)
 then raise sqlstate 'PT401' using message='Sign in again';end if;
end $$;
revoke all on function public.det_session_guard() from public;
grant execute on function public.det_session_guard() to anon,authenticated,service_role;
do $$
begin
 if exists(select from pg_db_role_setting s cross join lateral unnest(s.setconfig) x where setrole='authenticator'::regrole and x like 'pgrst.db_pre_request%')
 then raise exception 'Existing API hook must be composed first';end if;
end $$;
alter role authenticator set pgrst.db_pre_request='public.det_session_guard';
revoke all on function reminder_private.take_attempt(text,int,interval),reminder_private.recovery_eligible(uuid,boolean),
 reminder_private.clear_codes(),reminder_private.finish_recovery(),public.det_issue_code(uuid,uuid,uuid,uuid,text,boolean),
 public.det_claim_code(text,text) from public,anon,authenticated;
grant execute on function public.det_issue_code(uuid,uuid,uuid,uuid,text,boolean),public.det_claim_code(text,text) to service_role;
notify pgrst,'reload schema';
notify pgrst,'reload config';
commit;
