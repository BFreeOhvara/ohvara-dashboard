-- 326_p1163_text_local_presence — P1163 (Brayden, 2026-12-12): texts use the same local presence as the Dialer.
--
--   One number bank   A bank number that is in the "Ohvara Texts" Messaging Service (our approved A2P campaign) has
--                     deedstone_numbers.sms_pool = true. number-bank adds every number it buys to the service and
--                     removes it on retire (bank_sms_pool_set); action 'texting' syncs the flag from Twilio.
--   One number/lead   lead_numbers (P1158) is the per-lead record for calls AND texts. A text picks the lead's number
--                     with sms_from_pick: the number already on the record (if it can text) → the agent's home number
--                     on an area-code match → a bank number in the lead's area code → same state → the agent's home
--                     number → any bank number that can text. The first text sticks it (sms_stick), so the Dialer's
--                     bank_pick then calls from that same number. Nothing to pick (bank empty) → the campaign number
--                     (reactivation_number), exactly as before, and that number is not stuck to the lead.
--   No snowshoeing    No per-number text caps and no rotation: a lead keeps one number. A new lead in an area with
--                     several numbers goes to the one with the fewest texts today (load, not filter-dodging). Texts per
--                     number per day are counted; at 80% of number_bank_settings.sms_warn_per_day the admins get
--                     'bank_text_volume' once a day for that number, so numbers are added for capacity.
--   Replies           sms_reply_agent: a text to a bank number belongs to the agent who last texted that person from
--                     it, else who last called them from it / its sticky owner / its home agent (bank_callback_agent).
--                     reactivation_reply_target / reactivation_text_reply / lead_sms_match_to take p_to and prefer
--                     that agent's contact or lead. STOP / HELP / START are unchanged (any number, all texts).
--
-- Twilio settings (Area Code Geomatch + Sticky Sender on the service, as a backup) are set by number-bank 'texting'.

begin;

-- ── 1. Columns, settings, alert ────────────────────────────────────────────────────────────────────────────────
alter table public.deedstone_numbers add column if not exists sms_pool boolean not null default false;
alter table public.deedstone_numbers add column if not exists sms_pool_at timestamptz;
alter table public.deedstone_numbers add column if not exists sms_pool_error text check (char_length(sms_pool_error) <= 200);
alter table public.number_bank_settings add column if not exists sms_warn_per_day int not null default 250
  check (sms_warn_per_day between 20 and 5000);
alter table public.number_bank_settings add column if not exists texting jsonb not null default '{}'::jsonb;

-- The campaign number(s) already in Ohvara Texts (P1161: +1 872 …6126) can text.
update public.deedstone_numbers set sms_pool = true, sms_pool_at = coalesce(sms_pool_at, now())
 where pool = 'reactivation' and active and not sms_pool;

create index if not exists sms_outbox_from_day_idx on public.sms_outbox (from_number, claimed_at) where status in ('sending', 'sent');

insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort)
select 'bank_text_volume', array['admin'], 'A number is near its daily text limit', false, null, true, true, false, true,
       coalesce((select max(sort) from public.notification_types), 0) + 1
 where not exists (select 1 from public.notification_types where type = 'bank_text_volume');

-- ── 2. Picking the number a text goes from ─────────────────────────────────────────────────────────────────────
create or replace function public.sms_number_today(p_phone text) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from sms_outbox
   where from_number = sms_e164(p_phone) and status in ('sending', 'sent') and claimed_at >= sms_day_start(now())
$$;

create or replace function public.sms_text_ok(n public.deedstone_numbers) returns boolean
language sql stable security definer set search_path = public as $$
  select n.id is not null and n.active and n.status <> 'retired' and n.sms_pool
$$;

create or replace function public.sms_from_pick(p_agent uuid, p_phone text, p_state text) returns public.deedstone_numbers
language plpgsql stable security definer set search_path = public as $$
declare n deedstone_numbers; home deedstone_numbers; e text := sms_e164(p_phone); ac text := substr(sms_e164(p_phone), 3, 3);
        st text := upper(nullif(btrim(p_state), ''));
