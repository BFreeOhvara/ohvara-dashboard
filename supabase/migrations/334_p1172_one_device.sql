-- P1172 — Stop account sharing: one computer + one phone signed in at a time.
--
-- account_devices: one row per Supabase auth session the portal has seen (kind web = any browser, phone = the app).
-- device_sign_in(): called by the portal on load / sign-in. A new web session closes the account's other web session
--   (same for phone): its row is marked revoked and its auth.sessions row is deleted, so its refresh token is gone.
--   Admins are recorded but never limited.
-- session_guard(): PostgREST pre-request hook. A request carrying a revoked session's JWT gets HTTP 401
--   'signed_out_elsewhere' at once (an access token would otherwise work until it expires).
-- Security bell + email to the owner when a sign-in signs out a device that was in use this week.
-- Admin › Agents reads admin_device_stats() (devices this week, forced sign-outs this week).
--
-- Undo the guard alone (if ever needed):
--   alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';

create table if not exists public.account_devices (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles(id) on delete cascade,
  session_id     uuid not null unique,
  kind           text not null check (kind in ('web', 'phone')),
  label          text check (char_length(label) <= 80),
  place          text check (char_length(place) <= 80),
  limited        boolean not null default true,
  signed_in_at   timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  revoked_at     timestamptz,
  -- replaced: signed out by a newer sign-in while in use this week (counted, emailed).
  -- replaced_idle: same, but it hadn't been used in 7 days (quiet). gone: its session had already ended.
  revoked_reason text check (revoked_reason in ('replaced', 'replaced_idle', 'gone')),
  replaced_by    uuid references public.account_devices(id) on delete set null
);
create index if not exists account_devices_open_idx on public.account_devices (user_id, kind) where revoked_at is null;
create index if not exists account_devices_user_idx on public.account_devices (user_id, signed_in_at desc);
alter table public.account_devices enable row level security;
revoke all on public.account_devices from public, anon, authenticated;

-- The bell + email type. Security mail: on by default and not mutable.
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select 'new_device_sign_in', array['agent', 'fulfillment'], 'Your account was signed in on another device', true, 'notify', true, true, false, true,
       coalesce((select max(sort) from public.notification_types), 0) + 1, false
 where not exists (select 1 from public.notification_types where type = 'new_device_sign_in');

-- The caller's session id from the JWT (null when none, e.g. service role or anon).
create or replace function public.jwt_session_id() returns uuid
language plpgsql stable set search_path = public as $$
begin
  return nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'session_id', '')::uuid;
exception when others then
  return null;
end;
$$;
revoke all on function public.jwt_session_id() from public, anon;
grant execute on function public.jwt_session_id() to authenticated, service_role;

-- ── Sign-in / heartbeat ─────────────────────────────────────────────────────────────────────────────────────
create or replace function public.device_sign_in(p_kind text, p_label text default null, p_place text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me    uuid := auth.uid();
  sid   uuid := public.jwt_session_id();
  r     text;
  mine  account_devices;
  kicked uuid[];
  n_use int := 0;
  zone  text;
  word  text;
  link  text;
  title text;
  detail text;
begin
  if me is null or sid is null then return jsonb_build_object('ok', false, 'reason', 'no_session'); end if;
  if p_kind not in ('web', 'phone') then raise exception 'bad kind' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('account_devices:' || me::text, 0));

  select * into mine from account_devices where session_id = sid;
  if found then
    if mine.revoked_at is not null then
      return jsonb_build_object('ok', false, 'revoked', true, 'reason', mine.revoked_reason);
    end if;
    if mine.last_seen_at < now() - interval '2 minutes' then
      update account_devices set last_seen_at = now() where id = mine.id;
    end if;
    return jsonb_build_object('ok', true, 'new', false, 'replaced', 0);
  end if;

  select role::text into r from profiles where id = me;
  insert into account_devices (user_id, session_id, kind, label, place, limited)
  values (me, sid, p_kind, left(nullif(btrim(p_label), ''), 80), left(nullif(btrim(p_place), ''), 80), r is distinct from 'admin')
  returning * into mine;
  if r = 'admin' then return jsonb_build_object('ok', true, 'new', true, 'replaced', 0); end if;

  -- Rows whose session already ended (signed out, expired) close quietly.
  update account_devices d set revoked_at = now(), revoked_reason = 'gone', replaced_by = mine.id
   where d.user_id = me and d.kind = p_kind and d.revoked_at is null and d.id <> mine.id
     and not exists (select 1 from auth.sessions s where s.id = d.session_id);
  -- The rest are still signed in: sign them out.
  with k as (
    update account_devices d
       set revoked_at = now(), replaced_by = mine.id,
           revoked_reason = case when d.last_seen_at > now() - interval '7 days' then 'replaced' else 'replaced_idle' end
     where d.user_id = me and d.kind = p_kind and d.revoked_at is null and d.id <> mine.id
    returning d.session_id, d.revoked_reason
  )
  select array_agg(session_id), count(*) filter (where revoked_reason = 'replaced') into kicked, n_use from k;
  if kicked is not null then
    delete from auth.sessions where id = any(kicked) and user_id = me;
  end if;

  if n_use > 0 then
    zone := case when p_place is not null and exists (select 1 from pg_timezone_names where name = p_place) then p_place else 'America/Chicago' end;
    word := case when p_kind = 'phone' then 'phone' else 'computer' end;
    link := case when r = 'fulfillment' then '/fulfillment/settings' else '/settings?tab=profile&open=password' end;
    title := 'Your account was signed in on another ' || word;
    detail := 'New sign-in: ' || coalesce(mine.label, case when p_kind = 'phone' then 'the Ohvara app' else 'a web browser' end)
           || coalesce(', ' || replace(regexp_replace(mine.place, '^.*/', ''), '_', ' ') || ' time zone', '')
           || ', ' || to_char(now() at time zone zone, 'Mon FMDD at FMHH12:MI AM') || '. Your other ' || word
           || ' was signed out. Wasn''t you? Change your password.';
    perform public.notify(me, 'new_device_sign_in', title, detail, link, false, 'device:' || mine.id::text,
                          jsonb_build_object('device', mine.id, 'kind', p_kind));
  end if;
  return jsonb_build_object('ok', true, 'new', true, 'replaced', coalesce(array_length(kicked, 1), 0), 'notified', n_use > 0);
