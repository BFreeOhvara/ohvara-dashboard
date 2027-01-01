-- p1260_delete_clears — pgTAP checks for 397: a recruit, an agent who was one, an agent who never was, a leader. Each deletes; nothing personal is
-- left in any table, and nobody else lost anything.
-- RUN: `npm run test:sql -- supabase/tests/p1260_delete_clears.sql` (PGlite, in memory). Never against live.
-- How it looks: every person has words nobody else has (their name, email, phones, NPN and a tag on everything they typed). `found` searches
-- every column of every table for them. The auth tables are the sign-in server's own: delete-account has it blank those right after.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
grant usage on schema extensions to recruit;
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('a1260000-0000-4000-8000-0000000000' || k)::uuid $$;
create function pg_temp.s(k text) returns uuid language sql immutable as $$ select ('51260000-0000-4000-8000-0000000000' || k)::uuid $$;
create function pg_temp.t() returns uuid language sql immutable as $$ select 'c1260000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.be(k text, r text default 'authenticated') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', r, 'session_id', pg_temp.s(k))::text, true), set_config('role', r, true); $$;
create function pg_temp.bot() returns void language sql as $$ select set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('role', 'service_role', true); $$;
create function pg_temp.owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;

-- ── who they are ──
create temp table who (k text primary key, job text, nm text, em text, ph text, cell text, npn text, tag text, person uuid, app uuid);
insert into who (k, job, nm, em, ph, cell, npn, tag) values
  ('0e', 'recruit', 'Zebulon Quackenbush', 'zeb.quack@example.com', '+12145550111', '+12145550112', '20777111', 'zztag-e'),        -- a recruit who became an agent
  ('0a', 'agent', 'Priscilla Vanterpool', 'pris.vanter@example.com', '+12145550121', '+12145550122', '20777222', 'zztag-n'),     -- an agent who never was one
  ('0c', 'agent', 'Casimir Riverstone', 'cas.river@example.com', '+12145550131', '+12145550132', '20777333', 'zztag-l'),         -- a leader
  ('0d', 'recruit', 'Thaddeus Ironwood', 'thad.iron@example.com', '+12145550141', null, '20777444', 'zztag-r'),                  -- a recruit
  ('b1', 'agent', 'Bennett Stillwater', 'ben.still@example.com', '+12145550151', '+12145550152', '20777555', 'zztag-b'),         -- these four stay
  ('b2', 'recruit', 'Samantha Stayput', 'sam.stay@example.com', '+12145550161', null, '20777666', 'zztag-s'),
  ('b3', 'agent', 'Olive Keeperson', 'olive.keep@example.com', '+12145550171', '+12145550172', '20777777', 'zztag-o'),
  ('b4', 'admin', 'Adria Minford', 'adria.min@example.com', '+12145550181', null, null, 'zztag-a');
grant all on who to authenticated, anon, service_role, recruit;
create function pg_temp.w(p text) returns who language sql stable as $$ select x from who x where k = p $$;
-- everything that is only theirs. p_name off: a recruit's name stays on the list, as they're told.
create function pg_temp.words(p text, p_name boolean default true) returns text language sql stable as $$
  select concat_ws('|', case when p_name then replace(nm, ' ', '\s+') end, replace(em, '.', '\.'), right(ph, 10), right(cell, 10), '\(' || substr(ph, 3, 3) || '\) ' || substr(ph, 6, 3) || '-' || right(ph, 4), npn, tag) from who where k = p $$;
create function pg_temp.found(re text) returns text language plpgsql as $$
declare r record; c bigint; o text := '';
begin
  for r in select x.oid::regclass::text t from pg_class x join pg_namespace n on n.oid = x.relnamespace where x.relkind = 'r' and n.nspname in ('public', 'storage') order by 1 loop
    execute format('select count(*) from %s z where z::text ~* $1', r.t) into c using re;
    if c > 0 then o := o || case when o = '' then '' else ', ' end || r.t || ' ' || c; end if;
  end loop;
  return o;
end; $$;

insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'authenticated', em, now(), jsonb_build_object('provider', 'email', 'role', job), jsonb_build_object('full_name', nm), now(), now() from who where job <> 'recruit';
update public.profiles p set phone = w.ph, npn = w.npn, npn_name = upper(w.nm), npn_status = 'verified', username = w.tag, carriers = array[w.tag || ' Life'], live_transfer_phone = w.cell, caller_id_number = w.cell, avatar_url = 'x/' || w.tag, last_login_at = now() from who w where p.id = pg_temp.u(w.k);
insert into auth.sessions (id, user_id) select pg_temp.s(k), pg_temp.u(k) from who where job <> 'recruit';
insert into public.agent_team_settings (id) values (true) on conflict do nothing;
insert into public.agent_teams (id, name, leader_id, created_by, kind, status, active, is_test) values (pg_temp.t(), 'Test Crew', pg_temp.u('b3'), pg_temp.u('b3'), 'house', 'active', true, true);
select public.agent_team_put(pg_temp.u(k), pg_temp.t(), 'admin', pg_temp.u('b4')) from (values ('b3'), ('0c'), ('0a'), ('b1')) x(k);
update public.agent_team_members set role = 'leader' where agent_id = pg_temp.u('0c');
insert into public.team_tracker_settings (team_id, paths_on) values (pg_temp.t(), true) on conflict (team_id) do update set paths_on = true;
insert into public.team_ai (team_id, is_on) values (pg_temp.t(), true) on conflict (team_id) do update set is_on = true;

