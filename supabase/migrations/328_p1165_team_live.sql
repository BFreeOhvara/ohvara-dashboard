-- P1165 (Brayden, Dec 12, on Nate's Team Leader account): the Team page is the agents list with live status and
-- Listen in. Join requests and Saint Imperial page applications go to admins only.
--
--   1. Join requests (P1155) and applications (P1164): no Team Leader alert, no Team Leader list or answer. Admins
--      approve or decline in Admin › Agents (admin_team_requests / admin_team_decide, team_applications_open).
--   2. agent_presence + presence_ping(): the portal says "I'm open" about once a minute, so an agent reads Available.
--   3. team_listens: every time a Team Leader drops in on one of his agents' calls (who, which call, when, until when).
--      fulfillment-voice writes the start (team_listen_start) and the end when his leg leaves (team_listen_end_sid);
--      Stop listening also ends it (team_listen_stop). The agent sees "<name> is listening" (dialer_listening).
--   4. team_live(): each team agent's live status (On a call · Dialing · Available · Offline), the call they're on
--      and today's calls. The Team page reads it every few seconds.
-- No change to what callers hear: team agents' Dialer and team calls already play agent_team_settings.monitor_notice.

begin;

-- ── 1. Join requests and applications: admins only ─────────────────────────────────────────────────────────────
update public.notification_types set fires = false where type in ('team_join_request', 'team_application');
update public.notifications set read = true, read_at = now() where type in ('team_join_request', 'team_application') and not read;

create or replace function public.team_request_join(p_team uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := agent_team_ours(); rid uuid; lead_id uuid; nm text; tname text;
begin
  if me is null or not exists (select 1 from profiles where id = me and role::text = 'agent' and coalesce(is_active, true) and not coalesce(is_demo, false)) then
    raise exception 'Agents only' using errcode = '42501';
  end if;
  if agent_team_of(me) is not null then raise exception 'You''re already on a team' using errcode = 'P0001', hint = 'on_team'; end if;
  if agent_team_led_by(me) is not null or exists (select 1 from agent_teams where leader_id = me and kind = 'agency' and status = 'pending') then
    raise exception 'You run your own team' using errcode = 'P0001', hint = 'leader';
  end if;
  if p_team is not null and p_team is distinct from tid then
    raise exception 'To join an agency, use the invite from its owner' using errcode = 'P0001', hint = 'invite_only';
  end if;
  select leader_id, name into lead_id, tname from agent_teams where id = tid and active;
  if lead_id is null then raise exception 'No team to join yet' using errcode = 'P0001', hint = 'no_team'; end if;
  if exists (select 1 from agent_team_requests where agent_id = me and status = 'pending') then
    raise exception 'Your request is already in' using errcode = 'P0001', hint = 'pending';
  end if;
  insert into agent_team_requests (agent_id, team_id) values (me, tid) returning id into rid;
  select coalesce(nullif(btrim(full_name), ''), 'An agent') into nm from profiles where id = me;
  -- P1165: admins only (no Team Leader alert).
  perform route_notify_admins('team_join_request_admin', 'Join request: ' || nm, nm || ' asked to join ' || tname || '.',
                              '/admin/agents?tab=ours', 'team_req:' || rid);
  return jsonb_build_object('ok', true, 'request_id', rid);
end; $$;

-- The Team Leader's own list and answer are retired (admins answer). Kept as functions so an old page gets an answer.
create or replace function public.team_requests() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if agent_team_led_by(auth.uid()) is null then raise exception 'Team leaders only' using errcode = '42501'; end if;
  return '[]'::jsonb;
end; $$;

create or replace function public.team_decide(p_request uuid, p_approve boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  raise exception 'Join requests are answered by Ohvara admins now' using errcode = '42501', hint = 'admins_only';
end; $$;

create or replace function public.team_application_add(p_first text, p_last text, p_email text, p_phone text, p_state text,
  p_licensed boolean, p_years text, p_note text default null, p_source text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := agent_team_ours(); t agent_teams; aid uuid; nm text; lic text;
begin
  select * into t from agent_teams where id = tid and active;
  if t.id is null or t.leader_id is null then raise exception 'No team to join yet' using errcode = 'P0001', hint = 'no_team'; end if;
  if exists (select 1 from team_applications where lower(email) = lower(btrim(p_email)) and status = 'pending') then
    return jsonb_build_object('ok', true, 'again', true);
  end if;
  insert into team_applications (team_id, first_name, last_name, email, phone, state, licensed, years, note, source)
  values (t.id, p_first, p_last, p_email, p_phone, upper(btrim(p_state)), p_licensed, p_years, nullif(btrim(coalesce(p_note, '')), ''), p_source)
  returning id, first_name || ' ' || last_name into aid, nm;
  lic := case when p_licensed then 'licensed' else 'not licensed yet' end;
  -- P1165: admins only (no Team Leader alert).
  perform route_notify_admins('team_application_admin', 'New applicant: ' || nm,
                              nm || ' (' || upper(p_state) || ', ' || lic || ') applied to join ' || t.name || '.',
                              '/admin/agents?tab=ours', 'team_app:' || aid);
  return jsonb_build_object('ok', true);
end; $$;
revoke all on function public.team_application_add(text, text, text, text, text, boolean, text, text, text) from public, anon, authenticated;
grant execute on function public.team_application_add(text, text, text, text, text, boolean, text, text, text) to service_role;

create or replace function public.team_applications_open() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.first_name || ' ' || a.last_name,
           'email', a.email, 'phone', a.phone, 'state', a.state, 'licensed', a.licensed, 'years', a.years, 'note', a.note,
           'team', t.name, 'at', a.created_at) order by a.created_at)
    from team_applications a join agent_teams t on t.id = a.team_id
   where a.status = 'pending' and t.kind = 'house'), '[]'::jsonb);
