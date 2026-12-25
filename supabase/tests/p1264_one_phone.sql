-- p1264_one_phone — pgTAP checks for 395_p1264_one_phone.sql: people who share a phone stay two people, and joining two rows never loses anything.
-- RUN: `npm run test:sql -- supabase/tests/p1264_one_phone.sql` (PGlite, in memory). Never against live.
-- A new table that points at a person (references team_people): add one row for it in "every table" below, and handle it in team_people_merge.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
grant usage on schema extensions to recruit;
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('a1264000-0000-4000-8000-0000000000' || lpad(k, 2, '0'))::uuid $$;
create function pg_temp.p(k text) returns uuid language sql immutable as $$ select ('d1264000-0000-4000-8000-0000000000' || lpad(k, 2, '0'))::uuid $$;
create function pg_temp.t() returns uuid language sql immutable as $$ select 'c1264000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
create function pg_temp.be(k text, r text default 'authenticated') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', r, 'session_id', pg_temp.u(k))::text, true), set_config('role', r, true); $$;
create function pg_temp.bot() returns void language sql as $$ select set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('role', 'service_role', true); $$;
create function pg_temp.try(q text) returns text language plpgsql as $$ begin execute q; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.sync() returns void language sql security definer as $$ select public.team_people_sync(pg_temp.t()) $$;
-- who's on the list, in one line: name(+other names)[a = account, p = applied, w = WhatsApp number, * = portal]
create function pg_temp.list() returns text language sql security definer as $$
  select coalesce(string_agg(p.name || coalesce('(+' || nullif(array_to_string(array(select x from unnest(p.aliases) x order by x), ','), '') || ')', '') || '[' || case when p.agent_id is not null then 'a' else '' end || case when p.application_id is not null then 'p' else '' end
    || case when p.sender_keys <> '{}' then 'w' else '' end || case when exists (select 1 from public.team_path w where w.person_id = p.id) then '*' else '' end || ']', ' ' order by p.name, p.created_at), '') from public.team_people p where p.team_id = pg_temp.t() and p.name <> 'Olive Keeperson' $$;
create function pg_temp.clear() returns void language sql security definer as $$
  delete from public.team_people where team_id = pg_temp.t(); delete from public.team_applications where team_id = pg_temp.t(); delete from public.team_wa_senders where team_id = pg_temp.t(); delete from public.agent_team_members where team_id = pg_temp.t() and agent_id <> pg_temp.u('a1');
  delete from public.notifications where profile_id = pg_temp.u('a1'); $$;
create function pg_temp.add(k text, nm text, ph text default null, em text default null, st text default 'studying') returns uuid language sql security definer as $$
  with x as (insert into public.team_people (id, team_id, name, phone, email, step, created_at) values (pg_temp.p(k), pg_temp.t(), nm, ph, em, st, now() - make_interval(days => 90 - ascii(right(k, 1)) % 80)) returning id)
  insert into public.team_people_log (person_id, by_name, kind, text) select id, 'Olive Keeperson', 'step', 'Added at Studying' from x returning person_id $$;   -- by hand, like Add does
create function pg_temp.portal(k text, em text, acct text default null) returns void language sql security definer as $$
  insert into public.team_path (person_id, team_id, token, email, made_by, sent_at, user_id) values (pg_temp.p(k), pg_temp.t(), encode(extensions.gen_random_bytes(32), 'hex'), em, pg_temp.u('a1'), now() - interval '5 days', pg_temp.u(acct)) $$;
create function pg_temp.agent(k text, nm text, ph text default null, em text default null) returns void language plpgsql security definer as $$
begin
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'authenticated', coalesce(em, 'p1264_' || k || '@example.com'), now(), '{"provider":"email","role":"agent"}', jsonb_build_object('full_name', nm), now(), now()) on conflict (id) do nothing;
  update public.profiles set full_name = nm, phone = ph, email = coalesce(em, 'p1264_' || k || '@example.com') where id = pg_temp.u(k); perform public.agent_team_put(pg_temp.u(k), pg_temp.t(), 'admin', null);
end $$;
create function pg_temp.recruit(k text, em text) returns void language plpgsql security definer as $$
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', null, em, 'random-' || k, '{"provider":"email","role":"recruit"}', '{}', now(), now());
  insert into auth.sessions (id, user_id) values (pg_temp.u(k), pg_temp.u(k));
end $$;
create function pg_temp.applied(f text, l text, em text, ph text) returns uuid language sql security definer as $$
  insert into public.team_applications (team_id, first_name, last_name, email, phone, state, licensed, status, stage) values (pg_temp.t(), f, l, em, ph, 'TX', false, 'pending', 'studying') returning id $$;
create function pg_temp.wa(key text, wa text, real_ text default null) returns void language sql security definer as $$
  insert into public.team_wa_senders (team_id, sender_key, wa_name, real_name, first_at, last_at) values (pg_temp.t(), key, wa, real_, now(), now());
  insert into public.team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) values (pg_temp.t(), 'whatsapp', 'm' || key, key, wa, 'Americo', 1000, now() - interval '1 day') $$;
create function pg_temp.same(a text, b text, y boolean default true) returns text language sql as $$ select pg_temp.try(format('select public.team_people_same(%L, %L, %L)', pg_temp.p(a), pg_temp.p(b), y)) $$;

insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', pg_temp.u('a1'), 'authenticated', 'authenticated', 'p1264_lead@example.com', '{"provider":"email","role":"agent"}', '{"full_name":"Olive Keeperson"}', now(), now());
update public.agent_teams set active = false where kind = 'house';
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active) values (pg_temp.t(), 'Crew', pg_temp.u('a1'), pg_temp.u('a1'), 'house', 'active', true);
select public.agent_team_put(pg_temp.u('a1'), pg_temp.t(), 'leader', pg_temp.u('a1'));
insert into public.team_tracker_settings (team_id, paths_on) values (pg_temp.t(), true) on conflict (team_id) do update set paths_on = true;
insert into public.team_ai (team_id, is_on, cfg) values (pg_temp.t(), true, '{"tracker_notes":true}') on conflict (team_id) do update set is_on = true, cfg = '{"tracker_notes":true}';

