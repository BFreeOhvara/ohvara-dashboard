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
insert into public.path_turns (person_id, key, team_id, told_at) values (pg_temp.p('02'), 'need:discord', pg_temp.t(), now());
insert into public.recruit_checkins (person_id, on_day, said) values (pg_temp.p('02'), current_date, 'finished');
insert into public.recruit_links (hash, person_id, how) values (repeat('a', 64), pg_temp.p('02'), 'mail');
insert into public.team_call_days (person_id, day, mtd_calls) values (pg_temp.p('02'), current_date, 10);
insert into public.team_people_log (person_id, kind, text) values (pg_temp.p('02'), 'note', 'A note');
insert into public.team_tracker_news (team_id, person_id, kind, step) values (pg_temp.t(), pg_temp.p('02'), 'step', 'exam');
insert into public.activity_log (at, ref, kind, vis, team_id, who, what, person_id) select now(), 'p1264:1', 'tracker_step', 'team', pg_temp.t(), 'Chris Bell', 'x', pg_temp.p('02');
insert into public.door_asks (team_id, key, name, options, person_id, status) values (pg_temp.t(), 'chris bell', 'Chris Bell', array[pg_temp.p('01'), pg_temp.p('02')], pg_temp.p('02'), 'answered');
insert into public.save_policies (team_id, person_id, key, carrier, cls, cls_on, also) values (pg_temp.t(), pg_temp.p('02'), 'k1', 'Americo', 'ok', current_date, array[pg_temp.p('01')]);
insert into public.form_oks (person_id, form, v, words) values (pg_temp.p('02'), 'vtr', 1, 'yes');
insert into public.form_facts (person_id, key, v) values (pg_temp.p('02'), 'dialpad', 'Yes');
insert into public.form_jobs (team_id, person_id, form, practice, v, answers, hash) values (pg_temp.t(), pg_temp.p('02'), 'orientation', true, 1, '[]', 'h');
insert into public.pay_persons (person_id, name, npn, levels, eterna, real_at, read_on) values (pg_temp.p('02'), 'Chris Bell', '20000001', '[{"from":"2000-01-01","level":80,"program":"Limitless","by":"eterna"}]', '{"level":80,"on":"2026-12-20"}', now(), current_date);   -- P1286
insert into public.pay_slips (person_id, same, day, kind, entry, paid) values (pg_temp.p('02'), 'x', current_date, 'own', 'advance', 1); insert into public.pay_runs (team_id, run, person_id, rows) values (pg_temp.t(), 'p1264', pg_temp.p('02'), 1);
create temp table before as select pg_temp.rows() v;
select is((select array_agg(t order by t) from points where coalesce(((select v from before) ->> t)::int, 0) = 0), null, 'a every table that points at a person has a sample row here (a new table? add one, and handle it in team_people_merge)');
select is((select array_agg(t order by t) from points where position(t in pg_get_functiondef('public.team_people_merge(uuid,uuid,boolean)'::regprocedure) || pg_get_functiondef('public.pay_person_joined(uuid,uuid)'::regprocedure)) = 0), null, 'a and team_people_merge handles every one of them (Pay''s own in pay_person_joined, which it calls)');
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
select is(pg_temp.rows() - 'team_people', (select v from before), 'a not one row lost, in any of the 20 tables');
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
select is(pg_temp.pair('Chris Bell', '+12145550100', null, 'Christian Bell', '+12145550100', null), 'Chris Bell[] Christian Bell[]', 'c brothers whose first names start the same: asked, never joined by the phone alone');
select is(pg_temp.pair('Ben Ortiz', '+12145550100', 'ben@example.com', 'Benny Ortiz', '+12145550199', 'BEN@example.com'), 'Ben Ortiz[] Benny Ortiz[]', 'c Ben and Benny with one email: a couple or brothers can have one too, so it''s asked');
-- two names on one phone, both ways round: may they be one person by themselves?
create function pg_temp.says(a text, b text) returns text language sql as $$ select (select string_agg(distinct public.team_people_match(public.team_people_as(pg_temp.t(), x, '+12145550100'), public.team_people_as(pg_temp.t(), y, '(214) 555-0100')), '/') from (values (a, b), (b, a)) v(x, y)) $$;
select is((select string_agg(a || ' + ' || b || ' = ' || pg_temp.says(a, b), ', ') from (values ('Jose Luis Cruz', 'Jose Miguel Cruz'), ('Mary Ann Jones', 'Mary Beth Jones'), ('Muhammad Ali Khan', 'Muhammad Bilal Khan'), ('Jose L. Cruz', 'Jose M. Cruz'), ('John Smith', 'John Smith Junior'), ('John Smith', 'John Smith 3rd'), ('John Smith II', 'John Smith III'),
    ('John (Jr) Smith', 'John Smith'), ('Mr. Bill Jones', 'Mrs. Ann Jones'), ('Mr Jones', 'Mrs Jones'), ('Иван Петров', 'Иван Сидоров'), ('Иван Петров', 'Мария Иванова'), ('王伟', '李娜'), ('Dan Ortiz', 'Daniela Ortiz'), ('Jo Smith', 'John Smith'), ('Tom Smith (wife Sue)', 'Tom Jones'), ('😀', '😎'), ('Van Tran', 'Van Trang')) v(a, b) where pg_temp.says(a, b) like '%sure%'), null, 'c relatives and roommates on one phone stay two people');
select is((select string_agg(a || ' + ' || b || ' = ' || pg_temp.says(a, b), ', ') from (values ('Maria Garcia', 'Maria Garcia Lopez'), ('Tina M', 'Tina Marsh'), ('Sam O''Neil', 'sam ONEAL'), ('José  Núñez', 'jose nunez'), ('John Smith Jr', 'John Smith, Jr.'), ('John (Jr) Smith', 'John Smith Junior'), ('Mr. Bill Jones', 'Bill Jones'), ('Ann Smith (Dallas)', 'Ann Smith'), ('Иван Петров', 'иван ПЕТРОВ'), ('王伟', '王伟'), ('😀', '😀'), ('Jean-Luc Roy', 'Jean-luc Roy')) v(a, b) where pg_temp.says(a, b) <> 'sure'), null, 'c the same person typed another way is one person');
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
select is((select count(*)::int from public.team_people where team_id = pg_temp.t()), 3, 'c two emails on one phone and name stay two, and a row between them that fits both is asked');
-- a name somebody is also known by never pulls in a third person, whoever came first
select pg_temp.clear(); select pg_temp.add('01', 'Robert Smith', '+12145550100'), pg_temp.add('02', 'Bob Jones', '+12145550100'); update public.team_people set aliases = '{Bob}' where id = pg_temp.p('01'); select pg_temp.sync();
select is(pg_temp.list(), 'Bob Jones[] Robert Smith(+Bob)[]', 'c Robert Smith, also Bob, isn''t his roommate Bob Jones');
select pg_temp.clear(); select pg_temp.add('01', 'Robert Smith', '+12145550100'); update public.team_people set aliases = '{Bob}' where id = pg_temp.p('01'); select pg_temp.applied('Bob', 'Jones', 'bobjones@example.com', '+12145550100'); select pg_temp.agent('c2', 'Bob Reed', '+12145550100'); select pg_temp.sync(); select pg_temp.sync();
select is(pg_temp.list(), 'Bob Jones[p] Bob Reed[a] Robert Smith(+Bob)[]', 'c nor when he applies, or has an account');
select is((select string_agg(distinct pg_temp.pair(a, '+12145550100', null, b, '+12145550100', null), ' | ') from (values ('Christina Bell', 'Christopher Bell'), ('Christopher Bell', 'Christina Bell')) v(a, b)), 'Christina Bell[] Christopher Bell[]', 'c Christina and Christopher, either one first');
select pg_temp.clear(); select pg_temp.add('01', 'Christina Bell', '+12145550100'), pg_temp.add('02', 'Christopher Bell', '+12145550100'); update public.team_people set aliases = '{Chris Bell}' where id = pg_temp.p('01'); select pg_temp.sync();
select is(pg_temp.list(), 'Christina Bell(+Chris Bell)[] Christopher Bell[]', 'c Christina, also Chris Bell, isn''t her brother');
select pg_temp.clear(); insert into public.team_people (team_id, name, phone, step) select pg_temp.t(), 'Sam Unit' || chr(96 + n), '+12145550100', 'studying' from generate_series(1, 14) n; insert into public.team_people (team_id, name, phone, step) values (pg_temp.t(), 'Sam Unita', '+12145550100', 'studying'); select pg_temp.sync();
select is((select count(*)::int from public.team_people where team_id = pg_temp.t()), 15, 'c the office''s phone, on fifteen people, says nothing about who''s who');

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
select pg_temp.clear(); select pg_temp.add('01', 'Chris Bell', '+12145550100', 'chris@example.com'); update public.team_people set out = 'left', out_at = now() - interval '30 days' where id = pg_temp.p('01'); select pg_temp.applied('Chris', 'Stone', 'stone@example.com', '+12145550100'); select pg_temp.sync();
select is((select string_agg(name || coalesce(' ' || out, ''), ', ' order by name) from public.team_people where team_id = pg_temp.t()), 'Chris Bell left, Chris Stone', 'e somebody who left, and another Chris who applies with that phone');
select pg_temp.applied('Chris', 'Bell', 'chris@example.com', '+12145550100'); select pg_temp.sync();
select is((select string_agg(name || coalesce(' ' || out, ''), ', ' order by name) from public.team_people where team_id = pg_temp.t()), 'Chris Bell, Chris Stone', 'e when he applies again himself, he''s back on the list');

