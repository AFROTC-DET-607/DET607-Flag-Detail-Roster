begin;
do $$
declare a jsonb; b jsonb;
begin
 begin
  perform public.det_audit_page(10,0,'','',null);
  raise exception 'Unexpected access';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',(select id::text from public.profiles where active and admin_level='SUPER_ADMIN' limit 1),true);
 a:=public.det_audit_page(10,0,'','',null);
 b:=public.det_audit_page(10,10,'','',(a->>'snapshot')::bigint);
 if (a->>'total')::bigint<>(select count(*) from public.audit_events where id<=(a->>'snapshot')::bigint) or
 jsonb_array_length(a->'rows')<>least(10,(a->>'total')::int) or exists(select from jsonb_array_elements(a->'rows') x join jsonb_array_elements(b->'rows') y on x->>'id'=y->>'id') then raise exception 'page mismatch';end if;
end $$;
select 'passed' as checks;
rollback;
