-- P1210 (Brayden, Dec 18): Saint Imperial team tracking + a Recruiting tab.
--   * Every application from saintimperialgroup.com (licensed, getting licensed, I lead a team) goes to ALL the team's
--     Team Leaders: bell + push + email (team_application, now on), and one line in Discord #leaders-chat (the deal bot
--     takes it from team_bot_recruits_take; no phone / email in Discord). Admins keep their own alert.
--   * The Recruiting tab (leaders of our house team, and admins): stage New → Contacted → Interview → Contracting →
--     Joined / Not a fit, notes, who's handling it (a leader), ad source (utm_* + landing page). Every change is logged.
--   * The WhatsApp team roster: every number in team_wa_senders (account or not, deals or not), with today / week /
--     month AP the same way the Discord leaderboard counts it (Central time), so leaders can see who still needs a name.
-- No change to team_page / team_board / the bot's deal functions.

-- 1. Recruiting columns on the application.
alter table public.team_applications
  add column if not exists stage       text not null default 'new',
  add column if not exists path        text,
  add column if not exists utm         jsonb not null default '{}'::jsonb,
  add column if not exists assigned_to uuid references public.profiles(id) on delete set null,
  add column if not exists stage_at    timestamptz,
  add column if not exists discord_at  timestamptz;
alter table public.team_applications drop constraint if exists team_applications_stage_check;
alter table public.team_applications add constraint team_applications_stage_check
  check (stage in ('new', 'contacted', 'interview', 'contracting', 'joined', 'not_fit'));
alter table public.team_applications drop constraint if exists team_applications_path_check;
alter table public.team_applications add constraint team_applications_path_check
  check (path is null or path in ('licensed', 'getting_licensed', 'team'));
alter table public.team_applications drop constraint if exists team_applications_utm_check;
alter table public.team_applications add constraint team_applications_utm_check
  check (jsonb_typeof(utm) = 'object' and length(utm::text) <= 2000);

-- What they picked on the site. Older rows (before the form sent it): "Team builder" note → team, else by licensed.
create or replace function public.team_application_path(p_licensed boolean, p_note text) returns text
language sql immutable set search_path = public as $$
  select case when coalesce(p_note, '') ilike 'Team builder%' then 'team'
              when p_licensed then 'licensed' else 'getting_licensed' end
$$;
revoke execute on function public.team_application_path(boolean, text) from public, anon, authenticated;

update public.team_applications set path = team_application_path(licensed, note) where path is null;
update public.team_applications set stage = case status when 'invited' then 'joined' when 'declined' then 'not_fit' else stage end,
                                    stage_at = coalesce(stage_at, decided_at, created_at)
 where stage_at is null;
-- Applications from before today are not re-posted in Discord.
update public.team_applications set discord_at = now() where discord_at is null;
create index if not exists team_applications_discord on public.team_applications (created_at) where discord_at is null;

-- 2. The log: stage changes, notes, who's handling it, invites. Read only through team_recruits().
create table if not exists public.team_application_log (
  id             bigserial primary key,
  application_id uuid not null references public.team_applications(id) on delete cascade,
  at             timestamptz not null default now(),
  by_id          uuid references public.profiles(id) on delete set null,
  by_name        text,
  kind           text not null check (kind in ('stage', 'note', 'assign', 'invite')),
  from_stage     text,
  to_stage       text,
  note           text check (note is null or char_length(note) <= 1000)
);
create index if not exists team_application_log_app on public.team_application_log (application_id, at);
alter table public.team_application_log enable row level security;
revoke all on public.team_application_log from anon, authenticated;
revoke all on sequence public.team_application_log_id_seq from anon, authenticated;

-- An invite sent (send-agent-invite) → Joined; an admin's Decline → Not a fit. Both logged.
create or replace function public.team_applications_stage_sync() returns trigger
language plpgsql set search_path = public as $$
declare who text;
begin
  if new.status = 'declined' and old.status is distinct from 'declined' and new.stage <> 'not_fit' then
    select full_name into who from profiles where id = new.decided_by;
    insert into team_application_log (application_id, by_id, by_name, kind, from_stage, to_stage)
    values (new.id, new.decided_by, who, 'stage', old.stage, 'not_fit');
    new.stage := 'not_fit'; new.stage_at := now();
  end if;
  if new.invite_id is not null and old.invite_id is null then
    select full_name into who from profiles where id = new.decided_by;
    insert into team_application_log (application_id, by_id, by_name, kind, from_stage, to_stage, note)
    values (new.id, new.decided_by, who, 'invite', old.stage, 'joined', 'Invite emailed to ' || new.email);
    new.stage := 'joined'; new.stage_at := now();
  end if;
  return new;