-- ── f. an account on the team ──
select pg_temp.clear(); select pg_temp.add('01', 'Ann Smith', '+12145550100'); select pg_temp.agent('c1', 'Bob Smith', '+12145550100'); select pg_temp.sync(); select pg_temp.sync();
select is(pg_temp.list(), 'Ann Smith[] Bob Smith[a]', 'f his wife is on the list with the same phone: he gets his own row');
select pg_temp.clear(); select pg_temp.add('01', 'Rob Smith', '+12145550100', 'rob@example.com'); select pg_temp.agent('c1', 'Robert Smith', '(214) 555-0100', 'rob@example.com'); select pg_temp.sync();
select is(pg_temp.list(), 'Rob Smith[] Robert Smith[a]', 'f only nearly the same first name, even with one phone and one email: asked');
select pg_temp.clear(); select pg_temp.add('01', 'Rob Smith', '+12145550100', 'rob@example.com'); select pg_temp.agent('c1', 'Rob A. Smith', '(214) 555-0199', 'rob@example.com'); select pg_temp.sync();
select is(pg_temp.list(), 'Rob Smith[a]', 'f the same person: his account goes on his row');
select pg_temp.clear(); select pg_temp.add('01', 'Rob Smith', '+12145550100'); select pg_temp.agent('c1', 'Robert Smith', '(214) 555-0100'); select pg_temp.sync();
select is(pg_temp.list(), 'Rob Smith[] Robert Smith[a]', 'f only the phone, and a first name that starts the same: asked');
select pg_temp.clear(); select pg_temp.add('01', 'Jane Doe', '+12145550151', 'jane@example.com'); select pg_temp.portal('01', 'jane@example.com'); update public.team_people set out = 'left', out_at = now() - interval '9 days' where id = pg_temp.p('01'); select pg_temp.agent('c1', 'Jane Doe', '+12145550151', 'jane@example.com'); select pg_temp.sync();
select is(pg_temp.list() || (select coalesce(out, ' and back') from public.team_people where id = pg_temp.p('01')), 'Jane Doe[a*] and back', 'f a portal nobody opened yet doesn''t keep her account off her row, and joining the team brings her back');
select pg_temp.clear(); select pg_temp.add('01', 'Robert Smith'); select pg_temp.agent('c1', 'Robert Smith', '+12145550100'); select pg_temp.sync();
select is(pg_temp.list(), 'Robert Smith[] Robert Smith[a]', 'f P1289: the very same full name and nothing else: a leader is asked, it never joins on its own');
select pg_temp.clear(); select pg_temp.add('01', '🔥'); select pg_temp.agent('c1', 'Иван Петров'); select pg_temp.sync();

select is((select count(*)::int from public.team_people where team_id = pg_temp.t() and name <> 'Olive Keeperson'), 2, 'f an emoji and a name in another alphabet aren''t the same name');
select is((select string_agg(coalesce(team_names_say(x, y), '-'), ' ' order by i) from (values (1, 'Иван', 'Иван Петров'), (2, 'Иван Петров', 'Иван  петров'), (3, 'Иван Петров', 'Иван Сидоров'), (4, 'Иван', 'Олег Петров'), (5, 'Иван', 'Ivan'), (6, '🔥', 'Ann'), (7, 'Иван Lopezza', 'Иван'), (8, 'A', 'A Smith')) v(i, x, y)), 'first full two - - - first -', 'f a first name without Latin letters is the same when it''s typed the same');
select pg_temp.clear(); select pg_temp.add('01', 'Иван', '+12145550101', 'ivan@example.com'); select pg_temp.add('02', 'Олег', '+12145550100', 'ivan@example.com'); select pg_temp.agent('c1', 'Иван Петров', '+12145550100', 'ivan@example.com'); select pg_temp.sync();
select is(pg_temp.list(), 'Иван[a] Олег[]', 'f same email and first name in another alphabet: his row. Same phone and email but another first name: not his');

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
update public.team_wa_senders set real_name = 'Ben Ortiz' where team_id = pg_temp.t(); select pg_temp.sync(); select is(pg_temp.list(), 'Ben Ortiz(+Isaiah Stone)[aw]', 'g and once it has his name, it''s him');
select pg_temp.clear(); select pg_temp.add('01', 'Ann Smith', '+12145550100'); select pg_temp.wa('+12145550100', 'x'); select pg_temp.sync(); select pg_temp.agent('c1', 'Quinn Leader', '+12145550100'); update public.agent_team_members set role = 'leader' where agent_id = pg_temp.u('c1'); select pg_temp.sync();
select is(pg_temp.list(), 'Ann Smith[]', 'g a leader with her phone doesn''t take over her row');
select pg_temp.clear(); select pg_temp.wa('+12145550166', 'Bobby'); select pg_temp.sync(); select pg_temp.agent('c1', 'Zed Smith', '+12145550155'); select pg_temp.sync(); update public.team_wa_senders set agent_id = pg_temp.u('c1'), linked_by = pg_temp.u('a1') where team_id = pg_temp.t(); select pg_temp.sync();
select is(pg_temp.list(), 'Zed Smith(+Bobby)[aw]', 'g a leader says a number is somebody''s account: one row, whatever WhatsApp calls them');
select pg_temp.clear(); select pg_temp.add('01', 'Ann Smith', '+12145550100'), pg_temp.add('02', 'Bob Smith', '+12145550100'); update public.team_people set not_same = array[pg_temp.p('02')] where id = pg_temp.p('01'); select pg_temp.wa('+12145550100', 'x'); select pg_temp.sync();
select is((select count(*)::int from public.team_people where team_id = pg_temp.t()), 3, 'g a number two people share is asked about, not given to one of them');
-- a leader names a number that somebody else's row had: that one keeps their name and everything else
select pg_temp.clear(); select pg_temp.add('01', 'Ann Lopez', '+12145550100'); select pg_temp.portal('01', 'ann@example.com'); select pg_temp.wa('+12145550100', 'Bobby'); select pg_temp.sync(); select is(pg_temp.list(), 'Ann Lopez[w*]', 'g a nickname on her phone is hers');
update public.team_wa_senders set real_name = 'Bob Smith' where team_id = pg_temp.t(); select pg_temp.sync(); select pg_temp.sync(); select is(pg_temp.list(), 'Ann Lopez[*] Bob Smith[w]', 'g until a leader says it''s Bob: she keeps her name and her portal, he gets a row');
select pg_temp.clear(); select pg_temp.add('01', 'Robert Smith', '+12145550100'); select pg_temp.wa('+12145550100', 'x', 'Rob Smith'); select pg_temp.sync(); select pg_temp.sync(); select is((select count(*)::int from public.team_people where team_id = pg_temp.t()), 2, 'g a number named Rob Smith, on Robert Smith''s phone: asked');