-- ── three recruits: they applied, the leader called them, they filled in their portal ──
insert into public.team_applications (team_id, first_name, last_name, email, phone, state, licensed, years, note, source, npn, contracted, contracted_with, assigned_to, status, book_token)
select pg_temp.t(), split_part(nm, ' ', 1), split_part(nm, ' ', 2), em, ph, 'TX', false, 'new', 'I want to join ' || tag, '/apply', npn, true, tag || ' Agency', pg_temp.u('0c'), 'pending', md5(k) from who where job = 'recruit';
select public.team_people_sync(pg_temp.t());
update who w set app = a.id, person = p.id from public.team_applications a join public.team_people p on p.application_id = a.id where a.email = w.em;
insert into public.recruit_calls (application_id, team_id, starts_at, owner_id) select app, pg_temp.t(), now() + interval '2 days', pg_temp.u('0c') from who where k in ('0d', 'b2');
insert into public.recruit_answers (application_id, question_id, question, answer, by_id, by_name) select app, 'q1', 'Why insurance?', 'Said ' || tag, pg_temp.u('0c'), 'Casimir Riverstone' from who where app is not null;
select pg_temp.be('0c');
create temp table r (k text primary key, v jsonb);
grant all on r to authenticated, anon, service_role, recruit;
insert into r select 'link' || k, public.recruit_link(person, em) from who where job = 'recruit';
select pg_temp.bot();
insert into public.pending_signups (email, role) select em, 'recruit' from who where job = 'recruit';
select pg_temp.owner();
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'recruit', em, now(), '{}', '{}', now(), now() from who where job = 'recruit';
insert into auth.sessions (id, user_id) select pg_temp.s(k), pg_temp.u(k) from who where job = 'recruit';
select public.recruit_account(person, pg_temp.u(k)) from who where job = 'recruit';
create function pg_temp.fill(p text) returns void language plpgsql as $$
declare w who := pg_temp.w(p); f jsonb;
begin
  perform pg_temp.be(p, 'recruit');
  perform public.recruit_save(jsonb_build_object('chapters', 3));
  perform public.recruit_save(jsonb_build_object('info', jsonb_build_object('first', split_part(w.nm, ' ', 1), 'last', split_part(w.nm, ' ', 2), 'email', w.em, 'phone', w.ph, 'street', '77 ' || w.tag || ' Lane', 'city', w.tag, 'state', 'TX', 'zip', '75001', 'npn', w.npn, 'past', w.tag || ' carriers', 'start', w.tag), 'agree', true, 'words', 'Share it'));
  perform public.recruit_save(jsonb_build_object('stuck', 'My car broke ' || w.tag));
  perform public.recruit_save(jsonb_build_object('before', jsonb_build_object('had', true, 'agency', w.tag || ' Partners', 'release', 'no', 'carriers', jsonb_build_array(jsonb_build_object('name', 'Americo', 'number', w.tag, 'last', '2026-10')))));
  f := public.recruit_file_new('Certificate', w.tag || '.pdf', 'pdf');
  perform pg_temp.owner();
  insert into storage.objects (bucket_id, name) values ('recruit-files', f ->> 'path'), ('recruit-files', pg_temp.t() || '/' || w.person || '/never-finished.pdf');
  perform pg_temp.be(p, 'recruit');
  perform public.recruit_file_done((f ->> 'id')::uuid);
  perform pg_temp.owner();
  insert into public.recruit_checkins (person_id, on_day, said) values (w.person, current_date - 1, 'stuck') on conflict do nothing;
end; $$;
update public.team_people set step = 'studying' where id in (select person from who where job = 'recruit'); update public.team_applications set stage = 'studying' where id in (select app from who where job = 'recruit');
select pg_temp.fill(k) from who where job = 'recruit';
select is((select count(*) from public.team_path_files where ready), 3::bigint, 'a1 three recruits each have a file');

-- one of them becomes an agent
update public.team_people set done = done || '{"upline":{"at":"2026-12-01","by":"Casimir Riverstone"},"cleared":{"at":"2026-12-02","by":"Casimir Riverstone"}}' where id = (select person from who where k = '0e');
select pg_temp.bot();
select is((public.recruit_to_agent((select person from who where k = '0e'), pg_temp.u('0c')) ->> 'ok')::boolean, true, 'a2 one of them becomes an agent');
select pg_temp.owner();
update public.team_applications set status = 'invited', stage = 'selling' where id = (select app from who where k = '0e');
update public.profiles p set phone = w.ph, npn_name = upper(w.nm), username = w.tag, carriers = array[w.tag || ' Life'], live_transfer_phone = w.cell, avatar_url = 'x/' || w.tag from who w where w.k = '0e' and p.id = pg_temp.u('0e');
update who set job = 'agent' where k = '0e';

