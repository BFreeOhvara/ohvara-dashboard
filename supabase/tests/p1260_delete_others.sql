-- p1260_delete_others — pgTAP checks for 397: the ways a delete could hurt somebody else, fail, or leave something in a corner. Each one was found
-- by a reviewer who ran it against an earlier version.
-- RUN: `npm run test:sql -- supabase/tests/p1260_delete_others.sql` (PGlite, in memory). Never against live.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('a1261000-0000-4000-8000-0000000000' || k)::uuid $$;
create function pg_temp.t(n int) returns uuid language sql immutable as $$ select ('c1261000-0000-4000-8000-00000000000' || n)::uuid $$;   -- 1 = the test team, 2 = a real team
create function pg_temp.bot() returns void language sql as $$ select set_config('request.jwt.claims', '{"role":"service_role"}', true), set_config('role', 'service_role', true); $$;
create function pg_temp.owner() returns void language sql as $$ select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true); $$;
create function pg_temp.be(k text) returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', 'authenticated', 'session_id', pg_temp.u(k))::text, true), set_config('role', 'authenticated', true); $$;
create function pg_temp.mk(k text, nm text, team int default null, ph text default null, em text default null, job text default 'agent') returns void language plpgsql as $$
begin
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'authenticated', coalesce(em, 'p1261_' || k || '@example.com'), now(), jsonb_build_object('provider', 'email', 'role', job), jsonb_build_object('full_name', nm), now(), now());
  update profiles set full_name = nm, phone = ph where id = pg_temp.u(k);
  if team is not null then perform agent_team_put(pg_temp.u(k), pg_temp.t(team), 'admin', null); end if;
end; $$;
create function pg_temp.gone(k text) returns text language plpgsql as $$   -- 'ok', or what stopped it
declare v jsonb;
begin
  perform pg_temp.bot(); v := account_delete(pg_temp.u(k)); perform pg_temp.owner();
  return case when v ->> 'deleted' = 'true' then 'ok' else v::text end;
exception when others then perform pg_temp.owner(); return sqlerrm; end; $$;
create function pg_temp.person(k text, team int) returns uuid language sql as $$ select id from team_people where agent_id = pg_temp.u(k) and team_id = pg_temp.t(team) $$;

select pg_temp.mk('a1', 'Adria Minford', null, null, null, 'admin'); select pg_temp.mk('a2', 'Boris Seconde', null, null, null, 'admin');
select pg_temp.mk('b1', 'Olive Keeperson'); select pg_temp.mk('b2', 'Realia Leaderly');
insert into agent_team_settings (id) values (true) on conflict do nothing;
insert into app_settings (id) select 1 where not exists (select 1 from app_settings);
insert into agent_teams (id, name, leader_id, created_by, kind, status, active, is_test) values (pg_temp.t(1), 'Test Crew', pg_temp.u('b1'), pg_temp.u('b1'), 'house', 'active', true, true), (pg_temp.t(2), 'Real Crew', pg_temp.u('b2'), pg_temp.u('b2'), 'agency', 'active', true, false);
select agent_team_put(pg_temp.u('b1'), pg_temp.t(1), 'admin', null), agent_team_put(pg_temp.u('b2'), pg_temp.t(2), 'admin', null);
insert into team_tracker_settings (team_id, paths_on) values (pg_temp.t(1), true), (pg_temp.t(2), true) on conflict (team_id) do update set paths_on = true;
insert into team_ai (team_id, is_on, cfg) values (pg_temp.t(1), true, '{"tracker_notes":true}'), (pg_temp.t(2), true, '{}') on conflict (team_id) do update set is_on = true, cfg = excluded.cfg;

-- ── a. somebody else with a name like theirs ──
select pg_temp.mk('10', 'Daniel', 1); select pg_temp.mk('11', 'Daniel Cruz', 2); select pg_temp.mk('12', 'John Ashby', 1); select pg_temp.mk('13', 'John Ashby', 2); select pg_temp.mk('14', 'Team Leader', 1, '+12145551414'); select pg_temp.mk('15', 'Rhea Realagent', 2, '+12145551414'); select pg_temp.mk('16', 'Ann Smithson', 1);
insert into team_people (id, team_id, name, confirmed_by, done, carriers) values ('d1261000-0000-4000-8000-000000000001', pg_temp.t(2), 'Rita Recruit', 'Daniel Cruz', '{"crm":{"by":"John Ashby"}}', '[{"name":"Americo","by":"Daniel Cruz"}]');
select team_people_say('d1261000-0000-4000-8000-000000000001', null, 'John Ashby', 'note', 'Text Rhea at (214) 555-1414 today');
insert into activity_log (ref, at, kind, vis, team_id, who, what) values ('x1', now(), 'leader', 'team', pg_temp.t(2), 'Rita', 'Made a Team Leader'), ('x2', now(), 'leader', 'team', pg_temp.t(1), 'Olive', 'Made a Team Leader');
insert into leads (business_name, contact_name, phone) values ('L', 'Mary Ann Smithson', '+19725559999');
insert into notifications (profile_id, type, message, title) values (pg_temp.u('b1'), 'team_joined', 'x', 'Mary Ann Smithson wants a callback'), (pg_temp.u('b2'), 'team_joined', 'x', 'John Ashby is on your team');
select is(pg_temp.gone(k), 'ok', 'a0 ' || k || ' deletes') from (values ('10'), ('12'), ('14'), ('16')) x(k);
select is((select row(confirmed_by, done -> 'crm' ->> 'by', carriers -> 0 ->> 'by')::text from team_people where id = 'd1261000-0000-4000-8000-000000000001'), '("Daniel Cruz","John Ashby","Daniel Cruz")', 'a1 another team''s people keep their names');
select is((select by_name || ': ' || text from team_people_log where person_id = 'd1261000-0000-4000-8000-000000000001'), 'John Ashby: Text Rhea at (214) 555-1414 today', 'a2 a phone somebody else has stays in their note');
select is((select count(*) from activity_log where what = 'Made a Team Leader'), 2::bigint, 'a3 a name made of our own words changes nothing');
select is((select count(*) from notifications where title in ('Mary Ann Smithson wants a callback', 'John Ashby is on your team')), 2::bigint, 'a4 a name inside a longer one, or on another team, is left alone');

-- ── b. an email, phone or license number anyone can type on their own profile ──
select pg_temp.mk('20', 'Zed Vandal', 1);
insert into team_applications (id, team_id, first_name, last_name, email, phone, state, licensed, years, note, status) values ('f1261000-0000-4000-8000-000000000001', pg_temp.t(2), 'Victor', 'Victim', 'victor@example.com', '+12145557777', 'TX', true, '1-2', 'mine', 'pending');
select team_people_sync(pg_temp.t(2));
insert into recruit_calls (application_id, team_id, starts_at, owner_id) values ('f1261000-0000-4000-8000-000000000001', pg_temp.t(2), now() + interval '1 day', pg_temp.u('b2'));
insert into rep_invites (token, role, created_by, invited_email, invited_phone, prefill) values ('t-victor', 'agent', pg_temp.u('a1'), 'victor@example.com', '+12145557777', '{"first_name":"Victor"}');
insert into team_people (team_id, name, phone, npn) values (pg_temp.t(1), 'Nora Notme', '+12145557777', '20881111');
select pg_temp.be('20');
update profiles set email = 'victor@example.com', phone = '+12145557777' where id = pg_temp.u('20');
select pg_temp.owner();
update profiles set npn = '20881111' where id = pg_temp.u('20');
select is(pg_temp.gone('20'), 'ok', 'b0 they delete with somebody else''s email, phone and NPN typed in');
select is((select row(first_name, status, note, (select status from recruit_calls c where c.application_id = a.id))::text from team_applications a where id = 'f1261000-0000-4000-8000-000000000001'), '(Victor,pending,mine,booked)', 'b1 the other person''s application and call are untouched');
select is((select row(invited_email, invited_phone, prefill is not null)::text from rep_invites where token = 't-victor'), '(victor@example.com,+12145557777,t)', 'b2 and their invite');
select is((select row(phone, npn, out)::text from team_people where name = 'Nora Notme'), '(+12145557777,20881111,)', 'b3 and someone on their own team');

-- ── c. nobody gets stuck ──
select pg_temp.mk('30', 'Was Fulfil', null, null, null, 'fulfillment');
insert into va_day_off_requests (va_id, off_date, reason) values (pg_temp.u('30'), current_date + 4, 'Wedding');
update profiles set role = 'agent' where id = pg_temp.u('30'); select agent_team_put(pg_temp.u('30'), pg_temp.t(1), 'admin', null);
select is(pg_temp.gone('30'), 'ok', 'c1 a VA who became an agent can delete');
select is((select count(*) from va_day_off_requests where va_id = pg_temp.u('30')), 0::bigint, 'c2 and the reason for the day off goes');
select pg_temp.mk('31', 'Amy Chenn', 1);
insert into team_people (id, team_id, name) values ('d1261000-0000-4000-8000-000000000031', pg_temp.t(1), 'Longa Notes');
insert into team_applications (id, team_id, first_name, last_name, email, phone, state, licensed) values ('f1261000-0000-4000-8000-000000000031', pg_temp.t(1), 'Longa', 'Notes', 'longa@example.com', '+12145553131', 'TX', false);
insert into team_people_log (person_id, kind, text) values ('d1261000-0000-4000-8000-000000000031', 'note', rpad('Amy Chenn ', 1100, 'x'));
insert into team_application_log (application_id, kind, note) values ('f1261000-0000-4000-8000-000000000031', 'note', rpad('Amy Chenn ', 1000, 'x'));
insert into team_ai_messages (team_id, leader_id, role, text) values (pg_temp.t(1), pg_temp.u('b1'), 'athena', rpad('Amy Chenn ', 4000, 'x'));
insert into athena_messages (agent_id, role, text) values (pg_temp.u('b1'), 'athena', rpad('Amy Chenn ', 4000, 'x'));
insert into lead_spend_charges (agent_id, week_start, kind, amount_cents, key, status, note) values (pg_temp.u('31'), date_trunc('week', now())::date, 'dialer_month', 100, 'c31', 'paid', rpad('Amy Chenn: ', 300, 'x'));
insert into deedstone_numbers (phone, label, agent_id) values ('+19725553131', rpad('Team line: Amy Chenn', 60, 'x'), pg_temp.u('31'));
select is(pg_temp.gone('31'), 'ok', 'c3 notes that were already full don''t stop a delete');
select is((select count(*) from team_people_log where text ~ 'Amy Chenn') + (select count(*) from team_application_log where note ~ 'Amy Chenn') + (select count(*) from athena_messages where text ~ 'Amy Chenn') + (select count(*) from lead_spend_charges where note ~ 'Amy Chenn'), 0::bigint, 'c4 and the name is off them');
select pg_temp.mk('32', '🦊 (JJ) O''Neil-[Hart] $1\', 1); select pg_temp.mk('33', 'X', 1); select pg_temp.mk('34', repeat('Long Name ', 400), 1); select pg_temp.mk('35', 'No Team');
update profiles set full_name = '' where id = pg_temp.u('33');
select is(pg_temp.gone(k), 'ok', 'c5 odd, empty and endless names delete: ' || k) from (values ('32'), ('33'), ('34'), ('35')) x(k);

-- ── d. WhatsApp deals ──
select pg_temp.mk('40', 'Al Samephone', 1, '+12145554040'); select pg_temp.mk('41', 'Bea Sellerton', 1, '+12145554040');
insert into team_wa_senders (team_id, sender_key, wa_name) values (pg_temp.t(1), '+12145554040', 'Bea');
insert into team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) values (pg_temp.t(1), 'whatsapp', 'm40', '+12145554040', 'Bea', 'Americo', 1200, now());
select is(pg_temp.gone('40'), 'ok', 'd0 one of two people with the same phone deletes');
select is((select string_agg((select full_name from profiles where id = s.agent), ',') from team_sales_all(pg_temp.t(1)) s where s.ap = 1200), 'Bea Sellerton', 'd1 the other''s sale stays theirs');
create function pg_temp.wa(k text, nm text, ph text, how text) returns bigint language plpgsql as $$   -- how many rows the list has for them after they delete and it fills itself again
begin
  perform pg_temp.mk(k, nm, 1, ph);
  insert into team_wa_senders (team_id, sender_key, wa_name, real_name) values (pg_temp.t(1), ph, split_part(nm, ' ', 1), nm);
  insert into team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) values (pg_temp.t(1), 'whatsapp', 'm' || k, ph, nm, 'Americo', 900, now());
  perform team_people_sync(pg_temp.t(1));
  if how = 'left' then perform agent_team_put(pg_temp.u(k), null, 'admin', null); elsif how = 'moved' then perform agent_team_put(pg_temp.u(k), pg_temp.t(2), 'admin', null); end if;
  update app_settings set delete_clears_all = true;
  if pg_temp.gone(k) <> 'ok' then return -1; end if;
  update app_settings set delete_clears_all = false;
  if how = 'removed after' then perform agent_team_put(pg_temp.u(k), null, 'admin', null); end if;
  perform team_people_sync(pg_temp.t(1)); perform team_people_sync(pg_temp.t(2));
  return (select count(*) from team_people where name = nm or phone = ph or ph = any(sender_keys));