end; $$;

revoke all on function public.team_requests() from public, anon;
grant execute on function public.team_requests() to authenticated;
revoke all on function public.team_decide(uuid, boolean) from public, anon;
grant execute on function public.team_decide(uuid, boolean) to authenticated;
revoke all on function public.team_request_join(uuid) from public, anon;
grant execute on function public.team_request_join(uuid) to authenticated;
revoke all on function public.team_applications_open() from public, anon;
grant execute on function public.team_applications_open() to authenticated;

-- ── 2. Presence: the portal is open ────────────────────────────────────────────────────────────────────────────
create table if not exists public.agent_presence (
  agent_id uuid primary key references public.profiles(id) on delete cascade,
  seen_at  timestamptz not null default now()
);
alter table public.agent_presence enable row level security;
revoke all on public.agent_presence from public, anon, authenticated;

create or replace function public.presence_ping() returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from profiles where id = me and role::text = 'agent') then return; end if;
  insert into agent_presence (agent_id, seen_at) values (me, now())
  on conflict (agent_id) do update set seen_at = now() where agent_presence.seen_at < now() - interval '20 seconds';
end; $$;
revoke all on function public.presence_ping() from public, anon;
grant execute on function public.presence_ping() to authenticated;

-- ── 3. Listen in: the log ──────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.team_listens (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.agent_teams(id) on delete cascade,
  leader_id  uuid not null references public.profiles(id) on delete cascade,
  agent_id   uuid not null references public.profiles(id) on delete cascade,
  call_kind  text not null check (call_kind in ('dialer', 'team')),
  call_id    uuid not null,
  mode       text not null check (mode in ('listen', 'whisper', 'join')),
  call_sid   text check (char_length(call_sid) <= 64),
  started_at timestamptz not null default now(),
  ended_at   timestamptz
);
create index if not exists team_listens_agent_open_idx on public.team_listens (agent_id) where ended_at is null;
create index if not exists team_listens_call_idx on public.team_listens (call_id);
create index if not exists team_listens_sid_idx on public.team_listens (call_sid) where ended_at is null;
create index if not exists team_listens_team_idx on public.team_listens (team_id, started_at desc);
alter table public.team_listens enable row level security;
revoke all on public.team_listens from public, anon, authenticated;

-- fulfillment-voice, once the leader's browser leg is let into the call (team_coach_check said yes).
create or replace function public.team_listen_start(p_user uuid, p_call uuid, p_mode text, p_call_sid text) returns uuid
language plpgsql security definer set search_path = public as $$
declare tid uuid := agent_team_led_by(p_user); aid uuid; kind text; lid uuid;
begin
  if tid is null or coalesce((team_coach_check(p_user, p_call)->>'ok')::boolean, false) is not true then return null; end if;
  select agent_id, 'dialer' into aid, kind from dialer_calls where id = p_call;
  if aid is null then select agent_id, 'team' into aid, kind from deedstone_calls where id = p_call; end if;
  if aid is null then return null; end if;
  insert into team_listens (team_id, leader_id, agent_id, call_kind, call_id, mode, call_sid)
  values (tid, p_user, aid, kind, p_call, case when p_mode in ('whisper', 'join') then p_mode else 'listen' end, left(nullif(p_call_sid, ''), 64))
  returning id into lid;
  return lid;
