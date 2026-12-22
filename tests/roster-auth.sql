begin;
do $$
declare member_id uuid; address text; pending uuid; event jsonb; orphan uuid;
begin
 if exists(select from auth.users u where u.deleted_at is null and not exists(select from public.profiles p where p.active and p.id=u.id)
 and (u.banned_until is null or u.banned_until<=now() or exists(select from auth.sessions where user_id=u.id))) then raise exception 'unlinked login';end if;
 if exists(select from public.profiles p where active and onboarding_complete and not public.det_reset_allowed(p.id,p.email)) then raise exception 'eligible member blocked';end if;
 if has_function_privilege('anon','public.det_auth_email(jsonb)','execute') or has_function_privilege('authenticated','public.det_auth_email(jsonb)','execute') then raise exception 'hook exposed'; end if;
 select p.id,p.email into strict member_id,address from public.profiles p where p.active and p.onboarding_complete and p.admin_level='NONE'
 and not exists(select from reminder_private.mail where member=p.id and kind='PASSWORD_RESET' and created>now()-interval '1 hour') limit 1;
 select id into strict pending from public.profiles where active and not onboarding_complete limit 1;
 select u.id into strict orphan from auth.users u where not exists(select from public.profiles where id=u.id) and u.deleted_at is null limit 1;
 event:=jsonb_build_object('email_data',jsonb_build_object('email_action_type','recovery'),'user',jsonb_build_object('id',member_id,'email',address));
 if not has_function_privilege('supabase_auth_admin','public.det_auth_email(jsonb)','execute') then raise exception 'hook grant';end if;
 perform public.det_auth_email(event);
 perform public.det_auth_email(event);
 perform public.det_auth_email(jsonb_set(event,'{user,id}',to_jsonb(orphan)));
 perform public.det_auth_email(jsonb_set(event,'{user,id}',to_jsonb(pending)));
 perform public.det_auth_email(jsonb_set(event,'{user,email}','"wrong@example.invalid"'));

 if (select count(*) from reminder_private.mail where member=member_id and kind='PASSWORD_RESET' and created>=now())<>1 then raise exception 'queue count';end if;
 if exists(select from reminder_private.mail where member in (orphan,pending) and kind='PASSWORD_RESET' and created>=now()) then raise exception 'invalid recipient';end if;
 if (select count(*) from public.audit_events where created_at>=now() and entity_type='password_recovery' and action='DENIED')<>3 then raise exception 'denial log';end if;
 begin
  update auth.users set encrypted_password='fixture-denied' where id=pending;
  raise exception 'pending password bypass';
 exception when others then if sqlerrm<>'Active roster membership required' then raise;end if;end;
 update public.profiles set active=false where id=member_id;
 if public.det_reset_allowed(member_id,address) or exists(select from reminder_private.mail where member=member_id and kind='PASSWORD_RESET' and state='queued') then raise exception 'deactivation';end if;
 begin
  update auth.users set encrypted_password='fixture-denied' where id=member_id;
  raise exception 'inactive password bypass';
 exception when others then if sqlerrm<>'Active roster membership required' then raise;end if;end;
end $$;
select 'passed' as recovery;
rollback;