end; $$;
select is(pg_temp.wa(k, nm, ph, how), 0::bigint, 'd2 the list doesn''t grow them back: ' || how) from (values ('42', 'Wanda Stays', '+12145554042', 'on the team'), ('43', 'Wendy Leaves', '+12145554043', 'left'), ('44', 'Willa Moves', '+12145554044', 'moved'), ('45', 'Wilma Removed', '+12145554045', 'removed after')) x(k, nm, ph, how);
select is((select count(*) from team_wins where ap = 900), 4::bigint, 'd3 and their deals are all still there');

-- ── e. bells ──
select pg_temp.mk('50', 'Quiet Quentin', 1); select pg_temp.mk('51', 'Writer Wallis', 1);
insert into notifications (profile_id, type, message, title, dedupe_key) values (pg_temp.u('b2'), 'message', 'x', 'Somebody Else', 'dm:' || gen_random_uuid()), (pg_temp.u('a1'), 'bug_report', 'x', 'Bug report from Somebody Else', 'bug:' || gen_random_uuid());
insert into direct_messages (agent_id, sender_id, sender_name, sender_role, body) values (pg_temp.u('51'), pg_temp.u('51'), 'Writer Wallis', 'agent', 'my private words');
insert into team_people (id, team_id, name, step, blocker) values ('d1261000-0000-4000-8000-000000000050', pg_temp.t(1), 'Samantha Stayput', 'studying', '{"note":"Waiting on Writer Wallis","by":"Writer Wallis"}');
select ok(exists (select 1 from notifications where detail ~ 'my private words'), 'e0 an admin''s bell quotes a message');
delete from team_tracker_news;
select is(pg_temp.gone(k), 'ok', 'e1 ' || k || ' deletes') from (values ('50'), ('51')) x(k);
select is((select count(*) from notifications where title ~ 'Somebody Else'), 2::bigint, 'e2 nobody loses a bell about someone else''s message');
select is((select count(*) from notifications where detail ~ 'my private words'), 0::bigint, 'e3 the bell that quoted theirs is gone');
select is((select count(*) from team_tracker_news), 0::bigint, 'e4 leaders hear no "is stuck" and no "was taken off the list" from it');
select is((select blocker ->> 'note' || ' / ' || (blocker ->> 'by') from team_people where id = 'd1261000-0000-4000-8000-000000000050'), 'Waiting on Writer Wallis / Deleted user', 'e5 a note someone typed stays as they typed it, who ticked it doesn''t');

-- ── f. applications ──
select pg_temp.mk('60', 'Hired Harlow', 1, null, 'harlow@example.com'); select pg_temp.mk('61', 'Asked Ashton', 2, null, 'ashton@example.com'); select pg_temp.mk('62', 'Leaderly Slugworth', 1);
insert into team_applications (id, team_id, first_name, last_name, email, phone, state, licensed, status, stage, source, utm) values
  ('f1261000-0000-4000-8000-000000000060', pg_temp.t(1), 'Hired', 'Harlow', 'harlow@example.com', '+12145556060', 'TX', false, 'invited', 'joined', '/join/leaderly-slugworth', '{"source":"Leaderly''s link","landing":"/join/leaderly-slugworth"}'),
  ('f1261000-0000-4000-8000-000000000062', pg_temp.t(1), 'Other', 'Applicant', 'other@example.com', '+12145556262', 'TX', false, 'pending', 'new', '/join/leaderly-slugworth', '{"source":"Leaderly''s link","landing":"/join/leaderly-slugworth"}');
select team_people_sync(pg_temp.t(1));
insert into leader_links (slug, team_id, leader_id) values ('leaderly-slugworth', pg_temp.t(1), pg_temp.u('62'));
insert into recruit_calls (application_id, team_id, starts_at, owner_id) values ('f1261000-0000-4000-8000-000000000060', pg_temp.t(1), now() + interval '1 day', pg_temp.u('b1'));
insert into team_application_log (application_id, by_name, kind, note) values ('f1261000-0000-4000-8000-000000000060', 'Zzz Typed', 'note', 'Signed up with Leaderly''s link. Typed the name Harley Q. Typed the phone +12145550000');
-- applied before having an account, never tied to it: the list row only has their email
insert into team_people (id, team_id, name, email, phone, npn) values ('d1261000-0000-4000-8000-000000000061', pg_temp.t(1), 'Ashton A. Asked', 'ashton@example.com', '+12145556161', '20666161');
update app_settings set delete_clears_all = true;
select is(pg_temp.gone(k), 'ok', 'f0 ' || k || ' deletes') from (values ('60'), ('61'), ('62')) x(k);
update app_settings set delete_clears_all = false;
select is((select status from recruit_calls where application_id = 'f1261000-0000-4000-8000-000000000060'), 'canceled', 'f1 nobody is told to call someone who deleted, let in or not');
select is((select string_agg(note, '|') from team_application_log where application_id = 'f1261000-0000-4000-8000-000000000060' and note is not null), 'Signed up with Leaderly''s link', 'f2 what they typed in the form is off the history');
select is((select row(name, email, phone, npn, out)::text from team_people where id = 'd1261000-0000-4000-8000-000000000061'), '("Deleted user",,,,left)', 'f3 a list row that only had their sign-in email is cleared too');
select is((select row(first_name, source, utm ->> 'landing')::text from team_applications where id = 'f1261000-0000-4000-8000-000000000062'), '(Other,/join/deleted-user,/join/deleted-user)', 'f4 a leader''s name is off the link other people signed up with, and they keep their application');

-- ── g. corners a name or a number was copied into ──
select pg_temp.mk('70', 'Corner Cornelia', 1, '+12145557070'); select pg_temp.mk('71', 'Mentor Mireille', 1, '+12145557171');
update agent_team_members set role = 'leader' where agent_id = pg_temp.u('71');
update profiles set npn = '20777071' where id = pg_temp.u('71');
insert into agent_teams (id, name, leader_id, kind, status, active, npn) values (pg_temp.t(3), 'Mireille Agency', pg_temp.u('71'), 'agency', 'ended', false, '20777071'), (pg_temp.t(4), 'Mireille Two', pg_temp.u('71'), 'agency', 'ended', false, '20999999');
insert into deedstone_agent_lines (agent_id, call_phone) values (pg_temp.u('70'), '+12145557070'), (pg_temp.u('71'), '+12145557171') on conflict (agent_id) do update set call_phone = excluded.call_phone;
insert into agent_billing_plans (agent_id, card_label, to_paid) values (pg_temp.u('70'), 'Visa 4242', '{"device":"Chrome on Windows","monthly_cents":100}') on conflict (agent_id) do update set card_label = excluded.card_label, to_paid = excluded.to_paid;
insert into ghl_campaign_agents (campaign_id, campaign_name, agent_id) values ('camp70', 'Corner Cornelia - Kinward', pg_temp.u('70'));
insert into meta_ads_log (agent_id, kind, ok, detail) values (pg_temp.u('70'), 'campaign_saved', true, 'Corner Cornelia - Kinward · camp70');
insert into activity_log (ref, at, kind, vis, team_id, subject_id, who, what) values ('wa:x:+12145557070:1', now(), 'linked', 'team', pg_temp.t(1), pg_temp.u('70'), 'A teammate', 'WhatsApp name linked: Corner C');
insert into activity_log (ref, at, kind, vis, agent_id, who, what) values ('athena:70', now(), 'athena', 'agent', pg_temp.u('70'), 'To-do', 'Added: pick up my kids');
insert into athena_messages (agent_id, role, text, cards) values (pg_temp.u('b1'), 'athena', 'Corner Cornelia: (214) 555-7070', '[{"phone":"+12145557070"}]');
insert into team_ai_calls (team_id, direction, day, from_phone, outcome, status) values (null, 'in', current_date, '+12145557070', 'refused', 'done');
insert into rep_invites (token, role, created_by, invited_phone, prefill) values ('t-text', 'agent', pg_temp.u('a1'), '+12145557070', '{"first_name":"Cornelia"}');
select team_people_sync(pg_temp.t(1));
insert into door_asks (team_id, key, name, npn, options) values (pg_temp.t(1), 'k70', 'CORNELIA, CORNER', '20123123', array[pg_temp.person('70', 1), 'd1261000-0000-4000-8000-000000000050']);
insert into team_people (id, team_id, name, done, blocker) values ('d1261000-0000-4000-8000-000000000071', pg_temp.t(1), 'Mentee Moss', '{"crm":{"by":"Mentor Mireille"}}', null);
insert into recruit_checkins (person_id, on_day, said, by_name) values ('d1261000-0000-4000-8000-000000000071', current_date, 'finished', 'Mentor Mireille');
insert into team_people_log (person_id, by_name, kind, text) values ('d1261000-0000-4000-8000-000000000071', 'Mentor Mireille', 'note', 'Filled in the address');
insert into activity_log (ref, at, kind, vis, team_id, who, what, actor_name, meta) values ('m71', now(), 'tracker_step', 'team', pg_temp.t(1), 'Mentee Moss', 'Filled in', 'Mentor Mireille', jsonb_build_object('said', 'he passed, I asked his mom', 'said_by', pg_temp.u('71')));
insert into team_ai_asks (team_id, ask_key, person_id, ask, asked_on, said, said_by, status) values (pg_temp.t(1), 'k71', 'd1261000-0000-4000-8000-000000000071', '{}', current_date, 'he passed, I asked his mom', pg_temp.u('71'), 'answered');
insert into door_runs (team_id, kind, run, day, status, before) values (pg_temp.t(1), 'contracting', 'run-71', current_date, 'saved', '[{"p":"d1261000-0000-4000-8000-000000000071","b":{"carriers":[{"by":"Mentor Mireille"}]}}]');
select is(pg_temp.gone(k), 'ok', 'g0 ' || k || ' deletes') from (values ('70'), ('71')) x(k);
create function pg_temp.hits(re text) returns text language plpgsql as $$
declare r record; c bigint; o text := '';
begin
  for r in select x.oid::regclass::text t from pg_class x where x.relkind = 'r' and x.relnamespace = 'public'::regnamespace order by 1 loop
    execute format('select count(*) from %s z where z::text ~* $1', r.t) into c using re; if c > 0 then o := o || r.t || ' ' || c || ', '; end if;
  end loop; return o;
end; $$;
select is(pg_temp.hits('Corner\s+Cornelia|2145557070|555-7070|CORNELIA, CORNER|Chrome on Windows|pick up my kids'), '', 'g1 an agent: ads, bills, Athena''s answers to a leader, a refused call, a text invite, Eterna''s open question');
select is(pg_temp.hits('Mentor Mireille|2145557171|asked his mom|20777071'), '', 'g2 a leader: every "by", their answers to Athena, the team''s license number when it''s their own');
select is((select npn from agent_teams where id = pg_temp.t(4)), '20999999', 'g3 an agency''s own license number stays the agency''s');
select is((select done -> 'crm' ->> 'by' from team_people where id = 'd1261000-0000-4000-8000-000000000071'), 'Deleted user', 'g4 what they ticked for someone else stays ticked');
select is((select count(*) from admin_audit_log where concat_ws(' ', old_values, new_values) ~ 'Cornelia|2145557070'), 0::bigint, 'g5 clearing an invite or an ad puts no new copy in the admin log');
select ok(exists (select 1 from admin_audit_log where target_table = 'rep_invites' and new_values = '{"cleared":true}'), 'g6 the log says it was cleared');

-- a VA's reason for a day off, in an admin's bell; an agent whose name a lead has, in a bell that is about her by id
select pg_temp.mk('72', 'Vanya Vacation', null, null, null, 'fulfillment'); select pg_temp.mk('73', 'Shared Shirley', 1);
insert into leads (business_name, contact_name, phone) values ('L', 'Shared Shirley', '+19725557373');
insert into va_day_off_requests (id, va_id, off_date, reason) values ('0ff00000-0000-4000-8000-000000000072', pg_temp.u('72'), current_date + 6, 'zzdoctor visit');
insert into notifications (id, profile_id, type, message, title, detail, dedupe_key, data) values ('b3110000-0000-4000-8000-000000000072', pg_temp.u('a1'), 'va_day_off_requested', 'x', 'Vanya Vacation booked a day off', 'Fri · zzdoctor visit', 'dayoff-ask:0ff00000-0000-4000-8000-000000000072', '{}'),
  ('b3110000-0000-4000-8000-000000000073', pg_temp.u('a1'), 'agent_ready', 'x', 'New agent ready: Shared Shirley', null, 'ready:' || pg_temp.u('73'), jsonb_build_object('agent_id', pg_temp.u('73'))), ('b3110000-0000-4000-8000-000000000074', pg_temp.u('b1'), 'team_joined', 'x', 'Shared Shirley texted you back', null, 'l1', '{}');