-- ── what an agent leaves all over the place ──
create function pg_temp.live(p text) returns void language plpgsql as $$
declare w who := pg_temp.w(p); id_ uuid := pg_temp.u(p); lead uuid := gen_random_uuid(); pol uuid := gen_random_uuid(); m uuid := gen_random_uuid(); n uuid; j jsonb := jsonb_build_object('x', w.tag);
begin
  insert into account_devices (user_id, session_id, kind, label, place) values (id_, gen_random_uuid(), 'web', 'Chrome ' || w.tag, w.tag || ', TX');
  insert into app_arrival (user_id, sheet) values (id_, 'shown'); insert into agent_intro_seen (user_id) values (id_) on conflict do nothing;
  insert into email_confirm_tokens (token_hash, user_id, expires_at) values (w.tag, id_, now());
  insert into agent_presence (agent_id) values (id_); insert into va_presence (user_id) values (id_); insert into training_progress (rep_id, videos_watched) values (id_, j);
  insert into va_training_video (user_id, lesson_id) values (id_, 'one'); insert into agent_upgrade_nudge (agent_id) values (id_); insert into agent_setup_ticks (agent_id, step) values (id_, 'states');
  insert into push_devices (profile_id, token, platform) values (id_, w.tag, 'ios');
  insert into leads (id, business_name, contact_name, phone) values (lead, 'Lead', 'Lead Person', '+1972555' || right(w.ph, 4));
  insert into inbound_events (lead_id, agent_id, kind, actor_id, actor_name, actor_role) values (lead, id_, 'note', id_, w.nm, 'agent');
  insert into policies (id, agent_id, client_first_name, client_last_name, client_phone) values (pol, id_, 'Client', 'Person', '+1972556' || right(w.ph, 4));
  insert into policy_events (policy_id, agent_id, kind, actor_id, actor_name, actor_role, detail, at) values (pol, id_, 'reassigned', id_, w.nm, 'agent', jsonb_build_object('from', id_, 'from_name', w.nm, 'to', pg_temp.u('b1'), 'to_name', 'Bennett Stillwater'), now() - interval '1 day');
  insert into policy_messages (policy_id, sender_id, sender_name, body) values (pol, id_, w.nm, w.tag);
  insert into athena_people (agent_id, is_on) values (id_, true) on conflict do nothing;
  insert into athena_messages (id, agent_id, role, text) values (m, id_, 'you', 'Remind me ' || w.tag);
  insert into athena_actions (agent_id, message_id, kind, words, payload) values (id_, m, 'note', w.tag, j); insert into athena_todos (agent_id, text) values (id_, w.tag);
  insert into athena_calls (agent_id, page, micros) values (id_, j, 500); insert into athena_usage (agent_id, model, micros) values (id_, 'm', 500);
  insert into team_ai_messages (team_id, leader_id, role, text, cards) values (pg_temp.t(), id_, 'you', w.tag, jsonb_build_array(j));
  insert into team_ai_todos (team_id, who, by_id, text) values (pg_temp.t(), id_, id_, w.tag);
  insert into team_ai_prefs (team_id, leader_id, prefs) values (pg_temp.t(), id_, j) on conflict (team_id, leader_id) do update set prefs = excluded.prefs;
  insert into team_ai_call_prefs (team_id, leader_id, phone) values (pg_temp.t(), id_, w.cell);
  insert into team_ai_calls (team_id, leader_id, direction, day, from_phone, opener, transcript, cards, mem, micros) values (pg_temp.t(), id_, 'in', current_date, w.cell, w.tag, w.nm, jsonb_build_array(j), j, 900);
  insert into team_ai_usage (team_id, leader_id, model, micros) values (pg_temp.t(), id_, 'm', 700);
  insert into deedstone_agent_lines (agent_id, call_phone, pending_phone) values (id_, w.cell, w.ph) on conflict (agent_id) do update set call_phone = excluded.call_phone, pending_phone = excluded.pending_phone;
  insert into deedstone_calls (agent_id, from_number, client_phone, agent_phone, status) values (id_, '+19725550000', '+19725550001', w.cell, 'ended');
  insert into agent_sms_senders (agent_id, from_number, brand_name) values (id_, w.cell, w.nm);
  insert into licence_reviews (profile_id, npn, reason, registry_name, document_path, note) values (id_, w.npn, 'mismatch', w.nm, id_ || '/' || w.tag || '.jpg', w.tag);
  insert into payment_intake_addresses (agent_id, token, gmail_from) values (id_, 'tok' || right(w.ph, 7), w.em);
  insert into payment_intake_emails (agent_id, message_id, from_addr, subject, body_excerpt, notice_kind, status) values (id_, w.tag, w.em, w.tag, w.tag, 'other', 'not_a_notice');
  insert into messages (sender_id, sender_name, recipient, body) values (id_, w.nm, 'brayden', w.tag); insert into closer_followups (agent_id, client_name, scheduled_at, notes) values (id_, 'x', now(), w.tag);
  insert into agent_calendar_calls (agent_id, policy_id, at, label) values (id_, pol, now(), w.tag); insert into agent_blocked_days (agent_id, day) values (id_, current_date + 9);
  insert into bug_reports (reporter_id, description, screenshot_url) values (id_, w.tag, id_ || '/shot.png');
  insert into storage.objects (bucket_id, name) values ('licence-docs', id_ || '/' || w.tag || '.jpg'), ('bug-screenshots', id_ || '/shot.png');
  insert into agent_billing_plans (agent_id, card_label) values (id_, 'Visa ' || w.tag) on conflict (agent_id) do update set card_label = excluded.card_label;
  insert into reactivation_cards (agent_id, fingerprint, brand, last4, status) values (id_, 'fp' || right(w.ph, 4), w.tag, '4242', 'ok');
  insert into fulfillment_payout_accounts (rep_id, stripe_account_id, bank_name, last4) values (id_, 'acct_' || right(w.ph, 4), 'Bank of ' || w.tag, '1234');
  insert into lead_spend_charges (agent_id, week_start, kind, amount_cents, key, status) values (id_, date_trunc('week', now())::date, 'dialer_month', 10900, 'k' || p, 'paid');
  insert into lead_spend_charges (agent_id, payer_id, week_start, kind, amount_cents, key, status, note) values (id_, pg_temp.u('b3'), date_trunc('week', now())::date, 'agency_sponsor', 5000, 'pay' || p, 'paid', w.nm || ': Servicing');
  insert into deedstone_numbers (phone, label, agent_id) values ('+1972557' || right(w.ph, 4), 'Team line: ' || w.nm, id_);
  insert into agent_team_requests (agent_id, team_id) values (id_, pg_temp.t());
  insert into rep_invites (token, role, created_by, invited_email, invited_phone, prefill, used_by, used_at) values ('inv' || p, 'agent', pg_temp.u('b4'), w.em, w.ph, jsonb_build_object('name', w.nm), id_, now());
  insert into team_wa_senders (team_id, sender_key, wa_name) values (pg_temp.t(), w.cell, split_part(w.nm, ' ', 1) || ' wa');
  insert into direct_messages (agent_id, sender_id, sender_name, sender_role, body) values (id_, id_, w.nm, 'agent', w.tag);
  -- what Ohvara wrote to other people about them
  n := gen_random_uuid();
  insert into notifications (id, profile_id, type, message, title, detail, data) values (n, pg_temp.u('b4'), 'team_joined', w.nm || ' joined', w.nm || ' joined', 'Say hi to ' || w.nm || '.', jsonb_build_object('name', w.nm));
  insert into notification_emails (profile_id, type, notification_id, dedupe_key, subject, body) values (pg_temp.u('b4'), 'team_joined', n, 'd' || p, w.nm || ' joined', 'Say hi to ' || upper(w.nm));
  insert into activity_log (ref, at, kind, vis, team_id, subject_id, who, what) values ('t:' || p, now(), 'joined', 'team', pg_temp.t(), id_, w.nm, 'Joined the team');
  insert into activity_log (ref, at, kind, vis, team_id, who, what) values ('g:' || p, now(), 'assigned', 'team', pg_temp.t(), 'Someone', 'Given to ' || w.nm);