end; $$;
revoke all on function public.team_listen_start(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.team_listen_start(uuid, uuid, text, text) to service_role;

-- fulfillment-voice, when the leader's leg leaves the call (his <Dial> ends).
create or replace function public.team_listen_end_sid(p_call_sid text) returns void
language sql security definer set search_path = public as $$
  update team_listens set ended_at = now() where call_sid = p_call_sid and ended_at is null
$$;
revoke all on function public.team_listen_end_sid(text) from public, anon, authenticated;
grant execute on function public.team_listen_end_sid(text) to service_role;

-- The leader's Stop listening.
create or replace function public.team_listen_stop(p_call uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  update team_listens set ended_at = now() where leader_id = auth.uid() and call_id = p_call and ended_at is null;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'ended', n);
end; $$;
revoke all on function public.team_listen_stop(uuid) from public, anon;
grant execute on function public.team_listen_stop(uuid) to authenticated;

-- A listen counts as on while it isn't ended and the call is still live.
create or replace function public.team_listen_live(l team_listens) returns boolean
language sql stable security definer set search_path = public as $$
  select l.ended_at is null and l.started_at > now() - interval '3 hours' and case l.call_kind
    when 'dialer' then exists (select 1 from dialer_calls d where d.id = l.call_id and d.status = 'connected')
    else exists (select 1 from deedstone_calls c where c.id = l.call_id and c.status in ('calling_client', 'ringing_agent', 'live')) end
$$;
revoke all on function public.team_listen_live(team_listens) from public, anon, authenticated;

-- The agent's side: who is listening to my call right now (first names).
create or replace function public.dialer_listening() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(distinct split_part(coalesce(nullif(btrim(p.full_name), ''), 'Your Team Leader'), ' ', 1)), '[]'::jsonb)
    from team_listens l join profiles p on p.id = l.leader_id
   where l.agent_id = auth.uid() and l.ended_at is null and team_listen_live(l)
$$;
revoke all on function public.dialer_listening() from public, anon;
grant execute on function public.dialer_listening() to authenticated;

-- ── 4. The Team page's live read ───────────────────────────────────────────────────────────────────────────────
create or replace function public.team_live() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid; tz text; day_at timestamptz;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  tid := agent_team_led_by(me);
  if tid is null then raise exception 'Team leaders only' using errcode = '42501'; end if;
  select coalesce(nullif(btrim(timezone), ''), 'America/Chicago') into tz from profiles where id = me;
  begin day_at := date_trunc('day', now() at time zone tz) at time zone tz;
  exception when others then tz := 'America/Chicago'; day_at := date_trunc('day', now() at time zone tz) at time zone tz; end;

  return coalesce((select jsonb_agg(x) from (
    select jsonb_build_object(
      'agent_id', p.id,
      'status', case when cl.id is not null then 'call'
                     when exists (select 1 from dialer_sessions s where s.agent_id = p.id and s.status in ('dial_wait', 'ringing_agent', 'live')
                                    and s.created_at > now() - interval '12 hours') then 'dialing'
                     when exists (select 1 from agent_presence a where a.agent_id = p.id and a.seen_at > now() - interval '3 minutes') then 'available'
                     else 'offline' end,
      'call', case when cl.id is null then null else jsonb_build_object('id', cl.id, 'kind', cl.kind, 'client', cl.client, 'since', cl.since,
                'listening', exists (select 1 from team_listens l where l.leader_id = me and l.call_id = cl.id and team_listen_live(l)),
                'can_listen', p.id <> me) end,
      'calls_today', (select count(*) from dialer_calls d where d.agent_id = p.id and d.created_at >= day_at)
                   + (select count(*) from deedstone_calls c where c.agent_id = p.id and c.created_at >= day_at)) x
      from agent_team_members m join profiles p on p.id = m.agent_id
      left join lateral (
        select * from (
          select d.id, 'dialer' kind, coalesce(nullif(btrim(rc.first_name), ''), 'a lead') client, d.connected_at since
            from dialer_calls d left join reactivation_contacts rc on rc.id = d.contact_id
           where d.agent_id = p.id and d.status = 'connected' and d.connected_at > now() - interval '3 hours'
          union all
          select c.id, 'team', split_part(coalesce(nullif(btrim(c.client_name), ''), 'a client'), ' ', 1), coalesce(c.connected_at, c.created_at)
            from deedstone_calls c
           where c.agent_id = p.id and c.team_id = tid and c.conference is not null and c.status = 'live' and c.created_at > now() - interval '3 hours'
        ) q order by since desc limit 1) cl on true
     where m.team_id = tid) s), '[]'::jsonb);
end; $$;
revoke all on function public.team_live() from public, anon;
grant execute on function public.team_live() to authenticated;

commit;