-- ── a. every table that points at a person ──────────────────────────────────────────────────────────────────────────
create temp view points as select c.conrelid::regclass::text t, a.attname::text col from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1] where c.contype = 'f' and c.confrelid = 'public.team_people'::regclass;
create function pg_temp.has(q text) returns bigint language plpgsql as $$ declare n bigint; begin execute q into n; return n; end $$;
select pg_temp.add('01', 'Chris Bell', '+12145550100'), pg_temp.add('02', 'Chris Bell', '(214) 555-0100');
update public.team_people set created_at = now() - interval '9 days' where id = pg_temp.p('01'); update public.team_people set created_at = now() - interval '1 day' where id = pg_temp.p('02');
create function pg_temp.rows() returns jsonb language sql as $$ select jsonb_object_agg(t, pg_temp.has(format('select count(*) from %s where %I in (%L, %L)', t, col, pg_temp.p('01'), pg_temp.p('02')))) from points $$;
insert into public.team_ai_asks (team_id, ask_key, person_id, ask, asked_on) values (pg_temp.t(), pg_temp.p('02') || '|exam:1', pg_temp.p('02'), jsonb_build_object('key', 'exam:1', 'person_id', pg_temp.p('02'), 'text', 'Did Chris pass?'), current_date), (pg_temp.t(), 'old-style', pg_temp.p('02'), '{"text":"x"}', current_date);
insert into public.team_ai_actions (id, team_id, leader_id, person_id, ask_key, kind, status) values (pg_temp.u('ac'), pg_temp.t(), pg_temp.u('a1'), pg_temp.p('02'), pg_temp.p('02') || '|exam:1', 'change', 'done');
insert into public.team_ai_todos (team_id, who, person_id, text) values (pg_temp.t(), pg_temp.u('a1'), pg_temp.p('02'), 'Call Chris');
insert into public.team_own_asks (person_id, ask_key, team_id, ask) values (pg_temp.p('02'), 'exam:1', pg_temp.t(), jsonb_build_object('person_id', pg_temp.p('02'), 'text', 'Did you pass?'));
insert into public.team_path (person_id, team_id, token, email) values (pg_temp.p('02'), pg_temp.t(), repeat('1', 64), 'chris@example.com');
insert into public.team_path_files (person_id, kind, name, path, ready) values (pg_temp.p('02'), 'Certificate', 'cert.pdf', 'p1264/a/cert.pdf', true);
insert into public.recruit_checkins (person_id, on_day, said) values (pg_temp.p('02'), current_date, 'finished');
insert into public.recruit_links (hash, person_id, how) values (repeat('a', 64), pg_temp.p('02'), 'mail');
insert into public.team_call_days (person_id, day, mtd_calls) values (pg_temp.p('02'), current_date, 10);
insert into public.team_people_log (person_id, kind, text) values (pg_temp.p('02'), 'note', 'A note');
insert into public.team_tracker_news (team_id, person_id, kind, step) values (pg_temp.t(), pg_temp.p('02'), 'step', 'exam');
insert into public.activity_log (at, ref, kind, vis, team_id, who, what, person_id) select now(), 'p1264:1', 'tracker_step', 'team', pg_temp.t(), 'Chris Bell', 'x', pg_temp.p('02');
insert into public.door_asks (team_id, key, name, options, person_id, status) values (pg_temp.t(), 'chris bell', 'Chris Bell', array[pg_temp.p('01'), pg_temp.p('02')], pg_temp.p('02'), 'answered');
insert into public.save_policies (team_id, person_id, key, carrier, cls, cls_on, also) values (pg_temp.t(), pg_temp.p('02'), 'k1', 'Americo', 'ok', current_date, array[pg_temp.p('01')]);
create temp table before as select pg_temp.rows() v;
select is((select array_agg(t order by t) from points where coalesce(((select v from before) ->> t)::int, 0) = 0), null, 'a every table that points at a person has a sample row here (a new table? add one, and handle it in team_people_merge)');
select is((select array_agg(t order by t) from points where position(t in pg_get_functiondef('public.team_people_merge(uuid,uuid,boolean)'::regprocedure)) = 0), null, 'a and team_people_merge handles every one of them');
insert into public.notifications (profile_id, type, title, message, link, data) values (pg_temp.u('a1'), 'tracker_stuck', 'Chris has gone quiet', 'x', '/agent/team?tab=agents&person=' || pg_temp.p('02'), jsonb_build_object('person_id', pg_temp.p('02'), 'keys', jsonb_build_array('exam:' || pg_temp.p('02') || ':1')));
insert into public.door_runs (id, team_id, kind, run, day, status, items, before, found) values (pg_temp.u('d1'), pg_temp.t(), 'contracting', 'run1', current_date, 'saved', jsonb_build_array(jsonb_build_object('p', pg_temp.p('02'))), jsonb_build_array(jsonb_build_object('p', pg_temp.p('02'), 'a', '{}'::jsonb, 'b', '{}'::jsonb)), array[pg_temp.p('02')]);
insert into public.team_ai_asks (team_id, ask_key, ask, asked_on) values (pg_temp.t(), 'team|training:1', jsonb_build_object('answers', jsonb_build_array(jsonb_build_object('id', pg_temp.p('01')), jsonb_build_object('id', pg_temp.p('02')), jsonb_build_object('id', 'nobody'))), current_date);
insert into public.team_people (id, team_id, name, not_same) values (pg_temp.p('03'), pg_temp.t(), 'Zoe Other', array[pg_temp.p('02')]);
-- places that keep a person's id without pointing at the table: her cards in the chats, a call that's going on, whose deals pay a leader an override
insert into public.team_ai_messages (team_id, leader_id, role, text, cards) values (pg_temp.t(), pg_temp.u('a1'), 'athena', 'One question', jsonb_build_array(jsonb_build_object('type', 'ask', 'ask_id', pg_temp.p('02') || '|exam:1'), jsonb_build_object('type', 'done', 'person_id', pg_temp.p('02'), 'name', 'Chris Bell')));
insert into public.athena_messages (agent_id, role, text, cards) values (pg_temp.u('a1'), 'athena', 'Done', jsonb_build_array(jsonb_build_object('type', 'done', 'person_id', pg_temp.p('02'))));
insert into public.team_ai_calls (team_id, leader_id, direction, kind, day, asks, mem, pending, cards) values (pg_temp.t(), pg_temp.u('a1'), 'out', 'daily', current_date, array[pg_temp.p('03') || '|exam:9', pg_temp.p('02') || '|exam:1'], jsonb_build_object('skipped', jsonb_build_array(pg_temp.p('02') || '|exam:1')), jsonb_build_array(jsonb_build_object('person_id', pg_temp.p('02'))), jsonb_build_array(jsonb_build_object('person_id', pg_temp.p('02'))));
insert into public.pay_people (agent_id, over) values (pg_temp.u('a1'), jsonb_build_object(pg_temp.p('02'), 2, pg_temp.p('03'), 1));
create function pg_temp.names(id uuid) returns text language plpgsql as $$ declare t text; n bigint; o text; begin
  for t in select c.oid::regclass::text from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') order by 1 loop execute format('select count(*) from %s x where position(%L in x::text) > 0', t, id) into n; if n > 0 then o := concat_ws(' ', o, t); end if; end loop; return o; end $$;
