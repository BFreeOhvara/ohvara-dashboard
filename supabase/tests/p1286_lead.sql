-- P1286 — a Team Leader opens an agent's pay (417). These fail the day a later change adds a field to the leader's copy, or opens a page that isn't theirs to open:
--   a. only the fields Brayden said yes to (Dec 30), in what the server sends too   b. the same numbers as the agent's own page   c. never a leader's, the owner's, another
--   team's or that of somebody who left   d. who leads now is who may look   e. what Eterna paid stays shut until the owner showed it, and is gone when they turn it off
-- RUN: npm run test:sql -- supabase/tests/p1286_lead.sql (in memory). Everybody and every number is made up. The long version: node scripts/p1286-lead.mjs
begin;
update public.app_settings set same_for_all = false where id = 1;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', ('a1286000-0000-4000-8000-0000000000' || k)::uuid, 'authenticated', 'authenticated', 'p1286_' || k || '@example.invalid', '{"provider":"email","role":"agent"}', jsonb_build_object('full_name', n), now() - interval '90 days', now()
  from (values ('01', 'Nora Lead'), ('02', 'Lars Second'), ('03', 'Abby Agent'), ('04', 'Omar Elsewhere'), ('05', 'Olly Owner'), ('06', 'Hana Helper'), ('07', 'Gus Ghost'), ('08', 'Theo Other')) u(k, n);
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('a1286000-0000-4000-8000-0000000000' || k)::uuid $$;
update public.profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago' where id::text like 'a1286000-%';
alter table public.profiles disable trigger user;
update public.profiles set is_owner = false where is_owner; update public.profiles set role = 'admin', is_owner = true, also_writes_business = true where id = pg_temp.u('05'); update public.profiles set role = 'admin' where id = pg_temp.u('06'); update public.profiles set is_test = true, ghost = true, ghost_real_at = now() - interval '1 day', data_view = 'real', billing_exempt = false, billing_status = 'none' where id = pg_temp.u('07'); insert into public.ghost_keys (profile_id, armed_at, was) select id, now() - interval '1 hour', 'x' from public.profiles where ghost on conflict (profile_id) do update set armed_at = excluded.armed_at;
alter table public.profiles enable trigger user;
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, kind, status, active, created_at) values (pg_temp.u('a1'), 'Birch House', pg_temp.u('01'), 'house', 'active', true, now() - interval '9 years'), (pg_temp.u('a2'), 'Other House', pg_temp.u('08'), 'agency', 'active', true, now());
insert into public.agent_team_members (team_id, agent_id, role, how) values (pg_temp.u('a1'), pg_temp.u('01'), 'leader', 'admin'), (pg_temp.u('a1'), pg_temp.u('02'), 'leader', 'admin'), (pg_temp.u('a1'), pg_temp.u('03'), 'member', 'admin'), (pg_temp.u('a2'), pg_temp.u('08'), 'leader', 'admin'), (pg_temp.u('a2'), pg_temp.u('04'), 'member', 'admin') on conflict do nothing;
delete from public.team_people where team_id in (pg_temp.u('a1'), pg_temp.u('a2'));
insert into public.team_people (id, team_id, name, step, agent_id, npn, eterna_as, eterna_seen, out) values (pg_temp.u('b3'), pg_temp.u('a1'), 'Abby Agent', 'selling', pg_temp.u('03'), '20000003', '{abby agent}', '{"npn": true, "contracting": "2026-12-01"}', null),
  (pg_temp.u('b9'), pg_temp.u('a1'), 'Quinn Quiet', 'selling', null, '20000009', '{quinn quiet}', '{"npn": true, "contracting": "2026-12-01"}', 'eterna'), (pg_temp.u('b2'), pg_temp.u('a1'), 'Lars Second', 'selling', pg_temp.u('02'), null, '{lars second}', '{"contracting": "2026-12-01"}', null), (pg_temp.u('b4'), pg_temp.u('a2'), 'Omar Elsewhere', 'selling', pg_temp.u('04'), null, '{omar elsewhere}', '{"contracting": "2026-12-01"}', null);
