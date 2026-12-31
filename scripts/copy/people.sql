-- P1259: makes made-up people on the test copy. Lives in the copy's own corner; live never has it.
create or replace function copy.person(p_id uuid, p_email text, p_name text, p_role text, p_test boolean default false, p_demo boolean default false) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_email !~ '@(example\.com|ohvara\.internal|notices\.ohvara\.com)$' then raise exception 'Only made-up addresses on the copy'; end if;
  insert into pending_signups (email, role, created_at) values (p_email, p_role, now()) on conflict (email) do update set role = excluded.role, created_at = now();
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated', p_email, '', now(), jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', p_role, 'copy', true), jsonb_build_object('full_name', p_name), now(), now(), '', '', '', '');
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (p_id::text, p_id, jsonb_build_object('sub', p_id::text, 'email', p_email, 'email_verified', true), 'email', now(), now(), now());
  update profiles set full_name = p_name, is_demo = p_demo, is_test = p_test, timezone = 'America/Chicago', timezone_confirmed_at = now(), terms_accepted_at = now() where id = p_id;
  if p_role = 'agent' then insert into agent_intro_seen (user_id, how) values (p_id, 'existing') on conflict do nothing; end if;
  return p_id;
end $$;

-- An account that only looks (P1288), with its real side open, as if somebody had set its new password. Nobody knows that password: sign in with a one-time link.
create or replace function copy.looks(p uuid) returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if to_regprocedure('public.ghost_arm(uuid)') is null then return; end if;   -- an older copy
  perform ghost_arm(p);
  update auth.users set encrypted_password = crypt(gen_random_uuid()::text, gen_salt('bf', 4)) where id = p;
  update ghost_keys set armed_at = now() - interval '1 minute' where profile_id = p;
  update profiles set ghost_real_at = now() where id = p;
  insert into athena_people (agent_id, is_on) values (p, true) on conflict (agent_id) do update set is_on = true, solo = false, team_id = null;
end $$;

-- 555-01xx in thirty area codes: three thousand numbers nobody has
create or replace function copy.phone(i int) returns text language sql immutable as $$
  select '+1' || (array[205,210,214,303,305,312,404,407,480,501,502,512,513,602,615,702,704,713,770,801,803,813,816,832,843,901,904,915,919,972])[1 + (i / 100) % 30] || '55501' || lpad((i % 100)::text, 2, '0')
$$;
create or replace function copy.first(i int) returns text language sql immutable as $$ select (array['Ann','Bo','Cora','Dale','Edie','Finn','Gail','Hank','Ines','Jude','Kay','Leon','Mae','Ned','Opal','Pete','Quin','Rosa','Saul','Tess','Uma','Vern','Wren','Xavi','Yara','Zeke'])[1 + i % 26] $$;
create or replace function copy.last(i int) returns text language sql immutable as $$ select (array['Abbott','Barlow','Cobb','Dunne','Ellery','Frost','Gentry','Holt','Irvin','Jessup','Kemp','Lowry','Mercer','Nash','Oakes','Pruitt','Quarles','Rowe','Sutter','Tate','Underhill','Vance','Whitlow','Yates','Zeller'])[1 + (i / 26) % 25] $$;

-- the same made-up test team live has, with every feature that's on for it there
create or replace function copy.test_team(p_team uuid) returns void language plpgsql security definer set search_path = public as $$
declare own uuid := '3f2b2df7-40b1-4921-80e2-09981c819642'; him uuid; acct uuid := 'c0c0c0c0-0000-4000-8000-000000000020';
begin
  insert into agent_teams (id, name, leader_id, is_test, kind, call_sheets_on, size_hint) values (p_team, 'CC Test Agency', own, true, 'house', true, '1-5');
  perform test_team_fill();
  update team_ai set cfg = coalesce(cfg, '{}') || '{"tracker_notes": true}' where team_id = p_team;
  update team_tracker_settings set paths_on = true, own_updates = true where team_id = p_team;
  insert into door_teams (team_id, is_on) values (p_team, true) on conflict (team_id) do update set is_on = true;
  insert into idea_teams (team_id, is_on) values (p_team, true) on conflict (team_id) do update set is_on = true;
  insert into save_teams (team_id, is_on) values (p_team, true) on conflict (team_id) do update set is_on = true;
  insert into team_news_settings (team_id, is_on) values (p_team, true) on conflict (team_id) do update set is_on = true;
  -- one of the made-up people on the Tracker has the recruit portal and an account
  select id into him from team_people where team_id = p_team and name = 'Marcus Dunn';
  insert into team_path (person_id, team_id, email, token, made_by, reminders) values (him, p_team, 'recruit@ohvara.internal', encode(extensions.gen_random_bytes(32), 'hex'), own, false);
  perform copy.person(acct, 'recruit@ohvara.internal', 'Marcus Dunn', 'recruit', true, true);
  perform recruit_account(him, acct);