select is((select string_agg(x, ' ' order by x) from unnest(string_to_array(pg_temp.names(pg_temp.p('02')), ' ')) x where x <> 'team_people' and x not in (select t from points)), 'athena_messages door_runs notifications pay_people team_ai_calls team_ai_messages', 'a and six more only name them');
select pg_temp.sync();
select is(pg_temp.list(), 'Chris Bell[*] Zoe Other[]', 'a the same person added twice is one row, by itself');
select is(pg_temp.rows() - 'team_people', (select v from before), 'a not one row lost, in any of the 14 tables');
select is((select person_id from public.recruit_links where hash = repeat('a', 64)), pg_temp.p('01'), 'a the link they were sent opens the row that stayed');
select is((select ask_key || (ask ->> 'person_id') from public.team_ai_asks where person_id = pg_temp.p('01') and ask_key like '%|exam:1'), pg_temp.p('01') || '|exam:1' || pg_temp.p('01'), 'a Athena''s question is about the row that stayed, so she never asks it twice');
select is((select ask_key from public.team_ai_actions where id = pg_temp.u('ac')), pg_temp.p('01') || '|exam:1', 'a and Undo still finds what was done about it');
select is((select ask -> 'answers' from public.team_ai_asks where ask_key = 'team|training:1'), jsonb_build_array(jsonb_build_object('id', pg_temp.p('01')), jsonb_build_object('id', 'nobody')), 'a a question about the whole team lists them once');
select is((select link || ' ' || (data ->> 'person_id') || ' ' || (data -> 'keys' ->> 0) from public.notifications where title = 'Chris has gone quiet'), '/agent/team?tab=agents&person=' || pg_temp.p('01') || ' ' || pg_temp.p('01') || ' exam:' || pg_temp.p('01') || ':1', 'a an old bell opens them');
select is((select items::text || before::text || found::text from public.door_runs where id = pg_temp.u('d1')), (select jsonb_build_array(jsonb_build_object('p', pg_temp.p('01')))::text || jsonb_build_array(jsonb_build_object('p', pg_temp.p('01'), 'a', '{}'::jsonb, 'b', '{}'::jsonb))::text || array[pg_temp.p('01')]::text), 'a Eterna''s last update can still be undone for them');
select is((select options from public.door_asks where key = 'chris bell'), array[pg_temp.p('01')], 'a "is that one of yours?" shows them once');
select is((select also from public.save_policies where key = 'k1'), '{}'::uuid[], 'a a policy to save isn''t also theirs');
select is((select not_same from public.team_people where id = pg_temp.p('03')), array[pg_temp.p('01')], 'a a leader''s "two people" still holds');
select is((select cards -> 0 ->> 'ask_id' from public.team_ai_messages where team_id = pg_temp.t()), (select ask_key from public.team_ai_asks where person_id = pg_temp.p('01') and ask_key like '%|exam:1'), 'a her question in the leader''s chat still shows');
select is((select asks[1] || ' ' || asks[2] from public.team_ai_calls where team_id = pg_temp.t()), pg_temp.p('03') || '|exam:9 ' || pg_temp.p('01') || '|exam:1', 'a a call that''s going on still knows what it asks, in order');
select is((select over from public.pay_people where agent_id = pg_temp.u('a1')), jsonb_build_object(pg_temp.p('01'), 2, pg_temp.p('03'), 1), 'a their deals still pay the leader the same override');
select is(pg_temp.names(pg_temp.p('02')), null, 'a nothing in any table names the row that''s gone');

-- ── b. both have the same one: the newer stays ──
select pg_temp.clear();
select pg_temp.add('01', 'Chris Bell', '+12145550100'), pg_temp.add('02', 'Chris Bell', '+12145550100');
update public.team_people set created_at = now() - interval '9 days', course_pct = 10, states = '{TX}', carriers = '[{"name":"Americo","status":"Sent to Carrier","on":"2026-12-01"},{"name":"Aetna","status":"Completed","on":"2026-12-09"}]' where id = pg_temp.p('01');
update public.team_people set created_at = now() - interval '1 day', course_pct = 60, states = '{GA}', carriers = '[{"name":"Americo","status":"Completed","on":"2026-12-05"},{"name":"Aetna","status":"Sent to Carrier","on":"2026-12-02"},{"name":"Corebridge","status":"Completed"}]', email = 'c2@example.com', npn = '200' where id = pg_temp.p('02');
insert into public.recruit_checkins (person_id, on_day, said, at) values (pg_temp.p('01'), '2026-12-20', 'still', '2026-12-20 10:00+00'), (pg_temp.p('02'), '2026-12-20', 'finished', '2026-12-20 20:00+00'), (pg_temp.p('01'), '2026-12-21', 'finished', '2026-12-21 20:00+00'), (pg_temp.p('02'), '2026-12-21', 'still', '2026-12-21 10:00+00'), (pg_temp.p('02'), '2026-12-22', 'stuck', '2026-12-22 10:00+00');
insert into public.team_own_asks (person_id, ask_key, team_id, ask, status, said, said_at, told, made_at) values (pg_temp.p('01'), 'q1', pg_temp.t(), '{}', 'open', null, null, array[now() - interval '9 days'], now() - interval '9 days'), (pg_temp.p('02'), 'q1', pg_temp.t(), '{}', 'answered', 'I passed', now() - interval '1 day', '{}', now() - interval '3 days'),
  (pg_temp.p('01'), 'q2', pg_temp.t(), '{}', 'open', null, null, array[now()], now() - interval '9 days'), (pg_temp.p('02'), 'q2', pg_temp.t(), '{}', 'answered', 'Old', now() - interval '2 days', '{}', now() - interval '3 days');
insert into public.team_ai_asks (team_id, ask_key, person_id, ask, asked_on, status, said, said_at) values (pg_temp.t(), pg_temp.p('01') || '|q1', pg_temp.p('01'), '{}', current_date - 9, 'open', null, null), (pg_temp.t(), pg_temp.p('02') || '|q1', pg_temp.p('02'), '{}', current_date - 3, 'answered', 'Yes', now() - interval '1 day'),
  (pg_temp.t(), pg_temp.p('01') || '|q2', pg_temp.p('01'), '{}', current_date, 'open', null, null), (pg_temp.t(), pg_temp.p('02') || '|q2', pg_temp.p('02'), '{}', current_date - 3, 'answered', 'Old', now() - interval '2 days');