insert into notification_emails (profile_id, type, notification_id, dedupe_key, subject, body) values (pg_temp.u('a1'), 'agent_ready', 'b3110000-0000-4000-8000-000000000073', 'n73', 'New agent ready: Shared Shirley', 'x');
update app_settings set delete_clears_all = true;
select is(pg_temp.gone(k), 'ok', 'g7 ' || k || ' deletes') from (values ('72'), ('73')) x(k);
update app_settings set delete_clears_all = false;
select is(pg_temp.hits('zzdoctor|Vanya Vacation'), '', 'g8 a VA: the reason for a day off is out of the admin''s bell too');
select is((select string_agg(title, ' | ' order by title) from notifications where id::text like 'b3110000%') || ' | ' || (select subject from notification_emails where dedupe_key = 'n73'), 'New agent ready: Deleted user | Shared Shirley texted you back | New agent ready: Deleted user', 'g9 a name a lead has comes off what''s about the agent, and stays on what''s about the lead');

-- ── k. what the second look found ──
-- an admin, and a leader who had already left the team: their name on other people's steps and in leaders' bells
select pg_temp.mk('c1', 'Adelaide Boardman', null, null, null, 'admin'); select pg_temp.mk('c2', 'Former Leaderson', 1); select pg_temp.mk('c3', 'Offered Ophelia', 1);
insert into agent_teams (id, name, leader_id, kind, status, active, npn) values (pg_temp.t(5), 'Former Agency', pg_temp.u('c2'), 'agency', 'ended', false, '20888086');   -- no license number on the profile: this one is theirs
insert into team_people (id, team_id, name, step, done, blocker, confirmed_at, confirmed_by) values
  ('d1261000-0000-4000-8000-0000000000c1', pg_temp.t(1), 'Pupil Penrose', 'studying', '{"crm":{"at":"2026-12-01T10:00:00+00:00","by":"Adelaide Boardman"},"profile":{"at":"2026-12-02T10:00:00+00:00","by":"Former Leaderson"}}', '{"note":"Waiting on a date","by":"Former Leaderson","at":"2026-12-02"}', '2026-12-01T10:00:00Z', 'Adelaide Boardman');
insert into recruit_checkins (person_id, on_day, said, by_name) values ('d1261000-0000-4000-8000-0000000000c1', current_date, 'finished', 'Adelaide Boardman');
insert into door_runs (team_id, kind, run, day, status, prev_import) values (pg_temp.t(1), 'contracting', 'run-c1', current_date, 'saved', '{"at":"2026-12-01T10:00:00+00:00","by":"Adelaide Boardman"}');
insert into team_own_asks (person_id, ask_key, team_id, ask, status, said, said_at, back) select p.id, 'crm', p.team_id, '{"key":"crm"}', 'answered', 'I have it', now(), jsonb_build_object('before', team_own_snap(p.id), 'after', team_own_snap(p.id)) from team_people p where p.id = 'd1261000-0000-4000-8000-0000000000c1';
insert into team_ai_actions (team_id, leader_id, person_id, kind, payload, before, after) select p.team_id, pg_temp.u('b1'), p.id, 'change', '{}', team_ai_snap(p.id), team_ai_snap(p.id) from team_people p where p.id = 'd1261000-0000-4000-8000-0000000000c1';
insert into notifications (profile_id, type, message, title, detail) values (pg_temp.u('b1'), 'tracker_move', 'Adelaide Boardman gave you Pupil Penrose', 'Adelaide Boardman gave you Pupil Penrose', null), (pg_temp.u('b1'), 'tracker_move', 'Former Leaderson gave you Pupil Penrose', 'Former Leaderson gave you Pupil Penrose', null);
insert into save_policies (id, team_id, person_id, key, first, last1, carrier, cls, cls_on) values ('5a000000-0000-4000-8000-0000000000c1', pg_temp.t(1), 'd1261000-0000-4000-8000-0000000000c1', 'k-c1', 'Client', 'C', 'Aetna', 'missed', current_date);
insert into save_log (item_id, act, note, by_id) values ('5a000000-0000-4000-8000-0000000000c1', 'offer', 'Offered Ophelia', pg_temp.u('b1')), ('5a000000-0000-4000-8000-0000000000c1', 'note', 'Offered Ophelia', pg_temp.u('b1'));
select agent_team_put(pg_temp.u('c2'), pg_temp.t(2), 'admin', null);      -- left the test team for a real one
select is((select count(*) from agent_team_members where agent_id = pg_temp.u('c2') and team_id = pg_temp.t(1)), 0::bigint, 'k0 the leader is off that team');
update app_settings set delete_clears_all = true;
select is(pg_temp.gone(k), 'ok', 'k1 ' || k || ' deletes') from (values ('c1'), ('c2'), ('c3')) x(k);
update app_settings set delete_clears_all = false;
select is(pg_temp.hits('Adelaide Boardman|Former Leaderson|20888086'), '', 'k2 an admin, and a leader who left the team first: every "by", the undo copies, their leaders'' bells, a team''s license number');
select is((select string_agg(act || ' ' || note, ', ' order by id) from save_log where item_id = '5a000000-0000-4000-8000-0000000000c1'), 'offer Deleted user, note Offered Ophelia', 'k3 who a client was offered to; a note a leader typed stays');
select ok((select team_own_snap(q.person_id) - 'c' = (q.back -> 'after') - 'c' from team_own_asks q where q.person_id = 'd1261000-0000-4000-8000-0000000000c1'), 'k4 the recruit''s own Undo still works');

-- two teammates with one name: only what is theirs by id
select pg_temp.mk('c4', 'Twin Tabitha', 1); select pg_temp.mk('c5', 'Twin Tabitha', 1);
insert into team_people (id, team_id, name, done, confirmed_at, confirmed_by) values ('d1261000-0000-4000-8000-0000000000c4', pg_temp.t(1), 'Pupil Porter', jsonb_build_object('crm', jsonb_build_object('at', timestamptz '2026-12-03 10:00:00+00', 'by', 'Twin Tabitha'), 'profile', jsonb_build_object('at', timestamptz '2026-12-04 10:00:00+00', 'by', 'Twin Tabitha')), '2026-12-03 10:00:00+00', 'Twin Tabitha');
insert into team_people_log (person_id, at, by_id, by_name, kind, text) values ('d1261000-0000-4000-8000-0000000000c4', '2026-12-03 10:00:00+00', pg_temp.u('c4'), 'Twin Tabitha', 'step', 'Ticked'), ('d1261000-0000-4000-8000-0000000000c4', '2026-12-04 10:00:00+00', pg_temp.u('c5'), 'Twin Tabitha', 'step', 'Ticked');
insert into team_applications (id, team_id, first_name, last_name, email, phone, state, licensed, status, stage) values ('f1261000-0000-4000-8000-0000000000c4', pg_temp.t(1), 'Porter', 'Pupil', 'pp@example.com', '+12145558484', 'TX', false, 'pending', 'new');
insert into team_application_log (application_id, by_id, by_name, kind, note) values ('f1261000-0000-4000-8000-0000000000c4', pg_temp.u('c4'), 'Twin Tabitha', 'call', 'Twin Tabitha took the call'), ('f1261000-0000-4000-8000-0000000000c4', pg_temp.u('c5'), 'Twin Tabitha', 'call', 'Twin Tabitha took the call');
select is(pg_temp.gone('c4'), 'ok', 'k5 one of the two deletes');
select is((select row(done -> 'crm' ->> 'by', done -> 'profile' ->> 'by', confirmed_by)::text from team_people where id = 'd1261000-0000-4000-8000-0000000000c4'), '("Deleted user","Twin Tabitha","Deleted user")', 'k6 her steps lose the name, her teammate''s keep it');
select is((select string_agg(by_name || ': ' || note, ' | ' order by id) from team_application_log where application_id = 'f1261000-0000-4000-8000-0000000000c4' and kind = 'call'), 'Deleted user: Deleted user took the call | Twin Tabitha: Twin Tabitha took the call', 'k7 and so do the calls they took');

-- changed their name first: a bell still quotes them under the old one
select pg_temp.mk('c6', 'Before Beatrix', 1);
insert into direct_messages (agent_id, sender_id, sender_name, sender_role, body) values (pg_temp.u('c6'), pg_temp.u('c6'), 'Before Beatrix', 'agent', 'zzquoted in a chat');
insert into bug_reports (reporter_id, description) values (pg_temp.u('c6'), 'zzquoted in a bug report');
select ok((select count(*) from notifications where concat_ws(' ', message, title, detail) ~ 'zzquoted') >= 2, 'k8 an admin''s bells quote both');
update profiles set full_name = 'After Alma' where id = pg_temp.u('c6');
select is(pg_temp.gone('c6'), 'ok', 'k9 deletes');
select is(pg_temp.hits('zzquoted'), '', 'k10 both quotes are gone');

-- a very short "I'm stuck", and a sign-up line under another name
select pg_temp.mk('c7', 'Shorty Shaw', 1); select team_people_sync(pg_temp.t(1));
insert into team_people_log (person_id, by_name, kind, text) select pg_temp.person('c7', 1), n, 'note', x from (values ('Shorty (their page)', 'I''m stuck: cancer'), ('Zed Zzalias', 'Signed up with Olive''s link. Typed the name Zed Zzalias. Typed the phone +12145558787')) v(n, x);
insert into notifications (profile_id, type, message, title, detail) values (pg_temp.u('b1'), 'tracker_day', 'x', '2 updates', 'Shorty is stuck: cancer. Rhea tests tomorrow.'), (pg_temp.u('b1'), 'tracker_day', 'x', '1 update', 'Rhea is stuck: cancer.');
insert into rep_invites (token, role, created_by, channel, invited_phone, prefill, used_by, used_at) values ('t-c7a', 'agent', pg_temp.u('a1'), 'sms', '+12145558788', null, pg_temp.u('c7'), now()), ('t-c7b', 'agent', pg_temp.u('a1'), 'sms', '+12145558788', '{"first":"Shorty","last":"Shaw"}', null, null), ('t-c7c', 'agent', pg_temp.u('a1'), 'sms', '+12145558788', '{"first":"Spouse","last":"Shaw"}', null, null);
select is(pg_temp.gone('c7'), 'ok', 'k11 deletes');
select is(pg_temp.hits('Shorty|Zzalias|2145558787'), '', 'k12 neither is left');
select is((select string_agg(detail, ' | ' order by detail) from notifications where detail ~ 'cancer'), 'Rhea is stuck: cancer.', 'k13 somebody else''s stays');
select is((select string_agg(token || ' ' || (invited_phone is null), ', ' order by token) from rep_invites where token like 't-c7%'), 't-c7a true, t-c7b true, t-c7c false', 'k14 an invite they never opened goes, one for somebody else on the same phone stays');

-- ── h. a tab still open somewhere else ──
insert into auth.sessions (id, user_id) values (pg_temp.u('70'), pg_temp.u('70'));
select pg_temp.be('70');
select is(device_sign_in('web', 'Chrome on Windows', 'America/Chicago') ->> 'ok', 'false', 'h1 it can''t write the device down again');
select pg_temp.owner();
select is((select count(*) from account_devices where user_id = pg_temp.u('70')), 0::bigint, 'h2 nothing written');

-- ── i. recruits: a test one, a real one, and an agent put back to recruit ──
create function pg_temp.rec(k text, nm text, team int, em text) returns uuid language plpgsql as $$
declare pid uuid := gen_random_uuid();
begin
  insert into team_people (id, team_id, name, step, phone, email, handler) values (pid, pg_temp.t(team), nm, 'studying', '+1214555' || k || k, em, pg_temp.u('b' || team));
  insert into team_path (person_id, team_id, token, email) values (pid, pg_temp.t(team), encode(extensions.gen_random_bytes(32), 'hex'), em);
  insert into pending_signups (email, role) values (em, 'recruit');
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'recruit', em, now(), '{}', '{}', now(), now());
  perform recruit_account(pid, pg_temp.u(k));
  insert into rep_invites (token, role, created_by, invited_email) values ('ti' || k, 'agent', pg_temp.u('a1'), em);
  insert into account_devices (user_id, session_id, kind, label) values (pg_temp.u(k), gen_random_uuid(), 'web', 'Phone of ' || nm);
  insert into team_ai_asks (team_id, ask_key, person_id, ask, asked_on) values (pg_temp.t(team), 'r' || k, pid, '{}', current_date);
  insert into team_ai_messages (team_id, leader_id, role, text) values (pg_temp.t(team), pg_temp.u('b' || team), 'athena', nm || ' is at ' || em);
  insert into team_wa_senders (team_id, sender_key, wa_name, real_name) values (pg_temp.t(team), '+1214555' || k || k, 'wa', nm);
  perform team_people_say(pid, null, split_part(nm, ' ', 1) || ' (their page)', 'note', 'I''m stuck: my car broke down again');
  insert into notifications (profile_id, type, message, title, detail) values (pg_temp.u('b' || team), 'tracker_stuck', 'Today', 'Your team today', split_part(nm, ' ', 1) || ' is stuck: my car broke down again');
  return pid;