end; $$;
select pg_temp.live(k) from who where job = 'agent';

-- ── what's on the team about each person, and what the leader wrote ──
create function pg_temp.about(p text) returns void language plpgsql as $$
declare w who := pg_temp.w(p); pid uuid := coalesce(w.person, (select id from team_people where agent_id = pg_temp.u(p))); n uuid := gen_random_uuid(); lid uuid := pg_temp.u('0c');
begin
  update who set person = pid where k = p;
  update team_people set phone = w.ph, email = w.em, npn = w.npn, carriers = jsonb_build_array(jsonb_build_object('name', 'Americo', 'number', w.tag)), stats = jsonb_build_object('x', w.tag), eterna = jsonb_build_object('email', w.em), aliases = array[w.nm || ' Jr'],
    confirmed_by = 'Casimir Riverstone', training = array['day1'], sender_keys = case when w.cell is not null then array[w.cell] else '{}' end where id = pid;
  perform team_people_say(pid, lid, 'Casimir Riverstone', 'note', 'Called ' || w.nm || ', good talk');
  insert into team_tracker_news (team_id, person_id, kind, note) values (pg_temp.t(), pid, 'stuck', w.tag);
  insert into team_call_days (person_id, day, calls) values (pid, current_date, 40);
  insert into team_own_asks (person_id, ask_key, team_id, ask, said) values (pid, 'o' || p, pg_temp.t(), jsonb_build_object('text', w.nm), w.tag);
  insert into team_ai_asks (team_id, ask_key, for_id, person_id, ask, asked_on, said) values (pg_temp.t(), 'k' || p, lid, pid, jsonb_build_object('text', 'How is ' || w.nm), current_date, w.tag);
  insert into team_ai_actions (team_id, leader_id, person_id, kind, title, payload, before, after) values (pg_temp.t(), lid, pid, 'change', w.nm || ' moved', jsonb_build_object('phone', w.ph), jsonb_build_object('email', w.em), jsonb_build_object('n', w.tag));
  insert into team_ai_todos (team_id, who, by_id, person_id, text) values (pg_temp.t(), pg_temp.u('b3'), lid, pid, 'Call ' || w.nm);
  insert into team_ai_messages (team_id, leader_id, role, text) values (pg_temp.t(), pg_temp.u('b3'), 'athena', w.nm || ' has no exam date');
  insert into notifications (id, profile_id, type, message, title, detail, link, data) values (n, pg_temp.u('b3'), 'tracker_stuck', 'Stuck', split_part(w.nm, ' ', 1) || ' is stuck', w.tag, '/agent/team?person=' || pid, jsonb_build_object('person_id', pid));
  insert into notification_emails (profile_id, type, notification_id, dedupe_key, subject, body) values (pg_temp.u('b3'), 'tracker_stuck', n, 'p' || p, 'Stuck', w.tag);
  insert into notification_pushes (profile_id, type, notification_id, title, body) values (pg_temp.u('b3'), 'tracker_stuck', n, 'Stuck', w.tag);
  insert into door_asks (team_id, key, name, npn, person_id, options) values (pg_temp.t(), 'k' || p, w.nm, w.npn, pid, array[pid]);
