-- p1260_everyone.sql — NOT APPLIED. Waits for Brayden's yes (Test Board card 1260-everyone). Then: give it the next free number, practice, apply.
-- 1. Deleting an account clears everything for everyone, not just the test team.
-- 2. Their name comes off the two permanent records, the client history (policy_events) and the admin log (admin_audit_log). We tell people
--    those are kept "without your name" (the delete window, ohvara.com/delete-account). Today the name, email and phone stay in them.
--    The records stay permanent: the ONLY change they allow is the exact row log_unnamed() gives back, which takes a deleted person's
--    name and contact details off and nothing else. Who did what, when, and every other value can't be touched, by anyone.

-- A permanent record with deleted people's names off it. The same row back when nobody in it is deleted.
create function public.log_unnamed(p_table text, r jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare who constant text[] := array['full_name', 'email', 'phone', 'username', 'npn', 'npn_name', 'avatar_url', 'niche', 'carriers', 'eo_carrier', 'live_transfer_phone', 'caller_id_number', 'caller_id_pending_number', 'caller_id_twilio_sid', 'notification_prefs', 'last_login_at', 'working_hours_start', 'working_hours_end'];
        inv constant text[] := array['invited_email', 'invited_phone', 'prefill']; k text; off text[] := '{}';
begin
  if p_table = 'policy_events' then
    if r ->> 'actor_name' is not null and account_gone(r ->> 'actor_id') then r := jsonb_set(r, '{actor_name}', '"Deleted user"'); end if;
    foreach k in array array['from', 'to'] loop
      if r -> 'detail' ? (k || '_name') and account_gone(r -> 'detail' ->> k) then r := jsonb_set(r, array['detail', k || '_name'], '"Deleted user"'); end if;
    end loop;
  elsif p_table = 'admin_audit_log' then
    if r ->> 'actor_name' is not null and account_gone(r ->> 'actor') then r := jsonb_set(r, '{actor_name}', '"Deleted user"'); end if;
    if r ->> 'target_table' = 'profiles' and account_gone(r ->> 'target_id') then off := who;
    elsif r ->> 'target_table' = 'rep_invites' and exists (select 1 from rep_invites i where i.id::text = r ->> 'target_id' and i.invited_email is null and i.invited_phone is null and i.prefill is null) then off := inv; end if;
    foreach k in array array['old_values', 'new_values'] loop
      if jsonb_typeof(r -> k) = 'object' then r := jsonb_set(r, array[k], (r -> k) - off); end if;
    end loop;
  end if;
  return r;
end; $$;
create function public.account_gone(p text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id::text = p and deleted_at is not null)
$$;

create or replace function public.log_append_only() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if tg_level = 'ROW' and tg_nargs > 0 and tg_argv[0] = 'cascade_ok' then
    if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
      return old;
    end if;
    if tg_op = 'UPDATE' and old.at = now() then
      return new;
    end if;
  end if;
  if tg_level = 'ROW' and tg_op = 'UPDATE' and to_jsonb(new) = log_unnamed(tg_table_name, to_jsonb(old)) then return new; end if;   -- P1260
  raise exception '% is a permanent record and can''t be changed', tg_table_name using errcode = '42501';
end; $$;

create function public.account_clear_logs(o profiles) returns void language plpgsql security definer set search_path = public as $$
declare uid text := o.id::text; em text := lower(nullif(btrim(o.email), ''));
begin
  update policy_events e set actor_name = z.r ->> 'actor_name', detail = nullif(z.r -> 'detail', 'null'::jsonb) from (select x.id, to_jsonb(x) was, log_unnamed('policy_events', to_jsonb(x)) r from policy_events x where x.actor_id = o.id or x.detail ->> 'from' = uid or x.detail ->> 'to' = uid) z where e.id = z.id and z.r <> z.was;
  update admin_audit_log e set actor_name = z.r ->> 'actor_name', old_values = nullif(z.r -> 'old_values', 'null'::jsonb), new_values = nullif(z.r -> 'new_values', 'null'::jsonb) from (select x.id, to_jsonb(x) was, log_unnamed('admin_audit_log', to_jsonb(x)) r from admin_audit_log x
    where x.actor = o.id or (x.target_table = 'profiles' and x.target_id = uid) or (x.target_table = 'rep_invites' and (em in (lower(x.new_values ->> 'invited_email'), lower(x.old_values ->> 'invited_email')) or exists (select 1 from rep_invites i where i.id::text = x.target_id and i.used_by = o.id)))) z where e.id = z.id and z.r <> z.was;
end; $$;
create or replace function public.account_gone_clear() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if account_clear_on(new.id) then perform account_clear(old); perform account_clear_logs(old); end if;
  return null;
end; $$;

do $do$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and proname in ('log_unnamed', 'account_gone', 'account_clear_logs', 'account_gone_clear') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $do$;

update public.app_settings set delete_clears_all = true;