update public.pay_people set over = jsonb_build_object(pg_temp.p('01'), 3, pg_temp.p('02'), 1) where agent_id = pg_temp.u('a1');
insert into public.door_runs (id, team_id, kind, run, day, status, at) values (pg_temp.u('e1'), pg_temp.t(), 'calls', 'early', current_date, 'undone', now() - interval '3 hours'), (pg_temp.u('e2'), pg_temp.t(), 'calls', 'later', current_date, 'undone', now());
insert into public.team_call_days (person_id, day, mtd_calls, run_id) values (pg_temp.p('01'), '2026-12-20', 50, pg_temp.u('e1')), (pg_temp.p('02'), '2026-12-20', 40, pg_temp.u('e2')), (pg_temp.p('01'), '2026-12-21', 50, null), (pg_temp.p('02'), '2026-12-21', 60, null), (pg_temp.p('02'), '2026-12-22', 70, null);
select pg_temp.sync();
select is((select string_agg(on_day || said, ' ' order by on_day) from public.recruit_checkins where person_id = pg_temp.p('01')), '2026-12-20finished 2026-12-21finished 2026-12-22stuck', 'b check-ins: every day, and on a day both had, the later one');
select is((select string_agg(ask_key || coalesce(said, '-'), ' ' order by ask_key) from public.team_own_asks where person_id = pg_temp.p('01')), 'q1I passed q2-', 'b their own questions: what happened last');
select is((select string_agg(right(ask_key, 2) || coalesce(said, '-'), ' ' order by ask_key) from public.team_ai_asks where person_id = pg_temp.p('01')), 'q1Yes q2-', 'b Athena''s questions: the same');
select is((select string_agg(to_char(day, 'DD:') || mtd_calls, ' ' order by day) from public.team_call_days where person_id = pg_temp.p('01')), '20:40 21:60 22:70', 'b calls: the later update, else the fuller one, and the day only one had');
select is((select over from public.pay_people where agent_id = pg_temp.u('a1')), jsonb_build_object(pg_temp.p('01'), 3), 'b both paid the leader an override: the one on the row that stays');
select is((select course_pct || array_to_string(states, ',') || (select string_agg(c ->> 'name' || ' ' || (c ->> 'status'), ', ' order by c ->> 'name') from jsonb_array_elements(carriers) c) from public.team_people where id = pg_temp.p('01')), '60GA,TXAetna Completed, Americo Completed, Corebridge Completed', 'b the further chapter, every state and carrier, and what each carrier said last');
update public.team_people set npn = '100', email = 'c1@example.com' where id = pg_temp.p('01');
select pg_temp.add('04', 'Chris Bell', '+12145550199', 'c1@example.com'); update public.team_people set npn = '100', created_at = now() where id = pg_temp.p('04');
select pg_temp.sync();
select is((select string_agg(by_name || ': ' || text, '|') from public.team_people_log where person_id = pg_temp.p('01') and text like 'Two rows%'), 'Chris Bell: Two rows became one. The other had phone +12145550199.', 'b a number they also have is written down, not lost');

-- ── c. one phone, two people ────────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.pair(a text, ap text, ae text, b text, bp text, be text) returns text language plpgsql as $$ begin perform pg_temp.clear(); perform pg_temp.add('01', a, ap, ae); perform pg_temp.add('02', b, bp, be); perform pg_temp.sync(); perform pg_temp.sync(); return pg_temp.list(); end $$;
select is(pg_temp.pair('Jordan Lopez', '+12145550100', null, 'Jordan Quill', '+12145550100', null), 'Jordan Lopez[] Jordan Quill[]', 'c brothers in law with one first name');
select is(pg_temp.pair('Chris Lopez', '+12145550100', 'chris@example.com', 'Christina Lopez', '+12145550100', 'tina@example.com'), 'Chris Lopez[] Christina Lopez[]', 'c a couple with one last name and their own emails');
select is(pg_temp.pair('Ann Smith', '+12145550100', null, 'Bob Smith', '+12145550100', null), 'Ann Smith[] Bob Smith[]', 'c a couple');
select is(pg_temp.pair('Ann Smith', '+12145550100', 'us@example.com', 'Bob Smith', '+12145550100', 'us@example.com'), 'Ann Smith[] Bob Smith[]', 'c a couple with one phone and one email');
select is(pg_temp.pair('John Smith', '+12145550100', null, 'John Smith Jr', '+12145550100', null), 'John Smith[] John Smith Jr[]', 'c a father and a son');
select is(pg_temp.pair('John Smith', '+12145550100', 'john@example.com', 'John Smith', '+12145550100', 'johnny@example.com'), 'John Smith[] John Smith[]', 'c even with one name, when the emails differ');
select is(pg_temp.pair('Ben Ortiz', '+12145550100', 'ben@example.com', 'Benny Ortiz', '+12145550100', null), 'Ben Ortiz(+Benny Ortiz)[]', 'c Ben and Benny is one person, as before');
select is(pg_temp.pair('Jordan Lopez', '+12145550100', null, 'Jordan', '+12145550100', null), 'Jordan Lopez(+Jordan)[]', 'c a first name alone is him, when nobody else on that phone could be');
select is(pg_temp.pair('Ana Rodriguez', '+12145550100', null, 'Ana Rodrigues', '+12145550100', null), 'Ana Rodriguez(+Ana Rodrigues)[]', 'c a letter off is still her');
select is(pg_temp.pair('Ann Smith', null, 'ann@example.com', 'Ann Jones', null, 'ANN@example.com'), 'Ann Smith(+Ann Jones)[]', 'c the same email and first name: one person, whatever the last name');
select is(pg_temp.pair('Bob Ray', '+12145550111', 'b1@example.com', 'Bob Way', '+12145550112', 'b2@example.com'), 'Bob Ray[] Bob Way[]', 'c nothing in common: two people');
select pg_temp.clear(); select pg_temp.add('01', 'Ann Smith', null, 'a1@example.com'), pg_temp.add('02', 'Ann Jones', null, 'a2@example.com'); update public.team_people set npn = '2003344' where team_id = pg_temp.t(); select pg_temp.sync();
select is(pg_temp.list(), 'Ann Smith(+Ann Jones)[]', 'c the same license number and first name: one person');
select pg_temp.clear(); select pg_temp.add('01', 'Jordan Lopez', '+12145550100'), pg_temp.add('02', 'Jordan Quill', '+12145550100'), pg_temp.add('03', 'Jordan', '+12145550100'); select pg_temp.sync();
select is(pg_temp.list(), 'Jordan[] Jordan Lopez[] Jordan Quill[]', 'c "Jordan" could be either of them: asked, never guessed');
select pg_temp.clear(); select pg_temp.add('01', 'Jordan Lopez', '+12145550100'), pg_temp.add('02', 'Ann Lopez', '+12145550100'), pg_temp.add('03', 'Jordan', '+12145550100'); select pg_temp.sync();
select is(pg_temp.list(), 'Ann Lopez[] Jordan Lopez(+Jordan)[]', 'c with only a wife on that phone, "Jordan" is him');
select pg_temp.clear(); select pg_temp.add('01', 'Jordan', '+12145550100'), pg_temp.add('02', 'Jordan Lopez', '+12145550100'); select pg_temp.sync(); select pg_temp.add('03', 'Jordan Quill', '+12145550100'); select pg_temp.sync();
select is(pg_temp.list(), 'Jordan(+Jordan Lopez)[] Jordan Quill[]', 'c "Jordan, also Jordan Lopez" isn''t Jordan Quill, who comes later');
select pg_temp.clear(); select pg_temp.add('01', 'Ann Jones', null, 'ann@example.com'), pg_temp.add('02', 'Ann Smith', null, 'ann@example.com'); select pg_temp.sync(); select pg_temp.add('03', 'Ann Smith', '+12145550100'); update public.team_people set phone = '+12145550100' where id = pg_temp.p('01'); select pg_temp.sync();
select is(pg_temp.list(), 'Ann Jones(+Ann Smith)[]', 'c and Ann Jones, also Ann Smith, is Ann Smith');
-- a third row between two people never pulls them together
select pg_temp.clear(); select pg_temp.add('01', 'Chris Bell', '+12145550100'), pg_temp.add('02', 'Chris Bell', '+12145550100', 'c2@example.com'), pg_temp.add('03', 'Chris Bell', '+12145550100', 'c3@example.com'); select pg_temp.sync(); select pg_temp.sync();
select is((select count(*)::int from public.team_people where team_id = pg_temp.t()), 2, 'c two emails on one phone and name stay two, even with a row between them that fits both');

