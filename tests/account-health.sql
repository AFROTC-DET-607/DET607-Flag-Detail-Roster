begin;
do $$
declare actor uuid; h jsonb;
begin
 select id into strict actor from public.profiles where active and onboarding_complete and admin_level='NONE' limit 1;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 set local role authenticated;
 begin perform public.det_access_health();raise exception 'unauthorized health access';exception when insufficient_privilege then null;end;
 reset role;
 select id into strict actor from public.profiles where active and onboarding_complete and admin_level='SUPER_ADMIN' limit 1;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 set local role authenticated;
 h:=public.det_access_health();
 if (h->>'permissions')::int<>0 then raise exception 'missing privileges %',h;end if;
 reset role;
end $$;
select public.det_access_health() as health;
rollback;
