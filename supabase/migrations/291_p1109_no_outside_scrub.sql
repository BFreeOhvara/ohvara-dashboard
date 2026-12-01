-- 291_p1109_no_outside_scrub — aged-lead texts run WITHOUT an outside Do Not Call / litigator scrub.
--
-- Brayden's decision, 2026-11-30: no Blacklist Alliance or any other outside scrub service. Raven explained the
-- National DNC / TCPA litigator risk on aged leads; Brayden accepted it and chose to go without.
--
-- Before (P952/P1100): a started list sat in 'waiting_scrub' until a scrub provider was connected, so nothing would
-- ever text. Now reactivation_settings.scrub_required (default false) decides:
--   off → a started list goes straight to 'working' and its people to 'queued'; the text campaign picks them up, still
--         only while sms_live and reactivation_live are on (both stay OFF here).
--   on  → P952's path, unchanged: waiting_scrub → reactivation_scrub_claim / reactivation_scrub_done with the provider.
-- scrub_required is a CC-only switch like scrub_provider (live_flags_guard), so the scrub comes back without a rebuild.
--
-- Unchanged: cleaning, dedupe and the "already their lead/client" checks (reactivation_create), our own internal DNC
-- (STOP, "no", wrong number, opt-outs: refused at upload, again at start, and at every send by sms_enqueue), the
-- stop-rate auto-pause, quiet hours, the daily cap and the card checks.

-- ── 1. The setting ───────────────────────────────────────────────────────────────────────────────────────────────
alter table public.reactivation_settings add column if not exists scrub_required boolean not null default false;
comment on column public.reactivation_settings.scrub_required is
  'P1109: false (Brayden, 2026-11-30, risk accepted) = started lists text without an outside DNC/litigator scrub. true = lists wait '
  'for the scrub provider (P952). CC-only, like scrub_provider.';

drop trigger if exists reactivation_settings_live_guard on public.reactivation_settings;
create trigger reactivation_settings_live_guard before update on public.reactivation_settings
  for each row execute function public.live_flags_guard('scrub_provider', 'scrub_required');