end; $$;
revoke execute on function public.team_applications_stage_sync() from public, anon, authenticated;
drop trigger if exists team_applications_stage_sync on public.team_applications;
create trigger team_applications_stage_sync before update of status, invite_id on public.team_applications
  for each row execute function public.team_applications_stage_sync();

-- 3. Leaders' alert on (P1165 had it off: admins only). Same bell + push + email, mutable in Settings.
update public.notification_types set fires = true, label = 'Someone applied to join your team' where type = 'team_application';

-- 4. Save one (team-apply only). Same as live (P1165) plus: path + utm, and every Team Leader is told.
--    The old 9-argument call (team-apply before this deploy) still works: the two new arguments have defaults.
drop function if exists public.team_application_add(text, text, text, text, text, boolean, text, text, text);
create or replace function public.team_application_add(p_first text, p_last text, p_email text, p_phone text, p_state text,
  p_licensed boolean, p_years text, p_note text default null, p_source text default null,
  p_path text default null, p_utm jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := agent_team_ours(); t agent_teams; aid uuid; nm text; pth text; detail text; l uuid; u jsonb := '{}'::jsonb; k text;
begin
  select * into t from agent_teams where id = tid and active;
  if t.id is null or t.leader_id is null then raise exception 'No team to join yet' using errcode = 'P0001', hint = 'no_team'; end if;
  if exists (select 1 from team_applications where lower(email) = lower(btrim(p_email)) and status = 'pending') then
    return jsonb_build_object('ok', true, 'again', true);
  end if;
  pth := case when p_path in ('licensed', 'getting_licensed', 'team') then p_path else team_application_path(p_licensed, p_note) end;
  -- Only the ad-tracking keys, each a short string.
  if jsonb_typeof(p_utm) = 'object' then
    foreach k in array array['source', 'medium', 'campaign', 'content', 'term', 'landing', 'referrer'] loop
      if jsonb_typeof(p_utm -> k) = 'string' and btrim(p_utm ->> k) <> '' then
        u := u || jsonb_build_object(k, left(btrim(p_utm ->> k), 200));
      end if;
    end loop;
  end if;
  insert into team_applications (team_id, first_name, last_name, email, phone, state, licensed, years, note, source, path, utm, stage_at)
  values (t.id, p_first, p_last, p_email, p_phone, upper(btrim(p_state)), p_licensed, p_years, nullif(btrim(coalesce(p_note, '')), ''),
          p_source, pth, u, now())
  returning id, first_name || ' ' || last_name into aid, nm;
  detail := nm || ' (' || upper(p_state) || ', ' || team_recruit_path_word(pth) || ') applied to join ' || t.name
            || coalesce(' from ' || nullif(u ->> 'source', ''), '') || '.';
  for l in select team_leaders(t.id) loop
    perform notify(l, 'team_application', 'New applicant: ' || nm, detail, '/agent/team?tab=recruiting', true,
                   'team_app:' || aid, jsonb_build_object('application_id', aid));
  end loop;
  perform route_notify_admins('team_application_admin', 'New applicant: ' || nm, detail, '/admin/agents?tab=ours', 'team_app:' || aid);
  return jsonb_build_object('ok', true);
end; $$;

create or replace function public.team_recruit_path_word(p_path text) returns text
language sql immutable set search_path = public as $$
  select case p_path when 'licensed' then 'licensed' when 'team' then 'leads a team' else 'getting licensed' end
$$;
revoke execute on function public.team_recruit_path_word(text) from public, anon, authenticated;
revoke all on function public.team_application_add(text, text, text, text, text, boolean, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.team_application_add(text, text, text, text, text, boolean, text, text, text, text, jsonb) to service_role;

-- 5. Who may see the Recruiting tab: a Team Leader of a house team (his team), or an admin (every house team).
create or replace function public.team_recruit_team() returns uuid
language sql stable security definer set search_path = public as $$
  select t.id from agent_teams t where t.id = agent_team_led_by(auth.uid()) and t.kind = 'house'
$$;
revoke execute on function public.team_recruit_team() from public, anon, authenticated;

-- 6. The board: every application (newest first) with its log, plus the team's leaders (for "who's handling it").
create or replace function public.team_recruits() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); adm boolean := is_admin(); tid uuid := team_recruit_team();
begin
  if me is null or (not adm and tid is null) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'me', me,
    'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name)
                           from profiles p where p.id in (select team_leaders(coalesce(tid, agent_team_ours())))), '[]'::jsonb),
    'apps', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'first', a.first_name, 'last', a.last_name, 'name', a.first_name || ' ' || a.last_name,
        'email', a.email, 'phone', a.phone, 'state', a.state, 'licensed', a.licensed, 'path', a.path, 'years', a.years,
        'note', a.note, 'source', a.source, 'utm', a.utm, 'at', a.created_at, 'stage', a.stage, 'stage_at', a.stage_at,
        'status', a.status, 'invited', a.invite_id is not null, 'team', t.name,
        'assigned_to', a.assigned_to, 'assigned_name', ap.full_name,
        'log', coalesce((select jsonb_agg(jsonb_build_object('at', g.at, 'by', g.by_name, 'kind', g.kind, 'from', g.from_stage,
                                 'to', g.to_stage, 'note', g.note) order by g.at desc, g.id desc)
                           from team_application_log g where g.application_id = a.id), '[]'::jsonb))
        order by a.created_at desc)
      from team_applications a join agent_teams t on t.id = a.team_id left join profiles ap on ap.id = a.assigned_to
     where t.kind = 'house' and (adm or a.team_id = tid)), '[]'::jsonb));