end; $$;
select public.team_people_sync(pg_temp.t());
insert into public.team_people (team_id, agent_id, name) select pg_temp.t(), pg_temp.u(k), nm from who where job = 'agent' and not exists (select 1 from public.team_people where agent_id = pg_temp.u(k));   -- leaders who sell are on the list too
select pg_temp.about(k) from who where k <> 'b4';
insert into public.door_runs (team_id, kind, run, day, status, items, before, notes, found)
select pg_temp.t(), 'contracting', 'run-1', current_date, 'saved', jsonb_agg(jsonb_build_object('p', person, 'name', nm, 'row', jsonb_build_object('npn', npn))), jsonb_agg(jsonb_build_object('p', person, 'a', '{}'::jsonb, 'b', jsonb_build_object('email', em))), '[]', array_agg(person) from who where person is not null;
-- a client one agent wrote, taken on by one who will leave and offered to another who will
insert into public.save_policies (id, team_id, person_id, key, first, last1, carrier, cls, cls_on, holder, held_at, offer_to, offer_at) select '5a1e0000-0000-4000-8000-000000000001', pg_temp.t(), person, 'k1', 'Rosa', 'M', 'Americo', 'lapsed', current_date - 9, pg_temp.u('0e'), now(), pg_temp.u('0a'), now() from who where k = 'b1';
insert into public.save_log (item_id, by_id, act, note, for_id) values ('5a1e0000-0000-4000-8000-000000000001', pg_temp.u('b3'), 'offer', 'Zebulon Quackenbush', pg_temp.u('0e'));
-- the leader's own things
update public.team_people set done = done || '{"crm":{"at":"2026-12-02","by":"Casimir Riverstone"}}', blocker = '{"note":"waiting","by":"Casimir Riverstone"}', carriers = carriers || '[{"name":"Foresters","by":"Casimir Riverstone"}]' where id = (select person from who where k = 'b2');
update public.team_path set done = done || '{"profile":{"by":"Casimir Riverstone"}}' where person_id = (select person from who where k = 'b2');
update public.team_tracker_settings set imports = '{"contracting":{"at":"2026-12-02","by":"Casimir Riverstone"}}' where team_id = pg_temp.t();
update public.team_path_files set by_name = 'Casimir Riverstone' where person_id = (select person from who where k = 'b2');
insert into public.leader_links (slug, team_id, leader_id) values ('casimir-riverstone', pg_temp.t(), pg_temp.u('0c'));
insert into public.recruit_hours (leader_id, week) values (pg_temp.u('0c'), '{"1":[["09:00","17:00"]]}');
insert into public.team_news (team_id, by_id, by_name, title, body, count_from) values (pg_temp.t(), pg_temp.u('0c'), 'Casimir Riverstone', 'Friday contest', 'Most sales wins', now());
insert into public.team_ai_call_consents (team_id, leader_id, what, how, words) values (pg_temp.t(), pg_temp.u('0c'), 'on', 'settings', 'You may call me');
insert into public.team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) select pg_temp.t(), 'whatsapp', 'msg' || k, cell, 'wa', 'Americo', 1200, now() from who where k in ('0e', '0a', 'b1');

-- ── before anyone leaves ──
create temp table was (k text primary key, v text);
insert into was select k, pg_temp.found(pg_temp.words(k)) from who where k like 'b%';
insert into was select 'ap', (select sum(ap)::text from public.team_deal_amounts(pg_temp.t()));
insert into was select 'cost', concat_ws(' ', (select sum(micros) from public.athena_usage), (select sum(micros) from public.team_ai_usage), (select sum(micros) from public.team_ai_calls), (select sum(micros) from public.athena_calls), (select sum(amount_cents) from public.lead_spend_charges));
create function pg_temp.counts() returns table (t text, n bigint) language plpgsql as $$
declare r record;
begin
  for r in select x.oid::regclass::text t from pg_class x where x.relkind = 'r' and x.relnamespace = 'public'::regnamespace order by 1 loop
    t := r.t; execute format('select count(*) from %s', r.t) into n; return next;
  end loop;
end; $$;
create temp table had as select * from pg_temp.counts();
insert into was select 'apps', (select count(*)::text from public.team_applications);
select ok(pg_temp.found(pg_temp.words(k)) <> '', 'b0 ' || k || ' is all over the database') from who where k like '0%';
select ok(not has_function_privilege(rl, f, 'execute'), 'b1 ' || rl || ' can''t run ' || f) from (values ('anon'), ('authenticated'), ('recruit')) a(rl), (values ('public.account_clear(public.profiles)'), ('public.account_clear_person(uuid,public.profiles,boolean)'), ('public.account_clear_application(uuid,uuid)'), ('public.account_files(uuid)'), ('public.account_sweep(uuid[],text)'), ('public.account_clear_logs(uuid)'), ('public.log_unnamed(text,jsonb)'), ('public.account_emails(uuid)'), ('public.account_email(uuid)'), ('public.account_gone_at(uuid)'), ('public.account_hide_numbers(uuid,text[],text[])'), ('public.account_cells(uuid)'), ('public.account_people(public.profiles)'), ('public.account_part(uuid,public.profiles)'), ('public.account_let_go(uuid,public.profiles,uuid[],text[],text[],text[])'), ('public.account_forget(public.profiles)'), ('public.account_number_back(uuid)'), ('public.account_quotes_gone()'), ('public.recruit_delete_files(uuid)'), ('public.account_gone_clear()')) b(f);

-- gone = what delete-account does: their files leave storage, then the account
create function pg_temp.gone(p text) returns jsonb language plpgsql as $$
declare v jsonb; f jsonb;
begin
  perform pg_temp.bot();
  f := public.account_files(pg_temp.u(p));
  perform pg_temp.owner();
  delete from storage.objects o using jsonb_array_elements(f) x where o.bucket_id = x ->> 'bucket' and o.name = x ->> 'path';
  perform pg_temp.bot();
  v := public.account_delete(pg_temp.u(p));
  perform pg_temp.owner();
  return v || jsonb_build_object('files', jsonb_array_length(f));
end; $$;

