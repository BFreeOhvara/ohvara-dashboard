-- p1260_charged_after_delete.sql — PROOF ONLY, for a throwaway database. Never live. Found by P1260 (Dec 25), not fixed: money needs its own prompt.
-- Someone with an active Dialer and someone with a paid team delete their accounts. The next renewal still makes the charge and hands it to the saved
-- card. Only the old Stripe plan is cancelled (delete-account, step 1), while the delete window says "Your plan is cancelled right away".
-- What it should print once it's fixed: deleted: true, true, and no line after the two ticks.
begin;
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) select '00000000-0000-0000-0000-000000000000', id::uuid, 'authenticated', 'authenticated', e, '{"provider":"email","role":"agent"}', jsonb_build_object('full_name', n), now(), now() from (values ('a1260000-0000-4000-8000-0000000000f1', 'dial@example.com', 'Dial Agent'), ('a1260000-0000-4000-8000-0000000000f2', 'own@example.com', 'Own Agency')) x(id, e, n);
update public.profiles set stripe_customer_id = 'cus_' || left(id::text, 4) || right(id::text, 2) where id::text like 'a1260000%';
insert into public.dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, period_start, period_end) values ('a1260000-0000-4000-8000-0000000000f1', 'active', 12900, 1200, 500, billing_today() - 7, billing_today());
insert into public.agency_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, period_start, period_end, plan_cents) values ('c1260000-0000-4000-8000-0000000000f2', 'Own Agency', 'a1260000-0000-4000-8000-0000000000f2', 'a1260000-0000-4000-8000-0000000000f2', 'agency', 'active', true, billing_today() - 30, billing_today(), 29900);
select 'deleted: ' || (public.account_delete('a1260000-0000-4000-8000-0000000000f1') ->> 'deleted') || ', ' || (public.account_delete('a1260000-0000-4000-8000-0000000000f2') ->> 'deleted');
select 'dialer_tick: ' || public.dialer_tick()::text;
select 'agency_tick: ' || public.agency_tick()::text;
select 'charge made AFTER the delete: ' || kind || ' $' || amount_cents / 100 || ' ' || status || ', customer on it: ' || (select stripe_customer_id from public.profiles where id = c.agent_id) from public.lead_spend_charges c where agent_id::text like 'a1260000%';
select 'handed to the card charger: ' || (x ->> 'kind') || ' ' || coalesce(x ->> 'customer', 'no customer') from public.lead_spend_claim_charges_p932(25) x;
rollback;