end;
$$;
revoke all on function public.device_sign_in(text, text, text) from public, anon;
grant execute on function public.device_sign_in(text, text, text) to authenticated;

-- A signed-out device asks why (it holds only its own session id, a random uuid). Says nothing else.
create or replace function public.device_out_reason(p_session uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((
    select jsonb_build_object('replaced', true, 'kind', d.kind)
      from account_devices d
     where d.session_id = p_session and d.revoked_reason in ('replaced', 'replaced_idle')
       and d.revoked_at > now() - interval '30 days'
  ), jsonb_build_object('replaced', false))
$$;
revoke all on function public.device_out_reason(uuid) from public;
grant execute on function public.device_out_reason(uuid) to anon, authenticated;

-- ── The request guard ───────────────────────────────────────────────────────────────────────────────────────
-- Fails open on anything unexpected: only a session this feature revoked is ever refused.
create or replace function public.session_guard() returns void
language plpgsql stable security definer set search_path = public as $$
declare sid uuid; hit boolean := false;
begin
  begin
    sid := nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'session_id', '')::uuid;
    if sid is not null then
      hit := exists (select 1 from public.account_devices where session_id = sid and revoked_at is not null);
    end if;
  exception when others then
    hit := false;
  end;
  if hit then
    raise exception 'signed_out_elsewhere'
      using errcode = 'PT401', detail = 'This account was signed in on another device.', hint = 'signed_out_elsewhere';
  end if;
end;
$$;
revoke all on function public.session_guard() from public;
grant execute on function public.session_guard() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request to 'public.session_guard';
notify pgrst, 'reload config';

-- ── Dialer: why my session ended (the device that was taken over) ─────────────────────────────────────────────
create or replace function public.my_dialer_end_reason(p_session uuid)
returns text language sql stable security definer set search_path = public as $$
  select end_reason from dialer_sessions where id = p_session and agent_id = auth.uid()
$$;
revoke all on function public.my_dialer_end_reason(uuid) from public, anon;
grant execute on function public.my_dialer_end_reason(uuid) to authenticated;

-- ── Admin › Agents: sign-ins this week ────────────────────────────────────────────────────────────────────────
create or replace function public.admin_device_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_object_agg(user_id, jsonb_build_object('devices', devices, 'forced', forced, 'web', web, 'phone', phone))
      from (
        select user_id,
               count(*) filter (where signed_in_at > now() - interval '7 days' or last_seen_at > now() - interval '7 days') as devices,
               count(*) filter (where revoked_reason = 'replaced' and revoked_at > now() - interval '7 days') as forced,
               count(*) filter (where kind = 'web' and (signed_in_at > now() - interval '7 days' or last_seen_at > now() - interval '7 days')) as web,
               count(*) filter (where kind = 'phone' and (signed_in_at > now() - interval '7 days' or last_seen_at > now() - interval '7 days')) as phone
          from account_devices
         where limited and (signed_in_at > now() - interval '7 days' or last_seen_at > now() - interval '7 days' or revoked_at > now() - interval '7 days')
         group by user_id
      ) x
  ), '{}'::jsonb);
end;
$$;
revoke all on function public.admin_device_stats() from public, anon;
grant execute on function public.admin_device_stats() to authenticated;