-- ── c. an agent who was a recruit ──
insert into r select 'e', pg_temp.gone('0e');
select is((select v ->> 'files' from r where k = 'e'), '4', 'c1 the certificate, the upload that never finished, the license photo and the screenshot');
select is(pg_temp.found(pg_temp.words('0e')), '', 'c2 nothing personal left in any table');
select is((select row(name, phone, email, npn, out, done, dates, carriers, sender_keys)::text from public.team_people where id = (select person from who where k = '0e')), '("Deleted user",,,,left,{},{},[],{})', 'c3 the team''s list says a deleted user left');
select is((select row(first_name, last_name, email, note, stage, status)::text from public.team_applications where id = (select app from who where k = '0e')), '(Deleted,User,deleted-' || pg_temp.u('0e') || '@deleted.invalid,,selling,invited)', 'c4 the application stays in the numbers, without who it was');
select is((select count(*) from public.team_people_log where person_id = (select person from who where k = '0e') and text = 'Called Deleted user, good talk'), 1::bigint, 'c5 the leader''s own note stays, without the name');
select is((select count(*) from public.team_path where user_id = pg_temp.u('0e')) + (select count(*) from public.recruit_checkins where person_id = (select person from who where k = '0e')) + (select count(*) from public.recruit_links where person_id = (select person from who where k = '0e')), 0::bigint, 'c6 answers, check-ins and links are gone');
select is((select who || ': ' || what from public.activity_log where person_id = (select person from who where k = '0e') order by id desc limit 1), 'Deleted user: Deleted their account', 'c6b their leaders can see why');
select is((public.account_delete(pg_temp.u('0e')) ->> 'already')::boolean, true, 'c7 a second try says it''s done');

-- ── d. an agent who never was one ──
insert into r select 'n', pg_temp.gone('0a');
select is((select v ->> 'files' from r where k = 'n'), '2', 'd1 the license photo and the screenshot');
select is(pg_temp.found(pg_temp.words('0a')), '', 'd2 nothing personal left');

-- ── e. a recruit ──
select pg_temp.bot();
insert into r select 'rf', public.account_files(pg_temp.u('0d'));
select pg_temp.owner();
select is(jsonb_array_length((select v from r where k = 'rf')), 2, 'e1 their file, and the one that never finished');
delete from storage.objects o using (select jsonb_array_elements(v) ->> 'path' p from r where k = 'rf') x where o.name = x.p;
select pg_temp.bot();
insert into r select 'rd', public.recruit_delete(pg_temp.u('0d'));
select pg_temp.owner();
select is(pg_temp.found('thad\.iron|2145550141|\(214\) 555-0141'), 'team_applications 1', 'e2 their email and phone are only on the application they sent, as they were told');
select is(pg_temp.found('zztag-r'), 'recruit_answers 1, team_applications 1', 'e3 nothing they typed is left, but that application');
select is((select name || ' ' || out from public.team_people where id = (select person from who where k = '0d')), 'Thaddeus Ironwood left', 'e4 their name stays on the list as someone who left');
select is((select count(*) from public.notifications where dedupe_key = 'recruit_deleted:' || pg_temp.u('0d')), 1::bigint, 'e5 their leader still hears about it');

-- ── f. a leader ──
insert into r select 'l', pg_temp.gone('0c');
select is(pg_temp.found(pg_temp.words('0c')), '', 'f1 nothing personal left');
select is((select count(*) from public.leader_links) + (select count(*) from public.recruit_hours), 0::bigint, 'f2 their public link and call hours are gone');
select is((select row(p.handler, w.made_by)::text from public.team_people p join public.team_path w on w.person_id = p.id where p.id = (select person from who where k = 'b2')), '(,)', 'f3 their recruit goes back to the team');
select is((select owner_id from public.recruit_calls where application_id = (select app from who where k = 'b2') and status = 'booked'), null, 'f4 and so does the call they had taken');
select is(public.my_path_me((select person from who where k = 'b2')) ->> 'leader', 'Olive', 'f5 the recruit''s page names someone who''s still here');
select is((select by_name from public.team_news), 'Deleted user', 'f6 the team keeps the announcement');
select is((select count(*) from public.team_ai_call_consents), 1::bigint, 'f7 the yes to being called stays: it''s proof');
select is((select answer || ' by ' || by_name from public.recruit_answers where application_id = (select app from who where k = 'b2')), 'Said zztag-s by Deleted user', 'f8 what the leader wrote down about someone else stays');

select is((select row(p.done -> 'crm' ->> 'by', p.blocker ->> 'note', p.carriers -> 1 ->> 'name', w.done -> 'profile' ->> 'by')::text from public.team_people p join public.team_path w on w.person_id = p.id where p.id = (select person from who where k = 'b2')), '("Deleted user",waiting,Foresters,"Deleted user")', 'f9 what they ticked for someone else stays ticked');

select is((select row(holder, offer_to, first, cls)::text from public.save_policies), '(,,Rosa,lapsed)', 'f10 a client someone took on to save goes back to the leader, still on the list');