-- ── h. Add by hand ──
select pg_temp.clear(); select pg_temp.add('01', 'Marcus Dunn', '+12145550100'); select pg_temp.be('a1');
select is(pg_temp.try(format('select public.team_tracker_add(%L, %L, %L)', 'Tasha Dunn', '+12145550100', 'studying')), 'ok', 'h a leader adds a sister with the same phone');
select is(pg_temp.try(format('select public.team_tracker_add(%L, %L, %L)', 'Marcus D', '(214) 555-0100', 'studying')), 'Marcus Dunn is already on the Agents list', 'h but not Marcus twice');
select pg_temp.owner(); select pg_temp.sync(); select is(pg_temp.list(), 'Marcus Dunn[] Tasha Dunn[]', 'h two people, one phone');
update public.team_people set out = 'left', out_at = now() where name = 'Marcus Dunn'; select pg_temp.be('a1');
select is(pg_temp.try(format('select public.team_tracker_add(%L, %L, %L)', 'Andre Dunn', '+12145550100', 'studying')), 'ok', 'h a brother of somebody who left'); select pg_temp.owner();
select is((select string_agg(name || coalesce(' ' || out, ''), ', ' order by name) from public.team_people where team_id = pg_temp.t()), 'Andre Dunn, Marcus Dunn left, Tasha Dunn', 'h is added himself: the one who left doesn''t come back in his place');
select pg_temp.clear(); select pg_temp.be('a1');
select is(pg_temp.try(format('select public.team_tracker_add(%L, %L, %L)', 'Иван Петров', '+12145550171', 'studying')) || pg_temp.try(format('select public.team_tracker_add(%L, %L, %L)', 'Мария Иванова', '+12145550172', 'studying')), 'okok', 'h two names in another alphabet are two names'); select pg_temp.owner();
-- Athena adds back the right one of two who shared a phone and left, and her Undo puts that one back
select pg_temp.clear(); select pg_temp.add('01', 'Ann Lopez', '+12145550100', null, 'selling'), pg_temp.add('02', 'Bob Reed', '+12145550100', null, 'exam'); update public.team_people set out = 'left', out_at = now() - interval '9 days', course_pct = case name when 'Ann Lopez' then 33 else 77 end where team_id = pg_temp.t();
create temp table msg as with x as (insert into public.team_ai_messages (team_id, leader_id, role, text) values (pg_temp.t(), pg_temp.u('a1'), 'you', 'Bob is back') returning id) select id from x; grant select on msg to public;
create function pg_temp.both() returns text language sql security definer as $$ select string_agg(concat_ws(' ', name, step, course_pct, out), ', ' order by name) from public.team_people where team_id = pg_temp.t() $$;
select pg_temp.be('a1'); create temp table added as select public.team_ai_add((select id from msg), 'Bob Reed', '214-555-0100', 'studying') v; select is(pg_temp.both(), 'Ann Lopez selling 33 left, Bob Reed studying 77', 'h Athena adds Bob back: Ann stays gone');
select public.team_ai_undo((select (v ->> 'id')::uuid from added)); select is(pg_temp.both(), 'Ann Lopez selling 33 left, Bob Reed exam 77 left', 'h Undo puts Bob back as he was, not as Ann was'); select pg_temp.owner();
-- a leader's sign-up link
insert into public.leader_links (slug, leader_id, team_id) values ('p1264', pg_temp.u('a1'), pg_temp.t());
create function pg_temp.sign(f text, l text, em text, ph text) returns text language sql security definer as $$ select public.leader_link_apply('p1264', f, l, em, ph, 'TX', false, 'new') ->> 'ok' $$;
create function pg_temp.told(who text) returns text language sql security definer as $$ select string_agg(title || ': ' || detail, ' | ') from public.notifications where profile_id = pg_temp.u('a1') and type = 'team_application' and title like who || ' %' $$;
select pg_temp.clear(); select pg_temp.sign('Dre', 'Cole', 'dre@example.com', '+12145550100'); select pg_temp.sign('Kia', 'Cole', 'kia@example.com', '+12145550100'); select pg_temp.sync();
select is(pg_temp.list(), 'Dre Cole[p] Kia Cole[p]', 'h his wife signs up with the same phone: her own row and application');
select is(pg_temp.told('Kia Cole'), 'Kia Cole signed up with your link: TX, getting licensed. Now at Studying.', 'h and the leader hears about her, not that she''s Dre');
select pg_temp.sign('Kia', 'Cole-Banks', 'kia.new@example.com', '+12145550100'); select pg_temp.sync();
select is(pg_temp.list() || (select count(*) from public.team_applications where team_id = pg_temp.t()), 'Dre Cole[p] Kia Cole[p]2', 'h she signs up again, with another email: still one application');
select ok(exists (select 1 from public.team_application_log g join public.team_applications a on a.id = g.application_id where a.email = 'kia@example.com' and g.note like '%Typed the name Kia Cole-Banks. Typed the email kia.new@example.com%'), 'h and what she typed is written down');
select pg_temp.clear(); select pg_temp.add('01', 'Ann Lopez', '+12145550100', 'us@example.com'); select pg_temp.sign('Bob', 'Lopez', 'us@example.com', '+12145550100'); select pg_temp.sync();
select is(pg_temp.list(), 'Ann Lopez[] Bob Lopez[p]', 'h a couple with one email too: he gets his own row');
select pg_temp.clear(); select pg_temp.add('01', 'Иван Петров'); select pg_temp.sign('Мария', 'Иванова', 'maria@example.com', '+12145550172'); select is(pg_temp.list(), 'Иван Петров[] Мария Иванова[p]', 'h and a name in another alphabet isn''t the only other one');
select pg_temp.clear(); select pg_temp.wa('+12145550100', 'King B'); select pg_temp.sync(); select pg_temp.sign('Brandon', 'King', 'bk@example.com', '+12145550100'); select is((select count(*)::int from public.team_people where team_id = pg_temp.t()), 1, 'h a number nobody named goes with the one who signs up with it');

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
create function pg_temp.own(k text) returns jsonb language sql as $$ select e from public.team_path t, jsonb_array_elements(t.was) e where t.person_id = pg_temp.p('01') and e ->> 'user_id' = pg_temp.u(k)::text $$;
select is(pg_temp.own('f1') -> 'own' -> 'info' -> 'street' ->> 'v' || (pg_temp.own('f1') ->> 'email') || jsonb_array_length(pg_temp.own('f1') -> 'own' -> 'files'), '12 Oak Stold@example.com1', 'i and the other set is kept whole');
select is(pg_temp.own('f2') -> 'own' -> 'info' -> 'street' ->> 'v' || (pg_temp.own('f2') ->> 'here') || (pg_temp.own('f2') -> 'own' -> 'course' ->> 'at') || (select jsonb_array_length(was) from w), '99 Elm Sttrue2026-12-20T00:00:00Z2', 'i and so is the set of the one that stays, with the course the other''s took the place of');
select is((select concat_ws('/', (select string_agg(k, ',' order by k) from jsonb_object_keys(done) k), jsonb_array_length(course -> 'list'), array_to_string(days, ','), before ->> 'had', agreed_words, (select string_agg(k, ',' order by k) from jsonb_object_keys(mails) k)) from w), 'aml,eo/3/2026-12-01,2026-12-02,2026-12-20/true/day3,page', 'i what both ticked, the further chapter, every day, and which reminders they had. One hadn''t shared their info: not shared until they say yes again');
select is((select count(*)::int from public.team_path_files where person_id = pg_temp.p('01')) + (select count(*)::int from public.recruit_checkins where person_id = pg_temp.p('01')), 4, 'i both files and both check-ins');
select is((select string_agg(text, ' | ' order by id) from public.team_people_log where person_id = pg_temp.p('01') and kind = 'note'), 'Two rows became one. The other had phone +12145550133, email new@example.com. The other portal was under old@example.com and had street 12 Oak St. One of them hadn’t shared their info yet, so it’s covered until they say yes again. | Same person as Jordan L. Their two portals are one now', 'i History says what was different, and who joined them');
-- the old links
select pg_temp.bot();
select is(public.recruit_link_look(repeat('b', 64)) ->> 'state', 'good', 'i a link from the other portal''s email still works');
select is(public.recruit_link_look(repeat('1', 64)), '{"state":"moved","leader":"Olive"}', 'i its very first one, used long ago, says there''s one portal now and who to ask');
select is(public.recruit_link_again(repeat('1', 64)) ->> 'email', 'new@example.com', 'i a new link only ever goes to the email that stays');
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
select is(pg_temp.unopened('kia@example.com'), 'good good moved moved good', 'i never opened: its emailed links say there''s one portal now, a copied one works, and so do those of the portal that stays');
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
select is(public.recruit_link_look(repeat('d', 64)), '{"state":"moved","leader":"Olive"}', 'i the other''s link never opens an agent''s account: it says there''s one portal now');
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

