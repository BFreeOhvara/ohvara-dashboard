-- 340_p1184_team_join_link — P1184 (Brayden, Dec 15): a permanent team sign-up link.
--
-- Each team gets one link that never expires and works for any number of people: portal.ohvara.com/join/<code>.
-- Our house team's code is its name as a slug (saint-imperial); an agency's is a random code. Opening it shows
-- Create account with "You're joining <team>"; the new account is on the team straight away (claim-invite, service
-- role, team_link_put). Someone signed in confirms on the page (team_link_join). The Team Leader turns the link off
-- and on, or makes a new one (the old code stops working), from the Team page; the leader + admins get a bell alert
-- for every join. Codes live in their own table that nobody reads directly; everything goes through these functions.
--
--   team_join_link()              leader: the current link (made on first ask) + how many joined by link
--   team_join_link_set(on)        leader: turn it off / on
--   team_join_link_new()          leader: retire the current code, make a new one (on)
--   team_link_info(code)          service role only: { state ok|off|invalid, team, kind, owner, link_id, team_id }
--   team_link_put(agent, code)    service role only: a new account joins (claim-invite)
--   team_link_join(code, confirm) signed-in agent: confirm=false previews, confirm=true joins (leaves another team)
--   invite_oauth_holds.link_id    a Google/Apple hold made from a team link (invite_id is then null)

-- 1. Codes -------------------------------------------------------------------------------------------------------------
create table if not exists public.team_join_links (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.agent_teams(id) on delete cascade,
  code       text not null unique check (code = lower(code) and code ~ '^[a-z0-9][a-z0-9-]{2,62}$'),
  active     boolean not null default true,
  made_by    uuid,
  made_at    timestamptz not null default now(),
  retired_at timestamptz
);
create unique index if not exists team_join_links_current on public.team_join_links (team_id) where retired_at is null;
alter table public.team_join_links enable row level security;
revoke all on public.team_join_links from public, anon, authenticated;
grant all on public.team_join_links to service_role;
comment on table public.team_join_links is
  'P1184: permanent team sign-up links. One current code per team (retired_at null); retired codes stay so an old link says "no longer active". Read only through the team_join_link* / team_link_* functions.';

-- 2. Joined by link ----------------------------------------------------------------------------------------------------
alter table public.agent_team_members drop constraint if exists agent_team_members_how_check;
alter table public.agent_team_members add constraint agent_team_members_how_check
  check (how in ('admin', 'invite', 'request', 'leader', 'link'));

-- 3. Google / Apple from a team link: the hold names the link instead of an invite ----------------------------------
alter table public.invite_oauth_holds alter column invite_id drop not null;
alter table public.invite_oauth_holds add column if not exists link_id uuid references public.team_join_links(id) on delete cascade;
alter table public.invite_oauth_holds drop constraint if exists invite_oauth_holds_one_source;
alter table public.invite_oauth_holds add constraint invite_oauth_holds_one_source
  check ((invite_id is null) <> (link_id is null));
create index if not exists invite_oauth_holds_link_idx on public.invite_oauth_holds (link_id) where link_id is not null;

-- 4. Alerts: the Team Leader (agent) and admins ------------------------------------------------------------------------
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select v.type, v.roles, v.label, false, null, true, true, false, true,
       coalesce((select max(sort) from public.notification_types), 0) + v.n, true
  from (values ('team_link_joined', array['agent'], 'Someone joined your team from your sign-up link', 1),
               ('team_link_joined_admin', array['admin'], 'Someone joined a team from its sign-up link', 2)) v(type, roles, label, n)
 where not exists (select 1 from public.notification_types t where t.type = v.type);