begin
  if p_agent is null or e is null then return null; end if;
  -- The number this lead already knows (called or texted from it) — if it can text.
  n := bank_sticky_of(p_agent, e);
  if sms_text_ok(n) then return n; end if;
  n := null;
  home := bank_home_of(p_agent);
  if sms_text_ok(home) and home.area_code = ac then return home; end if;
  select x.* into n from deedstone_numbers x
   where x.pool = 'bank' and x.area_code = ac and sms_text_ok(x) and bank_home_free(x.id)
   order by sms_number_today(x.phone), x.created_at, x.id limit 1;
  if n.id is not null then return n; end if;
  if st is not null then
    select x.* into n from deedstone_numbers x
     where x.pool = 'bank' and x.state = st and sms_text_ok(x) and bank_home_free(x.id)
     order by sms_number_today(x.phone), x.created_at, x.id limit 1;
    if n.id is not null then return n; end if;
  end if;
  if sms_text_ok(home) then return home; end if;
  select x.* into n from deedstone_numbers x
   where x.pool = 'bank' and sms_text_ok(x) and bank_home_free(x.id)
   order by sms_number_today(x.phone), x.created_at, x.id limit 1;
  return n;
end; $$;

-- For the edge functions (lead-workflow-sms): the phone to text from, or null (they use their own fallback).
create or replace function public.sms_from_for(p_agent uuid, p_phone text, p_state text) returns text
language sql stable security definer set search_path = public as $$ select (sms_from_pick(p_agent, p_phone, p_state)).phone $$;

-- Remember the number on the lead's record, if it is a bank number that can text. The first number wins (bank_stick).
create or replace function public.sms_stick(p_agent uuid, p_phone text, p_from text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from deedstone_numbers where phone = sms_e164(p_from) and pool = 'bank' and sms_pool) then
    perform bank_stick(p_agent, p_phone, p_from);
  end if;
end; $$;

-- Near the carrier comfort level: tell the admins once a day per number, to add numbers for capacity.
create or replace function public.sms_volume_check(p_phone text) returns boolean
language plpgsql security definer set search_path = public as $$
declare n deedstone_numbers; c int; w int := (select sms_warn_per_day from number_bank_settings where id);
begin
  select * into n from deedstone_numbers where phone = sms_e164(p_phone);
  if n.id is null or w is null then return false; end if;
  c := sms_number_today(n.phone);
  if c < ceil(w * 0.8) then return false; end if;
  perform route_notify_admins('bank_text_volume', 'A number is near its text limit',
    n.phone || ' has sent ' || c || ' texts today (warning level ' || w || ' a day). Add numbers'
      || coalesce(' in ' || n.area_code, '') || ' so new leads spread out. Never switch numbers to get around carrier filters.',
    '/admin/numbers', 'bank_text_volume:' || n.id::text || ':' || (sms_day_start(now()))::date::text);
  return true;
end; $$;

-- ── 3. The outbox: each text from the lead's local number ──────────────────────────────────────────────────────
create or replace function public.sms_outbox_claim(p_limit integer default 30)
returns setof jsonb language plpgsql security definer set search_path = public as $$
declare s sms_engine_settings; sent int; room int; end_at timestamptz; mins numeric; allow int; n int := 0; r sms_outbox; num deedstone_numbers;
        local_ boolean;
