begin;
do $$
declare boss uuid:=gen_random_uuid(); person uuid:=gen_random_uuid(); login uuid:=gen_random_uuid();
 proof uuid:=gen_random_uuid(); prior uuid:=gen_random_uuid(); addr text:=person||'@example.invalid'; d text:=repeat('a',64); i int;
begin
 if has_function_privilege('anon','public.det_claim_code(text,text)','execute') or
 has_function_privilege('authenticated','public.det_issue_code(uuid,uuid,uuid,uuid,text,boolean)','execute') then raise exception 'api grants';end if;
 insert into auth.users(id,email,email_confirmed_at,created_at) values(boss,boss||'@example.invalid',now(),now()),(person,addr,now(),now());
 insert into public.profiles(id,full_name,email,role,cadet_type,admin_level,active,onboarding_complete)
 values(boss,'Test issuer',boss||'@example.invalid','SUPER_ADMIN','POC','SUPER_ADMIN',true,true),
 (person,'Test member',addr,'GMC','GMC','NONE',true,true);
 insert into auth.sessions(id,user_id,created_at) values(login,boss,now()),(proof,boss,now()),(prior,person,now());
 insert into auth.mfa_amr_claims(session_id,id,authentication_method,created_at,updated_at) values(proof,gen_random_uuid(),'password',now(),now());
 set local role service_role;
 if public.det_issue_code(boss,person,login,proof,d,false) or public.det_issue_code(boss,boss,login,proof,d,true)
 or public.det_issue_code(boss,person,login,login,d,true) or public.det_issue_code(person,boss,login,proof,d,true)
 then raise exception 'issuer bypass';end if;
 if not public.det_issue_code(boss,person,login,proof,d,true) then raise exception 'issue';end if;
 for i in 1..5 loop
 if public.det_claim_code(addr,'wrong') is not null then raise exception 'wrong accepted';end if;
 end loop;
 if public.det_claim_code(addr,d) is not null then raise exception 'attempt cap';end if;
 reset role;
 if not exists(select from auth.sessions where id=prior) then raise exception 'normal login locked';end if;
 delete from reminder_private.recovery_limits where bucket='recipient/'||person;
 if not public.det_issue_code(boss,person,login,proof,d,true) then raise exception 'expiry fixture';end if;
 update reminder_private.recovery_codes set expires=now()-interval '1 second' where member=person;
 if public.det_claim_code(addr,d) is not null then raise exception 'expiry';end if;
 if not public.det_issue_code(boss,person,login,proof,d,true)
 or not public.det_issue_code(boss,person,login,proof,repeat('b',64),true)
 or public.det_issue_code(boss,person,login,proof,d,true) then raise exception 'rate';end if;
 if public.det_claim_code(addr,d) is not null then raise exception 'old code';end if;
 if public.det_claim_code(addr,repeat('b',64)) is distinct from person then raise exception 'claim';end if;
 if public.det_claim_code(addr,repeat('b',64)) is not null then raise exception 'replay';end if;
 update auth.users set encrypted_password='test-fixture-only' where id=person;
 if exists(select from auth.sessions where id=prior) or not exists(select from public.audit_events where entity_id=person and action='COMPLETED') then raise exception 'revocation';end if;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',person,'session_id',prior,'role','authenticated')::text,true);
 begin perform public.det_session_guard();raise exception 'revoked session accepted';exception when sqlstate 'PT401' then null;end;
 insert into auth.sessions(id,user_id,created_at) values(prior,person,now());
 perform public.det_session_guard();
end $$;
select 'passed' as code_tests;
rollback;
