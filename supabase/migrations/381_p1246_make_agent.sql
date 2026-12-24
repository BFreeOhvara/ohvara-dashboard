-- 381_p1246_make_agent.sql — P1246: Make them an agent, and back (Brayden, Dec 24: live for the test team). Also: someone who only got a
-- copied link gets the reminder emails too, and the "You're in" email holds a link that signs them in and asks for a password.
-- Same account, same sign-in: the role changes and their name, NPN, states, files and history stay with them.
-- $0 that day (Brayden, Dec 23). The one thing that can cost: a leader who pays for the whole team's Dialer. They see that price first, and
-- only their own yes, to that exact price, goes through. The server checks the steps (recruit-path), then calls recruit_to_agent.

-- ── The new agent's own link ──
-- One use, 7 days, only ever emailed to them (never shown to a leader), and dead once they're not an agent. It lives beside the recruit links.
alter table public.recruit_links drop constraint recruit_links_how_check, add constraint recruit_links_how_check check (how in ('email', 'copy', 'again', 'mail', 'agent'));
-- The sign-in server gives every account a random password nobody knows. This remembers that one, so "did they pick their own?" has a true answer.
alter table public.team_path add column first_pass text;
update public.team_path w set first_pass = md5(coalesce(u.encrypted_password, '')) from auth.users u where u.id = w.user_id;
do $do$
declare d text := pg_get_functiondef('public.recruit_account(uuid, uuid)'::regprocedure); a text := 'set user_id = p_user, opened_at = null where';
begin
  if position('first_pass' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'P1246: recruit_account changed since this was written'; end if;
  execute replace(d, a, 'set user_id = p_user, opened_at = null, first_pass = (select md5(coalesce(u.encrypted_password, '''')) from auth.users u where u.id = p_user) where');
end $do$;
create function public.recruit_has_pass(p_person uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_path w join auth.users u on u.id = w.user_id where w.person_id = p_person and coalesce(u.encrypted_password, '') <> '' and md5(u.encrypted_password) is distinct from w.first_pass)
$$;
-- Everything their email needs. Server only: whoever holds this link is signed in as them.
create function public.recruit_agent_link(p_person uuid, p_by uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare raw text := encode(extensions.gen_random_bytes(32), 'hex'); r jsonb;
begin
  select jsonb_build_object('agent', true, 'person_id', p.id, 'name', p.name, 'email', lower(a.email), 'stop', w.stop_code, 'team', t.name, 'link', raw, 'pass', recruit_has_pass(p.id),
      'leader', split_part(btrim((select full_name from profiles where id = coalesce(p_by, p.handler, w.made_by, t.leader_id))), ' ', 1)) into r
    from team_people p join team_path w on w.person_id = p.id and w.user_id = p.agent_id join profiles u on u.id = p.agent_id and u.role::text = 'agent' and u.is_active and u.deleted_at is null
    join auth.users a on a.id = u.id join agent_teams t on t.id = p.team_id where p.id = p_person and not team_path_shut(p);
  if r is null then raise exception 'They didn''t start as a recruit here' using errcode = 'P0001'; end if;
  if (select count(*) from recruit_links where person_id = p_person and made_at > now() - interval '1 day') >= 12 then raise exception 'That''s a lot of links for one day. Try again tomorrow.' using errcode = 'P0001', hint = 'limit'; end if;
  insert into recruit_links (hash, person_id, how, made_by, expires_at) values (recruit_hash(raw), p_person, 'agent', p_by, now() + interval '7 days');
  return r;
end; $$;
-- A leader taps Email it again. Once they've picked a password they don't need it.
create function public.recruit_agent_mail(p_person uuid, p_by uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare by_ profiles;
begin
  select * into by_ from profiles where id = p_by and is_active and deleted_at is null;
  if by_.id is null or not (by_.role::text = 'admin' or p_by in (select team_leaders((select team_id from team_people where id = p_person)))) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  if recruit_has_pass(p_person) then raise exception 'They picked a password already, so they can sign in' using errcode = 'P0001', hint = 'pass'; end if;
  return recruit_agent_link(p_person, p_by);
end; $$;

create or replace function public.recruit_link_look(p_raw text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare pid uuid; good boolean; h text; p team_people; t text;
begin
  select l.person_id, l.used_at is null and l.expires_at > now(), l.how into pid, good, h from recruit_links l where l.hash = recruit_hash(p_raw);
  if pid is null then select x.person_id, x.user_id is null and x.expires_at > now() into pid, good from team_path x where x.token = p_raw; end if;
  if pid is null then return jsonb_build_object('state', 'bad'); end if;
  select * into p from team_people where id = pid; select name into t from agent_teams where id = p.team_id;
  if team_path_shut(p) or not exists (select 1 from team_tracker_settings where team_id = p.team_id and paths_on) then return jsonb_build_object('state', 'bad'); end if;
  if p.agent_id is not null then
    if not exists (select 1 from team_path w join profiles u on u.id = w.user_id where w.person_id = pid and u.id = p.agent_id and u.role::text = 'agent' and u.is_active and u.deleted_at is null) then return jsonb_build_object('state', 'bad'); end if;
    -- a recruit's link never opens an agent's account; it can still ask for the right one
    if h is distinct from 'agent' or not good then return jsonb_build_object('state', case when recruit_has_pass(pid) then 'signin' else 'old' end); end if;
    return jsonb_build_object('state', 'good', 'agent', true, 'ask', not recruit_has_pass(pid), 'first', split_part(btrim(p.name), ' ', 1), 'team', t);
  end if;
  if not good or h = 'agent' then return jsonb_build_object('state', 'old'); end if;
  return jsonb_build_object('state', 'good', 'first', split_part(btrim(p.name), ' ', 1), 'team', t, 'leader', my_path_me(pid) ->> 'leader', 'hello', (select hello_at is null from team_path where person_id = pid));
end; $$;
do $do$
declare d text := pg_get_functiondef('public.recruit_link_use(text)'::regprocedure); a text := '  select * into w from team_path where person_id = pid;'; b text;
begin
  if position('''agent''' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1246: recruit_link_use changed since this was written'; end if;
    execute replace(d, a, a || E'\n  if exists (select 1 from team_people where id = pid and agent_id = w.user_id) then   -- their own link: any other one out there stops here\n    update recruit_links set used_at = now() where person_id = pid and used_at is null;\n    return jsonb_build_object(''person_id'', pid, ''user_id'', w.user_id, ''agent'', true, ''email'', (select lower(email) from auth.users where id = w.user_id));\n  end if;');
  end if;
  d := pg_get_functiondef('public.recruit_link_again(text)'::regprocedure); b := '  if (select count(*) from recruit_links where person_id = pid and how = ''again''';
  if position('recruit_agent_link' in d) = 0 then
    if position(b in d) = 0 then raise exception 'P1246: recruit_link_again changed since this was written'; end if;
    execute replace(d, b, E'  if p.agent_id is not null then\n    if recruit_has_pass(pid) or p.agent_id is distinct from w.user_id or (select count(*) from recruit_links where person_id = pid and how = ''agent'' and made_at > now() - interval ''1 hour'') >= 3 then return null; end if;\n    return recruit_agent_link(pid, null);\n  end if;\n' || b);
  end if;
end $do$;

-- What the Dialer adds for the person who pays for the team, or null when nobody does.
create function public.recruit_dialer_cost(p_team uuid, p_user uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('cents', case t.kind when 'agency' then (select dialer_cents from agency_settings where id) else (select team_cents from dialer_settings where id) end,
      'payer', t.leader_id, 'payer_name', split_part(btrim(l.full_name), ' ', 1),
      -- turned back and forth in the same week: that week is already paid
      'paid_to', (select s.period_end from dialer_subscriptions s where s.agent_id = p_user and s.status in ('active', 'canceling', 'past_due') and s.period_end > billing_today()))
    from agent_teams t join profiles l on l.id = t.leader_id
   where t.id = p_team and t.kind in ('agency', 'house') and t.active
     and exists (select 1 from agency_sponsorships a where a.team_id = t.id and a.product = 'dialer' and a.agent_id is null and a.status in ('active', 'ending'))
$$;

-- A leader asks: where are they, and would it cost me anything?
create function public.recruit_agent_look(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare w team_path := recruit_lead_row(p_id); d jsonb := recruit_dialer_cost(w.team_id, w.user_id); v jsonb := recruit_view(p_id, true);
begin
  return jsonb_build_object('person_id', p_id, 'me', v -> 'me', 'rules', v -> 'rules', 'account', w.user_id is not null,
    'npn', (select coalesce(nullif(p.npn, ''), nullif(w.info ->> 'npn', '')) is not null from team_people p where p.id = p_id),
    'dialer', case when (d ->> 'cents')::int > 0 then (d - 'payer') || jsonb_build_object('mine', (d ->> 'payer')::uuid = auth.uid()) end);
end; $$;

create function public.recruit_to_agent(p_person uuid, p_by uuid, p_cents int default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare w team_path; p team_people; u profiles; by_ profiles; d jsonb; cost int; num text; sts text[];
begin
  select * into w from team_path where person_id = p_person for update;
  select * into p from team_people where id = p_person for update;
  select * into by_ from profiles where id = p_by and is_active and deleted_at is null;
  if w.person_id is null or by_.id is null or not (by_.role::text = 'admin' or p_by in (select team_leaders(p.team_id))) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  select * into u from profiles where id = w.user_id for update;
  if u.role::text = 'agent' and p.agent_id = u.id then return jsonb_build_object('ok', true, 'already', true); end if;   -- tapped twice
  if team_path_shut(p) or p.agent_id is not null then raise exception 'They aren''t on your list anymore' using errcode = 'P0001'; end if;
  if u.id is null or u.role::text <> 'recruit' or not u.is_active or u.deleted_at is not null then raise exception 'Send them their portal first' using errcode = 'P0001'; end if;
  num := coalesce(nullif(p.npn, ''), nullif(w.info ->> 'npn', ''));
  if num is null then raise exception 'Add their NPN first' using errcode = 'P0001', hint = 'missing'; end if;
  if not p.done ? 'upline' then raise exception 'Clear them for calls first' using errcode = 'P0001', hint = 'missing'; end if;
  d := recruit_dialer_cost(p.team_id, u.id); cost := coalesce((d ->> 'cents')::int, 0);
  if cost > 0 then
    if (d ->> 'payer')::uuid <> p_by then raise exception '% pays for the team''s Dialer, so % has to do this one', d ->> 'payer_name', d ->> 'payer_name' using errcode = 'P0001', hint = 'payer'; end if;
    if p_cents is distinct from cost then raise exception 'Check the Dialer price first' using errcode = 'P0001', hint = 'price'; end if;
  elsif coalesce(p_cents, 0) <> 0 then raise exception 'The Dialer price changed. Look again.' using errcode = 'P0001', hint = 'price';
  end if;

  perform set_config('p1246.switch', 'on', true);
  update profiles set role = 'agent', full_name = p.name, npn = num, phone = coalesce(phone, nullif(w.info ->> 'phone', ''), p.phone) where id = u.id;
  perform set_config('p1246.switch', '', true);
  -- their states, as they'd add them: not checked yet
  select array_agg(distinct s) into sts from unnest(coalesce(p.states, '{}') || array[upper(nullif(w.info ->> 'state', ''))]) s where s ~ '^[A-Z]{2}$';
  insert into agent_licenses (profile_id, state) select u.id, s from unnest(coalesce(sts, '{}')) s where not exists (select 1 from agent_licenses l where l.profile_id = u.id and l.state = s);
  update team_people set agent_id = u.id, npn = coalesce(nullif(npn, ''), num), updated_at = now() where id = p.id;
  perform agent_team_put(u.id, p.team_id, 'leader', p_by);
  update recruit_links set used_at = now() where person_id = p.id and used_at is null;   -- an old email can't open an agent's account, only ask for the new link
  update team_path set token = encode(extensions.gen_random_bytes(32), 'hex') where person_id = p.id;
  perform team_people_say(p.id, p_by, by_.full_name, 'step', 'Made an agent' || case when cost > 0 then '. Said yes to the Dialer at $' || to_char(cost / 100.0, 'FM999990.00') || ' a week' else '' end);
  return recruit_agent_link(p.id, p_by) || jsonb_build_object('ok', true, 'dialer', cost > 0);
end; $$;

-- A mistake: back to being a recruit. Not once they've worked as an agent.
create function public.recruit_from_agent(p_person uuid, p_by uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare w team_path; p team_people; by_ profiles;
begin
  select * into w from team_path where person_id = p_person for update;
  select * into p from team_people where id = p_person for update;
  select * into by_ from profiles where id = p_by and is_active and deleted_at is null;
  if w.person_id is null or by_.id is null or not (by_.role::text = 'admin' or p_by in (select team_leaders(p.team_id))) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  if p.agent_id is null then return jsonb_build_object('ok', true, 'already', true); end if;
  if p.agent_id is distinct from w.user_id or p.agent_id in (select team_leaders(p.team_id))
     or not exists (select 1 from agent_team_members where agent_id = p.agent_id and team_id = p.team_id) then raise exception 'They didn''t start as a recruit here' using errcode = 'P0001'; end if;
  if exists (select 1 from policies where agent_id = p.agent_id) or exists (select 1 from leads where assigned_closer_id = p.agent_id or assigned_rep_id = p.agent_id)
     or exists (select 1 from agent_billing_plans where agent_id = p.agent_id and setup_paid_at is not null) then
    raise exception 'They already have sales, leads or a plan here, so they stay an agent' using errcode = 'P0001', hint = 'worked'; end if;
  perform agent_team_put(p.agent_id, null, null, p_by);   -- a Dialer the team paid for runs out its week, then stops
  update team_people set agent_id = null, updated_at = now() where id = p.id;
  update recruit_links set used_at = now() where person_id = p.id and used_at is null;
  perform set_config('p1246.switch', 'on', true);
  update profiles set role = 'recruit' where id = w.user_id;
  perform set_config('p1246.switch', '', true);
  perform team_people_say(p.id, p_by, by_.full_name, 'step', 'Made a recruit again');
  return jsonb_build_object('ok', true);
end; $$;

-- No recruit link is ever made for an agent, whoever asks: a link is a sign-in.
do $do$
declare d text := pg_get_functiondef('public.recruit_link_new(uuid, text, uuid)'::regprocedure);
begin
  if position('agent_id' in d) > 0 then return; end if;
  if d !~ E'\nbegin\n' then raise exception 'P1246: recruit_link_new changed since this was written'; end if;
  execute regexp_replace(d, E'\nbegin\n', E'\nbegin\n  if exists (select 1 from team_people where id = p_person and agent_id is not null) then raise exception ''They already sign in to Ohvara as an agent'' using errcode = ''P0001'', hint = ''agent''; end if;\n');
end $do$;

-- The leader's list knows who came through the portal.
do $do$
declare d text := pg_get_functiondef('public.team_paths_json(uuid)'::regprocedure); a text := 'jsonb_object_agg(p.id, jsonb_build_object(';
begin
  if position('agent_now' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'P1246: team_paths_json changed since this was written'; end if;
  execute replace(d, a, 'jsonb_object_agg(p.id, case when p.agent_id = w.user_id then jsonb_build_object(''agent_now'', true, ''agent_pass'', recruit_has_pass(p.id)) else ''{}''::jsonb end || jsonb_build_object(');
end $do$;

-- Someone who only got a copied link gets the reminders too (Brayden, Dec 24), from the day after it was copied: by then it's in their hands.
do $do$
declare d text := pg_get_functiondef('public.my_path_mail_list(timestamptz)'::regprocedure); a text := 'and w.sent_at is not null and';
begin
  if position('''copy''' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1246: my_path_mail_list changed since this was written'; end if;
    execute replace(d, a, 'and (w.sent_at is not null or exists (select 1 from recruit_links l where l.person_id = w.person_id and l.how = ''copy'' and (l.made_at at time zone w.tz)::date < (p_now at time zone w.tz)::date)) and');
  end if;
  d := pg_get_functiondef('public.team_paths_json(uuid)'::regprocedure); a := '''mailed'', w.sent_at is not null,';
  if position('''copied''' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1246: team_paths_json changed since this was written'; end if;
    execute replace(d, a, a || ' ''copied'', exists (select 1 from recruit_links l where l.person_id = w.person_id and l.how = ''copy''),');
  end if;
end $do$;

-- An agent gets no recruit emails, and nobody is told they went quiet.
do $do$
declare f text; d text; a text;
begin
  foreach f in array array['public.my_path_mail_list(timestamptz)', 'public.my_path_quiet(timestamptz)'] loop
    d := pg_get_functiondef(f::regprocedure); a := 'not team_path_shut(p)';
    if position('p.agent_id is null' in d) > 0 then continue; end if;
    if position(a in d) = 0 then raise exception 'P1246: % changed since this was written', f; end if;
    execute replace(d, a, 'p.agent_id is null and ' || a);
  end loop;
end $do$;

-- The new agent's read-only copy of their seven steps, and their files.
create function public.recruit_back() returns jsonb language sql stable security definer set search_path = public as $$
  select recruit_view(w.person_id, false) || jsonb_build_object('ask', not recruit_has_pass(w.person_id)) from team_path w join team_people p on p.id = w.person_id and p.agent_id = w.user_id where w.user_id = auth.uid()
$$;
create function public.recruit_back_file(p_id uuid) returns text language sql stable security definer set search_path = public as $$
  select f.path from team_path_files f join team_path w on w.person_id = f.person_id join team_people p on p.id = w.person_id and p.agent_id = w.user_id where f.id = p_id and f.ready and w.user_id = auth.uid()
$$;

do $do$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and proname in ('recruit_has_pass', 'recruit_agent_link', 'recruit_agent_mail', 'recruit_dialer_cost', 'recruit_agent_look', 'recruit_to_agent', 'recruit_from_agent', 'recruit_back', 'recruit_back_file') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $do$;
grant execute on function public.recruit_agent_look(uuid), public.recruit_back(), public.recruit_back_file(uuid) to authenticated;