-- ── g. nobody else lost anything ──
select is(pg_temp.found(pg_temp.words(k)), (select v from was where was.k = who.k), 'g1 ' || nm || ' has everything they had') from who where k in ('b1', 'b2', 'b3', 'b4');
select is((select sum(ap)::text from public.team_deal_amounts(pg_temp.t())), (select v from was where k = 'ap'), 'g2 the team''s sales total didn''t move');
select is(concat_ws(' ', (select sum(micros) from public.athena_usage), (select sum(micros) from public.team_ai_usage), (select sum(micros) from public.team_ai_calls), (select sum(micros) from public.athena_calls), (select sum(amount_cents) from public.lead_spend_charges)), (select v from was where k = 'cost'), 'g3 every dollar is still counted');
select is((select count(*)::text from public.team_applications), (select v from was where k = 'apps'), 'g4 the team''s recruiting numbers didn''t move');
select is((select string_agg(p.full_name || ' ' || w.ap::int, ', ' order by w.source_msg_id) from public.team_wins w join public.profiles p on p.id = public.team_sender_agent(w.team_id, w.sender_key) where w.source_msg_id in ('msg0e', 'msg0a')), 'Deleted user 1200, Deleted user 1200', 'g5 their WhatsApp deals count as they did, for "Deleted user"');
select is((select string_agg(h.t, ' ' order by h.t) from had h join pg_temp.counts() c on c.t = h.t where c.n < h.n), 'account_devices activity_log agent_blocked_days agent_calendar_calls agent_intro_seen agent_licenses agent_presence agent_setup_ticks agent_sms_senders agent_team_requests agent_upgrade_nudge app_arrival athena_actions athena_messages athena_people athena_todos bug_reports closer_followups direct_messages door_asks email_confirm_tokens leader_links licence_reviews messages notification_emails notification_pushes notifications path_turns payment_intake_addresses payment_intake_emails policy_messages push_devices recruit_answers recruit_checkins recruit_hours recruit_links team_ai_asks team_ai_call_prefs team_ai_messages team_ai_prefs team_ai_todos team_call_days team_own_asks team_path team_path_files team_people_log team_tracker_news training_progress va_presence va_training_video', 'g5b only these tables have fewer rows, every other one kept all of them');
select public.team_people_sync(pg_temp.t());
select is((select count(*) from public.team_people where team_id = pg_temp.t()), 7::bigint, 'g6 the list doesn''t grow them back');
select is(pg_temp.found('Quackenbush|Vanterpool'), '', 'g7 not even after the list fills itself again');

-- ── h. the switch: nobody outside the test team ──
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'authenticated', 'p1260_' || k || '@example.com', now(), '{"provider":"email","role":"agent"}', jsonb_build_object('full_name', 'Real Person' || k), now(), now() from (values ('c1'), ('c2')) x(k);
update public.app_settings set delete_clears_all = false;
insert into public.athena_todos (agent_id, text) select pg_temp.u(k), 'mine' from (values ('c1'), ('c2')) x(k);
insert into storage.objects (bucket_id, name) select 'licence-docs', pg_temp.u(k) || '/a.jpg' from (values ('c1'), ('c2')) x(k);
select is(pg_temp.gone('c1') ->> 'files', '0', 'h1 off: no files are asked for');
select is((select count(*) from public.athena_todos where agent_id = pg_temp.u('c1')), 1::bigint, 'h2 off: today''s delete, nothing more');
update public.app_settings set delete_clears_all = true;
insert into public.app_settings (id, delete_clears_all) select 1, true where not exists (select 1 from public.app_settings);
select is(pg_temp.gone('c2') ->> 'files', '1', 'h3 on: their files too');
select is((select count(*) from public.athena_todos where agent_id = pg_temp.u('c2')), 0::bigint, 'h4 on: everyone gets the full clean-up');
-- everyone else who can delete: a VA and an admin
insert into who (k, job, nm, em, ph, npn, tag) values ('d1', 'fulfillment', 'Wilhelmina Frostbite', 'wil.frost@example.com', '+12145550191', '20777888', 'zztag-v'), ('d2', 'admin', 'Montgomery Applewhite', 'mont.apple@example.com', '+12145550192', '20777999', 'zztag-m'), ('d3', 'agent', 'John Smithers', 'john.smithers@example.com', '+12145550193', '20777100', 'zztag-j');
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'authenticated', em, now(), jsonb_build_object('provider', 'email', 'role', job), jsonb_build_object('full_name', nm), now(), now() from who where k like 'd%';
update public.profiles p set phone = w.ph from who w where w.k like 'd%' and p.id = pg_temp.u(w.k);
insert into public.va_day_off_requests (va_id, off_date, reason) values (pg_temp.u('d1'), current_date + 5, 'Doctor zztag-v');
insert into public.fulfillment_time_entries (profile_id, clock_in, clock_out) values (pg_temp.u('d1'), now() - interval '8 hours', now());
insert into public.fulfillment_payouts (rep_id, period_start, period_end, amount_cents, paid_to) values (pg_temp.u('d1'), date_trunc('week', now())::date - 7, date_trunc('week', now())::date - 1, 40000, 'Bank 1234');
insert into public.fulfillment_payout_accounts (rep_id, stripe_account_id, bank_name, last4) values (pg_temp.u('d1'), 'acct_va', 'Frost Bank', '1234');
insert into public.fulfillment_cancels (rep_id, agent_id, client_name, agent_name, week_start, amount_cents) values (pg_temp.u('d1'), pg_temp.u('d3'), 'A Client', 'John Smithers', date_trunc('week', now())::date, 500);
insert into public.leads (business_name, contact_name, phone) values ('Lead', 'John Smithers', '+19725559999');
insert into public.notifications (profile_id, type, message, title) values (pg_temp.u('b1'), 'team_joined', 'x', 'John Smithers texted you back');
select is(pg_temp.gone('d1') ->> 'deleted', 'true', 'i1 a VA deletes');
select is(pg_temp.found(pg_temp.words('d1')), '', 'i2 nothing personal left, the reason for a day off included');
select is((select count(*) from public.fulfillment_time_entries where profile_id = pg_temp.u('d1')) + (select count(*) from public.fulfillment_payouts where rep_id = pg_temp.u('d1') and paid_to = 'Bank 1234'), 2::bigint, 'i3 their hours and pay stay for tax forms');
select is((select row(stripe_account_id, bank_name, last4)::text from public.fulfillment_payout_accounts where rep_id = pg_temp.u('d1')), '(acct_va,,)', 'i4 the payout account stays, the bank''s name doesn''t');
select is(pg_temp.gone('d2') ->> 'deleted', 'true', 'i5 an admin deletes');
select is(pg_temp.found(pg_temp.words('d2')), '', 'i6 nothing personal left');
select is(pg_temp.gone('d3') ->> 'deleted', 'true', 'i7 an agent whose name a lead shares deletes');
select is((select title from public.notifications where profile_id = pg_temp.u('b1') and title like '%texted you back'), 'John Smithers texted you back', 'i8 the lead with the same name keeps theirs');
select is((select agent_name from public.fulfillment_cancels where agent_id = pg_temp.u('d3')), 'Deleted user', 'i9 a VA''s paid cancel no longer names the agent');