-- ── d. portals ──
select pg_temp.clear(); select pg_temp.add('01', 'Jordan Lopez', '+12145550100'), pg_temp.add('02', 'Jordan Lopez', '+12145550100'); select pg_temp.portal('01', 'j1@example.com'), pg_temp.portal('02', 'j2@example.com');
insert into public.recruit_checkins (person_id, on_day, said) values (pg_temp.p('02'), current_date, 'finished');
select pg_temp.sync();
select is(pg_temp.list() || (select count(*) from public.recruit_checkins where person_id = pg_temp.p('02')), 'Jordan Lopez[*] Jordan Lopez[*]1', 'd two portals are never joined by themselves, not even with one name');
update public.team_people set npn = '2001122' where team_id = pg_temp.t(); update public.team_people set email = 'same@example.com' where team_id = pg_temp.t(); select pg_temp.sync();
select is(pg_temp.list(), 'Jordan Lopez[*] Jordan Lopez[*]', 'd nor with one license number and one email');
select public.team_people_merge(pg_temp.p('01'), pg_temp.p('02'));
select is(pg_temp.list(), 'Jordan Lopez[*] Jordan Lopez[*]', 'd nor by any other code that asks for it without a leader');
select pg_temp.clear(); select pg_temp.add('01', 'Jordan Lopez', '+12145550100'), pg_temp.add('02', 'Jordan Lopez', '+12145550100'); select pg_temp.portal('02', 'j2@example.com'); select pg_temp.sync();
select is(pg_temp.list(), 'Jordan Lopez[*]', 'd one portal: it comes along');
-- K has none, D and E each have one: only one of them can come in
select pg_temp.clear(); select pg_temp.add('01', 'Jordan Lopez', '+12145550100'), pg_temp.add('02', 'Jordan Lopez', '+12145550100'), pg_temp.add('03', 'Jordan Lopez', '+12145550100'); select pg_temp.portal('02', 'j2@example.com'), pg_temp.portal('03', 'j3@example.com'); select pg_temp.sync();
select is((select count(*)::int from public.team_path where team_id = pg_temp.t()), 2, 'd two portals and a row between them: both portals are still there');
-- an account, and somebody else's portal
select pg_temp.clear(); select pg_temp.add('01', 'Ben Ortiz', '+12145550100', 'ben@example.com'); select pg_temp.recruit('b1', 'ben@example.com'); select pg_temp.portal('01', 'ben@example.com', 'b1'); select pg_temp.agent('b2', 'Ben Ortiz', '+12145550100', 'ben.ortiz@example.com'); select pg_temp.sync();
select is(pg_temp.list(), 'Ben Ortiz[*] Ben Ortiz[a]', 'd a recruit with a portal isn''t given somebody else''s account, even with one name and phone');

-- ── e. someone who applies ──
select pg_temp.clear(); select pg_temp.add('01', 'Marcus Dunn', '(214) 555-0100'); select pg_temp.applied('Marcus', 'Dunn', 'marcus@example.com', '+12145550100'); select pg_temp.sync();
select is(pg_temp.list(), 'Marcus Dunn[p]', 'e on the list already: one row');
select pg_temp.clear(); select pg_temp.add('01', 'Marcus Dunn', '+12145550100'); select pg_temp.applied('Andre', 'Dunn', 'andre@example.com', '+12145550100'); select pg_temp.sync(); select pg_temp.sync();
select is(pg_temp.list(), 'Andre Dunn[p] Marcus Dunn[]', 'e his brother applies with the same phone: two people');
select pg_temp.clear(); select pg_temp.applied('Marcus', 'Dunn', 'm1@example.com', '+12145550100'); select pg_temp.sync(); update public.team_applications set stage = 'not_fit', status = 'declined' where team_id = pg_temp.t(); select pg_temp.applied('Marcus', 'Dunn', 'M1@example.com', '+12145550177'); select pg_temp.sync();
select is(pg_temp.list() || (select a.stage from public.team_people p join public.team_applications a on a.id = p.application_id where p.team_id = pg_temp.t()), 'Marcus Dunn[p]studying', 'e applied again: the same row follows the new application');
select pg_temp.clear(); select pg_temp.applied('Ann', 'Dunn', 'ann@example.com', '+12145550100'); select pg_temp.sync(); update public.team_applications set stage = 'not_fit', status = 'declined' where team_id = pg_temp.t(); select pg_temp.applied('Marcus', 'Dunn', 'm1@example.com', '+12145550100'); select pg_temp.sync();
select is(pg_temp.list(), 'Ann Dunn[p] Marcus Dunn[p]', 'e and someone else''s closed row isn''t taken over');

-- ── f. an account on the team ──
select pg_temp.clear(); select pg_temp.add('01', 'Ann Smith', '+12145550100'); select pg_temp.agent('c1', 'Bob Smith', '+12145550100'); select pg_temp.sync(); select pg_temp.sync();
select is(pg_temp.list(), 'Ann Smith[] Bob Smith[a]', 'f his wife is on the list with the same phone: he gets his own row');
select pg_temp.clear(); select pg_temp.add('01', 'Rob Smith', '+12145550100'); select pg_temp.agent('c1', 'Robert Smith', '(214) 555-0100'); select pg_temp.sync();
select is(pg_temp.list(), 'Rob Smith[a]', 'f the same person: his account goes on his row');
select pg_temp.clear(); select pg_temp.add('01', 'Robert Smith'); select pg_temp.agent('c1', 'Robert Smith', '+12145550100'); select pg_temp.sync();
select is(pg_temp.list(), 'Robert Smith[a]', 'f the very same full name still joins on its own');
select pg_temp.clear(); select pg_temp.add('01', '🔥'); select pg_temp.agent('c1', 'Иван Петров'); select pg_temp.sync();

select is((select count(*)::int from public.team_people where team_id = pg_temp.t() and name <> 'Olive Keeperson'), 2, 'f an emoji and a name in another alphabet aren''t the same name');

-- ── g. WhatsApp numbers ──
select pg_temp.clear(); select pg_temp.wa('+12145550100', 'King B'); select pg_temp.sync(); select pg_temp.agent('c1', 'Bob Smith', '+12145550100'); select pg_temp.sync();

