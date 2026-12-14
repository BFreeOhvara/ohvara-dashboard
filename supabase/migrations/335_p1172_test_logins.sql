-- P1172 follow-up (Brayden, Dec 14: "Yes, exempt them") — test accounts (profiles.is_test: the App Review logins Apple's
-- reviewers share, Test Fulfill) are recorded but never limited, like admins. Test Agent counts as a test account only
-- while is_test is true (P1011 has it false for its live test right now).
-- device_sign_in is 334's with one change: limited = not admin and not is_test.

create or replace function public.device_sign_in(p_kind text, p_label text default null, p_place text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me    uuid := auth.uid();
  sid   uuid := public.jwt_session_id();
  r     text;
  tst   boolean;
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

  select role::text, coalesce(is_test, false) into r, tst from profiles where id = me;
  insert into account_devices (user_id, session_id, kind, label, place, limited)
  values (me, sid, p_kind, left(nullif(btrim(p_label), ''), 80), left(nullif(btrim(p_place), ''), 80), r is distinct from 'admin' and not coalesce(tst, false))
  returning * into mine;
  if not mine.limited then return jsonb_build_object('ok', true, 'new', true, 'replaced', 0); end if;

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

-- Rows already recorded for test accounts stop counting on Admin › Agents.
update public.account_devices d set limited = false
  from public.profiles p where p.id = d.user_id and coalesce(p.is_test, false) and d.limited;