begin
  if not coalesce((select sms_live from recovery_config limit 1), false) then return; end if;
  if not pg_try_advisory_xact_lock(hashtext('sms_outbox_claim')) then return; end if;
  select * into s from sms_engine_settings where id;
  sent := sms_sent_today();
  room := s.daily_cap - sent;
  if room > 0 then
    end_at := (((now() at time zone 'America/Los_Angeles')::date) + s.send_end) at time zone 'America/Los_Angeles';
    if end_at <= now() then end_at := sms_day_start(now()) + interval '1 day'; end if;
    mins := greatest(1, ceil(extract(epoch from end_at - now()) / 60));
    allow := sms_run_allowance(room, mins, p_limit, s.max_per_run);
    for r in select * from sms_outbox where status = 'queued' and not_before <= now()
              order by priority, not_before, created_at limit 500 for update skip locked loop
      exit when n >= allow;
      if sms_blocked(r.to_phone) then
        update sms_outbox set status = 'cancelled', failure = 'opted out' where id = r.id; continue;
      end if;
      if not sms_window_ok(r.state, now()) then
        update sms_outbox set not_before = coalesce(sms_window_next(r.state, now()), now() + interval '1 hour') where id = r.id; continue;
      end if;
      -- P1163: the lead's own local number (same one the Dialer uses), else the campaign number. Never a main number.
      num := null; local_ := false;
      if r.agent_id is not null then num := sms_from_pick(r.agent_id, r.to_phone, r.state); local_ := num.id is not null; end if;
      if num.id is null then select * into num from reactivation_number(); end if;
      continue when num.id is null;                   -- no number that can text: it waits
      update sms_outbox set status = 'sending', claimed_at = now(), from_number = num.phone, held_since = null where id = r.id;
      if local_ then perform sms_stick(r.agent_id, r.to_phone, num.phone); end if;
      n := n + 1;
      return next jsonb_build_object('id', r.id, 'to', r.to_phone, 'from', num.phone, 'body', r.body, 'purpose', r.purpose);
    end loop;
  end if;
  if sent + n >= s.daily_cap then
    -- Over today's cap: whatever is due waits for tomorrow, in the same order. Never dropped.
    update sms_outbox set held_since = coalesce(held_since, now())
     where status = 'queued' and not_before <= now() and held_since is null;
  end if;
end; $$;

create or replace function public.sms_outbox_sent(p_id uuid, p_ok boolean, p_provider_id text default null, p_failure text default null)
returns void language plpgsql security definer set search_path = public as $$
declare f text;
begin
  update sms_outbox set status = case when p_ok then 'sent' else 'failed' end, sent_at = case when p_ok then now() end,
         provider_id = left(p_provider_id, 80), failure = case when p_ok then null else left(coalesce(p_failure, 'send failed'), 300) end
   where id = p_id and status = 'sending' returning from_number into f;
  if p_ok and f is not null then perform sms_volume_check(f); end if;
end; $$;

