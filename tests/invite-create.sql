begin;
do $$
declare test_id uuid:=gen_random_uuid();addr text:=test_id::text||'@example.invalid';actor uuid;
begin
 select id into strict actor from profiles where active and admin_level='SUPER_ADMIN' limit 1;
 insert into auth.users(id,email,invited_at,created_at) values(test_id,addr,now(),now());
 perform set_config('request.jwt.claim.sub',actor::text,true);
 set local role authenticated;
 if exists(select id,active,onboarding_complete from public.profiles where email=addr) then raise exception 'fixture collision';end if;
 perform public.admin_create_invited_cadet_profile(test_id,'Invite check',addr,'GMC');
 if not exists(select from public.profiles where email=addr and id=test_id and active and not onboarding_complete) then raise exception 'pending lookup failed';end if;
 perform public.admin_create_invited_cadet_profile(test_id,'Invite check',addr,'GMC');
 reset role;
 set local role service_role;
 perform public.queue_det_mail(test_id,'INVITE','PROFILE',test_id,'Fixture','test');
 reset role;
end $$;
select 'passed' invite;
rollback;