-- 5. Helpers -----------------------------------------------------------------------------------------------------------
-- A new code: our house team → its name as a slug (plus 4 characters if taken or on a new link); an agency → random.
create or replace function public.team_link_code(p_team uuid, p_fresh boolean) returns text
language plpgsql volatile security definer set search_path = public as $$
declare t agent_teams; base text; c text; i int := 0;
begin
  select * into t from agent_teams where id = p_team;
  if t.kind = 'house' then
    base := left(btrim(regexp_replace(lower(coalesce(t.name, 'team')), '[^a-z0-9]+', '-', 'g'), '-'), 40);
    if length(base) < 3 then base := 'team-' || base; end if;
    c := base;
    while p_fresh or exists (select 1 from team_join_links where code = c) loop
      c := base || '-' || substr(md5(gen_random_uuid()::text), 1, 4);
      p_fresh := false;
      i := i + 1;
      if i > 20 then raise exception 'Could not make a link code'; end if;
      exit when not exists (select 1 from team_join_links where code = c);
    end loop;
  else
    loop
      c := substr(md5(gen_random_uuid()::text), 1, 10);
      exit when not exists (select 1 from team_join_links where code = c);
    end loop;
  end if;
  return c;
end; $$;
revoke all on function public.team_link_code(uuid, boolean) from public, anon, authenticated;

-- The leader's view of their link.
create or replace function public.team_join_link_view(p_team uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'code', l.code, 'on', l.active, 'made_at', l.made_at, 'team', t.name, 'kind', t.kind,
    'joined', (select count(*) from agent_team_members m where m.team_id = p_team and m.how = 'link'))
    from team_join_links l join agent_teams t on t.id = l.team_id
   where l.team_id = p_team and l.retired_at is null
$$;
revoke all on function public.team_join_link_view(uuid) from public, anon, authenticated;

-- Is this team taking people? Our house team while active; an agency while it's on (not paused / ended).
create or replace function public.team_link_team_on(p_team uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select t.active and (t.kind = 'house' or agency_is_on(t.status)) from agent_teams t where t.id = p_team), false)
$$;
revoke all on function public.team_link_team_on(uuid) from public, anon, authenticated;

-- 6. Team Leader -------------------------------------------------------------------------------------------------------
create or replace function public.team_join_link() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := agent_team_led_by(me);
begin
  if tid is null then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  if not exists (select 1 from team_join_links where team_id = tid and retired_at is null) then
    insert into team_join_links (team_id, code, made_by) values (tid, team_link_code(tid, false), me)
    on conflict do nothing;
  end if;
  return team_join_link_view(tid);
end; $$;
revoke all on function public.team_join_link() from public, anon;
grant execute on function public.team_join_link() to authenticated;