select is((select count(*) || '/' || max(agent_id::text) from public.team_people where team_id = pg_temp.t() and name <> 'Olive Keeperson'), '1/' || pg_temp.u('c1'), 'g a number nobody named goes with the account that has it');
select pg_temp.clear(); select pg_temp.wa('+12145550100', 'King B'); select pg_temp.sync(); select pg_temp.add('01', 'Ann Smith', '+12145550100'); select pg_temp.sync();
select is(pg_temp.list(), 'Ann Smith[] King B[w]', 'g a number that''s a row already, and somebody added with that phone: asked, as before');
select pg_temp.clear(); select pg_temp.add('01', 'Ann Smith', '+12145550100'); select pg_temp.portal('01', 'ann@example.com'); select pg_temp.wa('+12145550100', 'Annie'); select pg_temp.sync();
select is(pg_temp.list(), 'Ann Smith[w*]', 'g a number with a phone on the list is theirs');
select pg_temp.agent('c1', 'Bob Smith', '+12145550100'); select pg_temp.sync(); select pg_temp.sync();
select is(pg_temp.list(), 'Ann Smith[*] Bob Smith[a]', 'g her husband''s account has the same phone: she stays, with her portal');
select pg_temp.clear(); select pg_temp.add('01', 'Ann Smith', '+12145550100'), pg_temp.add('02', 'Bob Smith'); select pg_temp.wa('+12145550100', 'B'); select pg_temp.sync(); update public.team_wa_senders set real_name = 'Bob Smith' where team_id = pg_temp.t(); select pg_temp.sync(); select pg_temp.sync();
select is(pg_temp.list(), 'Ann Smith[] Bob Smith[w]', 'g the number turns out to be Bob''s: only the number moves, Ann stays');
select pg_temp.clear(); select pg_temp.add('02', 'Bob Smith'); select pg_temp.wa('+12145550100', 'King B'); select pg_temp.sync(); update public.team_wa_senders set real_name = 'Bob Smith' where team_id = pg_temp.t(); select pg_temp.sync();
select is(pg_temp.list(), 'Bob Smith(+King B)[w]', 'g a row that was only that number is him');
select pg_temp.clear(); select pg_temp.add('01', 'Ann Smith', '+12145550100'); select pg_temp.wa('+12145550100', 'B', 'Bob Smith'); select pg_temp.sync(); select pg_temp.sync();
select is(pg_temp.list(), 'Ann Smith[] Bob Smith[w]', 'g a number somebody named Bob, on Ann''s phone: two people');
select pg_temp.clear(); select pg_temp.wa('+12145550100', 'x', 'Isaiah Stone'); select pg_temp.sync(); select pg_temp.agent('c1', 'Ben Ortiz', '+12145550100'); select pg_temp.sync(); select pg_temp.sync();
select is(pg_temp.list(), 'Ben Ortiz[a] Isaiah Stone[w]', 'g a number a leader named Isaiah, on Ben''s phone: two people, until somebody says so');
update public.team_wa_senders set real_name = 'Benny Ortiz' where team_id = pg_temp.t(); select pg_temp.sync(); select is(pg_temp.list(), 'Ben Ortiz(+Isaiah Stone)[aw]', 'g and once it has his name, it''s him');
select pg_temp.clear(); select pg_temp.add('01', 'Ann Smith', '+12145550100'); select pg_temp.wa('+12145550100', 'x'); select pg_temp.sync(); select pg_temp.agent('c1', 'Quinn Leader', '+12145550100'); update public.agent_team_members set role = 'leader' where agent_id = pg_temp.u('c1'); select pg_temp.sync();
select is(pg_temp.list(), 'Ann Smith[]', 'g a leader with her phone doesn''t take over her row');
select pg_temp.clear(); select pg_temp.wa('+12145550166', 'Bobby'); select pg_temp.sync(); select pg_temp.agent('c1', 'Zed Smith', '+12145550155'); select pg_temp.sync(); update public.team_wa_senders set agent_id = pg_temp.u('c1'), linked_by = pg_temp.u('a1') where team_id = pg_temp.t(); select pg_temp.sync();
select is(pg_temp.list(), 'Zed Smith(+Bobby)[aw]', 'g a leader says a number is somebody''s account: one row, whatever WhatsApp calls them');
select pg_temp.clear(); select pg_temp.add('01', 'Ann Smith', '+12145550100'), pg_temp.add('02', 'Bob Smith', '+12145550100'); update public.team_people set not_same = array[pg_temp.p('02')] where id = pg_temp.p('01'); select pg_temp.wa('+12145550100', 'x'); select pg_temp.sync();
select is((select count(*)::int from public.team_people where team_id = pg_temp.t()), 3, 'g a number two people share is asked about, not given to one of them');

-- ── h. Add by hand ──
select pg_temp.clear(); select pg_temp.add('01', 'Marcus Dunn', '+12145550100'); select pg_temp.be('a1');
select is(pg_temp.try(format('select public.team_tracker_add(%L, %L, %L)', 'Tasha Dunn', '+12145550100', 'studying')), 'ok', 'h a leader adds a sister with the same phone');
select is(pg_temp.try(format('select public.team_tracker_add(%L, %L, %L)', 'Marcus D', '(214) 555-0100', 'studying')), 'Marcus Dunn is already on the Agents list', 'h but not Marcus twice');
select pg_temp.owner(); select pg_temp.sync(); select is(pg_temp.list(), 'Marcus Dunn[] Tasha Dunn[]', 'h two people, one phone');
update public.team_people set out = 'left', out_at = now() where name = 'Marcus Dunn'; select pg_temp.be('a1');
select is(pg_temp.try(format('select public.team_tracker_add(%L, %L, %L)', 'Andre Dunn', '+12145550100', 'studying')), 'ok', 'h a brother of somebody who left'); select pg_temp.owner();
select is((select string_agg(name || coalesce(' ' || out, ''), ', ' order by name) from public.team_people where team_id = pg_temp.t()), 'Andre Dunn, Marcus Dunn left, Tasha Dunn', 'h is added himself: the one who left doesn''t come back in his place');

-- ── i. "Same person": a leader joins two portals ────────────────────────────────────────────────────────────────────
select pg_temp.clear(); select pg_temp.add('01', 'Jordan Lopez', '+12145550100', 'old@example.com'), pg_temp.add('02', 'Jordan L', '+12145550133', 'new@example.com');
select pg_temp.recruit('f1', 'old@example.com'), pg_temp.recruit('f2', 'new@example.com');
select pg_temp.portal('01', 'old@example.com', 'f1'), pg_temp.portal('02', 'new@example.com', 'f2');
-- 02 was used last, though its row is the one that goes
update public.team_path set opened_at = now() - interval '20 days', expires_at = now() + interval '162 days', token = repeat('1', 64), hello_at = now(), info = '{"first":"Jordan","last":"Lopez","street":"12 Oak St","city":"Dallas","zip":"75001"}', agreed_at = now() - interval '18 days', agreed_words = 'I agree',
  done = '{"eo":{"at":"2026-12-01T00:00:00Z"},"info":{"at":"2026-12-01T00:00:00Z"}}', course = '{"src":"self","at":"2026-12-02T00:00:00Z","list":[{"n":1,"start":"2026-12-01","end":"2026-12-01"},{"n":2,"start":"2026-12-02","end":"2026-12-02"},{"n":3,"start":"2026-12-02","end":null}]}', days = '{2026-12-01,2026-12-02}', before = '{"had":true,"at":"2026-12-03T00:00:00Z"}', mails = '{"page":"2026-12-01T00:00:00Z"}', reminders = true where person_id = pg_temp.p('01');