insert into public.pay_teams (team_id, is_on, real_on) values (pg_temp.u('a1'), true, true), (pg_temp.u('a2'), true, false) on conflict (team_id) do update set is_on = true, real_on = excluded.real_on, real_seen = null;
insert into public.save_teams (team_id, is_on) values (pg_temp.u('a1'), true) on conflict (team_id) do update set is_on = true;
insert into public.pay_carriers (name, also, need, self) values ('Acorn Life', '{}', 1, false) on conflict do nothing;
insert into public.pay_rates (carrier, product, type, level, pct, from_day, source) select 'Acorn Life', 'Shelter Level', 'FEWL', l, l, '2020-01-01', 'made up' from generate_series(50, 145, 5) l;
insert into public.pay_rules (carrier, product, kind, val, from_day, source) values ('*', null, 'advance', 50, '2020-01-01', 'made up'), ('*', null, 'reserve', 10, '2020-01-01', 'made up'), ('*', null, 'limit', 1000, '2020-01-01', 'made up'), ('*', null, 'lag', 2, '2020-01-01', 'made up'), ('*', null, 'bank', 1, '2020-01-01', 'made up');
insert into public.pay_people (agent_id, levels) values (pg_temp.u('03'), '[{"from":"2000-01-01","level":100,"program":"Spark"}]');
insert into public.pay_persons (person_id, name, npn, twin, levels, eterna) values (pg_temp.u('b9'), 'Quinn Quiet', '20000009', false, '[{"from":"2000-01-01","level":70,"program":"Limitless","by":"eterna"}]', '{"level":70,"program":"Limitless","on":"2026-12-01"}'), (pg_temp.u('b2'), 'Lars Second', null, null, '[{"from":"2000-01-01","level":145,"program":"SparkX","by":"eterna"}]', '{"level":145,"on":"2026-12-01"}');
insert into public.save_policies (team_id, person_id, key, num, carrier, ap, first, last1, cls, cls_on, sold_on, draft_on, product) values (pg_temp.u('a1'), pg_temp.u('b3'), 'k3', 'PN-7731', 'Acorn Life', 1200, 'Maribel', 'Z', 'ok', public.door_today(), public.door_today() - 2, public.door_today() - 1, 'Shelter Level'), (pg_temp.u('a1'), pg_temp.u('b9'), 'k9', 'PN-7739', 'Acorn Life', 1000, 'Rosalind', 'Y', 'ok', public.door_today(), public.door_today() - 2, public.door_today() - 1, 'Shelter Level');
insert into public.pay_products (item_id, agent_id, product) select id, pg_temp.u('03'), 'Shelter Level' from public.save_policies where key = 'k3' and team_id = pg_temp.u('a1');

create function pg_temp.ask(k text, q text) returns text language plpgsql as $$ declare r text; begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.u(k), 'role', 'authenticated', 'iat', floor(extract(epoch from now()))::bigint)::text, true), set_config('role', 'authenticated', true);
  begin execute q into r; exception when others then r := 'NO ' || sqlerrm; end;
  perform set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); return r; end $$;
create function pg_temp.one(k text, who text, m int default 0) returns jsonb language sql as $$ select case when r like 'NO %' then to_jsonb(r) else r::jsonb end from (select pg_temp.ask(k, format('select public.pay_agent(%L, %L)', pg_temp.u(who), (date_trunc('month', public.door_today()) + make_interval(months => m))::date)) r) x $$;
create function pg_temp.keys(j jsonb) returns text language sql as $$
  with recursive w(v) as (select j union all select e.v from w cross join lateral (select o.value v from jsonb_each(case when jsonb_typeof(w.v) = 'object' then w.v else '{}' end) o union all select a.value from jsonb_array_elements(case when jsonb_typeof(w.v) = 'array' then w.v else '[]' end) a) e)
  select string_agg(distinct k, ' ' order by k) from w cross join lateral jsonb_object_keys(case when jsonb_typeof(w.v) = 'object' then w.v else '{}'::jsonb end) k
   where k not in ('id', 'name', 'account', 'on', 'month', 'today', 'any', 'me', 'real', 'items', 'paid', 'sums', 'fit', 'timing', 'set', 'now', 'how', 'level', 'program', 'by', 'open', 'here', 'day', 'key', 'kind', 'carrier', 'product', 'said', 'said_by', 'choices', 'ap', 'sold', 'draft', 'slip', 'pay', 'state', 'word', 'eterna', 'no', 'amt', 'self', 'est', 'year', 'pct', 'adv',
     'hold_pct', 'gross', 'net', 'top', 'checked', 'grid', 'entry', 'fell', 'expected', 'unchecked', 'late', 'unsure', 'deals', 'ok', 'n', 'close', 'note', 'fails', 'days', 'sure', 'limit') $$;