end; $$;
create function pg_temp.rdel(k text) returns text language plpgsql as $$ declare v jsonb; begin perform pg_temp.bot(); v := recruit_delete(pg_temp.u(k)); perform pg_temp.owner(); return v ->> 'ok'; exception when others then perform pg_temp.owner(); return sqlerrm; end; $$;
create temp table rec as select '80' k, pg_temp.rec('80', 'Testa Recruitson', 1, 'testa@example.com') id union all select '81', pg_temp.rec('81', 'Reala Recruitson', 2, 'reala@example.com');
select team_people_sync(pg_temp.t(1)), team_people_sync(pg_temp.t(2));
insert into storage.objects (bucket_id, name) values ('licence-docs', pg_temp.u('80') || '/x.jpg'), ('avatars', pg_temp.u('80') || '/me.jpg'), ('avatars', pg_temp.u('81') || '/me.jpg');
select is(account_files(pg_temp.u('80')), jsonb_build_array(jsonb_build_object('bucket', 'avatars', 'path', pg_temp.u('80') || '/me.jpg'), jsonb_build_object('bucket', 'licence-docs', 'path', pg_temp.u('80') || '/x.jpg')), 'i1 a recruit''s photo and older papers are on the list of files');
select is(account_files(pg_temp.u('81')), '[]'::jsonb, 'i2 off for a real team: nothing new is asked for');
select is(pg_temp.rdel(k), 'true', 'i3 ' || k || ' deletes') from rec;
select is((select count(*) from account_devices where user_id = pg_temp.u('80')) + (select count(*) from rep_invites where invited_email = 'testa@example.com') + (select count(*) from team_ai_asks where ask_key = 'r80') + (select count(*) from team_ai_messages where text ~ 'testa@example')
        + (select count(*) from notifications where profile_id = pg_temp.u('b1') and detail ~ 'my car broke'), 0::bigint, 'i4 test team: device, invite, Athena''s question, their email in a leader''s chat, their words in a daily alert');
select is((select count(*) from account_devices where user_id = pg_temp.u('81')) + (select count(*) from rep_invites where invited_email = 'reala@example.com') + (select count(*) from team_ai_asks where ask_key = 'r81') + (select count(*) from team_ai_messages where text ~ 'reala@example')
        + (select count(*) from notifications where profile_id = pg_temp.u('b2') and detail ~ 'my car broke'), 5::bigint, 'i5 real team, switch off: exactly the delete they have today');
select is((select row(name, out, phone, email)::text from team_people where id = (select id from rec where k = '81')), '("Reala Recruitson",left,,)', 'i6 which still works');
select team_people_sync(pg_temp.t(1));
select is((select count(*) from team_people where team_id = pg_temp.t(1) and (name = 'Testa Recruitson' or '+12145558080' = any(sender_keys) or phone = '+12145558080')), 1::bigint, 'i7 one row on the list, their name as someone who left, even with a WhatsApp number');
select is((select row(name, out, phone, sender_keys)::text from team_people where id = (select id from rec where k = '80')), '("Testa Recruitson",left,,{})', 'i8 without the number');

-- ── l. whose is it? A phone, an email or a name somebody typed never decides alone ──
create function pg_temp.app(k text, team int, first_ text, last_ text, em text, ph text) returns void language sql as $$
  insert into team_applications (id, team_id, first_name, last_name, email, phone, state, licensed, status, stage) values (('f1261000-0000-4000-8000-0000000000' || k)::uuid, pg_temp.t(team), first_, last_, em, ph, 'TX', false, 'pending', 'studying') $$;
create function pg_temp.line(nm text, team int default 1) returns text language sql as $$
  select string_agg(concat_ws(' / ', p.name, coalesce(p.phone, '-'), coalesce(p.email, '-'), coalesce(p.out, 'here'), case when p.agent_id is null then 'no account' else (select full_name from profiles where id = p.agent_id) end, a.first_name || ' ' || a.status), ' | ') from team_people p left join team_applications a on a.id = p.application_id where p.team_id = pg_temp.t(team) and p.name = nm $$;
-- a new agent types an applicant's phone (a couple, a typo, or on purpose)
select pg_temp.app('d0', 1, 'Victor', 'Vancely', 'vancely@example.com', '+12145553300'); select team_people_sync(pg_temp.t(1));
insert into recruit_calls (application_id, team_id, starts_at, owner_id) values ('f1261000-0000-4000-8000-0000000000d0', pg_temp.t(1), now() + interval '1 day', pg_temp.u('b1'));
select pg_temp.mk('d1', 'Zedekiah Newjoin', 1, '+12145553300'); select team_people_sync(pg_temp.t(1));
delete from team_people where agent_id = pg_temp.u('d1'); update team_people set agent_id = pg_temp.u('d1') where name = 'Victor Vancely';   -- how the list tied them before P1264; ties like it may still be there
select is(pg_temp.line('Victor Vancely'), 'Victor Vancely / +12145553300 / vancely@example.com / here / Zedekiah Newjoin / Victor pending', 'l0 the list ties the applicant to the wrong account');
select is(pg_temp.gone('d1'), 'ok', 'l1 the account deletes'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.line('Victor Vancely') || ' / ' || (select status from recruit_calls where application_id = 'f1261000-0000-4000-8000-0000000000d0'), 'Victor Vancely / +12145553300 / vancely@example.com / here / no account / Victor pending / booked', 'l2 the applicant keeps their line, application and call');
select ok(exists (select 1 from team_people_log l join team_people p on p.id = l.person_id where p.name = 'Victor Vancely' and l.text = 'An account matched to this person was deleted'), 'l3 and the history says what happened');
select is((select count(*) from team_people where team_id = pg_temp.t(1) and name = 'Deleted user' and out is null), 0::bigint, 'l4 no "Deleted user" appears as someone new on the list');
-- an agent types the number of someone who only sells on WhatsApp: her line is folded into his
select pg_temp.mk('d2', 'Zadok Member', 1); select team_people_sync(pg_temp.t(1));
insert into team_wa_senders (team_id, sender_key, wa_name, real_name, named_by) values (pg_temp.t(1), '+12145553302', 'Bea', 'Beatriz Sellers', pg_temp.u('b1'));
insert into team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) values (pg_temp.t(1), 'whatsapp', 'l-d2', '+12145553302', 'Bea', 'Americo', 1300, now() - interval '2 days');
select team_people_sync(pg_temp.t(1)); update profiles set phone = '+12145553302' where id = pg_temp.u('d2'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.gone('d2'), 'ok', 'l5 he deletes'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.line('Beatriz Sellers') || ' / ' || (select coalesce(agent_id::text, 'nobody''s') from team_wa_senders where sender_key = '+12145553302'), 'Beatriz Sellers / +12145553302 / - / here / no account / nobody''s', 'l6 she is back on the list with her number');
-- one email for a couple; a leader's own email on a recruit
select pg_temp.app('d3', 2, 'Bob', 'Carterly', 'carterly@example.com', '+12145553303'); select team_people_sync(pg_temp.t(2)); select pg_temp.mk('d3', 'Ann Carterly', 1, null, 'carterly@example.com'); select team_people_sync(pg_temp.t(1));
select pg_temp.mk('d4', 'Lenora Leadsworth', 1, null, 'lenora@example.com'); insert into team_people (team_id, name, phone, email, step) values (pg_temp.t(1), 'Rita Recruitly', '+12145553304', 'lenora@example.com', 'exam');
update agent_team_members set role = 'leader' where agent_id = pg_temp.u('d4'); select team_people_sync(pg_temp.t(1));
update team_people set agent_id = pg_temp.u('d4') where name = 'Rita Recruitly';
select is(pg_temp.gone(k), 'ok', 'l7 ' || k || ' deletes') from (values ('d3'), ('d4')) x(k);
select is(pg_temp.line('Bob Carterly', 2), 'Bob Carterly / +12145553303 / carterly@example.com / here / no account / Bob pending', 'l8 her husband''s application on another team is untouched');
select is(pg_temp.line('Rita Recruitly'), 'Rita Recruitly / +12145553304 / - / here / no account', 'l9 the recruit stays, without the leader''s email');
-- a nickname, when both the email and the phone are theirs; and an application sent from the account under another name
select pg_temp.app('d5', 1, 'Peggy', 'Oddname', 'oddname@example.com', '+12145553305'); select team_people_sync(pg_temp.t(1)); select pg_temp.mk('d5', 'Margaret Oddname', 1, '+12145553305', 'oddname@example.com'); select team_people_sync(pg_temp.t(1));
select pg_temp.mk('d6', 'Someone Quietly', 1); insert into team_applications (id, team_id, first_name, last_name, email, phone, state, licensed, status, stage, source, agent_id) values ('f1261000-0000-4000-8000-0000000000d6', pg_temp.t(1), 'Zzother', 'Zzname', 'zzother@example.com', '+12145553306', 'TX', false, 'pending', 'new', 'Ohvara account', pg_temp.u('d6'));
select is(pg_temp.gone(k), 'ok', 'l10 ' || k || ' deletes') from (values ('d5'), ('d6')) x(k);
select is(pg_temp.hits('Peggy|Oddname|2145553305|Zzother|2145553306'), '', 'l11 theirs all the same, and gone');
-- an invite made again under an old one's id
insert into rep_invites (id, token, role, created_by, invited_email) values ('90000000-0000-4000-8000-0000000000d7', 't-d7', 'fulfillment', pg_temp.u('a2'), 'zzfriend@example.com');
delete from rep_invites where id = '90000000-0000-4000-8000-0000000000d7'; select pg_temp.mk('d7', 'Throwaway Thorne', 1);
insert into rep_invites (id, token, role, created_by, used_by, used_at, invited_email) values ('90000000-0000-4000-8000-0000000000d7', 't-d7b', 'agent', pg_temp.u('a2'), pg_temp.u('d7'), now(), 'zzthorne@example.com');
select is(pg_temp.gone('d7'), 'ok', 'l12 deletes');
select is((select count(*) from admin_audit_log where concat_ws(' ', old_values, new_values) ~ 'zzfriend')::text || ' ' || (select count(*) from admin_audit_log where concat_ws(' ', old_values, new_values) ~ 'zzthorne'), '2 0', 'l13 the admin log still says who the first one was for, and forgets only theirs');
-- a name without Latin letters
select pg_temp.mk('d8', 'Иван Петров', 1); insert into team_wa_senders (team_id, sender_key, wa_name) values (pg_temp.t(1), '+12145553381', 'Marcus'), (pg_temp.t(1), 'lid:3382', 'Coach Ray'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.gone('d8'), 'ok', 'l14 deletes'); select is((select count(*) from team_wa_senders where agent_id = pg_temp.u('d8')), 0::bigint, 'l15 takes nobody''s WhatsApp number along');
-- a shared phone that is the leaver's confirmed cell; a campaign with a long name
select pg_temp.mk('dd', 'Al Vins', 1); select pg_temp.mk('d9', 'Alvin Samephone', 1, '+12145553399'); select pg_temp.mk('da', 'Bettina Samephone', 1, '+12145553399'); select team_people_sync(pg_temp.t(1));
insert into deedstone_agent_lines (agent_id, call_phone) values (pg_temp.u('d9'), '+12145553399') on conflict (agent_id) do update set call_phone = excluded.call_phone;
insert into team_people_log (person_id, by_id, by_name, kind, text) values (pg_temp.person('da', 1), pg_temp.u('b1'), 'Olive Keeperson', 'note', 'Text Bettina at (214) 555-3399 after 5'); insert into ghl_campaign_agents (campaign_id, campaign_name, agent_id) values ('campd9', rpad('Al Vins ', 198, 'x'), pg_temp.u('dd'));
select is(pg_temp.gone(k), 'ok', 'l16 ' || k || ' deletes') from (values ('d9'), ('dd')) x(k); select ok(exists (select 1 from team_people_log where text = 'Text Bettina at (214) 555-3399 after 5'), 'l17 the leader can still reach the other one');
-- one word for a name
select pg_temp.mk('db', 'Danilo', 1); select pg_temp.mk('dc', 'Danilo Crusoe', 1); update agent_team_members set role = 'leader' where agent_id = pg_temp.u('dc');
insert into team_people (id, team_id, name, done) values ('d1261000-0000-4000-8000-0000000000db', pg_temp.t(1), 'Pupil Prentiss', '{"crm":{"at":"2026-12-05T10:00:00+00:00","by":"Danilo"},"profile":{"at":"2026-12-05T10:00:00+00:00","by":"Danilo Crusoe"}}');
select is(pg_temp.gone('db'), 'ok', 'l18 deletes'); select is((select done -> 'crm' ->> 'by' || ' ' || (done -> 'profile' ->> 'by') from team_people where id = 'd1261000-0000-4000-8000-0000000000db'), 'Danilo Danilo Crusoe', 'l19 a teammate''s "by" with that first name stays');
-- somebody who calls themselves what Ohvara signs with
select pg_temp.mk('f9', 'Eterna', 1); update team_tracker_settings set imports = '{"contracting":{"at":"2026-12-06T10:00:00+00:00","by":"Eterna","door":true}}' where team_id = pg_temp.t(1);
select is(pg_temp.gone('f9'), 'ok', 'l19a deletes'); select is((select imports -> 'contracting' ->> 'by' from team_tracker_settings where team_id = pg_temp.t(1)), 'Eterna', 'l19b Eterna''s own updates still say Eterna');
-- comes back with the same phone, and sells again; and a number that turns out to be somebody else's
select pg_temp.mk('de', 'Priscilla Vanterly', 1, '+12145553308', 'pris@example.com'); insert into team_wa_senders (team_id, sender_key, wa_name) values (pg_temp.t(1), '+12145553308', 'Priscilla V');
insert into team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) values (pg_temp.t(1), 'whatsapp', 'l-de1', '+12145553308', 'Priscilla V', 'Americo', 1000, now() - interval '30 days'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.gone('de'), 'ok', 'l20 deletes'); select team_people_sync(pg_temp.t(1)); update auth.users set email = 'gone-de' where id = pg_temp.u('de');
select is((select string_agg(p.full_name, ',') from team_sales_all(pg_temp.t(1)) s join profiles p on p.id = s.agent where s.ap = 1000) || ' ' || pg_temp.hits('2145553308|Priscilla'), 'Deleted user ', 'l21 her sale stays the team''s, under "Deleted user", without her number or her WhatsApp name');
select pg_temp.mk('df', 'Priscilla Vanterly', 1, '+12145553308', 'pris@example.com');
insert into team_wa_senders (team_id, sender_key, wa_name) values (pg_temp.t(1), '+12145553308', 'Priscilla V'); insert into team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) values (pg_temp.t(1), 'whatsapp', 'l-df1', '+12145553308', 'Priscilla V', 'Americo', 1050, now()); select team_people_sync(pg_temp.t(1));
select is((select string_agg((s.agent = pg_temp.u('df'))::text, ',') from team_sales_all(pg_temp.t(1)) s where s.ap = 1050), 'true', 'l22 back with the same phone: what she sells now counts for her');
insert into team_wa_senders (team_id, sender_key, wa_name, agent_id) values (pg_temp.t(1), '+12145553309', 'Big Mike', pg_temp.u('de'));
insert into team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) values (pg_temp.t(1), 'whatsapp', 'l-de2', '+12145553309', 'Big Mike', 'Americo', 1100, now() + interval '1 minute'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.line('Big Mike'), 'Big Mike / +12145553309 / - / here / no account', 'l23 a new deal from a number kept under a deleted account: whoever has it is on the list');
-- one sale in the portal and in the group, tied by a leader's Ref and not by the amount
select pg_temp.mk('e3', 'Tilda Twinsale', 1, '+12145553310'); insert into team_wa_senders (team_id, sender_key, wa_name) values (pg_temp.t(1), '+12145553310', 'Tilda');
insert into team_wins (id, team_id, source, source_msg_id, agent_id, carrier, ap, posted_at, discord_state) values ('3e000000-0000-4000-8000-000000000001', pg_temp.t(1), 'portal', 'l-e3p', pg_temp.u('e3'), 'Americo', 777, now() - interval '9 days', 'gone');
insert into team_wins (id, team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at, discord_state) values ('3e000000-0000-4000-8000-000000000002', pg_temp.t(1), 'whatsapp', 'l-e3w', '+12145553310', 'Tilda', 'Americo', 700, now() - interval '3 days', 'gone');
update team_wins set twin = '3e000000-0000-4000-8000-000000000001' where id = '3e000000-0000-4000-8000-000000000002';
insert into team_win_posts (msg_id, team_id, sender_key, sender_name, body, posted_at) values ('l-e3w', pg_temp.t(1), '+12145553310', 'Tilda', 'zztilda sold one', now()); insert into team_bot_state (key, value) values ('confirm:zz', '{"open":true,"sender":"+12145553310"}');
select is(pg_temp.gone('e3'), 'ok', 'l28 deletes');
select is((select row(twin, discord_state, sender_name)::text from team_wins where id = '3e000000-0000-4000-8000-000000000002') || pg_temp.hits('zztilda|2145553310|Tilda'), '(3e000000-0000-4000-8000-000000000001,gone,)', 'l29 it still counts once, is not posted again, and the words of the post are gone');
select is(team_short_name('Deleted user') || ', ' || team_short_name('Tilda Twinsale'), 'Deleted user, Tilda T.', 'l30 a board says "Deleted user"');
-- two recruits write the same words; a short license number; the same email on another team's list
create temp table rec2 as select 'e0' k, pg_temp.rec('e0', 'Tessaly Leaver', 1, 'tessaly@example.com') id union all select 'e1', pg_temp.rec('e1', 'Samara Stays', 1, 'samara@example.com');
update team_people set npn = '15000' where id = (select id from rec2 where k = 'e0');
insert into team_people (id, team_id, name, step, email) values ('d1261000-0000-4000-8000-0000000000e2', pg_temp.t(2), 'Tessaly Elsewhere', 'exam', 'tessaly@example.com'); insert into storage.objects (bucket_id, name) values ('recruit-files', pg_temp.t(2) || '/d1261000-0000-4000-8000-0000000000e2/cert.pdf');
insert into notifications (profile_id, type, message, title, detail) values (pg_temp.u('b1'), 'team_joined', 'x', 'Samara sold', '$15000 a year');
select is(account_files(pg_temp.u('e0')), '[]'::jsonb, 'l24 a file on another team''s list isn''t theirs to remove');
select is(pg_temp.rdel('e0'), 'true', 'l25 deletes');
select is((select count(*) from notifications where detail ~ 'my car broke' and detail ~ 'Samara')::text || (select count(*) from notifications where detail ~ 'my car broke' and detail ~ 'Tessaly') || (select count(*) from notifications where detail = '$15000 a year'), '101', 'l26 only the bell about them goes, and a license number is never taken for an amount');
select is(pg_temp.line('Tessaly Elsewhere', 2), 'Tessaly Elsewhere / - / tessaly@example.com / here / no account', 'l27 the other team''s list is untouched');