-- ── k. what the row that stays has afterwards ───────────────────────────────────────────────────────────────────────
-- two people with a portal each, filled in by themselves: k1 is the one used last and stays
create function pg_temp.two_apart(yes1 boolean default true, yes2 boolean default true) returns void language plpgsql as $$ begin
  perform pg_temp.clear(); delete from auth.sessions where user_id in (pg_temp.u('d1'), pg_temp.u('d2')); delete from public.profiles where id in (pg_temp.u('d1'), pg_temp.u('d2')); delete from auth.users where id in (pg_temp.u('d1'), pg_temp.u('d2'));
  perform pg_temp.add('01', 'Ann Smith', '+12145550141'), pg_temp.add('02', 'Ann Smythe', '+12145550142'); perform pg_temp.recruit('d1', 'ann.a@example.com'), pg_temp.recruit('d2', 'ann.b@example.com');
  perform pg_temp.portal('01', 'ann.a@example.com', 'd1'), pg_temp.portal('02', 'ann.b@example.com', 'd2');
  perform pg_temp.be('d2', 'recruit'); perform public.recruit_home(); perform public.recruit_save('{"info":{"email":"ann.b@example.com","state":"GA","street":"12 Hidden Way","zip":"30301"}}'); perform public.recruit_save('{"before":{"had":true,"agency":"Other Side Agency","release":"no","carriers":[{"name":"Americo","number":"OTHER-222","last":"2026-10"}]}}'); if yes2 then perform public.recruit_save('{"agree":true}'); end if;
  perform pg_temp.be('d1', 'recruit'); perform public.recruit_home(); perform public.recruit_save('{"info":{"email":"ann.a@example.com","state":"TX","city":"Dallas"}}'); perform public.recruit_save('{"before":{"had":true,"agency":"Kept Side Agency","release":"yes","carriers":[]}}'); if yes1 then perform public.recruit_save('{"agree":true}'); end if;
  perform pg_temp.owner(); update public.team_path set opened_at = now() - interval '9 days', expires_at = now() + interval '170 days', days = '{}', before = jsonb_set(before, '{at}', '"2026-12-20T00:00:00+00:00"') where person_id = pg_temp.p('02'); update public.team_path set before = jsonb_set(before, '{at}', '"2026-12-03T00:00:00+00:00"') where person_id = pg_temp.p('01');
  insert into public.team_path_files (person_id, kind, name, path, ready) values (pg_temp.p('01'), 'Certificate', 'one.pdf', 'p1264/k/1.pdf', true), (pg_temp.p('02'), 'Certificate', 'two.pdf', 'p1264/k/2.pdf', true); insert into public.recruit_checkins (person_id, on_day, said) values (pg_temp.p('01'), '2026-12-02', 'finished'), (pg_temp.p('02'), '2026-12-10', 'still');
  insert into public.recruit_links (hash, person_id, how, used_at) values (public.recruit_hash(repeat('f', 64)), pg_temp.p('02'), 'email', now()); end $$;
create function pg_temp.two_portals(yes1 boolean default true, yes2 boolean default true) returns void language plpgsql as $$ begin perform pg_temp.two_apart(yes1, yes2); perform pg_temp.be('a1'); perform pg_temp.same('02', '01'); perform pg_temp.owner(); end $$;
create function pg_temp.leader_sees() returns text language plpgsql as $$ declare r jsonb; begin perform pg_temp.be('a1'); r := public.recruit_open(pg_temp.p('01')) -> 'me'; perform pg_temp.owner(); return concat_ws(' ', r -> 'info' ->> 'street', r -> 'info' ->> 'city', r -> 'before' ->> 'agency', case when jsonb_array_length(r -> 'covered') > 0 then 'covered ' || jsonb_array_length(r -> 'covered') end); end $$;
create function pg_temp.everything() returns text language sql as $$ select jsonb_build_array(to_jsonb(p), (select to_jsonb(x) from public.team_path x where x.person_id = p.id), (select jsonb_agg(g.text) from public.team_people_log g where g.person_id = p.id), (select jsonb_agg(x.name) from public.team_path_files x where x.person_id = p.id), (select jsonb_agg(x.said) from public.recruit_checkins x where x.person_id = p.id),
  (select jsonb_agg(jsonb_build_array(x.note, x.old_note)) from public.team_tracker_news x where x.person_id = p.id), (select jsonb_agg(to_jsonb(x)) from public.team_own_asks x where x.person_id = p.id))::text from public.team_people p where p.id = pg_temp.p('01') $$;