update public.team_path set opened_at = now() - interval '2 days', expires_at = now() + interval '179 days', token = repeat('2', 64), info = '{"first":"Jordan","last":"Lopez","street":"99 Elm St","city":"","npn":"20017788"}', done = '{"aml":{"at":"2026-12-20T00:00:00Z"}}', course = '{"src":"self","at":"2026-12-20T00:00:00Z","list":[{"n":1,"start":"2026-12-20","end":null}]}', days = '{2026-12-20}', mails = '{"day3":"2026-12-20T00:00:00Z"}' where person_id = pg_temp.p('02');
insert into public.team_path_files (person_id, kind, name, path, ready) values (pg_temp.p('01'), 'Certificate', 'one.pdf', 'p1264/i/1.pdf', true), (pg_temp.p('02'), 'Other', 'two.pdf', 'p1264/i/2.pdf', true);
insert into public.recruit_checkins (person_id, on_day, said) values (pg_temp.p('01'), '2026-12-02', 'finished'), (pg_temp.p('02'), '2026-12-20', 'still');
insert into public.recruit_links (hash, person_id, how) values (public.recruit_hash(repeat('b', 64)), pg_temp.p('01'), 'mail'), (public.recruit_hash(repeat('c', 64)), pg_temp.p('02'), 'mail');
create temp table codes as select (select stop_code from public.team_path where person_id = pg_temp.p('01')) old, (select stop_code from public.team_path where person_id = pg_temp.p('02')) new;
select pg_temp.be('a1');
select is(pg_temp.same('02', '01'), 'ok', 'i a leader says it''s one person');
select pg_temp.owner();
select is(pg_temp.list(), 'Jordan Lopez(+Jordan L)[*]', 'i one row, one portal');
create temp view w as select * from public.team_path where person_id = pg_temp.p('01');
select is((select email || user_id from w), 'new@example.com' || pg_temp.u('f2'), 'i the one used last stays, with its own sign-in');
select is((select info from w), '{"first":"Jordan","last":"Lopez","street":"99 Elm St","city":"Dallas","zip":"75001","npn":"20017788"}'::jsonb, 'i the answers of both: the last one''s first, the other fills the blanks');
select is((select was -> 0 -> 'info' ->> 'street' || (was -> 0 ->> 'email') || (was -> 0 ->> 'user_id') from w), '12 Oak St' || 'old@example.com' || pg_temp.u('f1'), 'i and the other set is kept whole');
select is((select concat_ws('/', (select string_agg(k, ',' order by k) from jsonb_object_keys(done) k), jsonb_array_length(course -> 'list'), array_to_string(days, ','), before ->> 'had', agreed_words, (select string_agg(k, ',' order by k) from jsonb_object_keys(mails) k)) from w), 'aml,eo,info/3/2026-12-01,2026-12-02,2026-12-20/true/I agree/day3,page', 'i what both ticked, the further chapter, every day, and which reminders they had');
select is((select count(*)::int from public.team_path_files where person_id = pg_temp.p('01')) + (select count(*)::int from public.recruit_checkins where person_id = pg_temp.p('01')), 4, 'i both files and both check-ins');
select is((select string_agg(text, ' | ' order by id) from public.team_people_log where person_id = pg_temp.p('01') and kind = 'note'), 'Two rows became one. The other had phone +12145550133, email new@example.com. The other portal was under old@example.com and had street 12 Oak St. | Same person as Jordan L. Their two portals are one now', 'i History says what was different, and who joined them');
-- the old links
select pg_temp.bot();
select is(public.recruit_link_look(repeat('b', 64)) ->> 'state', 'good', 'i a link from the other portal''s email still works');
select is(public.recruit_link_look(repeat('1', 64)) ->> 'state', 'old', 'i its very first one says it has run out, and offers a new one');
select is(public.recruit_link_again(repeat('1', 64)) ->> 'email', 'new@example.com', 'i which really comes');
select is(public.recruit_link_use(repeat('b', 64)) ->> 'user_id', pg_temp.u('f2')::text, 'i and opens the portal that stayed');
-- the other sign-in
select pg_temp.be('f1', 'recruit');
select is(public.recruit_home(), '{"me":{"none":true,"leader":"Olive"}}', 'i the other sign-in is told plainly, and who to ask');
select is(pg_temp.try($$ select public.recruit_save('{"said":"still"}') $$), 'Sign in again', 'i and can''t change anything');
select pg_temp.be('f2', 'recruit');
select is(public.recruit_home() -> 'me' ->> 'name', 'Jordan Lopez', 'i the one that stayed opens as always');
select is(public.recruit_save('{"said":"finished"}') -> 'me' ->> 'name', 'Jordan Lopez', 'i and saves');
select pg_temp.owner(); insert into auth.sessions (id, user_id) values (pg_temp.u('ee'), pg_temp.u('f1')) on conflict do nothing;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('f1'), 'role', 'recruit', 'session_id', gen_random_uuid())::text, true), set_config('role', 'recruit', true);
select is(pg_temp.try('select public.recruit_home()'), 'Sign in again', 'i a sign-in that ended still says Sign in again');
-- stop reminders from an email of either
select pg_temp.bot(); select pg_temp.owner();
select is(public.my_path_stop((select old from codes)), true, 'i "Stop reminders" in an old email still means stop'); select is((select reminders from w), false, 'i no more reminders'); update public.team_path set reminders = true where person_id = pg_temp.p('01');
select is(public.my_path_stop((select new from codes)), true, 'i and in a new one'); select is(public.my_path_stop(gen_random_uuid()), false, 'i a made-up code does nothing');
-- the leader sends it to the other email after all: that sign-in is used again
select pg_temp.be('a1');
create temp table sent as select public.recruit_link(pg_temp.p('01'), 'old@example.com') v; select pg_temp.owner();
select is((select v ->> 'user_id' || (v ->> 'email') from sent), pg_temp.u('f1') || 'old@example.com', 'i moved to the other email: that sign-in is used again, not made twice');
select pg_temp.be('f1', 'recruit'); select is(public.recruit_home() -> 'me' ->> 'name', 'Jordan Lopez', 'i and it opens'); select pg_temp.be('f2', 'recruit'); 
select pg_temp.owner();
-- they delete their account: the other sign-in goes along
insert into auth.sessions (id, user_id) values (pg_temp.u('f2'), pg_temp.u('f2'));
select pg_temp.be('f2', 'recruit'); select is(public.recruit_home(), '{"me":{"none":true,"leader":"Olive"}}', 'i and now the other one is told'); select pg_temp.owner();
create temp table gone as select public.recruit_delete(pg_temp.u('f1')) v;
select is((select v from gone), jsonb_build_object('ok', true, 'also', jsonb_build_array(pg_temp.u('f2'))), 'i deleting the account names the other sign-in too, for the server to remove');
select is((select count(*)::int from public.profiles where id in (pg_temp.u('f1'), pg_temp.u('f2')) and deleted_at is not null and full_name = 'Deleted user') + (select count(*)::int from auth.sessions where user_id in (pg_temp.u('f1'), pg_temp.u('f2'))), 2, 'i both accounts are gone, and signed out everywhere');
select is((select count(*)::int from public.team_people_log where person_id = pg_temp.p('01') and text like 'Two rows%') + (select count(*)::int from public.team_path where team_id = pg_temp.t()), 0, 'i and so is what the join wrote down');