-- ── m. the list copies an account's email onto a line it matched by a typed phone ──
insert into team_wa_senders (team_id, sender_key, wa_name) values (pg_temp.t(1), '+12145553320', 'Bee'); insert into team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) values (pg_temp.t(1), 'whatsapp', 'm-1', '+12145553320', 'Bee', 'Americo', 1410, now() - interval '3 days'); select team_people_sync(pg_temp.t(1));
select pg_temp.mk('f0', 'Zeno Typist', 1, '+12145553320'); update profiles set npn = '20333320' where id = pg_temp.u('f0'); select team_people_sync(pg_temp.t(1));
select is((select row(name, email, agent_id = pg_temp.u('f0'))::text from team_people where '+12145553320' = any(sender_keys)), '(Bee,p1261_f0@example.com,t)', 'm0 his email is on her line');
select is(pg_temp.gone('f0'), 'ok', 'm1 he deletes'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.line('Bee'), 'Bee / +12145553320 / - / here / no account', 'm2 her line stays, without his email'); select is(pg_temp.hits('p1261_f0|20333320|Typist'), '', 'm3 and nothing of his is left');
-- his confirmed cell, under a nickname WhatsApp shows
insert into team_wa_senders (team_id, sender_key, wa_name) values (pg_temp.t(1), '+12145553321', 'Big Zmike'); insert into team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) values (pg_temp.t(1), 'whatsapp', 'm-2', '+12145553321', 'Big Zmike', 'Americo', 1420, now() - interval '3 days'); select team_people_sync(pg_temp.t(1));
select pg_temp.mk('f1', 'Michael Zimbleton', 1, '+12145553321'); insert into deedstone_agent_lines (agent_id, call_phone) values (pg_temp.u('f1'), '+12145553321') on conflict (agent_id) do update set call_phone = excluded.call_phone; select team_people_sync(pg_temp.t(1));
select is(pg_temp.gone('f1'), 'ok', 'm4 he deletes'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.line('Big Zmike'), 'Big Zmike / +12145553321 / - / here / no account', 'm5 a WhatsApp line under a nickname could be somebody he shares the phone with: it stays, let go'); select is(pg_temp.hits('Zimbleton|p1261_f1'), '', 'm6 without his name or email');
-- one phone for two people: a leader put her real name on the WhatsApp number that is his confirmed cell
insert into team_wa_senders (team_id, sender_key, wa_name, real_name) values (pg_temp.t(1), '+12145553322', 'Home', 'Ottilie Shareline'); insert into team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) values (pg_temp.t(1), 'whatsapp', 'm-3', '+12145553322', 'Home', 'Americo', 1430, now() - interval '3 days');
select pg_temp.mk('f2', 'Gustav Shareline', 1, '+12145553322'); insert into deedstone_agent_lines (agent_id, call_phone) values (pg_temp.u('f2'), '+12145553322') on conflict (agent_id) do update set call_phone = excluded.call_phone; select team_people_sync(pg_temp.t(1));
select is(pg_temp.gone('f2'), 'ok', 'm7 he deletes'); select team_people_sync(pg_temp.t(1)); select is(pg_temp.line('Ottilie Shareline'), 'Ottilie Shareline / +12145553322 / - / here / no account', 'm8 she is on the list with her number and her sales');
-- an application on another team under a nickname, never tied to the account: the application and the line it made both go
select pg_temp.app('f3', 2, 'Peg', 'Zzelsewhere', 'zzelse@example.com', '+12145553323'); select team_people_sync(pg_temp.t(2)); select pg_temp.mk('f3', 'Marguerite Zzelsewhere', 1, '+12145553323', 'zzelse@example.com');
select is(pg_temp.gone('f3'), 'ok', 'm9 she deletes'); select is(pg_temp.hits('Zzelsewhere|zzelse@|2145553323'), '', 'm10 both are gone');

-- ── p. two people on one line of the list ──
create function pg_temp.portal(k text, nm text, ph text, em text) returns uuid language plpgsql as $$      -- a recruit with a portal and a file, nothing else
declare pid uuid := ('d1261000-0000-4000-8000-0000000001' || k)::uuid;
begin
  insert into team_people (id, team_id, name, step, phone, email) values (pid, pg_temp.t(1), nm, 'studying', ph, em);
  insert into team_path (person_id, team_id, token, email, info, info_by) values (pid, pg_temp.t(1), encode(extensions.gen_random_bytes(32), 'hex'), em, '{"street":"1 Main St"}', '{"street":"Mentora"}');
  insert into pending_signups (email, role) values (em, 'recruit');
  insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', pg_temp.u(k), 'authenticated', 'recruit', em, now(), '{}', '{}', now(), now());
  perform recruit_account(pid, pg_temp.u(k));
  insert into team_path_files (person_id, kind, name, path, ready) values (pid, 'Certificate', 'cert.pdf', pg_temp.t(1) || '/' || pid || '/cert.pdf', true); insert into storage.objects (bucket_id, name) values ('recruit-files', pg_temp.t(1) || '/' || pid || '/cert.pdf');
  return pid;