update public.profiles set is_active = false where role = 'admin' and id <> pg_temp.u('b4');
select throws_ok(format('select public.account_delete(%L)', pg_temp.u('b4')), '42501', null, 'h5 the last admin is still refused');
insert into storage.objects (bucket_id, name) values ('bug-screenshots', pg_temp.u('b4') || '/a.png');
select is(public.account_files(pg_temp.u('b4')), '[]'::jsonb, 'h6 and keeps their files');

-- ── o. the leader who owns the team ──
insert into was select 'ap2', (select sum(ap)::text from public.team_deal_amounts(pg_temp.t()));
create function pg_temp.own(t text) returns text language sql immutable as $$ select regexp_replace(t, '(notification[a-z_]*|team_ai_[a-z]+) [0-9]+(, )?', '', 'g') $$;   -- the owner's own bells and Athena chats about him go with the owner
insert into was select 'left', pg_temp.own(pg_temp.found(pg_temp.words(k))) from who where k = 'b1';
insert into r select 'o', pg_temp.gone('b3');
select is(pg_temp.found(pg_temp.words('b3')), '', 'o1 nothing personal left');
select is((select row(name, active, leader_id = pg_temp.u('b3'))::text from public.agent_teams where id = pg_temp.t()), '("Test Crew",t,t)', 'o2 the team is still there and still on');
select is((select count(*) from public.agent_team_members where team_id = pg_temp.t()), 5::bigint, 'o3 with everyone who was on it');
select is((select sum(ap)::text from public.team_deal_amounts(pg_temp.t())), (select v from was where k = 'ap2'), 'o4 its sales total didn''t move');
select is(public.my_path_me((select person from who where k = 'b2')) ->> 'leader', 'Adria', 'o5 their recruit''s page never says Deleted. Nobody leads the team now, so the owner has them (P1300)');
select is(public.recruit_view((select person from who where k = 'b2'), false) #>> '{me,leader}', 'Adria Minford', 'o6 on any part of it');
select is(public.recruit_view((select person from who where k = 'b2'), false) #>> '{me,leader_phone}', null, 'o6b and the owner''s own phone isn''t on it');
select is(pg_temp.own(pg_temp.found(pg_temp.words('b1'))), (select v from was where k = 'left'), 'o7 their agent has everything they had');

-- ── k. the permanent records stay permanent ──
select throws_ok(q, '42501', null, 'k ' || q) from (values
  ('update public.policy_events set actor_name = ''Deleted user'' where actor_id = ' || quote_literal(pg_temp.u('b1'))),                -- not someone who's still here
  ('update public.policy_events set actor_name = ''Somebody else'' where actor_id = ' || quote_literal(pg_temp.u('0e'))),
  ('update public.policy_events set kind = ''cancelled'' where actor_id = ' || quote_literal(pg_temp.u('0e'))),
  ('delete from public.policy_events where actor_id = ' || quote_literal(pg_temp.u('0e'))),
  ('update public.admin_audit_log set new_values = ''{}'' where target_id = ' || quote_literal(pg_temp.u('0e'))),
  ('update public.admin_audit_log set action = ''none'' where target_id = ' || quote_literal(pg_temp.u('0e'))),
  ('delete from public.admin_audit_log where target_id = ' || quote_literal(pg_temp.u('0e')))) x(q);
select is((select count(*) from public.admin_audit_log where target_table = 'profiles' and target_id = pg_temp.u('0e')::text and new_values ->> 'role' = 'recruit'), 1::bigint, 'k8 the log still says the account was made, and as what');

-- ── j. finding a name ──
select is(public.account_unname(a, public.account_words(array[b])), c, 'j ' || a) from (values
  ('Gave Mark Lee the call', 'Mark Lee', 'Gave Deleted user the call'), ('Gave Mark Leeson the call', 'Mark Lee', 'Gave Mark Leeson the call'), ('MARK  LEE, again: mark lee.', 'Mark Lee', 'Deleted user, again: Deleted user.'),
  ('Ask Jo (JJ) O''Neil-Hart?', 'Jo (JJ) O''Neil-Hart', 'Ask Deleted user?'), ('José Núñez called', 'José Núñez', 'Deleted user called'), ('Text (214) 555-0111 or 214-555-0111 or +12145550111', '+12145550111', 'Text Deleted user or Deleted user or Deleted user'),
  ('Order 92145550111', '+12145550111', 'Order 92145550111'), ('nothing here', '', 'nothing here'), ('Deleted user left', 'Deleted user', 'Deleted user left')) x(a, b, c);
select is(public.account_unname('{"who":"Mark Lee","n":20777111,"list":["Mark Lee",{"npn":"20777111"}],"Mark Lee":true,"none":null}'::jsonb, public.account_words(array['Mark Lee', '20777111'])),
  '{"who":"Deleted user","n":20777111,"list":["Deleted user",{"npn":"Deleted user"}],"Mark Lee":true,"none":null}'::jsonb, 'j words inside saved cards, never a number or a key');

select * from finish();
rollback;