select pg_temp.two_portals(true, true); select is(pg_temp.leader_sees(), '12 Hidden Way Dallas Other Side Agency', 'k both said yes to sharing: their leader sees it all');
select ok(pg_temp.everything() like '%One of them wrote about their last agency: Kept Side Agency.%', 'k with two last agencies the newer one shows, and History has the other');
select pg_temp.two_portals(true, false); select is(pg_temp.leader_sees(), 'covered 6', 'k one said yes, the other hadn''t: what was private stays covered'); select ok(pg_temp.everything() like '%One of them hadn’t shared their info yet%' and (select string_agg(text, '') from public.team_people_log where person_id = pg_temp.p('01')) !~ 'Hidden Way|Other Side|OTHER-222', 'k and nothing of it is in what History says');
select pg_temp.two_portals(false, true); select is(pg_temp.leader_sees(), 'covered 6', 'k the other way round too');
select pg_temp.be('d1', 'recruit'); select public.recruit_save('{"agree":true}'); select pg_temp.owner(); select is(pg_temp.leader_sees(), '12 Hidden Way Dallas Other Side Agency', 'k until they say yes again');
-- "Delete my account" on the other sign-in: what came from it goes, the one that stays is as it was
select pg_temp.two_portals(true, true); update public.team_people set npn = '20011' where id = pg_temp.p('01'); insert into auth.sessions (id, user_id) values (pg_temp.u('d2'), pg_temp.u('d2')) on conflict do nothing;
select is(public.recruit_delete_files(pg_temp.u('d2')), array['p1264/k/2.pdf'], 'k the other sign-in''s own file, and no other');
select is(public.recruit_delete(pg_temp.u('d2')), '{"ok":true,"also":[]}', 'k the other sign-in deletes its account');
select is((select string_agg(x, ', ') from unnest(array['ann.b@example.com', '12 Hidden Way', '30301', '+12145550142', 'Other Side Agency', 'OTHER-222', 'two.pdf', 'still']) x where pg_temp.everything() like '%"' || x || '"%' or (select string_agg(text, '') from public.team_people_log where person_id = pg_temp.p('01')) like '%' || x || '%'), null, 'k nothing of it is left');
select is((select concat_ws(' ', x.info ->> 'city', x.info ->> 'state', x.before ->> 'agency', x.agreed_at is not null, x.was, p.phone, p.npn, (select string_agg(f.name, '') from public.team_path_files f where f.person_id = p.id), (select string_agg(c.said, '') from public.recruit_checkins c where c.person_id = p.id)) from public.team_people p join public.team_path x on x.person_id = p.id where p.id = pg_temp.p('01')), 'Dallas TX Kept Side Agency t [] +12145550141 20011 one.pdf finished', 'k the one they still use has all its own, and its own last agency is back');
select is(public.recruit_link_look(repeat('f', 64)) ->> 'state', 'bad', 'k and the deleted one''s links are gone'); select pg_temp.be('d1', 'recruit'); select is(public.recruit_home() -> 'me' ->> 'name', 'Ann Smith', 'k the one that stays still opens'); select pg_temp.owner();
-- the leader moves it to the other email first, so it's the other way round: what d1 typed later is still d1's
select pg_temp.two_portals(true, true); select pg_temp.be('d1', 'recruit'); select public.recruit_save('{"info":{"street":"77 Later Ln"}}'); select pg_temp.be('a1'); select public.recruit_link(pg_temp.p('01'), 'ann.b@example.com'); select pg_temp.owner();
select is((select user_id from public.team_path where person_id = pg_temp.p('01')), pg_temp.u('d2'), 'k moved to the other sign-in'); select public.recruit_delete(pg_temp.u('d1'));
select is((select concat_ws(' ', info ->> 'street', info ->> 'zip', coalesce(info ->> 'city', '-'), before ->> 'agency', was) from public.team_path where person_id = pg_temp.p('01')), '12 Hidden Way 30301 - Other Side Agency []', 'k the first sign-in deletes its account: what it typed goes, before the move or after, and the other''s own street is back');
-- a join wrote something down, a second join gives the row another name, and then they delete their account
select pg_temp.two_portals(true, true); select pg_temp.add('09', 'Annie Smith', '+12145550199'); select pg_temp.be('a1'); select is(pg_temp.same('01', '09'), 'ok', 'k joined once more, into another spelling'); select pg_temp.owner(); select public.recruit_delete(pg_temp.u('d1'));
select is((select count(*)::int from public.team_people_log where person_id = pg_temp.p('09') and text ~ 'Hidden|became one|ann\.b'), 0, 'k and what the first join wrote down is gone with the account');
-- an application that was closed doesn't close a portal somebody uses today
select pg_temp.clear(); select pg_temp.applied('Mia', 'Reed', 'mia@example.com', '+12145550100'); select pg_temp.sync(); update public.team_applications set stage = 'not_fit', status = 'declined' where team_id = pg_temp.t(); create temp table mia as select id from public.team_people where team_id = pg_temp.t(); grant select on mia to public;
select pg_temp.add('02', 'Mia R', '+12145550177'); select pg_temp.recruit('d7', 'mia2@example.com'); select pg_temp.portal('02', 'mia2@example.com', 'd7');
select pg_temp.be('a1'); select is(pg_temp.try(format('select public.team_people_same(%L, %L, true)', pg_temp.p('02'), (select id from mia))), 'ok', 'k somebody who was closed once is working here now'); select pg_temp.be('d7', 'recruit'); select is(public.recruit_home() -> 'me' ->> 'name', 'Mia Reed', 'k and the portal still opens'); select pg_temp.owner();
select is((select text from public.team_people_log where person_id = (select id from mia) and text like 'Two rows%'), 'Two rows became one. The other had phone +12145550177. They applied before, and that was closed. It’s still in Recruiting.', 'k History says where the old application is');
-- the further step wins, and the application follows it instead of pulling them back
select pg_temp.clear(); select pg_temp.applied('Samuel', 'Reed', 'sam@example.com', '+12145550100'); update public.team_applications set stage = 'new' where team_id = pg_temp.t(); select pg_temp.sync(); select pg_temp.add('02', 'Sam Reed', '+12145550188', null, 'exam'); create temp table sam as select id from public.team_people where application_id is not null and team_id = pg_temp.t(); grant select on sam to public;
select pg_temp.be('a1'); select pg_temp.try(format('select public.team_people_same(%L, %L, true)', (select id from sam), pg_temp.p('02'))); select pg_temp.owner(); select pg_temp.sync();
select is((select p.step || ' ' || a.stage from public.team_people p join public.team_applications a on a.id = p.application_id where p.team_id = pg_temp.t()), 'exam exam', 'k at Exam by hand, just applied in Recruiting: Exam in both');
-- one exam: passed first, then the later one
create function pg_temp.exams(a jsonb, b jsonb) returns text language plpgsql as $$ begin perform pg_temp.clear(); perform pg_temp.add('01', 'Chris Bell', '+12145550100'), pg_temp.add('02', 'Chris Bell', '+12145550100'); update public.team_people set dates = case id when pg_temp.p('01') then a else b end, done = case when id = pg_temp.p('02') then '{"exam_booked":{"at":"2026-12-01"}}'::jsonb else '{}' end where team_id = pg_temp.t(); perform pg_temp.sync();
  return (select concat_ws(' ', dates ->> 'course_start', dates ->> 'exam_at', dates ->> 'exam_result', dates ->> 'retake_at', case when done ? 'exam_booked' then 'booked' end) || coalesce(' / ' || (select text from public.team_people_log g where g.person_id = p.id and text like 'Two rows%'), '') from public.team_people p where team_id = pg_temp.t()); end $$;
select is(pg_temp.exams('{"course_start":"2026-10-01","exam_at":"2026-11-02T09:00","exam_result":"failed","exam_result_at":"2026-11-02"}', '{"course_start":"2026-11-10","exam_at":"2026-12-29T09:00"}'), '2026-10-01 2026-12-29T09:00 booked / Two rows became one. The other had course start Nov 10. One of them had an exam Nov 2, failed.', 'k an exam that''s coming up takes the place of one that was failed, all of it');
select is(pg_temp.exams('{"exam_at":"2026-11-02","exam_result":"passed","exam_result_at":"2026-11-02"}', '{"exam_at":"2026-12-29"}'), '2026-11-02 passed / Two rows became one. One of them had an exam Dec 29.', 'k passed is passed');
-- one carrier on both rows, both ways round
create function pg_temp.carrier(a jsonb, b jsonb) returns text language sql as $$ select string_agg(distinct concat_ws(' ', c ->> 'status', c ->> 'src', c ->> 'at', 'waits ' || (c -> 'file' ->> 'status'), 'no ' || (c ->> 'file_no')), ' OR ') from (select public.team_carrier_join(a, b) c union all select public.team_carrier_join(b, a)) x $$;
select is((select string_agg(pg_temp.carrier(a::jsonb, b::jsonb), ' | ' order by i) from (values
  (1, '{"name":"A","status":"Completed","src":"leader","on":"2026-12-01","at":"2026-12-01"}', '{"name":"A","status":"Not Started","src":"eterna","on":"2026-12-10","at":null}'),
  (2, '{"name":"A","status":"Completed","src":"leader","on":"2026-12-01","at":"2026-12-01"}', '{"name":"A","status":"Rejected","src":"eterna","on":"2026-12-10","at":"2026-12-09"}'),
  (3, '{"name":"A","status":"Completed","src":"leader","on":"2026-12-01","at":"2026-12-01"}', '{"name":"A","status":"Rejected","src":"eterna","on":"2026-11-10","at":"2026-11-09"}'),
  (4, '{"name":"A","status":"Completed","src":"leader","on":"2026-12-01","at":"2026-12-01","file_no":"Rejected"}', '{"name":"A","status":"Rejected","src":"eterna","on":"2026-12-10","at":null}'),
  (5, '{"name":"A","status":"Completed","src":"leader","on":"2026-12-01","at":"2026-12-01"}', '{"name":"A","status":"Completed","src":"eterna","on":"2026-12-10","at":"2026-11-28"}'),
  (6, '{"name":"A","status":"Pending","src":"eterna","on":"2026-12-01","at":null}', '{"name":"A","status":"Completed","src":"eterna","on":"2026-12-10","at":"2026-12-02"}'),
  (7, '{"name":"A","status":"Pending","src":"leader","on":"2026-12-01","at":"2026-12-01"}', '{"name":"A","status":"Completed","src":"leader","on":"2026-12-10","at":"2026-12-10"}')) v(i, a, b)),
  'Completed leader 2026-12-01 waits Not Started | Rejected eterna 2026-12-09 | Completed leader 2026-12-01 | Completed leader 2026-12-01 no Rejected | Completed leader 2026-11-28 | Completed eterna 2026-12-02 | Completed leader 2026-12-10', 'k a leader''s word on a carrier stays unless Eterna changed it after, whichever row had it');