end; $$;
create function pg_temp.has(k text) returns text language sql as $$ select concat_ws(' ', p.name, coalesce(p.phone, '-'), p.email, coalesce(p.out, 'here'), case when p.agent_id is not null then 'account ' || (select full_name from profiles where id = p.agent_id) end, 'portal', (select count(*) from team_path_files f where f.person_id = p.id) || ' file') from team_path w join team_people p on p.id = w.person_id where w.user_id = pg_temp.u(k) $$;
-- a recruit who also sells on WhatsApp; an agent types her number, and the list folds her line into his
select pg_temp.portal('90', 'Beatrix Sellero', '+12145553390', 'beatrix@example.com'); insert into team_wa_senders (team_id, sender_key, wa_name) values (pg_temp.t(1), '+12145553390', 'Beatrix');
insert into team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) values (pg_temp.t(1), 'whatsapp', 'p-1', '+12145553390', 'Beatrix', 'Americo', 1510, now() - interval '2 days');
select pg_temp.mk('91', 'Zachary Folder', 1, '+12145553391'); select team_people_sync(pg_temp.t(1)); update profiles set phone = '+12145553390', npn = '20333391' where id = pg_temp.u('91'); select team_people_sync(pg_temp.t(1));
select team_people_merge((select id from team_people where agent_id = pg_temp.u('91')), (select person_id from team_path where user_id = pg_temp.u('90')), true);
select is(pg_temp.has('90'), 'Zachary Folder +12145553391 p1261_91@example.com here account Zachary Folder portal 1 file', 'p0 her portal is on his line');
select is(account_files(pg_temp.u('91')), '[]'::jsonb, 'p1 her file isn''t his to remove'); select is(pg_temp.gone('91'), 'ok', 'p2 he deletes'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.has('90'), 'Beatrix Sellero +12145553390 beatrix@example.com here portal 1 file', 'p3 the line is hers: name, phone, email, portal and file'); select is(pg_temp.hits('Folder|2145553391|p1261_91|20333391'), '', 'p4 and nothing of his is on it');
-- a father and a son, one phone, one first name: the father deletes; another pair: the son does
select pg_temp.mk('92', 'Johnny Smitherson', 1, '+12145553392'); select team_people_sync(pg_temp.t(1)); select pg_temp.portal('93', 'Johnny Smitherson Jr', '+12145553392', 'junior93@example.com'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.gone('92'), 'ok', 'p5 the father deletes'); select team_people_sync(pg_temp.t(1)); select is(pg_temp.has('93'), 'Johnny Smitherson Jr +12145553392 junior93@example.com here portal 1 file', 'p6 the son keeps the line, the portal and the file');
select pg_temp.mk('94', 'Walter Vandermeer', 1, '+12145553394'); select team_people_sync(pg_temp.t(1)); select pg_temp.portal('95', 'Walter Vandermeer Jr', '+12145553394', 'junior95@example.com'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.rdel('95'), 'true', 'p7 the son deletes'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.line('Walter Vandermeer') || ' | ' || pg_temp.line('Walter Vandermeer Jr'), 'Walter Vandermeer / +12145553394 / p1261_94@example.com / here / Walter Vandermeer | Walter Vandermeer Jr / - / - / left / no account', 'p8 the father, an active agent, stays on the list as he was');
select is((select count(*) from team_path where user_id = pg_temp.u('95')) + (select count(*) from team_path_files where path ~ '000195/'), 0::bigint, 'p9 and the son''s portal and file are gone');
-- a couple with one phone: she applies and joins, and the list puts her application and her account on his line. She deletes.
select pg_temp.portal('96', 'Robert Oneline', '+12145553396', 'robert@example.com'); select pg_temp.app('96', 1, 'Anita', 'Oneline', 'anita@example.com', '+12145553396'); select team_people_sync(pg_temp.t(1));
select pg_temp.mk('97', 'Anita Oneline', 1, '+12145553396', 'anita@example.com'); select team_people_sync(pg_temp.t(1)); select is(pg_temp.gone('97'), 'ok', 'p10 she deletes'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.has('96'), 'Robert Oneline +12145553396 robert@example.com here portal 1 file', 'p11 he keeps his line, phone, portal and file'); select is(pg_temp.hits('Anita|anita@'), '', 'p12 her application and her email are gone');
-- the same, and he (the recruit) deletes: she gets a line of her own
select pg_temp.portal('98', 'Roland Twoline', '+12145553398', 'roland@example.com'); select pg_temp.mk('99', 'Ingrid Twoline', 1, '+12145553398'); select team_people_sync(pg_temp.t(1)); select is(pg_temp.rdel('98'), 'true', 'p13 he deletes'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.line('Ingrid Twoline'), 'Ingrid Twoline / +12145553398 / p1261_99@example.com / here / Ingrid Twoline', 'p14 she has one');
-- what the list copied proves nothing: a leader's phone was put on a recruit with her first name; a leader's email on one with no phone
select pg_temp.mk('9a', 'Mariana Lopezza', 1, '+12145553340'); select pg_temp.mk('9b', 'Lorena Leadington', 1, '+12145553341', 'lorena@example.com'); update agent_team_members set role = 'leader' where agent_id in (pg_temp.u('9a'), pg_temp.u('9b')); delete from team_people where agent_id in (pg_temp.u('9a'), pg_temp.u('9b'));
insert into deedstone_agent_lines (agent_id, call_phone) values (pg_temp.u('9b'), '+12145553341') on conflict (agent_id) do update set call_phone = excluded.call_phone;
insert into team_people (team_id, name, phone, email, step) values (pg_temp.t(1), 'Mariana Gomezza', '+12145553340', null, 'exam'), (pg_temp.t(1), 'Rebecca Recruitova', null, 'lorena@example.com', 'exam'); select team_people_sync(pg_temp.t(1));
update team_people set agent_id = pg_temp.u('9a') where name = 'Mariana Gomezza'; update team_people set agent_id = pg_temp.u('9b'), phone = '+12145553341' where name = 'Rebecca Recruitova';
select is(pg_temp.line('Rebecca Recruitova'), 'Rebecca Recruitova / +12145553341 / lorena@example.com / here / Lorena Leadington', 'p15 her leader''s phone was copied onto her line');
select is(pg_temp.gone(k), 'ok', 'p16 ' || k || ' deletes') from (values ('9a'), ('9b')) x(k); select team_people_sync(pg_temp.t(1));
select is(pg_temp.line('Mariana Gomezza') || ' | ' || pg_temp.line('Rebecca Recruitova'), 'Mariana Gomezza / +12145553340 / - / here / no account | Rebecca Recruitova / - / - / here / no account', 'p17 both recruits stay, without the leaders'' details');
-- on the leader's list before joining: the same full name and phone, and the leader had another email
insert into team_people (team_id, name, phone, email, step, created_at) values (pg_temp.t(1), 'Cassidy Riverton', '+12145553342', 'cassidy.home@example.com', 'contracting', now() - interval '40 days'); select pg_temp.mk('9c', 'Cassidy Riverton', 1, '+12145553342', 'cassidy.work@example.com'); select team_people_sync(pg_temp.t(1));
select team_people_merge((select id from team_people where agent_id = pg_temp.u('9c')), (select id from team_people where email = 'cassidy.home@example.com'), true);   -- a leader said it's her
select is(pg_temp.gone('9c'), 'ok', 'p18 deletes'); select is(pg_temp.hits('Riverton|2145553342|cassidy\.'), '', 'p19 the leader''s line goes too');
-- "by" and typed notes: a name an applicant or somebody on the list has too; and one word that could be anybody
select pg_temp.app('9d', 1, 'Dominic', 'Vegara', 'dvegara@example.com', '+12145553343'); insert into team_application_log (application_id, by_name, kind, note) values ('f1261000-0000-4000-8000-00000000009d', 'Dominic', 'note', 'Booked a call'); select team_people_sync(pg_temp.t(1));
select pg_temp.mk('9e', 'Dominic', 1); update agent_team_members set role = 'leader' where agent_id = pg_temp.u('9e');
insert into team_people_log (person_id, by_id, by_name, kind, text) select id, pg_temp.u('9e'), 'Dominic', 'note', 'Called Dominic, his exam is Friday' from team_people where name = 'Dominic Vegara';
insert into team_people (team_id, name, step) values (pg_temp.t(1), 'Ramona Recruitez', 'studying'); insert into team_people_log (person_id, by_name, kind, text) select id, 'Ramona Recruitez', 'note', 'Asked for a link' from team_people where name = 'Ramona Recruitez'; select pg_temp.mk('9f', 'Ramona Recruitez', 1); update team_people set agent_id = null where agent_id = pg_temp.u('9f');
select is(pg_temp.gone(k), 'ok', 'p20 ' || k || ' deletes') from (values ('9e'), ('9f')) x(k);
select is((select by_name from team_application_log where application_id = 'f1261000-0000-4000-8000-00000000009d' and note = 'Booked a call') || ' | ' || (select by_name || ': ' || text from team_people_log where text ~ 'his exam is Friday'), 'Dominic | Deleted user: Called Dominic, his exam is Friday', 'p21 the applicant''s own line and his name in a note stay');
select is((select by_name from team_people_log where text = 'Asked for a link'), 'Ramona Recruitez', 'p22 and so does the line of the one on the list');
-- a leader's first name on a recruit's portal; another leader's Athena call from the same cell; an invite somebody else used; one that was canceled
select pg_temp.mk('ea', 'Mentora Firstname', 1, '+12145553344'); update agent_team_members set role = 'leader' where agent_id = pg_temp.u('ea'); insert into deedstone_agent_lines (agent_id, call_phone) values (pg_temp.u('ea'), '+12145553344') on conflict (agent_id) do update set call_phone = excluded.call_phone;
insert into team_ai_calls (team_id, leader_id, direction, day, from_phone, status, transcript) values (pg_temp.t(1), pg_temp.u('b1'), 'in', current_date, '+12145553344', 'done', 'zzolive asked about Bea');
select pg_temp.mk('eb', 'Bernard Usedit', null, null, 'usedit@example.com'); insert into rep_invites (token, role, created_by, channel, invited_email, prefill, used_by, used_at) values ('t-eb', 'agent', pg_temp.u('a1'), 'email', 'usedit@example.com', '{"first":"Bernard"}', pg_temp.u('eb'), now() - interval '90 days');
update auth.users set email = 'bernard@example.com' where id = pg_temp.u('eb'); update profiles set email = 'bernard@example.com' where id = pg_temp.u('eb'); select pg_temp.mk('ec', 'Annika Usedit', 1, null, 'usedit@example.com');
insert into rep_invites (token, role, created_by, channel, invited_email, prefill) values ('t-ec', 'agent', pg_temp.u('a2'), 'email', 'usedit@example.com', '{"first":"Annika","last":"Zzcanceled"}'); delete from rep_invites where token = 't-ec';
select is(pg_temp.gone(k), 'ok', 'p23 ' || k || ' deletes') from (values ('ea'), ('ec')) x(k);
select is((select info_by ->> 'street' from team_path where user_id = pg_temp.u('90')), 'Your leader', 'p24 a recruit''s portal says "Your leader"'); select is((select count(*) from team_ai_calls where transcript ~ 'zzolive'), 1::bigint, 'p25 the other leader keeps her call');
select is((select invited_email || ' ' || (prefill ->> 'first') from rep_invites where token = 't-eb') || ' ' || (select count(*) from admin_audit_log where concat_ws(' ', old_values, new_values) ~ 'Zzcanceled'), 'usedit@example.com Bernard 0', 'p26 the invite he used stays his, and the log forgets the one she never got');
-- a real team, switch off: a number that was linked to somebody who deleted and left sells again
select pg_temp.mk('ed', 'Xander Oldtimer', 2); insert into team_wa_senders (team_id, sender_key, wa_name, agent_id, linked_at) values (pg_temp.t(2), '+12145553345', 'Nadja', pg_temp.u('ed'), now() - interval '90 days'); select is(pg_temp.gone('ed'), 'ok', 'p27 deletes, as it works today'); select agent_team_put(pg_temp.u('ed'), null, 'admin', null);
insert into team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, ap, posted_at) values (pg_temp.t(2), 'whatsapp', 'p-9', '+12145553345', 'Nadja', 'Americo', 1590, now() + interval '1 minute'); select team_people_sync(pg_temp.t(2));
select is(pg_temp.line('Nadja', 2), 'Nadja / +12145553345 / - / here / no account', 'p28 whoever sells from it is on the list, as today');

-- everyday short names, and names that only look alike
select is((select string_agg(a || '/' || b || ' ' || account_same(a, b), ', ' order by a) from (values ('Mike Jones', 'Michael Jones'), ('Bob Oneline', 'Robert Oneline'), ('Kate Ray', 'Katherine Ray'), ('Ann Ray', 'Bob Ray'), ('Zed Ray', 'Zoe Ray'), ('Иван', 'Олег')) v(a, b)), 'Ann Ray/Bob Ray false, Bob Oneline/Robert Oneline true, Kate Ray/Katherine Ray true, Mike Jones/Michael Jones true, Zed Ray/Zoe Ray false, Иван/Олег false', 'p29 Mike is Michael, Ann isn''t Bob');
insert into team_people (team_id, name, phone, email, step, created_at) values (pg_temp.t(1), 'Mike Mapleton', '+12145553346', 'mapleton@example.com', 'exam', now() - interval '20 days'); select pg_temp.mk('ee', 'Michael Mapleton', 1, null, 'mapleton@example.com'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.gone('ee'), 'ok', 'p30 deletes'); select is(pg_temp.hits('Mapleton|2145553346'), '', 'p31 the line his leader made for "Mike" goes');
-- a leader said it isn't them
insert into team_people (team_id, name, email, step, not_same) values (pg_temp.t(2), 'Corinne Samename', 'samename@example.com', 'exam', array[pg_temp.u('ef')]); select pg_temp.mk('ef', 'Corinne Samename', 1, null, 'samename@example.com');
select is(pg_temp.gone('ef'), 'ok', 'p32 deletes'); select is(pg_temp.line('Corinne Samename', 2), 'Corinne Samename / - / samename@example.com / here / no account', 'p33 a line a leader said is somebody else stays');
-- the son's line under his own name, with the father's account on it: his license number stays his
select pg_temp.portal('fa', 'Gregor Holloway Jr', '+12145553347', 'juniorfa@example.com'); update team_people set npn = '20444347' where name = 'Gregor Holloway Jr'; select pg_temp.mk('fb', 'Gregor Holloway', 1, '+12145553347'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.gone('fb'), 'ok', 'p34 the father deletes'); select is(pg_temp.has('fa') || ' ' || (select npn from team_people where name = 'Gregor Holloway Jr'), 'Gregor Holloway Jr +12145553347 juniorfa@example.com here portal 1 file 20444347', 'p35 the son''s line is as it was');

