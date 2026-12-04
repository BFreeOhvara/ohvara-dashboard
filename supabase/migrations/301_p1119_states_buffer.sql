-- Migration 301: Fresh leads states + the paid-ahead buffer (Prompt 1119, Brayden Dec 3)
--
-- In plain words, what changes for an agent:
--   * Fresh leads run in exactly 5 states, for everyone (was: pick 3 to 10). An agent licensed in fewer than 5 states
--     picks all of them and ticks "These are all the states I'm licensed in"; then fewer than 5 is fine.
--   * The first Fresh leads payment now covers TWO days of lead spend: tomorrow and the day after (ads only start at the
--     next midnight Central, so today has none), plus the 10% booking desk on that spend. Setup and the first month are
--     unchanged. Example at $100 a day: $299 setup + $699 month + $200 lead spend + $20 booking desk = $1,218 today.
--   * Each night at 8 PM Central we charge ONE more day (the day after tomorrow) + 10%. So the agent is always one full
--     day paid ahead: tomorrow is already paid when tonight's charge runs.
--   * If tonight's card charge is declined, the agent is told at once by push and email (no text message): "Your card was
--     declined. Your leads keep running through <the last paid day>. Update your card before then to keep them going."
--     The portal also shows a banner on every page with an Update card / Pay now button (front end, not this file).
--   * Leads keep running through every day already paid. They stop only at midnight when an unpaid day starts. A
--     declined charge for a day that hasn't started never stops a paid day (checked: billing_runs only stops for a
--     declined day that has started, 249 lead_spend_charge_failed; no change needed). We still retry at 8 AM.
--
-- What does NOT change: prices (price book v4: $299 setup, $699 a month, $50-$500 a day, 10%), the 8 PM charge hour,
-- the 8 AM retries (3 tries in all), Servicing and Your own leads billing, anyone's existing charges.
--
-- How (technical):
--   1. billing_settings.days_ahead 1 -> 2. The engine already reads it everywhere: billing_signup_quote_p933 (first
--      quote, k = 1..days_ahead from tomorrow), billing_charge_result_p933 / billing_product_add_result (the paid rows
--      for those days), lead_spend_nightly (charges today + k for k = 1..days_ahead that have no charge yet = only the
--      day after tomorrow once the start is paid), lead_spend_next_charge. No function body needed changing for this.
--   2. lead_spend_charge_result_p910 (250's body, renamed in 257): only the declined-nightly notice words change.
--   3. States: agent_lead_settings.licensed_all (new), fresh_states_needed(agent) (new: 5, or every licensed state when
--      the agent said they hold fewer than 5); signup_details_missing, agent_launch_checks (264) use it in place of
--      "3 to 10"; agent_launch_facts and my_signup_details (264) also return it; save_signup_details (268's body)
--      takes licensed_all and checks the new rule. launch_check_words (295's body): "Paid: setup + first 2 days".
-- Safe to run again: every step checks whether it already ran.

do $$
begin
  if to_regprocedure('public.lead_spend_charge_result_p910(uuid,text,text,text)') is null then raise exception 'P1119b needs 257 applied first'; end if;
  if to_regprocedure('public.signup_details_missing(uuid)') is null then raise exception 'P1119b needs 264 applied first'; end if;
  if not exists (select 1 from public.billing_price_book where version = 4) then raise exception 'P1119b needs 295 (price book v4) applied first'; end if;
end $$;

-- ── 1. Two days paid ahead ─────────────────────────────────────────────────────────────────────────────────────────
update public.billing_settings set days_ahead = 2 where id and days_ahead is distinct from 2;
comment on column public.billing_settings.days_ahead is
  'P1119 (Brayden, Dec 3): 2 = the first charge pays tomorrow and the day after; each evening then pays the day after tomorrow.';

-- ── 2. The declined-card notice (push + email via notification_types billing_charge_failed; never a text) ─────────
-- lead_spend_charge_result_p910: last full body is 250_paid_day_ahead.sql (renamed by 257). Only the nightly words change.
do $$
declare def text := replace(pg_get_functiondef('public.lead_spend_charge_result_p910(uuid,text,text,text)'::regprocedure), E'\r', '');
  old_words text := replace($o$                   case when c.kind = 'nightly' and c.for_day > billing_today() + 1 and c.attempts < 3
                          then 'Tomorrow is paid and still runs. ' || day_words || ' leads are off unless it''s paid before it starts. '
                               || 'Fix your card, or we try again at ' || retry_words || '.'
                        when c.kind = 'nightly' and c.for_day > billing_today() and c.attempts < 3
                          then day_words || ' leads are off unless it''s paid before it starts. Fix your card, or we try again at '
                               || retry_words || '.'
                        when c.kind = 'nightly' then day_words || ' leads are off. Fix your card and we try again straight away.'$o$, E'\r', '');
  new_words text := replace($n$                   -- P1119: the leads keep running through the day before the declined one (that day is paid).
                   case when c.kind = 'nightly' and c.for_day > billing_today()
                          then 'Your card was declined. Your leads keep running through ' || to_char(c.for_day - 1, 'Dy, Mon FMDD')
                               || '. Update your card before then to keep them going.'
                        when c.kind = 'nightly' then 'Your card was declined. ' || day_words || ' leads are off. Update your card and we try again straight away.'$n$, E'\r', '');
begin
  if position('Your leads keep running through' in def) > 0 then return; end if; -- already applied
  if position(old_words in def) = 0 then raise exception 'lead_spend_charge_result_p910 changed; update P1119b (301) by hand'; end if;
  execute replace(def, old_words, new_words);
end $$;

-- ── 3. Exactly 5 states (or every licensed state, when fewer) ─────────────────────────────────────────────────────
alter table public.agent_lead_settings add column if not exists licensed_all boolean not null default false;
comment on column public.agent_lead_settings.licensed_all is
  'P1119: the agent ticked "These are all the states I''m licensed in" (fewer than 5): licensed_states is their whole licence.';

-- How many states this agent's Fresh leads must run in: 5, or all their licensed states when they hold fewer than 5.
create or replace function public.fresh_states_needed(p_agent uuid) returns int language sql stable security definer
set search_path = public as $$
  select coalesce((select case when s.licensed_all and cardinality(coalesce(s.licensed_states, '{}')) between 1 and 4
                               then cardinality(s.licensed_states) else 5 end
                     from agent_lead_settings s where s.agent_id = p_agent), 5)
$$;
revoke execute on function public.fresh_states_needed(uuid) from public, anon, authenticated;
grant  execute on function public.fresh_states_needed(uuid) to service_role;

-- signup_details_missing (264, its only definition): the states line.
do $$
declare def text := replace(pg_get_functiondef('public.signup_details_missing(uuid)'::regprocedure), E'\r', '');
begin
  if position('fresh_states_needed' in def) > 0 then return; end if;
  if position('if n < 3 or n > 10 or s.states' in def) = 0 then raise exception 'signup_details_missing changed; update P1119b (301) by hand'; end if;
  execute replace(def, 'if n < 3 or n > 10 or s.states', 'if n = 0 or n <> public.fresh_states_needed(p_agent) or s.states');
end $$;

-- agent_launch_checks (264, its last definition): the states check.
do $$
declare def text := replace(pg_get_functiondef('public.agent_launch_checks(uuid)'::regprocedure), E'\r', '');
begin
  if position('fresh_states_needed' in def) > 0 then return; end if;
  if position('if n < 3 or n > 10 or not coalesce' in def) = 0 then raise exception 'agent_launch_checks changed; update P1119b (301) by hand'; end if;
  execute replace(def, 'if n < 3 or n > 10 or not coalesce', 'if n = 0 or n <> public.fresh_states_needed(p_agent) or not coalesce');
end $$;

-- agent_launch_facts (264, its last definition): + statesNeeded beside the states (the admin Setup ticket reads it).
do $$
declare def text := replace(pg_get_functiondef('public.agent_launch_facts(uuid)'::regprocedure), E'\r', '');
  old_s text := $o$'states', to_jsonb(coalesce(s.states, '{}'::text[])),$o$;
begin
  if position('statesNeeded' in def) > 0 then return; end if;
  if (length(def) - length(replace(def, old_s, ''))) / length(old_s) <> 1 then raise exception 'agent_launch_facts changed; update P1119b (301) by hand'; end if;
  execute replace(def, old_s, old_s || $n$ 'statesNeeded', public.fresh_states_needed(p_agent),$n$);
end $$;

-- my_signup_details (264, its only definition): + licensedAll and statesNeeded for the sign-up form.
do $$
declare def text := replace(pg_get_functiondef('public.my_signup_details()'::regprocedure), E'\r', '');
  old_s text := $o$'licensedAt', s.licensed_at,$o$;
begin
  if position('licensedAll' in def) > 0 then return; end if;
  if (length(def) - length(replace(def, old_s, ''))) / length(old_s) <> 1 then raise exception 'my_signup_details changed; update P1119b (301) by hand'; end if;
  execute replace(def, old_s, old_s || $n$ 'licensedAll', coalesce(s.licensed_all, false), 'statesNeeded', public.fresh_states_needed(p.id),$n$);
end $$;

-- save_signup_details: copied from 268_products.sql (its last definition). Changed: the licensed_all key, the 5-states
-- rule (fewer only with licensed_all), and licensed_all saved beside the states.
create or replace function public.save_signup_details(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me      profiles;
  el      jsonb;
  k       text;
  v_states text[];
  v_all   boolean := false;
  v_day   smallint;
  v_days  smallint[] := '{}';
  v_live  boolean;
  v_phone text;
  v_start time;
  v_end   time;
begin
  if auth.uid() is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  select * into me from profiles where id = auth.uid() for update;
  if not found or me.role::text <> 'agent' or not coalesce(me.is_active, false) or me.deleted_at is not null then
    raise exception 'Only an active agent can sign up' using errcode = '42501';
  end if;
  if exists (select 1 from agent_billing_plans b where b.agent_id = me.id
                and (b.leads_setup_at is not null or (b.setup_paid_at is not null and 'leads' = any(b.picked)))) then
    raise exception 'You''ve already signed up. Change these in Settings.' using errcode = 'P0001', hint = 'already_paid';
  end if;

  -- Check everything first, so one bad field means nothing is saved.
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'Details must be a JSON object' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('states', 'licensed', 'licensed_all', 'timezone', 'working_hours', 'live_transfers', 'live_transfer_phone') then
      raise exception 'Unknown detail: %', k using errcode = '22023';
    end if;
  end loop;

  if jsonb_typeof(p -> 'states') is distinct from 'array' then raise exception 'Pick your states' using errcode = '22023'; end if;
  select array_agg(distinct upper(btrim(x)) order by upper(btrim(x))) into v_states from jsonb_array_elements_text(p -> 'states') x;
  v_states := coalesce(v_states, '{}');
  if exists (select 1 from unnest(v_states) s where s !~ '^[A-Z]{2}$') then raise exception 'That isn''t a state' using errcode = '22023'; end if;
  if p ? 'licensed_all' then
    if jsonb_typeof(p -> 'licensed_all') is distinct from 'boolean' then raise exception 'licensed_all is yes or no' using errcode = '22023'; end if;
    v_all := (p ->> 'licensed_all')::boolean;
  end if;
  -- P1119: exactly 5 states; fewer only when these are every state they're licensed in.
  if cardinality(v_states) = 0 or cardinality(v_states) > 5 then
    raise exception 'Pick 5 states' using errcode = '22023', hint = 'states';
  end if;
  if cardinality(v_states) < 5 and not v_all then
    raise exception 'Pick 5 states, or tick the box if these are all the states you''re licensed in' using errcode = '22023', hint = 'states';
  end if;
  v_all := v_all and cardinality(v_states) < 5;
  if v_states && public.licence_not_taking() then
    raise exception 'We aren''t taking % yet', (select string_agg(s, ', ') from unnest(v_states) s where s = any (public.licence_not_taking()))
      using errcode = '22023', hint = 'states';
  end if;
  if (p -> 'licensed') is distinct from 'true'::jsonb then
    raise exception 'Tick the box to confirm you''re licensed in every state you picked' using errcode = '22023', hint = 'licence';
  end if;

  if jsonb_typeof(p -> 'timezone') is distinct from 'string' or not exists (select 1 from pg_timezone_names where name = p ->> 'timezone') then
    raise exception 'Pick your time zone' using errcode = '22023', hint = 'timezone';
  end if;

  if jsonb_typeof(p -> 'working_hours') is distinct from 'array' or jsonb_array_length(p -> 'working_hours') = 0 then
    raise exception 'Set the hours you take calls' using errcode = '22023', hint = 'hours';
  end if;
  for el in select jsonb_array_elements(p -> 'working_hours') loop
    if jsonb_typeof(el -> 'weekday') is distinct from 'number' or el ->> 'weekday' !~ '^[1-7]$' then
      raise exception 'Each day needs a weekday from 1 to 7' using errcode = '22023';
    end if;
    v_day := (el ->> 'weekday')::smallint;
    if v_day = any (v_days) then raise exception 'That day is listed twice' using errcode = '22023'; end if;
    v_days := v_days || v_day;
    if jsonb_typeof(el -> 'start') is distinct from 'string' or jsonb_typeof(el -> 'end') is distinct from 'string'
       or el ->> 'start' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or el ->> 'end' !~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$' then
      raise exception 'Times must look like 09:00' using errcode = '22023';
    end if;
    if (el ->> 'start')::time >= (el ->> 'end')::time then
      raise exception 'Hours must end after they start. Overnight hours aren''t allowed.' using errcode = '22023', hint = 'hours';
    end if;
  end loop;

  if jsonb_typeof(p -> 'live_transfers') is distinct from 'boolean' then
    raise exception 'Say whether you take live transfers' using errcode = '22023', hint = 'live';
  end if;
  v_live := (p ->> 'live_transfers')::boolean;
  v_phone := case when v_live then p ->> 'live_transfer_phone' end;
  if v_live and (v_phone is null or v_phone !~ '^\+[1-9][0-9]{7,14}$') then
    raise exception 'Add the phone live transfers ring (like +15125551234)' using errcode = '22023', hint = 'phone';
  end if;

  -- Save. The flag lets this one writer through the locked-sign-up guard on agent_lead_settings (this transaction only).
  perform set_config('ohvara.signup_details', 'on', true);
  insert into agent_lead_settings (agent_id, states, licensed_at, licensed_states, licensed_all, updated_at)
  values (me.id, v_states, now(), v_states, v_all, now())
  on conflict (agent_id) do update set states = excluded.states, licensed_at = now(), licensed_states = excluded.licensed_states,
         licensed_all = excluded.licensed_all, updated_at = now();
  perform set_config('ohvara.signup_details', '', true);

  delete from agent_working_hours where agent_id = me.id;
  insert into agent_working_hours (agent_id, weekday, start_time, end_time)
  select me.id, (d.v ->> 'weekday')::smallint, (d.v ->> 'start')::time, (d.v ->> 'end')::time
    from jsonb_array_elements(p -> 'working_hours') d(v);
  select min(start_time), max(end_time) into v_start, v_end from agent_working_hours where agent_id = me.id;

  update profiles set timezone = p ->> 'timezone', timezone_confirmed_at = now(),
         working_hours_start = v_start, working_hours_end = v_end, live_transfer_phone = v_phone
   where id = me.id;

  return public.my_signup_details();
end; $$;
revoke execute on function public.save_signup_details(jsonb) from public, anon;
grant  execute on function public.save_signup_details(jsonb) to authenticated;

-- launch_check_words: copied from 295_p1116_new_pricing.sql (its last definition). Changed: the 'paid' words.
create or replace function public.launch_check_words(k text)
 returns text language sql immutable set search_path to 'public'
as $function$
  select case k
    when 'paid' then 'Paid: setup + first 2 days'
    when 'states' then 'States picked'
    when 'hours' then 'Hours set'
    when 'link' then 'Ad link + campaign saved'
    when 'testLead' then 'Test lead arrived for this agent'
    when 'testCall' then 'Test call reached the agent'
    when 'app' then 'App installed + test push answered'
    when 'profile' then 'States picked'
    else k end
$function$;