-- a leader's 7-day plan, and the numbers from the later Eterna update
select pg_temp.clear(); select pg_temp.add('01', 'Kai Moss', '+12145550100'), pg_temp.add('02', 'Kai M', '+12145550100'); select pg_temp.portal('01', 'k1@example.com'), pg_temp.portal('02', 'k2@example.com'); update public.team_path set opened_at = now() where person_id = pg_temp.p('01'); update public.team_path set pace = 'fast' where person_id = pg_temp.p('02');
update public.team_people set stats = '{"close":5}', program = 'Old', eterna = '{"on":"2026-10-01"}', imported_at = now() - interval '60 days' where id = pg_temp.p('01'); update public.team_people set stats = '{"close":25}', program = 'Spark', eterna = '{"on":"2026-12-24"}', imported_at = now() where id = pg_temp.p('02');
select pg_temp.be('a1'); select pg_temp.same('02', '01'); select pg_temp.owner();
select is((select concat_ws(' ', x.pace, p.stats ->> 'close', p.program, p.eterna ->> 'on') from public.team_people p join public.team_path x on x.person_id = p.id where p.team_id = pg_temp.t()), 'fast 25 Spark 2026-12-24', 'k the 7-day plan a leader picked, and Eterna''s latest numbers');
-- an Eterna update and a join at once: both wait at the same door first
select is((select string_agg(proname, ', ') from pg_proc where pronamespace = 'public'::regnamespace and proname in ('door_save', 'door_run_undo', 'door_run_answer', 'door_take', 'door_ask_answer', 'recruit_link') and not (strpos(prosrc, 'pg_advisory_xact_lock(hashtext(''team_people:''') between 1 and strpos(prosrc, 'for update'))), null, 'k whoever saves an Eterna update, answers one, or sends a portal waits for the team''s list before its own rows');
select ok(strpos((select prosrc from pg_proc where proname = 'recruit_delete'), 'pg_advisory_xact_lock(hashtext(''team_people:''') between 1 and strpos((select prosrc from pg_proc where proname = 'recruit_delete'), 'from team_path where user_id = p_uid for update'), 'k and so does somebody who deletes their account');

-- ── l. what a second look found ─────────────────────────────────────────────────────────────────────────────────────
create function pg_temp.fresh(k text, em text) returns void language plpgsql as $$ begin delete from auth.sessions where user_id = pg_temp.u(k); delete from public.profiles where id = pg_temp.u(k); delete from auth.users where id = pg_temp.u(k); perform pg_temp.recruit(k, em); end $$;
create function pg_temp.types(k text, variadic j jsonb[]) returns void language plpgsql as $$ declare x jsonb; begin perform pg_temp.be(k, 'recruit'); foreach x in array j loop perform public.recruit_save(x); end loop; perform pg_temp.owner(); end $$;
create function pg_temp.opens(k text) returns jsonb language plpgsql as $$ declare r jsonb; begin perform pg_temp.be(k, 'recruit'); r := public.recruit_home() -> 'me'; perform pg_temp.owner(); return r; end $$;
-- a name somebody types in their own portal never joins them to anybody, whatever else they type with it
create function pg_temp.kia(em text) returns text language plpgsql as $$ begin perform pg_temp.fresh('e7', 'kia@example.com'); perform pg_temp.add('02', 'Kia Cole'); perform pg_temp.portal('02', 'kia@example.com', 'e7'); perform pg_temp.opens('e7');
  perform pg_temp.types('e7', jsonb_build_object('info', jsonb_build_object('first', 'Chris', 'last', 'Bell', 'phone', '2145550100', 'email', em, 'state', 'TX')), '{"agree":true}'); perform pg_temp.sync(); perform pg_temp.sync(); return pg_temp.list() || coalesce(pg_temp.opens('e7') ->> 'npn', ''); end $$;
select pg_temp.clear(); select pg_temp.add('01', 'Chris Bell', '+12145550100'); update public.team_people set npn = '20017788', dates = '{"exam_at":"2027-01-15T09:00"}' where id = pg_temp.p('01');
select is(pg_temp.kia('kia@example.com'), 'Chris Bell[] Kia Cole[*]', 'l Kia types his name and phone in her portal: she doesn''t get his row or his license number');
select pg_temp.clear(); select pg_temp.applied('Chris', 'Bell', 'chris@example.com', '+12145550100'); select pg_temp.sync(); select is(pg_temp.kia('chris@example.com'), 'Chris Bell[p] Kia Cole[*]', 'l nor with his email too, when he applied himself');
-- it does speak against it, when the list has only a first name
create function pg_temp.typed(f text, l text) returns text language plpgsql as $$ begin perform pg_temp.clear(); perform pg_temp.add('01', 'Chris', '+12145550100'); perform pg_temp.portal('01', 'one@example.com'); update public.team_path set info = jsonb_build_object('first', f, 'last', l) where person_id = pg_temp.p('01'); perform pg_temp.add('02', 'Chris Bell', '+12145550100'); perform pg_temp.sync(); perform pg_temp.sync(); return pg_temp.list(); end $$;
select is(pg_temp.typed('Chris', 'Bell') || ' / ' || pg_temp.typed('', '') || ' / ' || pg_temp.typed('Christina', 'Bell') || ' / ' || pg_temp.typed('Chris', 'Moore') || ' / ' || pg_temp.typed('Kia', 'Cole'),
  'Chris(+Chris Bell)[*] / Chris(+Chris Bell)[*] / Chris[*] Chris Bell[] / Chris[*] Chris Bell[] / Chris[*] Chris Bell[]', 'l "Chris" and Chris Bell on one phone: one person, unless Chris typed that they''re Christina, Chris Moore or Kia');
-- one email. The same first name is one person; nearly the same, a Jr, or only a nickname with another last name is asked
select is(pg_temp.pair('Chris Bell', '+12145550100', 'us@example.com', 'Christina Bell', '+12145550199', 'us@example.com'), 'Chris Bell[] Christina Bell[]', 'l Chris and Christina with one email');
select is(pg_temp.pair('John Smith', '+12145550100', 'us@example.com', 'John Smith Jr', '+12145550199', 'us@example.com'), 'John Smith[] John Smith Jr[]', 'l a father and his son with one email');
select is(pg_temp.pair('John Smith Jr', '+12145550100', 'us@example.com', 'John Smith Junior', '+12145550199', 'us@example.com'), 'John Smith Jr(+John Smith Junior)[]', 'l Jr and Junior are the same');
create function pg_temp.nick(b text, em text default null, lic text default null) returns text language plpgsql as $$ begin perform pg_temp.clear(); perform pg_temp.add('01', 'Robert Smith', null, em), pg_temp.add('02', b, null, em); update public.team_people set aliases = '{Bob}' where id = pg_temp.p('01'); update public.team_people set npn = lic where team_id = pg_temp.t(); perform pg_temp.sync(); return pg_temp.list(); end $$;
select is(pg_temp.nick('Bob Jones', 'us@example.com') || ' / ' || pg_temp.nick('Bob Smith', 'us@example.com') || ' / ' || pg_temp.nick('Bob Jones', null, '20015566') || ' / ' || pg_temp.nick('Rob Smith', null, '20015566'),
  'Bob Jones[] Robert Smith(+Bob)[] / Robert Smith(+Bob,Bob Smith)[] / Robert Smith(+Bob,Bob Jones)[] / Robert Smith(+Bob,Rob Smith)[]', 'l "Robert Smith, also Bob": Bob Jones with his email is asked, Bob Smith is him, and one license number is one person');
-- when it could be either of two people, or their license numbers differ, it's asked
create function pg_temp.either(last_ text, other text, two_ text) returns text language plpgsql as $$ begin perform pg_temp.clear(); perform pg_temp.add('01', 'Ann Lopez', '+12145550100', 'ann.one@example.com'), pg_temp.add('02', other, '+12145550100', two_), pg_temp.add('03', last_, '+12145550100'); perform pg_temp.sync(); perform pg_temp.sync(); return (select count(*) from public.team_people where team_id = pg_temp.t())::text; end $$;
select is(concat_ws(' ', pg_temp.either('Ann', 'Ann', 'ann.two@example.com'), pg_temp.either('Ann Lopez', 'Ann Lopez', 'ann.two@example.com'), pg_temp.either('Ann', 'Bob Lopez', 'bob@example.com'), pg_temp.either('Ann Lopez', 'Annie Lopez', 'annie@example.com'), pg_temp.either('Ann', 'Ann', null)),
  '3 3 2 2 1', 'l one more Ann, and two Anns with an email each: asked. With only one Ann there it''s her');