-- nobody ever opened the other one: its email may be a stranger's, so what went there stops, and says so. A link the leader sent by hand still works
create function pg_temp.unopened(em text) returns text language plpgsql as $$ begin
  perform pg_temp.clear(); perform pg_temp.add('01', 'Kai Moss', '+12145550100'), pg_temp.add('02', 'Kai M', '+12145550100'); perform pg_temp.portal('01', 'kai@example.com'), pg_temp.portal('02', em); update public.team_path set opened_at = now(), token = repeat('6', 64) where person_id = pg_temp.p('01'); update public.team_path set token = repeat('7', 64) where person_id = pg_temp.p('02');
  insert into public.recruit_links (hash, person_id, how) values (public.recruit_hash(repeat('5', 64)), pg_temp.p('01'), 'email'), (public.recruit_hash(repeat('8', 64)), pg_temp.p('02'), 'email'), (public.recruit_hash(repeat('9', 64)), pg_temp.p('02'), 'copy');
  perform pg_temp.be('a1'); perform pg_temp.same('02', '01'); perform pg_temp.owner();
  return (select string_agg(public.recruit_link_look(repeat(n, 64)) ->> 'state', ' ' order by o) from unnest(array['5', '6', '8', '7', '9']) with ordinality x(n, o)); end $$;
select is(pg_temp.unopened('kia@example.com'), 'good good old old good', 'i never opened: its emailed links have run out, a copied one works, and so do those of the portal that stays');
select is(public.recruit_link_again(repeat('8', 64)) ->> 'email', 'kai@example.com', 'i and a new one only ever goes to the email that stays');
select is(pg_temp.unopened('kai@example.com'), 'good good good good good', 'i the same email on both: every link works');

-- both unused: the one made last. An agent's own portal goes with the account
select pg_temp.clear(); select pg_temp.add('01', 'Kai Moss', '+12145550100'), pg_temp.add('02', 'Kai Moss', '+12145550100'); select pg_temp.portal('01', 'k1@example.com'), pg_temp.portal('02', 'k2@example.com'); update public.team_path set made_at = now() - interval '9 days' where person_id = pg_temp.p('02');
select pg_temp.be('a1'); select pg_temp.same('02', '01'); select pg_temp.owner(); select is((select email from w), 'k1@example.com', 'i neither was opened: the one made last');
select pg_temp.clear(); select pg_temp.add('01', 'Kai Moss', '+12145550100'), pg_temp.add('02', 'Kai M', '+12145550100'); select pg_temp.agent('c5', 'Kai Moss', null, 'kai@example.com'); select pg_temp.recruit('f5', 'kai2@example.com');
select pg_temp.portal('01', 'kai@example.com', 'c5'), pg_temp.portal('02', 'kai2@example.com', 'f5'); update public.team_people set agent_id = pg_temp.u('c5') where id = pg_temp.p('01'); update public.team_path set opened_at = now(), expires_at = now() + interval '180 days' where person_id = pg_temp.p('02');
insert into public.recruit_links (hash, person_id, how) values (public.recruit_hash(repeat('d', 64)), pg_temp.p('02'), 'mail');
select pg_temp.be('a1'); select is(pg_temp.same('02', '01'), 'ok', 'i an agent who started as a recruit, and a second portal of theirs'); select pg_temp.owner();
select is((select user_id from w), pg_temp.u('c5'), 'i the account''s own portal stays, whichever was used last');
select is(public.recruit_link_look(repeat('d', 64)) ->> 'state', 'old', 'i the other''s link never opens an agent''s account'); select is(public.recruit_link_again(repeat('d', 64)) ->> 'email', 'kai@example.com', 'i but offers a new one, which goes to the account''s own email');
update auth.users set encrypted_password = 'picked' where id = pg_temp.u('c5'); select is(public.recruit_link_look(repeat('d', 64)) ->> 'state', 'signin', 'i or says to sign in, once they have a password');
-- a recruit''s portal joined to an agent who has none
select pg_temp.clear(); select pg_temp.agent('c6', 'Lia Park', '+12145550100', 'lia@example.com'); select pg_temp.sync(); select pg_temp.add('02', 'Lia P', '+12145550144'); select pg_temp.recruit('f6', 'lia2@example.com'); select pg_temp.portal('02', 'lia2@example.com', 'f6');
insert into public.recruit_links (hash, person_id, how) values (public.recruit_hash(repeat('e', 64)), pg_temp.p('02'), 'mail');
select pg_temp.be('a1'); select is(pg_temp.try(format('select public.team_people_same(%L, %L, true)', pg_temp.p('02'), pg_temp.u('c6'))), 'ok', 'i a recruit is the agent we already have'); select pg_temp.owner();
select is(public.recruit_link_look(repeat('e', 64)) ->> 'state', 'signin', 'i their old link says to sign in as the agent they are, not that a new one is coming');
-- two applications
select pg_temp.clear(); select pg_temp.applied('Mo', 'Reed', 'mo1@example.com', '+12145550100'), pg_temp.applied('Mo', 'Reed', 'mo2@example.com', '+12145550100'); select pg_temp.sync();
create temp table mo as select id, row_number() over (order by email) n from public.team_people where team_id = pg_temp.t(); grant select on mo to public;
select is((select count(*)::int from mo), 2, 'i one name and phone, two emails, both applied: two rows');
select pg_temp.be('a1'); select is(pg_temp.try(format('select public.team_people_same(%L, %L, true)', (select id from mo where n = 1), (select id from mo where n = 2))), 'They both applied. Close one of them in Recruiting first', 'i both applications are open: close one first'); select pg_temp.owner();
update public.team_applications set stage = 'not_fit', status = 'declined' where email = 'mo2@example.com';
select pg_temp.be('a1'); select is(pg_temp.try(format('select public.team_people_same(%L, %L, true)', (select id from mo where n = 1), (select id from mo where n = 2))), 'ok', 'i one is closed: they join'); select pg_temp.owner();
select is((select a.email || a.stage from public.team_people p join public.team_applications a on a.id = p.application_id where p.team_id = pg_temp.t()), 'mo1@example.comstudying', 'i and the open application stays');
-- no is no
select pg_temp.clear(); select pg_temp.add('01', 'Chris Bell', '+12145550100'), pg_temp.add('02', 'Chris Bell', '+12145550100'); update public.team_people set created_at = now() where id = pg_temp.p('02');
select pg_temp.be('a1'); select is(pg_temp.same('01', '02', false), 'ok', 'i two people'); select pg_temp.owner(); select pg_temp.sync(); select is((select count(*)::int from public.team_people where team_id = pg_temp.t()), 2, 'i a leader''s no is never joined, even with one name and one phone');

-- ── j. who may ──
select is((select array_agg(p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('team_name_parts', 'team_last_same', 'team_names_say', 'team_rows_say', 'team_name_same', 'team_people_emails', 'team_people_number', 'team_people_as', 'team_people_match', 'team_path_join', 'team_people_merge', 'recruit_no_portal', 'pay_person_joined')
   and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('recruit', p.oid, 'execute'))), null, 'j nobody calls the new ones directly');
select is((select count(*)::int from pg_proc where proname = 'team_people_merge'), 1, 'j and the old join is gone');

select * from finish();
rollback;