-- everything a leader can get about somebody, this month and the ones next to it, the list included
create function pg_temp.full(k text, who text) returns jsonb language sql as $$ select jsonb_agg(pg_temp.one(k, who, m)) || jsonb_build_array(pg_temp.ask(k, 'select public.pay_team()')::jsonb -> 'people') from generate_series(-1, 1) m $$;

-- ── a. and b. the leader's copy ──
select is((pg_temp.one('01', 'b3') -> 'me' -> 'now' ->> 'level')::int, 100, 'a leader sees the level of an agent');
select is((pg_temp.one('01', 'b9') -> 'me' -> 'now' ->> 'level')::int, 70, 'and of somebody without an account');
select ok((select bool_or((i -> 'est' ->> 'net')::numeric = 540 and (i ->> 'product') = 'Shelter Level' and (i ->> 'ap')::numeric = 1200) from generate_series(-1, 1) m cross join lateral jsonb_array_elements(pg_temp.one('01', 'b3', m) -> 'items') i), '1,200 a year at 100% and half up front, less 10%, is 540');
select ok((select bool_or((i -> 'est' ->> 'net')::numeric = 315) from generate_series(-1, 1) m cross join lateral jsonb_array_elements(pg_temp.one('01', 'b9', m) -> 'items') i), 'without an account: 1,000 at 70% is 315');
select ok((select bool_and(o.d -> 'sums' @> (l.d -> 'sums') - array['sold', 'deals']) from generate_series(-1, 1) m cross join lateral (select public.pay_of(pg_temp.u('03'), (date_trunc('month', public.door_today()) + make_interval(months => m))::date) d) o cross join lateral (select pg_temp.one('01', 'b3', m) d) l), 'the same totals as on their own page');
update public.pay_people set owe = 200, owe_at = now() - interval '9 days', real_at = now(), over = jsonb_build_object(pg_temp.u('b9'), 3) where agent_id = pg_temp.u('03');
insert into public.pay_slips (agent_id, same, day, kind, entry, num, carrier, product, ap, gross, paid, reserve) values (pg_temp.u('03'), 's1', public.door_today() - 5, 'own', 'advance', 'PN-7731', 'Acorn Life', 'Shelter Level', 1200, 600, 423.17, 61.83), (pg_temp.u('03'), 's2', public.door_today() - 5, 'other', 'other', null, null, null, null, null, 88.88, -88.88), (pg_temp.u('03'), 's3', public.door_today() - 4, 'own', 'advance', 'PN-7740', 'Acorn Life', 'Shelter Level', 500, 250, 0, 250);
insert into public.pay_balances (agent_id, balance, reserve, debt) values (pg_temp.u('03'), -777.77, 666.66, 555.55); insert into public.pay_looks (agent_id, by_id, by_name, why) values (pg_temp.u('03'), pg_temp.u('05'), 'Olly Owner', 'a private reason');
select ok(pg_temp.full('01', 'b3')::text !~ '423.17', 'e before the owner showed the team theirs, a leader has no payment');
update public.pay_teams set real_seen = now() where team_id = pg_temp.u('a1');
select ok(pg_temp.full('01', 'b3')::text ~ '423.17', 'e after it, what was really paid is there');
select is(pg_temp.keys(pg_temp.full('01', 'b3')), null, 'a not one field that isn''t on Brayden''s list. A new one needs his yes first');
select ok(pg_temp.full('01', 'b3')::text !~* 'maribel|PN-?77|61\.83|88\.88|777\.77|666\.66|555\.55|private reason|owe', 'a no client, policy number, reserve, balance, debt, what they owe, or who looked, in what the server sends');
select is(pg_temp.keys(pg_temp.full('05', 'b9')), null, 'a the owner gets the same fields'); select ok(pg_temp.full('05', 'b9')::text !~* 'rosalind|PN-?77', 'a and no client either');
-- ── c. never ──
select is(array(select pg_temp.one('01', w) #>> '{}' from unnest(array['01', '02', 'b2', '05', '04', 'b4', '99']) w), array_fill('NO You can’t open that one'::text, array[7]), 'c a leader, the owner, another team and nobody: the same answer');
select ok(pg_temp.ask('01', 'select public.pay_team()') !~ 'Lars|Nora|Olly|Omar|145', 'c and they aren''t on the list');
select ok(pg_temp.ask('03', 'select public.pay_team()') like 'NO %' and (pg_temp.one('03', 'b9') #>> '{}') like 'NO %' and (pg_temp.one('03', 'b3') #>> '{}') like 'NO %', 'c an agent can''t'); select ok(pg_temp.ask('06', 'select public.pay_team()') like 'NO %' and (pg_temp.one('06', 'b3') #>> '{}') like 'NO %', 'c an admin who helps can''t: that''s pay_look, with a reason');
select ok(pg_temp.ask('08', 'select public.pay_team()') !~ 'Abby|Quinn' and (pg_temp.one('08', 'b3') #>> '{}') like 'NO %', 'c the leader of another team only has their own');
select is(pg_temp.ask('07', 'select public.pay_team()'), pg_temp.ask('01', 'select public.pay_team()'), 'c the look-only account sees what a leader sees (P1288)');
update public.team_people set out = 'left' where id = pg_temp.u('b9'); select ok((pg_temp.one('01', 'b9') #>> '{}') like 'NO %' and pg_temp.ask('01', 'select public.pay_team()') !~ 'Quinn', 'c taken off the team: nothing');
update public.team_people set out = 'eterna', eterna_gone = current_date where id = pg_temp.u('b9'); select ok((pg_temp.one('01', 'b9') #>> '{}') like 'NO %', 'c not in Eterna any more: nothing'); update public.team_people set eterna_gone = null where id = pg_temp.u('b9');
-- ── d. right away ──
update public.agent_team_members set role = 'member' where agent_id = pg_temp.u('02'); select ok(pg_temp.ask('02', 'select public.pay_team()') like 'NO %' and (pg_temp.one('01', 'b2') -> 'me' -> 'now' ->> 'level')::int = 145, 'd stops leading: can''t look any more, and can be looked at');
update public.agent_team_members set role = 'leader' where agent_id = pg_temp.u('02'); select ok(pg_temp.ask('02', 'select public.pay_team()') ~ 'Abby' and (pg_temp.one('01', 'b2') #>> '{}') like 'NO %', 'd leads again: the other way round');
update public.agent_teams set leader_id = pg_temp.u('02') where id = pg_temp.u('a1'); update public.agent_team_members set role = 'member' where agent_id = pg_temp.u('01'); select ok(pg_temp.ask('01', 'select public.pay_team()') like 'NO %', 'd the one the team was named after, too');
update public.agent_team_members set role = 'leader' where agent_id = pg_temp.u('01'); update public.agent_teams set leader_id = pg_temp.u('01') where id = pg_temp.u('a1');
-- ── e. off is off ──
update public.pay_people set real_off = now() where agent_id = pg_temp.u('03'); select ok(pg_temp.full('01', 'b3')::text !~ '423.17', 'e turned off by the agent: a leader has none either');
select is((select public.pay_tell_agents()), 2, 'every agent with Pay hears it, on both teams'); select is((select public.pay_tell_agents()), 0, 'once');
select is(array(select profile_id from public.notifications where type = 'pay_seen' order by 1), array[pg_temp.u('03'), pg_temp.u('04')], 'not a leader, the owner, an admin or the look-only account');
select * from finish();
rollback;