create function pg_temp.lics(l1 text, l2 text) returns text language plpgsql as $$ begin perform pg_temp.clear(); perform pg_temp.add('01', 'John Smith', '+12145550100'), pg_temp.add('02', 'John Smith', '+12145550100'); update public.team_people set npn = case id when pg_temp.p('01') then l1 else l2 end where team_id = pg_temp.t(); perform pg_temp.sync(); return pg_temp.list(); end $$;
select is(pg_temp.lics('20011111', '20022222') || ' / ' || pg_temp.lics('20011111', null), 'John Smith[] John Smith[] / John Smith[]', 'l one name and phone, two license numbers: asked');
-- a number stays with whoever has it when one of the names they go by is the number's, also after a leader joined somebody with another name to them
select pg_temp.clear(); select pg_temp.add('01', 'Ann Lopez', '+12145550100'), pg_temp.add('02', 'Bob Stone', '+12145550155'), pg_temp.wa('+12145550100', 'x', 'Ann Lopez-Garcia'); select pg_temp.sync(); select pg_temp.be('a1'); select pg_temp.same('02', '01'); select pg_temp.owner(); select pg_temp.sync(); select pg_temp.sync();
select is((select string_agg(concat_ws(' ', name, aliases, sender_keys), ' | ') from public.team_people where team_id = pg_temp.t() and name <> 'Olive Keeperson'), 'Ann Lopez {"Bob Stone"} {+12145550100}', 'l a leader says Bob Stone is Ann Lopez: her number, named Ann Lopez-Garcia, stays hers');
create function pg_temp.keeps(first_ text, other text, named text) returns text language plpgsql as $$ begin perform pg_temp.clear(); perform pg_temp.add('01', first_, '+12145550100'), pg_temp.add('02', other, '+12145550155'), pg_temp.wa('+12145550100', split_part(first_, ' ', 1)); perform pg_temp.sync(); update public.team_wa_senders set real_name = named where team_id = pg_temp.t(); perform pg_temp.sync(); perform pg_temp.be('a1'); perform pg_temp.same('01', '02'); perform pg_temp.owner(); perform pg_temp.sync(); perform pg_temp.sync();
  return (select string_agg(concat_ws(' ', split_part(name, ' ', 1), cardinality(sender_keys)), ' | ' order by name) from public.team_people where team_id = pg_temp.t() and name <> 'Olive Keeperson'); end $$;
select is(concat_ws(' / ', pg_temp.keeps('Maria', 'Michael Lopez', 'Maria Smith Jr'), pg_temp.keeps('Rob Stone', 'Mike Lopez', 'Robert Stone'), pg_temp.keeps('Ann Lopez', 'Ann Stone', 'Ann Lopez-Garcia')), 'Michael 1 / Mike 1 / Ann 1', 'l and when only the first name says so, or a near one, or one of two last names');
-- a couple with one email signs up with a leader's link: both of them, in any order, as often as they like
create function pg_temp.said(nm text) returns text language sql security definer as $$ select string_agg(g.text, ' | ' order by g.id) from public.team_people_log g join public.team_people p on p.id = g.person_id where p.team_id = pg_temp.t() and p.name = nm and g.text like 'Signed up%' $$;
select pg_temp.clear(); select pg_temp.add('01', 'Ann Lopez', '+12145550101', 'us@example.com'); select pg_temp.sign('Bob', 'Lopez', 'us@example.com', '+12145550102');
select is(pg_temp.try($q$select pg_temp.sign('Ann', 'Lopez', 'us@example.com', '+12145550101')$q$), 'ok', 'l her husband has the open application with their email: she signs up all the same'); select pg_temp.sync();
select is(pg_temp.list() || (select count(*) from public.team_applications where team_id = pg_temp.t()), 'Ann Lopez[] Bob Lopez[p]1', 'l on her own row, and his application is still his');
select is(pg_temp.said('Ann Lopez'), 'Signed up with Olive''s link. Bob Lopez has an open application with the same email, so this one isn’t in Recruiting. They said: TX, getting licensed', 'l her History says why she isn''t in Recruiting');
select is(pg_temp.told('Ann Lopez'), 'Ann Lopez signed up with your link: Already on your team, Studying. They used the same email as Bob Lopez, so they’re on your list but not in Recruiting.', 'l and so does the leader''s ping');
select pg_temp.clear(); select pg_temp.sign('Bob', 'Lopez', 'us@example.com', '+12145550100'), pg_temp.sign('Ann', 'Lopez', 'us@example.com', '+12145550100'), pg_temp.sign('Ann', 'Lopez', 'us@example.com', '+12145550100'); select pg_temp.sync();
select is(pg_temp.list() || (select count(*) from public.team_applications where team_id = pg_temp.t()), 'Ann Lopez[] Bob Lopez[p]1', 'l nobody on the list yet, one phone and one email, and she presses twice: one row each');
select pg_temp.clear(); select pg_temp.applied('Ann', 'Lopez', 'us@example.com', '+12145550101'); select pg_temp.sync(); update public.team_applications set stage = 'not_fit', status = 'declined' where team_id = pg_temp.t(); select pg_temp.sign('Bob', 'Lopez', 'us@example.com', '+12145550102'), pg_temp.sign('Ann', 'Lopez', 'us@example.com', '+12145550101');
select is((select string_agg(p.name || ' ' || a.first_name || ' ' || a.stage, ', ' order by p.name) from public.team_people p join public.team_applications a on a.id = p.application_id where p.team_id = pg_temp.t()), 'Ann Lopez Ann not_fit, Bob Lopez Bob studying', 'l her old closed application stays hers');
select pg_temp.agent('c9', 'Other Leader', null, 'other.lead@example.com'); select pg_temp.clear(); insert into public.agent_teams (id, name, leader_id) values ('c1264000-0000-4000-8000-000000000002', 'Other crew', pg_temp.u('c9'));
insert into public.team_applications (team_id, first_name, last_name, email, phone, state, licensed, status, stage) values ('c1264000-0000-4000-8000-000000000002', 'Kia', 'Cole', 'kia.two@example.com', '+12145550188', 'TX', false, 'pending', 'studying');
select is(pg_temp.sign('Kia', 'Cole', 'kia.two@example.com', '+12145550188') || pg_temp.list() || coalesce(pg_temp.said('Kia Cole'), ''), 'trueKia Cole[]Signed up with Olive''s link. There’s already an open application with that email, so this one isn’t in Recruiting. They said: TX, getting licensed', 'l an open application on another team doesn''t shut the door, and that team isn''t named');
-- a phone more than a dozen people have says nothing, wherever the list goes by a phone
create function pg_temp.office(n int) returns void language sql security definer as $$ select pg_temp.clear(); insert into public.team_people (team_id, name, phone, step) select pg_temp.t(), 'Reyes' || chr(96 + i), '+12145550100', 'studying' from generate_series(1, n - 1) i; select pg_temp.add('01', 'Maria', '+12145550100'); $$;
create function pg_temp.maria(n int, how text) returns text language plpgsql as $$ declare r text := ''; begin perform pg_temp.office(n);
  if how = 'hand' then perform pg_temp.be('a1'); r := pg_temp.try($q$select public.team_tracker_add('Maria Gomez', '+12145550100', 'studying')$q$) || ' '; perform pg_temp.owner();
  elsif how = 'applied' then perform pg_temp.applied('Maria', 'Gomez', 'mg@example.com', '+12145550100'); elsif how = 'account' then perform pg_temp.agent('c7', 'Maria Gomez', '+12145550100'); elsif how = 'link' then perform pg_temp.sign('Maria', 'Gomez', 'mg@example.com', '+12145550100'); end if;
  perform pg_temp.sync(); perform pg_temp.sync(); return r || (select count(*) from public.team_people where team_id = pg_temp.t() and name like 'Maria%'); end $$;
select is((select string_agg(h || ' ' || pg_temp.maria(3, h) || ', ' || pg_temp.maria(14, h), ' / ' order by i) from unnest(array['hand', 'applied', 'account', 'link']) with ordinality u(h, i)),
  'hand Maria is already on the Agents list 1, ok 2 / applied 1, 2 / account 1, 2 / link 1, 2', 'l three on one phone: Maria Gomez is Maria. Fourteen: an office, so she''s somebody else');
