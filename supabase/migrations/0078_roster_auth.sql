begin;
-- Auth's send_email hook accepts no destination, redirect or link from the browser.
-- Queue the message only. The worker mints a fresh link at dispatch.
create or replace function public.det_reset_allowed(member_id uuid,address text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.profiles p join auth.users u on p.id=u.id
 where p.id=member_id and p.active and p.onboarding_complete and u.deleted_at is null
 and (u.banned_until is null or u.banned_until<=now()) and u.email_confirmed_at is not null
 and lower(p.email)=lower(u.email) and lower(u.email)=lower(trim(address)))
$$;
revoke all on function public.det_reset_allowed(uuid,text) from public,anon,authenticated;
grant execute on function public.det_reset_allowed(uuid,text) to service_role;

create or replace function public.det_auth_email(event jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare person uuid:=(event#>>'{user,id}')::uuid; decision text;
begin
 -- Portal invitations use det_issue_setup, not Auth signup, magic links or email changes.
 if event#>>'{email_data,email_action_type}' is distinct from 'recovery' then
  return jsonb_build_object('error',jsonb_build_object('http_code',403,'message','Use your DET 607 roster invitation or contact an administrator.'));
 end if;
 perform pg_advisory_xact_lock(hashtextextended(person::text,78));
 if not public.det_reset_allowed(person,event#>>'{user,email}') then decision:='DENIED';
 elsif exists(select from reminder_private.mail m where m.member=person and m.kind='PASSWORD_RESET'
   and (m.created>now()-interval '2 minutes' or (m.state='queued' and m.expires>now())))
 or (select count(*) from reminder_private.mail m where m.member=person and m.kind='PASSWORD_RESET'
   and m.created>now()-interval '1 hour')>=3 then decision:='THROTTLED';
 else
  perform public.queue_det_mail(person,'PASSWORD_RESET','PROFILE',person,'Reset your DET 607 Flag Detail password',
   '<h2>DET 607 Flag Detail Management</h2><p>We received a password reset request for your roster account.</p><p><a href="DET607_SECURE_LINK">Set a new password</a></p><p>If you did not request this, ignore this email and notify your Super Admin.</p>');
  decision:='QUEUED';
 end if;
 insert into public.audit_events(entity_type,entity_id,action,after_data)
 values('password_recovery',person,decision,jsonb_build_object('status',decision));
 return '{}'::jsonb;
end $$;
revoke all on function public.det_auth_email(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.det_auth_email(jsonb) to supabase_auth_admin;
grant usage on schema public to supabase_auth_admin;

-- Invalidate prior credentials when the roster association ends. Keep history.
create or replace function reminder_private.retire_login(person uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if exists(select from public.profiles where id=person and active) then return; end if;
 update auth.users set banned_until='9999-01-01',recovery_token='',confirmation_token='',recovery_sent_at=null,
 email_change_token_new='',email_change_token_current='',email_change='',updated_at=now()
 where id=person and deleted_at is null;
 delete from auth.one_time_tokens where user_id=person;
 delete from auth.sessions where user_id=person;
 delete from reminder_private.setup_links where member=person;
 update reminder_private.mail set state='cancelled',subject=null,html=null
 where member=person and state='queued' and kind in ('PASSWORD_RESET','INVITE');
 insert into public.audit_events(entity_type,entity_id,action,after_data)
 values('roster_access',person,'DISABLED','{"status":"Roster access revoked"}');
end $$;
revoke all on function reminder_private.retire_login(uuid) from public,anon,authenticated,service_role;

create or replace function reminder_private.roster_access_changed()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' or not new.active then
  perform reminder_private.retire_login(old.id);
 elsif old.email is distinct from new.email or (old.onboarding_complete and not new.onboarding_complete) then
  delete from auth.one_time_tokens where user_id=old.id and token_type::text='recovery_token';
  update auth.users set recovery_token='',recovery_sent_at=null where id=old.id;
  update reminder_private.mail set state='cancelled',subject=null,html=null
   where member=old.id and state='queued' and kind='PASSWORD_RESET';
 end if;
 return null;
end $$;
revoke all on function reminder_private.roster_access_changed() from public,anon,authenticated,service_role;
drop trigger if exists roster_login_guard on public.profiles;
create trigger roster_login_guard after update of active,email,onboarding_complete or delete on public.profiles
 for each row execute function reminder_private.roster_access_changed();

-- A secure invitation may set an initial password. Subsequent changes require an active matching roster.
create or replace function reminder_private.guard_password()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.encrypted_password is distinct from old.encrypted_password and coalesce(new.encrypted_password,'')<>'' then
  if not public.det_reset_allowed(old.id,old.email) and not (
    coalesce(old.encrypted_password,'')='' and exists(select from public.profiles p join reminder_private.setup_links s on s.member=p.id
    where p.id=old.id and p.active and not p.onboarding_complete and lower(p.email)=lower(old.email)
    and s.email=lower(old.email) and s.busy_until>now() and s.expires>now())) then
   raise exception 'Active roster membership required';
  end if;
  insert into public.audit_events(entity_type,entity_id,action,after_data)
   values('roster_access',old.id,'PASSWORD_SAVED','{"status":"Password updated"}');
 end if;
 return new;
end $$;
revoke all on function reminder_private.guard_password() from public,anon,authenticated,service_role;
drop trigger if exists det_password_guard on auth.users;
create trigger det_password_guard before update of encrypted_password on auth.users
 for each row execute function reminder_private.guard_password();

-- Invitations can never attach to an unrelated address or reset an existing member's privileges.
create or replace function public.admin_create_invited_cadet_profile(target_id uuid,new_name text,new_email text,new_cadet_type public.cadet_type)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_admin() then raise exception 'Administrator access is required'; end if;
 if not exists(select from auth.users u where u.id=target_id and lower(u.email)=lower(trim(new_email))
 and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()) and u.invited_at is not null)
 then raise exception 'Invitation identity unavailable';end if;
 insert into public.profiles(id,full_name,email,role,cadet_type,admin_level,active,onboarding_complete,invited_at)
 values(target_id,nullif(trim(new_name),''),lower(trim(new_email)),new_cadet_type::text::public.user_role,new_cadet_type,'NONE',true,false,now())
 on conflict(id) do update set invited_at=now()
 where profiles.active and not profiles.onboarding_complete and lower(profiles.email)=excluded.email;
 if not found then raise exception 'Only pending invitations may be resent'; end if;
end $$;
revoke all on function public.admin_create_invited_cadet_profile(uuid,text,text,public.cadet_type) from public,anon;
grant execute on function public.admin_create_invited_cadet_profile(uuid,text,text,public.cadet_type) to authenticated;

create or replace function public.det_abandon_invitation(person uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from auth.users where id=person and invited_at is not null and last_sign_in_at is null for update;
 if found and not exists(select from public.profiles where id=person) then
  perform reminder_private.retire_login(person);
 end if;
end $$;
revoke all on function public.det_abandon_invitation(uuid) from public,anon,authenticated;
grant execute on function public.det_abandon_invitation(uuid) to service_role;

-- Quarantine pre-existing unlinked identities only. Exclude any invitation being provisioned.
do $$
declare person uuid;
begin
 for person in select u.id from auth.users u where u.deleted_at is null and u.created_at<now()-interval '1 hour'
 and (u.banned_until is null or u.banned_until<=now()) and not exists(select from public.profiles p where p.id=u.id and p.active)
 for update loop
  perform reminder_private.retire_login(person);
 end loop;
end $$;
commit;