-- ── q. found by scripts/p1260-fuzz.mjs ──
-- applied under another email, with the phone they typed later: the list has that application on their own line
select pg_temp.app('e5', 1, 'Quentin', 'Quillfeather', 'quentin.old@example.com', '+12145553348'); select team_people_sync(pg_temp.t(1)); select pg_temp.mk('e5', 'Quentin Quillfeather', 1, '+12145553348', 'quentin@example.com'); select team_people_sync(pg_temp.t(1));
select team_people_merge((select id from team_people where agent_id = pg_temp.u('e5')), (select p.id from team_people p join team_applications a on a.id = p.application_id where a.email = 'quentin.old@example.com'), true);   -- a leader said it's him
select is(pg_temp.gone('e5'), 'ok', 'q1 deletes'); select is(pg_temp.hits('Quillfeather|quentin\.old|2145553348'), '', 'q2 the old application goes with them');
-- a teammate who shares the phone has their account on the leaver's line
select pg_temp.app('e6', 1, 'Magnus', 'Lindqvistson', 'magnus.old@example.com', '+12145553349'); select team_people_sync(pg_temp.t(1)); select pg_temp.mk('e7', 'Zelda Lindqvistson', 1, '+12145553349'); select team_people_sync(pg_temp.t(1));
select pg_temp.mk('e6', 'Magnus Lindqvistson', 1, '+12145553349', 'magnus@example.com'); insert into deedstone_agent_lines (agent_id, call_phone) values (pg_temp.u('e6'), '+12145553349') on conflict (agent_id) do update set call_phone = excluded.call_phone; delete from team_people where agent_id = pg_temp.u('e6');
select is(pg_temp.gone('e6'), 'ok', 'q3 deletes'); select team_people_sync(pg_temp.t(1)); select is(pg_temp.hits('Magnus') || pg_temp.line('Zelda Lindqvistson'), 'Zelda Lindqvistson / +12145553349 / p1261_e7@example.com / here / Zelda Lindqvistson', 'q4 their line goes, and the teammate gets one of her own');
-- somebody else's application on the leaver's line, with the same first name
insert into team_people (team_id, name, phone, step) values (pg_temp.t(1), 'Mikey', '+12145553350', 'exam'); select pg_temp.mk('e8', 'Mikey Stonehamer', 1, '+12145553350'); select team_people_sync(pg_temp.t(1)); select pg_temp.app('e8', 1, 'Mikey', 'Smithereens', 'smithereens@example.com', '+12145553350'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.gone('e8'), 'ok', 'q5 deletes'); select team_people_sync(pg_temp.t(1)); select is(pg_temp.line('Mikey Smithereens'), 'Mikey Smithereens / +12145553350 / smithereens@example.com / here / no account / Mikey pending', 'q6 the applicant is on the list under his own name');

-- ── r. old policies (P1250): the clients an agent is moving to a new carrier. That table empties itself, with this switch on or off. ──
select pg_temp.mk('ca', 'Oldrich Policyman', 1); select pg_temp.mk('cb', 'Teamrich Policyman', 1); select pg_temp.mk('cc', 'Realrich Policyman', 2);
insert into old_policies (agent_id, main, first, last, phone, car, old_car, old_num) values (pg_temp.u('ca'), true, 'Zzclienta', 'Oldpolicy', '+12145553361', 'Americo', 'Old Carrier', 'ZZA-1'), (pg_temp.u('ca'), false, 'Zzclienta', 'Oldpolicy', '+12145553361', 'Americo', 'Other Carrier', 'ZZA-2'),
  (pg_temp.u('cb'), true, 'Zzclientb', 'Oldpolicy', '+12145553362', 'Americo', 'Old Carrier', 'ZZB-1'), (pg_temp.u('cc'), true, 'Zzclientc', 'Oldpolicy', '+12145553363', 'Americo', 'Old Carrier', 'ZZC-1');
select is(pg_temp.gone(k), 'ok', 'r1 ' || k || ' deletes') from (values ('ca'), ('cc')) x(k);
select is(pg_temp.hits('Zzclienta|ZZA-[12]|2145553361'), '', 'r2 test team: the client, the phone and the old policy numbers are gone from every table');
select is(pg_temp.hits('Zzclientc|ZZC-1|2145553363'), '', 'r3 a real team, switch off: the same');
select is((select string_agg(concat_ws(' ', first, old_num, phone), ',') from old_policies where agent_id = pg_temp.u('cb')), 'Zzclientb ZZB-1 +12145553362', 'r4 a teammate''s old policies are untouched');

