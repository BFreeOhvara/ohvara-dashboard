-- p1260_old_policy_hold.sql — PROOF ONLY, for a throwaway database. Never live. Found by P1260 (Dec 25), not changed: what should happen is a decision.
-- P1250 holds our team back from cancelling a client's old policy until the new one is issued AND its first payment cleared. The hold is a row in
-- old_policies, and that row goes when the agent deletes their account. The client is still mid-switch, and the hold is gone: our team may cancel.
-- Prints today: hold on: true / after the agent deletes, hold on: false.
begin;
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', 'a1260000-0000-4000-8000-0000000000d1', 'authenticated', 'authenticated', 'agent.hold@example.com', '{"provider":"email","role":"agent"}', '{"full_name":"Agnes Holdings"}', now(), now());
insert into public.policies (id, agent_id, client_first_name, client_last_name, client_phone, replaced_old_policy, new_issued_on) values ('b1260000-0000-4000-8000-0000000000d1', 'a1260000-0000-4000-8000-0000000000d1', 'Clara', 'Client', '+12145550177', true, current_date);
insert into public.old_policies (agent_id, policy_id, main, first, last, phone, car, old_car, issued_on) values ('a1260000-0000-4000-8000-0000000000d1', 'b1260000-0000-4000-8000-0000000000d1', true, 'Clara', 'Client', '+12145550177', 'Americo', 'Old Carrier', current_date);      -- issued, first payment not cleared
select 'the new policy is issued, not paid. Our team is held back from cancelling the old one: ' || public.replacement_gate_closed(p) from public.policies p where id = 'b1260000-0000-4000-8000-0000000000d1';
select 'the agent deletes: ' || (public.account_delete('a1260000-0000-4000-8000-0000000000d1') ->> 'deleted');
select 'still not paid. Held back: ' || public.replacement_gate_closed(p) || ', the client''s policy is still with us: ' || (p.archived_at is null and p.closed_at is null) from public.policies p where id = 'b1260000-0000-4000-8000-0000000000d1';
rollback;