end $$;

-- an everyday team with real-looking amounts of work: agents, each with leads at every stage and clients
create or replace function copy.agency(p_team uuid, p_agents int, p_leads int, p_clients int) returns void language plpgsql security definer set search_path = public as $$
declare boss uuid := 'c0c0c0c0-0000-4000-8000-000000000010'; busy uuid := 'c0c0c0c0-0000-4000-8000-000000000011'; none uuid := 'c0c0c0c0-0000-4000-8000-000000000012'; a uuid; i int; k int := 0; j int; b int; st text; lid uuid; out_ text;
  states text[] := array['TX','FL','GA','OH','NC','AZ','TN','SC'];
begin
  insert into agent_teams (id, name, leader_id, kind, call_sheets_on) values (p_team, 'Maple Street Agency', boss, 'house', true);
  perform agent_team_put(boss, p_team, 'admin', boss); update agent_team_members set role = 'leader' where agent_id = boss;
  perform agent_team_put(none, p_team, 'admin', boss);
  for i in 0 .. p_agents loop
    a := case i when 0 then busy else copy.person(gen_random_uuid(), format('agent%s@example.com', i), copy.first(i * 7) || ' ' || copy.last(i * 31), 'agent') end;
    perform agent_team_put(a, p_team, 'admin', boss); b := 0;
    for j in 1 .. p_leads loop
      k := k + 1; st := (array['new','contacting','booked','met','follow_up','lost'])[1 + j % 6]; out_ := case st when 'follow_up' then 'follow_up' when 'lost' then 'not_interested' end;
      insert into leads (source, business_name, contact_name, phone, city, state, status, lead_type, inbound_stage, outcome, outcome_at, outcome_reason, follow_up_at, assigned_rep_id, delivered_at, from_sheet, created_at)
      values ('google_maps', copy.first(k) || ' ' || copy.last(k), copy.first(k) || ' ' || copy.last(k), copy.phone(k), 'Austin', states[1 + k % 8], 'New', 'general_life', st, out_, case when out_ is not null then now() - make_interval(days => j % 20) end,
        case st when 'lost' then 'Not interested' end, case st when 'follow_up' then now() + make_interval(days => 1 + j % 5) end, a, now() - make_interval(days => j % 45), true, now() - make_interval(days => j % 45))
      returning id into lid;
      if st = 'booked' then insert into inbound_events (lead_id, agent_id, kind, state, at, label, detail, actor_name, actor_role) values (lid, a, 'booked', 'done', now(), 'Appointment booked', jsonb_build_object('appointment_at', date_trunc('hour', now()) + make_interval(days => 1 + b / 4, hours => 2 * (b % 4))), 'Copy', 'system'); b := b + 1; end if;   -- nobody is booked twice at once: the portal refuses that
    end loop;
    insert into policies (agent_id, client_first_name, client_last_name, client_phone, client_city, state, client_timezone, policy_sold_date, effective_date, monthly_premium, status, product_name, carrier_name, source, draft_day, fulfillment_assigned)
    select a, copy.first(k + c), copy.last((k + c) * 3), copy.phone(1500 + k + c), 'Austin', states[1 + c % 8], 'America/Chicago', current_date - (c * 11), current_date - (c * 11), 40 + (c * 13) % 160, 'In Effect', 'Whole Life', (array['Americo','Corebridge','Foresters','Mutual of Omaha'])[1 + c % 4], 'agent_added', 1 + c % 28, false from generate_series(1, p_clients) c;
  end loop;
end $$;
revoke all on all functions in schema copy from public, anon, authenticated; grant execute on function copy.hold_email(jsonb), copy.hold_text(jsonb) to supabase_auth_admin;