end; $$;
revoke all on function public.team_recruits() from public, anon;
grant execute on function public.team_recruits() to authenticated;

-- 7. One change at a time: a stage, a note, or who's handling it (p_assign = a leader of that team; p_unassign clears).
create or replace function public.team_recruit_update(p_id uuid, p_stage text default null, p_note text default null,
  p_assign uuid default null, p_unassign boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); adm boolean := is_admin(); tid uuid := team_recruit_team(); a team_applications; who text;
        nt text := nullif(btrim(coalesce(p_note, '')), ''); aname text;
begin
  if me is null or (not adm and tid is null) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  select * into a from team_applications where id = p_id for update;
  if a.id is null or (not adm and a.team_id <> tid) then raise exception 'That application is gone' using errcode = 'P0001'; end if;
  select full_name into who from profiles where id = me;
  if p_stage is not null and p_stage <> a.stage then
    if p_stage not in ('new', 'contacted', 'interview', 'contracting', 'joined', 'not_fit') then
      raise exception 'Pick a stage' using errcode = 'P0001';
    end if;
    -- Back from Not a fit: open again, unless they've applied again since (that newer card is the open one).
    if a.stage = 'not_fit' and a.status = 'declined' then
      if exists (select 1 from team_applications x where lower(x.email) = lower(a.email) and x.status = 'pending' and x.id <> a.id) then
        raise exception 'They applied again. Use the newer card' using errcode = 'P0001';
      end if;
      update team_applications set status = 'pending', decided_by = null, decided_at = null where id = a.id;
    end if;
    if p_stage = 'not_fit' and a.status = 'pending' then
      -- the trigger logs the stage move; set the stage first so it doesn't log twice
      update team_applications set stage = 'not_fit', stage_at = now() where id = a.id;
      update team_applications set status = 'declined', decided_by = me, decided_at = now() where id = a.id;
      insert into team_application_log (application_id, by_id, by_name, kind, from_stage, to_stage) values (a.id, me, who, 'stage', a.stage, 'not_fit');
    else
      update team_applications set stage = p_stage, stage_at = now() where id = a.id;
      insert into team_application_log (application_id, by_id, by_name, kind, from_stage, to_stage) values (a.id, me, who, 'stage', a.stage, p_stage);
    end if;
  end if;
  if p_unassign and a.assigned_to is not null then
    update team_applications set assigned_to = null where id = a.id;
    insert into team_application_log (application_id, by_id, by_name, kind, note) values (a.id, me, who, 'assign', 'Nobody handling it');
  elsif p_assign is not null and p_assign is distinct from a.assigned_to then
    if p_assign not in (select team_leaders(a.team_id)) then raise exception 'Only a Team Leader can handle it' using errcode = 'P0001'; end if;
    update team_applications set assigned_to = p_assign where id = a.id;
    select full_name into aname from profiles where id = p_assign;
    insert into team_application_log (application_id, by_id, by_name, kind, note) values (a.id, me, who, 'assign', aname || ' is handling it');
    if p_assign <> me then
      perform notify(p_assign, 'team_application', who || ' gave you an applicant: ' || a.first_name || ' ' || a.last_name,
                     'You''re handling ' || a.first_name || ' ' || a.last_name || ' on Recruiting.', '/agent/team?tab=recruiting', true,
                     'team_app_assign:' || a.id || ':' || p_assign, jsonb_build_object('application_id', a.id));
    end if;
  end if;
  if nt is not null then
    if char_length(nt) > 1000 then raise exception 'Keep the note under 1,000 characters' using errcode = 'P0001'; end if;
    insert into team_application_log (application_id, by_id, by_name, kind, note) values (a.id, me, who, 'note', nt);
  end if;
  return jsonb_build_object('ok', true);
end; $$;
revoke all on function public.team_recruit_update(uuid, text, text, uuid, boolean) from public, anon;
grant execute on function public.team_recruit_update(uuid, text, text, uuid, boolean) to authenticated;