-- ── 4. Replies reach the agent who texted / called from that number ────────────────────────────────────────────
create or replace function public.sms_reply_agent(p_to text, p_from text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare n deedstone_numbers; e text := sms_e164(p_from); a uuid;
begin
  if e is null or p_to is null then return null; end if;
  select * into n from deedstone_numbers where phone = sms_e164(p_to);
  if n.id is null then return null; end if;
  select o.agent_id into a from sms_outbox o join profiles pr on pr.id = o.agent_id and coalesce(pr.is_active, true)
   where o.from_number = n.phone and o.to_phone = e and o.status in ('sending', 'sent')
     and o.claimed_at > now() - make_interval(days => (select callback_days from number_bank_settings where id))
   order by o.claimed_at desc limit 1;
  if a is not null then return a; end if;
  select b.agent_id into a from bank_callback_agent(n.id, e) b limit 1;
  return a;
end; $$;

drop function if exists public.reactivation_reply_target(text);
create function public.reactivation_reply_target(p_phone text, p_to text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('contact_id', rc.id, 'tz', reactivation_tz(rc.state), 'first', rc.first_name)
    from reactivation_contacts rc where rc.phone = sms_e164(p_phone) and rc.txt_step > 0 and rc.status <> 'removed'
   order by coalesce(rc.agent_id = sms_reply_agent(p_to, p_phone), false) desc, rc.txt_started_at desc nulls last limit 1
$$;

drop function if exists public.reactivation_text_reply(text, text, text, text, timestamptz, text, text);
create function public.reactivation_text_reply(p_phone text, p_sid text, p_body text, p_kind text,
  p_at timestamptz default null, p_method text default 'keyword', p_note text default null, p_to text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e text := sms_e164(p_phone); rc reactivation_contacts; s reactivation_settings; rid uuid; act text; bk jsonb; kind text := p_kind;
        who uuid := sms_reply_agent(p_to, p_phone);
begin
  select * into rc from reactivation_contacts where phone = e and txt_step > 0 and status <> 'removed'
   order by coalesce(agent_id = who, false) desc, txt_started_at desc nulls last limit 1 for update;
  if rc.id is null then return jsonb_build_object('handled', false); end if;
  if kind not in ('interested', 'time', 'question', 'not_now', 'no', 'stop', 'wrong_number') then kind := 'question'; end if;
  insert into reactivation_replies (contact_id, list_id, agent_id, twilio_sid, body, kind, method, at_named, note)
  values (rc.id, rc.list_id, rc.agent_id, left(coalesce(nullif(p_sid, ''), 'nosid:' || gen_random_uuid()), 80), left(coalesce(p_body, ''), 1600), kind,
          case when p_method in ('keyword', 'ai', 'fallback') then p_method else 'fallback' end, p_at, left(p_note, 300))
  on conflict (twilio_sid) do nothing returning id into rid;
  if rid is null then return jsonb_build_object('handled', true, 'duplicate', true); end if;
  select * into s from reactivation_settings where id;

  -- Any reply stops the campaign.
  update sms_outbox set status = 'cancelled', failure = 'replied'
   where contact_id = rc.id and status = 'queued' and (purpose like 'rx_d%' or purpose = 'rx_checkin');
  update reactivation_contacts set reached = true, replied_at = now(), reply_kind = kind, txt_next_at = null,
         txt_state = case when txt_state = 'dnc' then 'dnc' else 'replied' end, updated_at = now()
   where id = rc.id;

  if kind in ('stop', 'no', 'wrong_number') then
    insert into dnc_numbers (phone, internal, source, note) values (rc.phone, true, 'reactivation_text',
           case kind when 'stop' then 'Texted STOP' when 'wrong_number' then 'Wrong number (reactivation text)' else 'Not interested (reactivation text)' end)
    on conflict (phone) do update set internal = true, source = coalesce(dnc_numbers.source, 'reactivation_text');
    update sms_outbox set status = 'cancelled', failure = 'do not contact' where contact_id = rc.id and status = 'queued';
    update reactivation_contacts set txt_state = 'dnc',
           status = case when status in ('booked', 'hot') then status
                         else case kind when 'stop' then 'stop' when 'wrong_number' then 'wrong_number' else 'not_interested' end end
     where id = rc.id;
    if rc.lead_id is not null and rc.status not in ('booked', 'hot') then
      update leads set inbound_stage = 'lost', outcome = 'not_interested', outcome_at = now(),
             outcome_reason = case kind when 'wrong_number' then 'Wrong number' when 'stop' then 'Asked not to be texted' else 'Not interested' end
       where id = rc.lead_id;
    end if;
    act := 'dnc';
  elsif kind = 'not_now' then
    update reactivation_contacts set status = case when status in ('booked', 'hot') then status else 'not_now' end, txt_state = 'paused',
           checkin_at = now() + make_interval(days => s.checkin_days)
     where id = rc.id;
    act := 'checkin_' || s.checkin_days || 'd';
  else
    if kind = 'time' and p_at is not null then
      bk := reactivation_text_book(rc.id, p_at, 'reply');
      if coalesce((bk ->> 'ok')::boolean, false) then act := 'booked'; end if;
    end if;
    if act is null then
      select * into rc from reactivation_contacts where id = rc.id;
      if rc.status in ('hot', 'booked') then
        act := 'already_with_agent';
      elsif kind = 'question' or reactivation_can_call_now(rc.agent_id) then
        -- Hot lead: the agent is alerted (once the charge goes through); no link now. If they haven't marked
        -- "called" by link_due_at, the person gets ONE booking-link text (reactivation_text_tick).
        update reactivation_contacts set status = 'hot', hot_at = now(), link_due_at = now() + make_interval(mins => s.hot_wait_mins) where id = rc.id;
        perform reactivation_deliver_text(rc.id, 'hot_lead', null);
        act := 'hot_lead';
      elsif rc.link_sent_at is null then
        perform sms_enqueue(rc.phone, rc.state, rc.agent_id, rc.id, 1, 'rx_link', reactivation_text_body(rc.id, 'link'), now(), 'rx:' || rc.id || ':link');
        update reactivation_contacts set status = 'link_sent', link_sent_at = now() where id = rc.id;
        act := 'link';
      else
        act := 'link_already_sent';
      end if;
    end if;
  end if;
  update reactivation_replies set action = act where id = rid;
  perform reactivation_list_check(rc.list_id);
  return jsonb_build_object('handled', true, 'kind', kind, 'action', act, 'contact_id', rc.id);
end; $$;

-- lead_sms_match(text) stays as it is (many callers); the webhook uses this one, which prefers that agent's lead.
create or replace function public.lead_sms_match_to(p_phone text, p_to text) returns uuid
language sql stable security definer set search_path = public as $$
  select l.id from leads l
   where l.phone is not null and sms_e164(l.phone) = sms_e164(p_phone)
   order by coalesce(l.assigned_rep_id = sms_reply_agent(p_to, p_phone), false) desc, l.created_at desc, l.id desc
   limit 1
$$;

-- ── 5. number-bank writes the texting-pool state ───────────────────────────────────────────────────────────────
create or replace function public.bank_sms_pool_set(p_id uuid, p_on boolean, p_error text default null) returns void
language sql security definer set search_path = public as $$
  update deedstone_numbers set sms_pool = p_on, sms_pool_at = case when p_on then coalesce(sms_pool_at, now()) else null end,
         sms_pool_error = left(p_error, 200), updated_at = now()
   where id = p_id
$$;

create or replace function public.bank_texting_saved(p_info jsonb) returns void
language sql security definer set search_path = public as $$
  update number_bank_settings set texting = coalesce(p_info, '{}'::jsonb) || jsonb_build_object('checked_at', now()), updated_at = now() where id
$$;

-- ── 6. Admin › Numbers: texts per number, and who is in the texting pool ──────────────────────────────────────
create or replace function public.admin_number_bank() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s number_bank_settings;
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  perform bank_wake();
  perform bank_suggest_scan();
  s := bank_settings();
  return jsonb_build_object(
    'settings', to_jsonb(s) - 'id',
    'numbers', coalesce((select jsonb_agg(jsonb_build_object(
        'id', n.id, 'phone', n.phone, 'area_code', n.area_code, 'state', n.state, 'pool', n.pool, 'label', n.label, 'status', n.status,
        'active', n.active, 'rest_until', n.rest_until, 'rest_reason', n.rest_reason, 'caller_name', n.caller_name,
        'registration', n.registration, 'carrier_registered', n.carrier_registered, 'twilio', n.twilio_sid is not null,
        'monthly_cents', n.monthly_cents, 'created_at', n.created_at, 'retired_at', n.retired_at,
        'sms_pool', n.sms_pool, 'sms_pool_error', n.sms_pool_error,
        'assigned', case
          when n.pool = 'team' then jsonb_build_object('kind', 'agent', 'agent_id', n.agent_id, 'name', (select full_name from profiles where id = n.agent_id), 'team', true)
          when h.agent_id is not null then jsonb_build_object('kind', 'agent', 'agent_id', h.agent_id, 'name', h.full_name,
                                                              'released_at', h.home_released_at)
          when n.pool = 'bank' then jsonb_build_object('kind', 'pool')
          else jsonb_build_object('kind', n.pool) end,
        'today', deedstone_today(n.id),
        'week', (select count(*) from deedstone_number_use u where u.number_id = n.id and u.at > now() - interval '7 days'
                   and u.kind not in ('team_in', 'bank_in')),
        'texts_today', sms_number_today(n.phone),
        'texts_week', (select count(*) from sms_outbox o where o.from_number = n.phone and o.status in ('sending', 'sent')
                         and o.claimed_at > now() - interval '7 days'),
        'answered7', (select count(*) filter (where d.status in ('connected', 'completed', 'abandoned')) from dialer_calls d
                        where d.from_number = n.phone and d.created_at > now() - interval '7 days'),
        'finished7', (select count(*) filter (where d.status not in ('dialing', 'canceled')) from dialer_calls d
                        where d.from_number = n.phone and d.created_at > now() - interval '7 days'),
        'sticky', (select count(*) from lead_numbers ln where ln.number_id = n.id))
      order by (n.status = 'retired'), n.pool <> 'bank', n.state nulls last, n.phone)
      from deedstone_numbers n
      left join lateral (select l.agent_id, l.home_released_at, p.full_name from deedstone_agent_lines l join profiles p on p.id = l.agent_id
                          where l.home_number_id = n.id
                            and (l.home_released_at is null or l.home_released_at > now() - make_interval(days => s.release_days)) limit 1) h on true
      where n.pool in ('bank', 'main', 'team', 'reactivation')), '[]'::jsonb),
    'suggestions', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'area_code', g.area_code, 'state', g.state, 'reason', g.reason,
        'agent_id', g.agent_id, 'agent', (select full_name from profiles where id = g.agent_id), 'leads', g.leads,
        'monthly_cents', coalesce(g.monthly_cents, s.monthly_cents), 'created_at', g.created_at) order by g.created_at desc)
      from number_suggestions g where g.status = 'open'), '[]'::jsonb),
    'waiting_agents', (select count(*) from dialer_subscriptions ds where ds.status in ('active', 'canceling', 'past_due')
                         and (bank_home_of(ds.agent_id)).id is null),
    'log', coalesce((select jsonb_agg(jsonb_build_object('at', g.at, 'action', g.action, 'phone', g.phone, 'cost_cents', g.cost_cents,
        'by', (select full_name from profiles where id = g.actor), 'agent', (select full_name from profiles where id = g.agent_id),
        'detail', g.detail) order by g.at desc)
      from (select * from number_bank_log order by at desc limit 60) g), '[]'::jsonb));
