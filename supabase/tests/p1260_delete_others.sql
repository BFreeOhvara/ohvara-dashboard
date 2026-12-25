-- p1260_delete_others — pgTAP checks for 391: the ways a delete could hurt somebody else, fail, or leave something in a corner. Each one was found
-- by a reviewer who ran it against the first version.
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

-- ── j. a permanent record can't be used for anything else ──
insert into rep_invites (token, role, created_by) values ('t-blank', 'agent', pg_temp.u('a1'));
insert into admin_audit_log (action, target_table, target_id, new_values, at) select 'insert', 'rep_invites', id::text, '{"invited_email":"keep@example.com"}', now() - interval '1 day' from rep_invites where token = 't-blank';
select throws_ok($$ update admin_audit_log set new_values = '{}' where new_values ->> 'invited_email' = 'keep@example.com' $$, '42501', null, 'j1 an empty invite is no reason to edit its line: nobody deleted');
select throws_ok(format($$ update admin_audit_log set actor_name = 'Deleted user', action = 'x' where target_id = %L $$, pg_temp.u('70')), '42501', null, 'j2 nor is a deleted person a reason to change what was done');

select * from finish();
rollback;