-- 8. The deal bot posts new applications in #leaders-chat: take (marks them), give back (Discord failed).
create or replace function public.team_bot_recruits_take() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  with x as (
    update team_applications a set discord_at = now()
     where a.id in (select id from team_applications where discord_at is null and created_at > now() - interval '3 days'
                     order by created_at limit 10 for update skip locked)
    returning a.id, a.first_name, a.last_name, a.state, a.licensed, a.path, a.source, a.utm, a.created_at)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', first_name || ' ' || last_name, 'state', state, 'licensed', licensed,
           'path', path, 'source', coalesce(nullif(utm ->> 'source', ''), nullif(source, '')), 'campaign', utm ->> 'campaign',
           'at', created_at) order by created_at), '[]'::jsonb) into v from x;
  return v;
end; $$;
create or replace function public.team_bot_recruits_back(p_ids uuid[]) returns void
language sql security definer set search_path = public as $$
  update team_applications set discord_at = null where id = any(p_ids)
$$;
revoke all on function public.team_bot_recruits_take() from public, anon, authenticated;
revoke all on function public.team_bot_recruits_back(uuid[]) from public, anon, authenticated;
grant execute on function public.team_bot_recruits_take() to service_role;
grant execute on function public.team_bot_recruits_back(uuid[]) to service_role;

-- 9. The WhatsApp team: every number that posted a deal or added its name, account or not. Today / week / month by
--    Central time, the same windows the Discord leaderboard uses (team_board). Who it is: the agent it's linked to
--    (by hand, or that agent's verified cell / profile phone: team_sender_agent), else its /name, else its WhatsApp
--    name. `match`: an agent on the team with the same name, not linked yet (so a leader can link with one tap).
create or replace function public.team_wa_roster() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); adm boolean := is_admin(); tid uuid := agent_team_led_by(auth.uid());
        tz text := 'America/Chicago'; nowl timestamp := now() at time zone 'America/Chicago'; d0 timestamptz; w0 timestamptz; m0 timestamptz;
begin
  if me is null or (tid is null and not adm) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  tid := coalesce(tid, agent_team_ours());
  d0 := (nowl::date)::timestamp at time zone tz;
  w0 := (date_trunc('week', nowl))::timestamp at time zone tz;
  m0 := (date_trunc('month', nowl))::timestamp at time zone tz;
  return coalesce((select jsonb_agg(x order by (x->>'named')::boolean, coalesce(x->>'last_deal', '') desc, x->>'name') from (
    select jsonb_build_object(
      'sender_key', s.sender_key, 'wa_name', nullif(btrim(s.wa_name), ''), 'real_name', nullif(btrim(s.real_name), ''),
      'named', nullif(btrim(s.real_name), '') is not null or ag.a is not null,
      'name', coalesce(p.full_name, nullif(btrim(s.real_name), ''), nullif(btrim(s.wa_name), ''), 'WhatsApp number'),
      'named_via', s.named_via, 'ends', case when s.sender_key like '+%' then right(s.sender_key, 4) end,
      'agent_id', ag.a, 'agent', p.full_name, 'by_hand', s.agent_id is not null and s.agent_id = ag.a,
      'match', (select jsonb_build_object('agent_id', mp.id, 'name', mp.full_name)
                  from agent_team_members mm join profiles mp on mp.id = mm.agent_id
                 where ag.a is null and mm.team_id = tid and nullif(btrim(s.real_name), '') is not null
                   and lower(regexp_replace(btrim(mp.full_name), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(s.real_name), '\s+', ' ', 'g'))
                 limit 1),
      'today', jsonb_build_object('ap', coalesce(sum(w.ap) filter (where w.at >= d0), 0), 'deals', count(w.id) filter (where w.at >= d0)),
      'week',  jsonb_build_object('ap', coalesce(sum(w.ap) filter (where w.at >= w0), 0), 'deals', count(w.id) filter (where w.at >= w0)),
      'month', jsonb_build_object('ap', coalesce(sum(w.ap) filter (where w.at >= m0), 0), 'deals', count(w.id) filter (where w.at >= m0)),
      'all',   jsonb_build_object('ap', coalesce(sum(w.ap), 0), 'deals', count(w.id)),
      'last_deal', max(w.at), 'first_at', s.first_at) x
      from team_wa_senders s
      cross join lateral (select team_sender_agent(tid, s.sender_key) a) ag
      left join profiles p on p.id = ag.a
      left join team_wins_resolved(tid) w on w.sender_key = s.sender_key
     where s.team_id = tid
     group by s.sender_key, s.wa_name, s.real_name, s.named_via, s.agent_id, s.first_at, ag.a, p.full_name) z), '[]'::jsonb);
end; $$;
revoke all on function public.team_wa_roster() from public, anon;
grant execute on function public.team_wa_roster() to authenticated;