end; $$;

create or replace function public.admin_bank_settings_save(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s number_bank_settings;
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  update number_bank_settings set
    daily_cap = coalesce((p ->> 'daily_cap')::int, daily_cap),
    rest_days = coalesce((p ->> 'rest_days')::int, rest_days),
    rest_drop_pct = coalesce((p ->> 'rest_drop_pct')::int, rest_drop_pct),
    per_state = coalesce((p ->> 'per_state')::int, per_state),
    buy_live = coalesce((p ->> 'buy_live')::boolean, buy_live),
    suggest_live = coalesce((p ->> 'suggest_live')::boolean, suggest_live),
    suggest_min_leads = coalesce((p ->> 'suggest_min_leads')::int, suggest_min_leads),
    sms_warn_per_day = coalesce((p ->> 'sms_warn_per_day')::int, sms_warn_per_day),
    registry = case when jsonb_typeof(p -> 'registry') = 'object' then registry || (p -> 'registry') else registry end,
    updated_at = now()
  where id returning * into s;
  insert into number_bank_log (action, actor, detail) values ('settings', auth.uid(), p - 'registry'
    || case when p ? 'registry' then jsonb_build_object('registry', 'changed') else '{}'::jsonb end);
  return to_jsonb(s) - 'id';
end; $$;

-- ── 7. Who may run what ────────────────────────────────────────────────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array['sms_number_today(text)', 'sms_text_ok(public.deedstone_numbers)', 'sms_from_pick(uuid,text,text)',
    'sms_from_for(uuid,text,text)', 'sms_stick(uuid,text,text)', 'sms_volume_check(text)', 'sms_outbox_claim(integer)',
    'sms_outbox_sent(uuid,boolean,text,text)', 'sms_reply_agent(text,text)', 'reactivation_reply_target(text,text)',
    'reactivation_text_reply(text,text,text,text,timestamptz,text,text,text)', 'lead_sms_match_to(text,text)',
    'bank_sms_pool_set(uuid,boolean,text)', 'bank_texting_saved(jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['admin_number_bank()', 'admin_bank_settings_save(jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
commit;