-- ── s. one person, two portals a leader joined (P1264). The sign-ins that aren't used any more go with them. ──
create function pg_temp.pid(k text) returns uuid language sql immutable as $$ select ('d1261000-0000-4000-8000-0000000001' || k)::uuid $$;      -- the line pg_temp.portal makes
create function pg_temp.made(p uuid, by_ text default 'b1') returns text language plpgsql as $$ begin update team_people set npn = coalesce(npn, '20444371'), done = done || '{"upline":{"by":"Olive Keeperson"},"cleared":{"by":"Olive Keeperson"}}' where id = p; return recruit_to_agent(p, pg_temp.u(by_)) ->> 'ok'; end $$;
select pg_temp.portal('17', 'Josefa Twoportal', '+12145553371', 'josefa@example.com'), pg_temp.portal('18', 'Josie Twoportal', '+12145553372', 'josie.old@example.com'), pg_temp.portal('19', 'Jo Twoportal', '+12145553373', 'jo.older@example.com');
update team_path set opened_at = now(), expires_at = now() + interval '180 days', agreed_at = now() where user_id = pg_temp.u('17');
update team_path set info = '{"street":"77 Zzsecond St","zip":"75999"}', agreed_at = now(), before = '{"had":true,"agency":"Zzold Agency","release":"no","carriers":[{"name":"Americo","number":"ZZ-222"}]}' where user_id = pg_temp.u('18');
insert into account_devices (user_id, session_id, kind, label) select pg_temp.u(k), gen_random_uuid(), 'web', 'Zztwo laptop ' || k from (values ('17'), ('18'), ('19')) x(k); insert into auth.sessions (id, user_id) values (pg_temp.u('18'), pg_temp.u('18')), (pg_temp.u('19'), pg_temp.u('19')) on conflict do nothing;
insert into storage.objects (bucket_id, name) values ('avatars', pg_temp.u('17') || '/me.jpg'), ('avatars', pg_temp.u('18') || '/me.jpg'), ('licence-docs', pg_temp.u('19') || '/old.jpg'), ('avatars', pg_temp.u('16') || '/me.jpg');
select pg_temp.app('18', 1, 'Josie', 'Twoportal', 'josie.old@example.com', '+12145553372'); select team_people_sync(pg_temp.t(1));
insert into team_ai_messages (team_id, leader_id, role, text) values (pg_temp.t(1), pg_temp.u('b1'), 'athena', 'Her other email is josie.old@example.com, and once jo.older@example.com'); insert into notifications (profile_id, type, message, title) values (pg_temp.u('b1'), 'team_joined', 'josie.old@example.com opened the portal', 'Portal opened');
select team_people_merge(pg_temp.pid('17'), pg_temp.pid('18'), true); select team_people_merge(pg_temp.pid('17'), pg_temp.pid('19'), true);
select is((select concat_ws(' ', right(w.user_id::text, 2), jsonb_array_length(w.was)) from team_path w where w.person_id = pg_temp.pid('17')) || ' ' || (select count(*) from team_people_log where person_id = pg_temp.pid('17') and text ~ 'Two rows became one.*Zzsecond'), '17 3 1', 's0 three portals are one now, and History has what the others said');
select is(pg_temp.made(pg_temp.pid('17')), 'true', 's1 she''s made an agent'); update team_people set name = 'Josefa T. Twoportal' where id = pg_temp.pid('17');      -- renamed since: the join was written in her old name
select is(account_also(pg_temp.u('17')), array[pg_temp.u('18'), pg_temp.u('19')], 's2 her other two sign-ins are known');
select is((select string_agg((x ->> 'bucket') || ' ' || right(split_part(x ->> 'path', '/', case when x ->> 'bucket' = 'recruit-files' then 2 else 1 end), 2), ', ' order by x ->> 'bucket', x ->> 'path') from jsonb_array_elements(account_files(pg_temp.u('17'))) x), 'avatars 17, avatars 18, licence-docs 19, recruit-files 17, recruit-files 18, recruit-files 19', 's3 the files of all three, and nobody else''s');
create function pg_temp.marks() returns text language sql as $$ select concat_ws('|', 'forget ' || coalesce(current_setting('ohvara.forget', true), ''), 'on ' || coalesce(current_setting('ohvara.gone_on', true), ''), 'ask ' || coalesce(current_setting('ohvara.ask', true), '')) $$; create temp table marks as select pg_temp.marks() m;
select is(pg_temp.gone('17'), 'ok', 's4 she deletes her account');
select is(pg_temp.hits('josefa|josie|twoportal|jo\.older|214555337[123]|Zzsecond|Zzold Agency|ZZ-222|Zztwo laptop|20444371'), '', 's5 nothing of any of the three is left');
select is((select string_agg(full_name || ' ' || (deleted_at is not null) || ' ' || is_active, ', ') from profiles where id in (pg_temp.u('18'), pg_temp.u('19'))) || ' ' || (select count(*) from auth.sessions where user_id in (pg_temp.u('18'), pg_temp.u('19'))), 'Deleted user true false, Deleted user true false 0', 's6 the other sign-ins are deleted and signed out');
select is((select status || ' ' || first_name from team_applications where id = 'f1261000-0000-4000-8000-000000000018'), 'withdrawn Deleted', 's7 the application she sent with the other email stays in the numbers, without who it was');
select is(pg_temp.marks(), (select m from marks), 's8 and nothing is left switched on for whatever comes next');
-- joined by mistake, and added again since: that one is somebody, and stays
select pg_temp.portal('23', 'Wanda Splitback', '+12145553374', 'wanda@example.com'), pg_temp.portal('24', 'Wendy Splitback', '+12145553375', 'wendy@example.com'); update team_path set opened_at = now() where user_id = pg_temp.u('23'); insert into account_devices (user_id, session_id, kind, label) values (pg_temp.u('24'), gen_random_uuid(), 'web', 'Wendy laptop');
select team_people_merge(pg_temp.pid('23'), pg_temp.pid('24'), true); insert into team_people (id, team_id, name, step, phone, email) values (pg_temp.pid('26'), pg_temp.t(1), 'Wendy Splitback', 'studying', '+12145553376', 'wendy@example.com'); insert into team_path (person_id, team_id, token, email, info) values (pg_temp.pid('26'), pg_temp.t(1), encode(extensions.gen_random_bytes(32), 'hex'), 'wendy@example.com', '{"street":"5 Own Way"}'); select recruit_account(pg_temp.pid('26'), pg_temp.u('24'));
select is(pg_temp.made(pg_temp.pid('23')), 'true', 's9 the other is made an agent'); select is(account_also(pg_temp.u('23')), '{}'::uuid[], 's10 nobody goes with her'); select is(pg_temp.gone('23'), 'ok', 's11 she deletes');
select is(pg_temp.has('24') || ' ' || (select info ->> 'street' from team_path where user_id = pg_temp.u('24')) || ' ' || (select full_name || ' ' || is_active from profiles where id = pg_temp.u('24')) || ' ' || (select count(*) from account_devices where user_id = pg_temp.u('24')), 'Wendy Splitback +12145553376 wendy@example.com here portal 0 file 5 Own Way Wendy Splitback true 1', 's12 the one who was added again keeps everything of her own');
-- a real team with the switch off: the delete they have today, and no more
create temp table rtwo as select '21' k, pg_temp.rec('21', 'Carlotta Realtwo', 2, 'carlotta@example.com') id union all select '22', pg_temp.rec('22', 'Carla Realtwo', 2, 'carla.old@example.com'); update team_path set opened_at = now() where user_id = pg_temp.u('21'); select team_people_merge((select id from rtwo where k = '21'), (select id from rtwo where k = '22'), true);
select is(pg_temp.made((select id from rtwo where k = '21'), 'b2'), 'true', 's13 a real team: made an agent'); select is(account_also(pg_temp.u('21')), '{}'::uuid[], 's14 off: nobody goes with her'); select is(pg_temp.gone('21'), 'ok', 's15 she deletes');
select is((select full_name || ' ' || is_active from profiles where id = pg_temp.u('22')) || ' ' || (select count(*) from account_devices where user_id = pg_temp.u('22')), 'Carla Realtwo true 1', 's16 off: the other sign-in is as it was');
-- with the switch on for everyone, a real team is the same as the test team
update app_settings set delete_clears_all = true; create temp table rtwo2 as select '27' k, pg_temp.rec('27', 'Delfina Realtwo', 2, 'delfina@example.com') id union all select '28', pg_temp.rec('28', 'Della Realtwo', 2, 'della.old@example.com'); update team_path set opened_at = now() where user_id = pg_temp.u('27'); select team_people_sync(pg_temp.t(2)); select team_people_merge((select id from rtwo2 where k = '27'), (select id from rtwo2 where k = '28'), true);
select is(pg_temp.made((select id from rtwo2 where k = '27'), 'b2'), 'true', 's17 on for everyone: made an agent'); select is(pg_temp.gone('27'), 'ok', 's18 she deletes'); select is(pg_temp.hits('delfina|della|2145552727|2145552828'), '', 's19 nothing of either is left');
-- the test team again, two first names that have nothing in common: what says only the second one goes too, and nobody grows back on the list
select pg_temp.portal('2a', 'Theodora Twonames', '+12145553377', 'theodora@example.com'), pg_temp.portal('2b', 'Lola Twonames', '+12145553378', 'lola.old@example.com'); update team_path set opened_at = now() where user_id = pg_temp.u('2a');
select pg_temp.app('2b', 1, 'Lola', 'Twonames', 'lola.old@example.com', '+12145553379'); select team_people_sync(pg_temp.t(1)); update team_applications set status = 'invited', stage = 'studying' where id = 'f1261000-0000-4000-8000-00000000002b';
insert into team_wa_senders (team_id, sender_key, wa_name, real_name) values (pg_temp.t(1), '+12145553378', 'lolita', 'Lola Twonames'); select team_people_sync(pg_temp.t(1)); select team_people_say(pg_temp.pid('2b'), null, 'Lola (their page)', 'note', 'I''m stuck: the zzfingerprint place was closed');
insert into notifications (profile_id, type, message, title, detail) values (pg_temp.u('b1'), 'tracker_stuck', 'Today', 'Your team today', 'Lola is stuck: the zzfingerprint place was closed'); insert into team_ai_messages (team_id, leader_id, role, text) values (pg_temp.t(1), pg_temp.u('b1'), 'athena', 'Lola Twonames has not checked in');
select team_people_merge(pg_temp.pid('2a'), pg_temp.pid('2b'), true); select is(pg_temp.made(pg_temp.pid('2a')), 'true', 's23 made an agent'); select team_people_sync(pg_temp.t(1)); create temp table listed as select count(*) n from team_people where team_id = pg_temp.t(1);
select is(pg_temp.gone('2a'), 'ok', 's24 deletes'); select team_people_sync(pg_temp.t(1)); select is(pg_temp.hits('theodora|lola|lolita|twonames|214555337[789]|zzfingerprint'), '', 's25 nothing under either name is left'); select is((select count(*) from team_people where team_id = pg_temp.t(1)), (select n from listed), 's26 and the list didn''t grow a line');
-- joined by mistake, then added again with an application and no portal yet: hers stays, on her own line
select pg_temp.portal('2c', 'Ursula Mixedup', '+12145553381', 'ursula@example.com'), pg_temp.portal('2d', 'Petra Mixedup', '+12145553382', 'petra@example.com'); update team_path set opened_at = now() where user_id = pg_temp.u('2c'); select team_people_merge(pg_temp.pid('2c'), pg_temp.pid('2d'), true);
select pg_temp.app('2d', 1, 'Petra', 'Mixedup', 'petra@example.com', '+12145553383'); insert into team_people (id, team_id, name, step, phone, email, application_id) values (pg_temp.pid('2e'), pg_temp.t(1), 'Petra Mixedup', 'studying', '+12145553383', 'petra@example.com', 'f1261000-0000-4000-8000-00000000002d');
insert into team_ai_messages (team_id, leader_id, role, text) values (pg_temp.t(1), pg_temp.u('b1'), 'athena', 'Petra Mixedup is at petra@example.com'); select is(pg_temp.made(pg_temp.pid('2c')), 'true', 's27 the other is made an agent'); select is(pg_temp.gone('2c'), 'ok', 's28 she deletes'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.line('Petra Mixedup'), 'Petra Mixedup / +12145553383 / petra@example.com / here / no account / Petra pending', 's29 the one who was added again keeps her line and her application'); select is((select count(*) from team_ai_messages where text = 'Petra Mixedup is at petra@example.com'), 1::bigint, 's30 and her name in a leader''s chat');
-- a recruit with two joined portals deletes from the portal: the other sign-in's email goes from the leader's chat, its photo from storage
select pg_temp.portal('2f', 'Signe Selfdelete', '+12145553384', 'signe@example.com'), pg_temp.portal('1b', 'Sigrid Selfdelete', '+12145553385', 'sigrid.old@example.com'); update team_path set opened_at = now() where user_id = pg_temp.u('2f'); insert into storage.objects (bucket_id, name) values ('avatars', pg_temp.u('1b') || '/me.jpg');
insert into team_ai_messages (team_id, leader_id, role, text) values (pg_temp.t(1), pg_temp.u('b1'), 'athena', 'The other one is sigrid.old@example.com'); insert into account_devices (user_id, session_id, kind, label) values (pg_temp.u('1b'), gen_random_uuid(), 'web', 'Zzsigrid laptop'); select team_people_merge(pg_temp.pid('2f'), pg_temp.pid('1b'), true);
select is((select string_agg((x ->> 'bucket') || ' ' || right(split_part(x ->> 'path', '/', 1), 2), ', ') from jsonb_array_elements(account_files(pg_temp.u('2f'))) x where x ->> 'bucket' = 'avatars'), 'avatars 1b', 's31 a recruit''s other sign-in: its photo is on the list of files'); select is(pg_temp.rdel('2f'), 'true', 's32 the recruit deletes');
select is(pg_temp.hits('signe@|sigrid\.old|214555338[45]|Zzsigrid'), '', 's33 no contact details or devices of either are left'); select is((select name || ' ' || out from team_people where id = pg_temp.pid('2f')), 'Signe Selfdelete left', 's34 the name stays on the list as someone who left, as they''re told');
-- the same with two first names that have nothing in common, and an application sent with the other one: they're told it stays. It stays with the line of the one who left, and nobody grows back
select pg_temp.portal('1c', 'Ingrid Growback', '+12145553386', 'ingrid@example.com'), pg_temp.portal('1d', 'Astrid Growback', '+12145553387', 'astrid.old@example.com'); update team_path set opened_at = now() where user_id = pg_temp.u('1c'); select pg_temp.app('1d', 1, 'Astrid', 'Growback', 'astrid.old@example.com', '+12145553387'); select team_people_sync(pg_temp.t(1));
update app_settings set delete_clears_all = false; insert into account_devices (user_id, session_id, kind, label) values (pg_temp.u('1d'), gen_random_uuid(), 'web', 'Zzastrid laptop'); select team_people_merge(pg_temp.pid('1c'), pg_temp.pid('1d'), true); select team_people_sync(pg_temp.t(1)); select is(pg_temp.rdel('1c'), 'true', 's35 test team, switch off for the rest: the recruit deletes'); select team_people_sync(pg_temp.t(1));
select is(pg_temp.line('Ingrid Growback') || coalesce(pg_temp.line('Astrid Growback'), ''), 'Ingrid Growback / - / - / left / no account / Astrid pending', 's36 one line, as someone who left'); select is(pg_temp.hits('Zzastrid|ingrid@'), '', 's37 the devices of the other sign-in are gone too'); select is(pg_temp.hits('astrid\.old@'), 'team_applications 1, ', 's38 its email is only on the application'); update app_settings set delete_clears_all = true;
-- an admin who opened somebody's Pay page (P1243): the agent keeps seeing that it was opened
select pg_temp.mk('29', 'Lookina Adminson', null, null, null, 'admin'); insert into pay_looks (agent_id, by_id, by_name, why) values (pg_temp.u('b1'), pg_temp.u('29'), 'Lookina Adminson', 'Helping with a statement');
select is(pg_temp.gone('29'), 'ok', 's20 the admin deletes'); select is((select by_name || ': ' || why from pay_looks where agent_id = pg_temp.u('b1')), 'Deleted user: Helping with a statement', 's21 the look stays, without the name'); select is(pg_temp.hits('Lookina'), '', 's22 and it''s nowhere else'); update app_settings set delete_clears_all = false;

-- ── o. someone who deleted before this change, and came back with the same email: the old leftovers step (supabase/drafts) ──
select pg_temp.mk('f5', 'Returna Comebacker', null, null, 'returna@example.com'); insert into account_devices (user_id, session_id, kind, label) values (pg_temp.u('f5'), gen_random_uuid(), 'web', 'Her old laptop');
insert into rep_invites (token, role, created_by, invited_email, used_by, used_at, created_at) values ('t-f5', 'agent', pg_temp.u('a1'), 'returna@example.com', pg_temp.u('f5'), now() - interval '20 days', now() - interval '21 days');
alter table profiles disable trigger account_gone_clear; select is(pg_temp.gone('f5'), 'ok', 'o0 deletes, as it works today'); alter table profiles enable trigger account_gone_clear;
update profiles set deleted_at = now() - interval '10 days' where id = pg_temp.u('f5'); update auth.users set email = 'gone-f5' where id = pg_temp.u('f5');
-- back: first as an applicant and on a list, then as an account with an invite of its own
insert into team_people (id, team_id, name, email, phone, step) values ('d1261000-0000-4000-8000-0000000000f5', pg_temp.t(2), 'Returna Comebacker', 'returna@example.com', '+12145553350', 'exam');
select pg_temp.app('f5', 1, 'Returna', 'Comebacker', 'returna@example.com', '+12145553350'); select pg_temp.mk('f6', 'Returna Comebacker', null, null, 'returna@example.com');
insert into rep_invites (token, role, created_by, invited_email, used_by, used_at) values ('t-f6', 'agent', pg_temp.u('a1'), 'returna@example.com', pg_temp.u('f6'), now()), ('t-f6b', 'agent', pg_temp.u('a1'), 'returna@example.com', null, null);
do $$ declare o profiles; begin select * into o from profiles where id = 'a1261000-0000-4000-8000-0000000000f5'; o.full_name := 'Returna Comebacker'; perform account_forget(o); end $$;
select is((select count(*) from account_devices where user_id = pg_temp.u('f5')) + (select count(*) from rep_invites where token = 't-f5' and invited_email is not null), 0::bigint, 'o1 what the old account left is gone');
select is((select string_agg(token, ',' order by token) from rep_invites where invited_email = 'returna@example.com'), 't-f6,t-f6b', 'o2 her new invites are untouched');
select is((select first_name || ' ' || status from team_applications where id = 'f1261000-0000-4000-8000-0000000000f5') || ' ' || pg_temp.line('Returna Comebacker', 2), 'Returna pending Returna Comebacker / +12145553350 / returna@example.com / here / no account', 'o3 and so are the application and the line from after');
select is((select full_name || ' ' || email from profiles where id = pg_temp.u('f6')), 'Returna Comebacker returna@example.com', 'o4 and the new account');
-- an invite that was passed on: it was sent to somebody who has an account of their own
select pg_temp.mk('f7', 'Original Olsen', null, null, 'olsen@example.com'); select pg_temp.mk('f8', 'Olsen Forwardee', 1, null, 'forwardee@example.com');
insert into rep_invites (token, role, created_by, invited_email, used_by, used_at) values ('t-f8', 'agent', pg_temp.u('a1'), 'olsen@example.com', pg_temp.u('f8'), now()), ('t-f7', 'agent', pg_temp.u('a1'), 'olsen@example.com', null, null); select pg_temp.app('f7', 2, 'Olsen', 'Original', 'olsen@example.com', '+12145553357');
select is(pg_temp.gone('f8'), 'ok', 'o5 the one it was passed to deletes');
select is((select invited_email from rep_invites where token = 't-f7') || ' ' || (select first_name || ' ' || status from team_applications where id = 'f1261000-0000-4000-8000-0000000000f7'), 'olsen@example.com Olsen pending', 'o6 the other keeps their own invite and application');

-- ── j. a permanent record can't be used for anything else ──
insert into rep_invites (token, role, created_by) values ('t-blank', 'agent', pg_temp.u('a1'));
insert into admin_audit_log (action, target_table, target_id, new_values, at) select 'insert', 'rep_invites', id::text, '{"invited_email":"keep@example.com"}', now() - interval '1 day' from rep_invites where token = 't-blank';
select throws_ok($$ update admin_audit_log set new_values = '{}' where new_values ->> 'invited_email' = 'keep@example.com' $$, '42501', null, 'j1 an empty invite is no reason to edit its line: nobody deleted');
select throws_ok(format($$ update admin_audit_log set actor_name = 'Deleted user', action = 'x' where target_id = %L $$, pg_temp.u('70')), '42501', null, 'j2 nor is a deleted person a reason to change what was done');

select * from finish();
rollback;