-- "Delete my account" on the other sign-in: the row as well, not only the portal
create function pg_temp.d2_did() returns void language plpgsql as $$ declare d text := to_char(current_date + 20, 'YYYY-MM-DD'); begin perform pg_temp.two_apart(); perform pg_temp.types('d2', '{"stuck":"my husband lost his job"}', jsonb_build_object('done', 'exam_booked', 'date', d || 'T09:00'), jsonb_build_object('done', 'fingerprints_booked', 'date', d || 'T10:00'));
  update public.team_people set states = '{GA,TX}', course_pct = 77, check_at = current_date + 3, npn = '20022' where id = pg_temp.p('02');
  update public.team_people set dates = dates || '{"fingerprints_at":"2026-12-30T08:00","course_start":"2026-12-01"}', done = '{"fingerprints_booked":{"at":"2026-12-02T00:00:00Z","by":"Olive"}}', states = '{TX}', course_pct = 20 where id = pg_temp.p('01');
  insert into public.team_own_asks (person_id, ask_key, team_id, ask, status, said, said_at) values (pg_temp.p('02'), 'way', pg_temp.t(), '{"text":"What is in the way?"}', 'answered', 'only she said this', now()), (pg_temp.p('01'), 'exam', pg_temp.t(), '{"text":"When?"}', 'open', null, null) on conflict do nothing;
  perform pg_temp.be('a1'); perform pg_temp.same('02', '01'); perform pg_temp.owner(); end $$;
create function pg_temp.row01() returns text language sql as $$ select concat_ws(' ', npn, phone, dates - 'exam_at', dates ? 'exam_at', states, course_pct, blocker ->> 'note', check_at, (select string_agg(x, ',' order by x) from jsonb_object_keys(done) x), 'by ' || (done -> 'fingerprints_booked' ->> 'by')) from public.team_people where id = pg_temp.p('01') $$;
select pg_temp.d2_did(); select is(pg_temp.row01(), '20022 +12145550141 {"course_start": "2026-12-01", "fingerprints_at": "2026-12-30T08:00"} t {GA,TX} 77 my husband lost his job ' || (current_date + 3) || ' exam_booked,fingerprints_booked by Olive', 'l joined: the row has what either had');
select is((select count(*)::int from public.team_tracker_news where person_id = pg_temp.p('01') and note = 'my husband lost his job'), 1, 'l and a join isn''t news a second time');
select public.recruit_delete(pg_temp.u('d2')); select is(pg_temp.row01(), '+12145550141 {"course_start": "2026-12-01", "fingerprints_at": "2026-12-30T08:00"} f {TX} 20 fingerprints_booked by Olive', 'l the other one deletes its account: the row is as it was before');
select is((select string_agg(x, ', ') from unnest(array['my husband lost', 'only she said this', '20022', to_char(current_date + 20, 'YYYY-MM-DD'), '12 Hidden Way', 'ann.b@example.com']) x where pg_temp.everything() like '%' || x || '%'), null, 'l none of it is anywhere on them'); select ok(pg_temp.everything() like '%When?%', 'l and the one that stays keeps its own question');
-- what they put right afterwards is theirs, even in the same words
select pg_temp.two_apart(); select pg_temp.types('d1', '{"info":{"street":"1 Old Rd"}}'); select pg_temp.be('a1'); select pg_temp.same('02', '01'); select pg_temp.owner(); select pg_temp.types('d1', '{"info":{"street":"12 Hidden Way"}}'); update public.team_people set phone = '+12145550142' where id = pg_temp.p('01'); select public.recruit_delete(pg_temp.u('d2'));
select is((select x.info ->> 'street' || ' ' || p.phone || coalesce(x.info ->> 'zip', ' no zip') from public.team_people p join public.team_path x on x.person_id = p.id where p.id = pg_temp.p('01')), '12 Hidden Way +12145550142 no zip', 'l corrected after the join to what the other one had said: it stays when that one is deleted');
-- joined by mistake, added again with a portal of her own, and then she deletes her account: nothing of hers stays with the other person
select pg_temp.two_portals(); select pg_temp.add('05', 'Ann Smythe', '+12145550142'); select pg_temp.be('a1'); select public.recruit_link(pg_temp.p('05'), 'ann.b@example.com'); select pg_temp.owner(); select public.recruit_account(pg_temp.p('05'), pg_temp.u('d2')); select is(pg_temp.opens('d2') ->> 'name', 'Ann Smythe', 'l joined by mistake: added again, she has her own portal');
select is(public.recruit_delete_files(pg_temp.u('d2')), array['p1264/k/2.pdf'], 'l the file she had put in the first one is hers'); select public.recruit_delete(pg_temp.u('d2'));
select is((select string_agg(x, ', ') from unnest(array['ann.b@example.com', '12 Hidden Way', '30301', '+12145550142', 'Other Side Agency', 'two.pdf']) x where pg_temp.everything() like '%"' || x || '"%'), null, 'l she deletes her account: nothing of hers is left with the other one');
select is((select concat_ws(' ', p.out, coalesce(p.phone, '-'), (select count(*) from public.team_path w where w.person_id = p.id)) from public.team_people p where p.id = pg_temp.p('05')) || ' ' || (pg_temp.opens('d1') -> 'info' ->> 'city'), 'left - 0 Dallas', 'l her own row is cleared too, and the first one still opens with all its own');
-- three that became one: when one goes, what a third one had said is back in its place, and goes with that one
create function pg_temp.three() returns text language sql as $$ select concat_ws(' ', coalesce(x.info ->> 'street', 'no street'), x.info ->> 'city', jsonb_array_length(x.was)) from public.team_path x where x.person_id = pg_temp.p('01') $$;
select pg_temp.two_portals(); select pg_temp.fresh('d3', 'ann.c@example.com'); select pg_temp.add('03', 'Ann Smithe', '+12145550143'); select pg_temp.portal('03', 'ann.c@example.com', 'd3'); select pg_temp.opens('d3'); select pg_temp.types('d3', '{"info":{"street":"3 Third St","city":"Tulsa"}}');
update public.team_path set opened_at = now() - interval '30 days', expires_at = now() + interval '150 days', days = '{}' where person_id = pg_temp.p('03'); select pg_temp.be('a1'); select pg_temp.same('03', '01'); select pg_temp.owner(); select is(pg_temp.three(), '12 Hidden Way Dallas 3', 'l three portals, one list');
select public.recruit_delete(pg_temp.u('d2')); select is(pg_temp.three(), '3 Third St Dallas 2', 'l the second goes: the third''s street is there now'); select public.recruit_delete(pg_temp.u('d3')); select is(pg_temp.three(), 'no street Dallas 0', 'l the third goes, and its street with it');
-- the one who still uses it deletes the account: every sign-in it was made of goes
select pg_temp.two_portals(); select is(public.recruit_delete(pg_temp.u('d1')) -> 'also', to_jsonb(array[pg_temp.u('d2')]), 'l the one still used deletes its account: the other sign-in goes with it'); select is((select count(*)::int from public.team_path where team_id = pg_temp.t()), 0, 'l and no portal is left');

-- ── j. who may ──
select is((select array_agg(p.oid::regprocedure::text) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('team_name_letters', 'team_name_same', 'team_name_parts', 'team_last_same', 'team_parts_say', 'team_names_say', 'team_name_whole', 'team_names_agree', 'team_names_apart', 'team_names_first', 'team_names_both', 'team_people_typed', 'team_phone_office', 'team_was_by', 'team_path_state', 'team_was_cut', 'team_was_over', 'team_was_settle', 'team_people_names', 'team_people_emails', 'team_people_number', 'team_people_as', 'team_people_match', 'team_people_found', 'team_path_covered', 'team_path_own', 'team_path_join', 'team_carrier_join', 'team_people_merge', 'recruit_no_portal', 'recruit_delete_other', 'recruit_delete_files', 'pay_person_joined')
   and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('recruit', p.oid, 'execute'))), null, 'j nobody calls the new ones directly');
select is((select count(*)::int from pg_proc where proname = 'team_people_merge'), 1, 'j and the old join is gone');

select * from finish();
rollback;