create or replace function public.team_join_link_set(p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := agent_team_led_by(me);
begin
  if tid is null then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  perform team_join_link();
  update team_join_links set active = coalesce(p_on, false) where team_id = tid and retired_at is null;
  return team_join_link_view(tid);
end; $$;
revoke all on function public.team_join_link_set(boolean) from public, anon;
grant execute on function public.team_join_link_set(boolean) to authenticated;

create or replace function public.team_join_link_new() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := agent_team_led_by(me);
begin
  if tid is null then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  update team_join_links set retired_at = now(), active = false where team_id = tid and retired_at is null;
  insert into team_join_links (team_id, code, made_by) values (tid, team_link_code(tid, true), me);
  return team_join_link_view(tid);
end; $$;
revoke all on function public.team_join_link_new() from public, anon;
grant execute on function public.team_join_link_new() to authenticated;

-- 7. Opening a link ----------------------------------------------------------------------------------------------------
-- Service role only (claim-invite answers the signed-out page). A retired, switched-off or off-team code = 'off'.
create or replace function public.team_link_info(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare l team_join_links; t agent_teams;
begin
  select * into l from team_join_links where code = lower(btrim(coalesce(p_code, '')));
  if l.id is null then return jsonb_build_object('state', 'invalid'); end if;
  select * into t from agent_teams where id = l.team_id;
  if l.retired_at is not null or not l.active or not team_link_team_on(l.team_id) then
    return jsonb_build_object('state', 'off');
  end if;
  return jsonb_build_object('state', 'ok', 'link_id', l.id, 'team_id', t.id, 'team', t.name, 'kind', t.kind,
    'leader_id', t.leader_id,
    -- P1132: an agency's joining notice names the owner (first name only).
    'owner', case when t.kind = 'agency' then nullif(split_part(btrim(coalesce((select full_name from profiles where id = t.leader_id), '')), ' ', 1), '') end);
end; $$;
revoke all on function public.team_link_info(text) from public, anon, authenticated;

-- Put an agent on the link's team and tell the Team Leader + admins.
create or replace function public.team_link_joined(p_agent uuid, p_team uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t agent_teams; nm text;
begin
  select * into t from agent_teams where id = p_team;
  perform agent_team_put(p_agent, p_team, 'link', t.leader_id);
  select coalesce(nullif(btrim(full_name), ''), 'A new agent') into nm from profiles where id = p_agent;
  if t.leader_id is not null and t.leader_id <> p_agent then
    begin
      perform notify(t.leader_id, 'team_link_joined', 'New agent joined ' || t.name || ': ' || nm,
        nm || ' made their account from your team sign-up link.', '/agent/team', false,
        'team_link_joined:' || p_agent || ':' || p_team, '{}'::jsonb);
    exception when others then raise warning 'team_link_joined leader: %', sqlerrm;
    end;
  end if;
  perform route_notify_admins('team_link_joined_admin', 'New agent joined ' || t.name || ': ' || nm,
    nm || ' joined ' || t.name || ' from its sign-up link.', '/admin/agents', 'team_link_joined:' || p_agent || ':' || p_team);
end; $$;
revoke all on function public.team_link_joined(uuid, uuid) from public, anon, authenticated;

-- A brand-new account from the link (claim-invite, service role). Agents only; never a Team Leader's own account.
create or replace function public.team_link_put(p_agent uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare i jsonb := team_link_info(p_code);
begin
  if i->>'state' <> 'ok' then return jsonb_build_object('ok', false, 'state', i->>'state'); end if;
  if agent_team_led_by(p_agent) is not null then return jsonb_build_object('ok', false, 'state', 'leader'); end if;
  if agent_team_of(p_agent) = (i->>'team_id')::uuid then return jsonb_build_object('ok', true, 'already', true); end if;
  perform team_link_joined(p_agent, (i->>'team_id')::uuid);
  return jsonb_build_object('ok', true);
end; $$;
revoke all on function public.team_link_put(uuid, text) from public, anon, authenticated;

-- 8. Someone signed in opens the link ----------------------------------------------------------------------------------
-- p_confirm false: what the page shows ({ state, team, kind, owner, here, leader, from }). true: join (leaving the
-- team they're on, which the page said first). Never a silent switch: a person on another team must confirm.
create or replace function public.team_link_join(p_code text, p_confirm boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); i jsonb := team_link_info(p_code); cur uuid; cur_name text; tid uuid;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if i->>'state' <> 'ok' then return jsonb_build_object('state', i->>'state'); end if;
  tid := (i->>'team_id')::uuid;
  if not exists (select 1 from profiles where id = me and role::text = 'agent' and coalesce(is_active, true) and deleted_at is null) then
    return jsonb_build_object('state', 'not_agent', 'team', i->>'team');
  end if;
  cur := agent_team_of(me);
  select name into cur_name from agent_teams where id = cur;
  if cur = tid then return jsonb_build_object('state', 'here', 'team', i->>'team'); end if;
  if agent_team_led_by(me) is not null or exists (select 1 from agent_teams where leader_id = me and kind = 'agency' and status = 'pending') then
    return jsonb_build_object('state', 'leader', 'team', i->>'team', 'from', cur_name);
  end if;
  if not coalesce(p_confirm, false) then
    return jsonb_build_object('state', 'ask', 'team', i->>'team', 'kind', i->>'kind', 'owner', i->>'owner', 'from', cur_name);
  end if;
  if cur is not null then
    -- Leaving a team tells its leader, the same as team_leave().
    perform notify((select leader_id from agent_teams where id = cur), 'agency_notice',
      coalesce((select nullif(btrim(full_name), '') from profiles where id = me), 'An agent') || ' left your team',
      'They joined ' || (i->>'team') || ' from its sign-up link.', '/agent/team', false,
      'team_left_owner:' || me || ':' || now()::text, '{}'::jsonb);
  end if;
  perform team_link_joined(me, tid);
  return jsonb_build_object('state', 'joined', 'team', i->>'team', 'from', cur_name);
end; $$;
revoke all on function public.team_link_join(text, boolean) from public, anon;
grant execute on function public.team_link_join(text, boolean) to authenticated;