-- ── 2. Starting a list (lead-spend, after the card check) ──────────────────────────────────────────────────────
-- Same checks as 269. With no scrub required the list starts working at once; anyone who landed on our internal
-- DNC (or opted out) since the upload comes off first.
create or replace function public.reactivation_start_list(p_list uuid, p_agent uuid)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare rl reactivation_lists; lim jsonb; need_scrub boolean; n_dnc int := 0;
begin
  select * into rl from reactivation_lists where id = p_list for update;
  if rl.id is null or rl.agent_id is distinct from p_agent then raise exception 'No such list' using errcode = '42501'; end if;
  if rl.status <> 'draft' or rl.model <> 'per_delivered' then raise exception 'This list has already started' using hint = 'already_paid'; end if;
  if not reactivation_card_ok(p_agent) then raise exception 'Check your card first' using hint = 'no_card'; end if;
  if exists (select 1 from reactivation_deliveries where agent_id = p_agent and status = 'failed') then
    raise exception 'Update your card first' using hint = 'card_owed';
  end if;
  lim := reactivation_limits(p_agent);
  if rl.callable > (lim ->> 'room')::int then
    raise exception 'You can have up to % people being called until % appointments are paid.', lim ->> 'max_callable', lim ->> 'until_paid'
      using hint = 'over_limit';
  end if;
  need_scrub := coalesce((select scrub_required from reactivation_settings where id), false);
  if need_scrub then
    update reactivation_lists set status = 'waiting_scrub', paid_at = now(), updated_at = now() where id = p_list;
    update reactivation_contacts set status = 'waiting_scrub', updated_at = now() where list_id = p_list and status <> 'removed';
  else
    update reactivation_contacts set status = 'removed', removed_reason = 'dnc', next_at = null, updated_at = now()
     where list_id = p_list and status <> 'removed' and sms_blocked(phone);
    get diagnostics n_dnc = row_count;
    update reactivation_lists set status = 'working', paid_at = now(), started_at = now(), callable = callable - n_dnc,
           removed = case when n_dnc > 0 then jsonb_set(coalesce(removed, '{}'::jsonb), '{dnc}', to_jsonb(coalesce((removed ->> 'dnc')::int, 0) + n_dnc))
                          else removed end,
           updated_at = now()
     where id = p_list;
    update reactivation_contacts set status = 'queued', next_at = now(), updated_at = now() where list_id = p_list and status <> 'removed';
  end if;
  perform billing_log(p_agent, 'reactivation_started', null, jsonb_build_object('list', p_list, 'callable', rl.callable - n_dnc,
                      'outside_scrub', need_scrub), null);
  if rl.dupes > 0 then
    perform route_notify_admins('reactivation_watch', 'Same people on two reactivation accounts',
      coalesce((select full_name from profiles where id = p_agent), 'An agent') || '''s list "' || rl.name || '" has ' || rl.dupes
        || ' people another account already uploaded.', '/admin/inbounds?view=reactivation', 'reactivation_dupes:' || p_list);
  end if;
  return jsonb_build_object('status', case when need_scrub then 'waiting_scrub' else 'working' end, 'list_id', p_list,
                            'callable', rl.callable - n_dnc);
end;
$$;
revoke execute on function public.reactivation_start_list(uuid, uuid) from public, anon, authenticated;

-- ── 3. The scrub path stays, dormant unless scrub_required ─────────────────────────────────────────────────────
create or replace function public.reactivation_scrub_claim(p_limit int default 3)
returns setof jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('list_id', l.id, 'phones', (select jsonb_agg(phone) from reactivation_contacts where list_id = l.id and status = 'waiting_scrub'))
    from reactivation_lists l
   where l.status = 'waiting_scrub'
     and (select scrub_required and scrub_provider <> 'none' from reactivation_settings where id)
   order by l.paid_at limit greatest(1, least(p_limit, 20))
$$;

create or replace function public.reactivation_scrub_kick() returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not coalesce((select scrub_required and scrub_provider <> 'none' from reactivation_settings where id), false)
     or not exists (select 1 from reactivation_lists where status = 'waiting_scrub') then return false; end if;
  perform fulfillment_cron_post('reactivation', jsonb_build_object('action', 'scrub'));
  return true;
exception when others then raise warning 'reactivation_scrub_kick: %', sqlerrm; return false;
end;
$$;
revoke execute on function public.reactivation_scrub_claim(int), public.reactivation_scrub_kick() from public, anon, authenticated;

-- ── 4. Lists already waiting for a scrub start now (nothing texts while the live switches are off) ─────────────────
do $$
declare l record; n int;
begin
  if coalesce((select scrub_required from public.reactivation_settings where id), false) then return; end if;
  for l in select id from public.reactivation_lists where status = 'waiting_scrub' for update loop
    update public.reactivation_contacts set status = 'removed', removed_reason = 'dnc', next_at = null, updated_at = now()
     where list_id = l.id and status = 'waiting_scrub' and public.sms_blocked(phone);
    get diagnostics n = row_count;
    update public.reactivation_lists set status = 'working', started_at = coalesce(started_at, now()), callable = callable - n,
           removed = case when n > 0 then jsonb_set(coalesce(removed, '{}'::jsonb), '{dnc}', to_jsonb(coalesce((removed ->> 'dnc')::int, 0) + n))
                          else removed end,
           updated_at = now()
     where id = l.id;
    update public.reactivation_contacts set status = 'queued', next_at = now(), updated_at = now() where list_id = l.id and status = 'waiting_scrub';
  end loop;
end $$;

-- ── 5. The agent's terms and the admin view say whether an outside scrub runs ──────────────────────────────────
create or replace function public.reactivation_terms()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s reactivation_settings; me uuid := auth.uid(); c reactivation_cards; paid int;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into s from reactivation_settings where id;
  select * into c from reactivation_cards where agent_id = me order by checked_at desc limit 1;
  select count(*) into paid from reactivation_deliveries where agent_id = me and status = 'paid';
  return jsonb_build_object('model', 'per_delivered', 'channel', s.channel, 'delivered_cents', s.delivered_cents,
    'intro', case when s.intro_on and paid < s.intro_count then jsonb_build_object('cents', s.intro_cents, 'left', s.intro_count - paid) end,
    'transfer_min_secs', s.transfer_min_secs, 'max_attempts', s.max_attempts, 'cadence_days', to_jsonb(s.cadence_days), 'text_days', to_jsonb(s.text_days),
    'hot_wait_mins', s.hot_wait_mins,
    'live', coalesce((select reactivation_live from recovery_config limit 1), false),
    'scrub_connected', s.scrub_provider <> 'none', 'scrub_required', s.scrub_required, 'limits', reactivation_limits(me),
    'card', case when c.id is null then null else jsonb_build_object('status', c.status, 'brand', c.brand, 'last4', c.last4, 'checked_at', c.checked_at) end,
    'owed', (select count(*) from reactivation_deliveries where agent_id = me and status = 'failed'),
    'licensed', to_jsonb(coalesce((select coalesce(licensed_states, states) from agent_lead_settings where agent_id = me), '{}'::text[])));
end;
$$;
revoke all on function public.reactivation_terms() from public, anon;
grant execute on function public.reactivation_terms() to authenticated;

create or replace function public.admin_reactivation_view()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s reactivation_settings;
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into s from reactivation_settings where id;
  return jsonb_build_object(
    'settings', jsonb_build_object('delivered_cents', s.delivered_cents, 'transfer_min_secs', s.transfer_min_secs,
                  'new_until_paid', s.new_until_paid, 'new_max_callable', s.new_max_callable, 'new_daily_calls', s.new_daily_calls,
                  'max_callable', s.max_callable, 'daily_calls', s.daily_calls, 'watch_calls', s.watch_calls,
                  'max_attempts', s.max_attempts, 'pause_stop_rate', s.pause_stop_rate, 'pause_min_reached', s.pause_min_reached,
                  'scrub_provider', s.scrub_provider, 'scrub_required', s.scrub_required, 'live', coalesce((select reactivation_live from recovery_config limit 1), false),
                  'numbers', (select count(*) from deedstone_numbers where active and pool = 'reactivation')),
    'lists', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'status', l.status, 'agent_id', l.agent_id, 'model', l.model,
               'agent', (select full_name from profiles where id = l.agent_id), 'created_at', l.created_at, 'uploaded', l.uploaded,
               'removed', l.removed, 'callable', l.callable, 'amount_cents', l.amount_cents, 'refunded_cents', l.refunded_cents,
               'paused_at', l.paused_at, 'pause_reason', l.pause_reason, 'pause_kind', l.pause_kind, 'dupes', l.dupes,
               'progress', reactivation_progress(l.id),
               'delivered', (select count(*) from reactivation_deliveries d where d.list_id = l.id and d.status = 'paid'),
               'charged_cents', (select coalesce(sum(d.amount_cents - d.refunded_cents), 0) from reactivation_deliveries d where d.list_id = l.id and d.status in ('paid', 'refunded')),
               'cost_cents', (select coalesce(sum(c.cost_cents), 0) from ai_calls c join reactivation_contacts rc on rc.id = c.reactivation_contact_id
                               where rc.list_id = l.id)) order by l.created_at desc)
               from reactivation_lists l where l.status <> 'cancelled'), '[]'::jsonb),
    -- Each account: calls and their AI cost vs paid deliveries. Many calls and nothing paid = watch (an admin to-do).
    'accounts', coalesce((select jsonb_agg(a order by (a ->> 'watch')::boolean desc, (a ->> 'calls')::int desc) from (
        select jsonb_build_object('agent_id', p.id, 'agent', p.full_name,
          'calls', (select count(*) from ai_calls c where c.agent_id = p.id and c.reactivation_contact_id is not null),
          'cost_cents', (select coalesce(sum(c.cost_cents), 0) from ai_calls c where c.agent_id = p.id and c.reactivation_contact_id is not null),
          'paid', (select count(*) from reactivation_deliveries d where d.agent_id = p.id and d.status = 'paid'),
          'paid_cents', (select coalesce(sum(d.amount_cents - d.refunded_cents), 0) from reactivation_deliveries d where d.agent_id = p.id and d.status in ('paid', 'refunded')),
          'owed', (select count(*) from reactivation_deliveries d where d.agent_id = p.id and d.status = 'failed'),
          'free_rebooks', (select count(*) from reactivation_deliveries d where d.agent_id = p.id and d.status = 'free_rebook'),
          'dupes', (select coalesce(sum(l.dupes), 0) from reactivation_lists l where l.agent_id = p.id and l.status <> 'cancelled'),
          'card', (select jsonb_build_object('status', c.status, 'brand', c.brand, 'last4', c.last4, 'funding', c.funding, 'at', c.checked_at)
                     from reactivation_cards c where c.agent_id = p.id order by c.checked_at desc limit 1),
          'shared_card', exists (select 1 from reactivation_cards c where c.agent_id = p.id and c.status = 'shared'),
          'limits', reactivation_limits(p.id),
          'watch', (select count(*) from ai_calls c where c.agent_id = p.id and c.reactivation_contact_id is not null) >= s.watch_calls
                   and not exists (select 1 from reactivation_deliveries d where d.agent_id = p.id and d.status = 'paid')) as a
          from profiles p
         where exists (select 1 from reactivation_lists l where l.agent_id = p.id and l.status <> 'cancelled')
            or exists (select 1 from reactivation_cards c where c.agent_id = p.id)) x), '[]'::jsonb));
end;
$$;
revoke execute on function public.admin_reactivation_view() from public, anon;
grant execute on function public.admin_reactivation_view() to authenticated;
