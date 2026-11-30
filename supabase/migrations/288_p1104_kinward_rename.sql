-- P1104 — Deedstone is gone; leads and clients now see "Kinward Protection" (operated by Ohvara).
-- Text that earlier (already applied) migrations seeded into the database, changed here and NOT in those files:
--   1. sms_templates.body (286): every lead-facing text names Kinward Protection.
--   2. deedstone_numbers.caller_name + its column default (255): the caller-ID / CNAM name DEEDSTONE INS -> KINWARD PROTECT
--      (15 characters, the CNAM limit). NOTE: this is the stored label only; the name phone carriers show is the CNAM
--      registration at Twilio and must be changed there too.
--   3. notification_types.label (255): the admin bell wording.
--   4. Functions whose BODY returns visible wording, re-created from their newest definition with only the words changed:
--      deedstone_assign, deedstone_from, admin_deedstone_number_save, front_desk_callback (the callback confirmation
--      text a lead receives), reactivation_hot_alert, reactivation_create (the attestation an agent ticks).
-- Table, column and function NAMES (deedstone_numbers, ...) stay as they are. Old reactivation_lists.attest_text rows
-- are a signed record of what the agent agreed to at the time and are left untouched.
begin;

update public.sms_templates
   set body = replace(replace(body, 'Deedstone Insurance', 'Kinward Protection'), 'Deedstone', 'Kinward Protection'),
       updated_at = now()
 where body like '%Deedstone%';

-- Two templates would pass one 160-character text with the longer name; trim a clause so each stays one text.
update public.sms_templates set body = replace(body, ' I can work around your route.', '')
 where lead_type = 'truckers' and step = 'd1';
update public.sms_templates set body = replace(body, ' Is that still something you want to look at?', ' Still interested?')
 where lead_type = 'term_life' and step = 'd0';

alter table public.deedstone_numbers alter column caller_name set default 'KINWARD PROTECT';
update public.deedstone_numbers set caller_name = 'KINWARD PROTECT', updated_at = now() where caller_name = 'DEEDSTONE INS';

update public.notification_types
   set label = replace(label, 'Deedstone', 'Kinward')
 where label like '%Deedstone%';

-- deedstone_assign (latest: 267)
create or replace function public.deedstone_assign(p_agent uuid)
returns public.deedstone_numbers language plpgsql volatile security definer set search_path = public as $$
declare
  n    public.deedstone_numbers;
  lim  int := (select daily_limit from deedstone_settings());
  need int;
  full_ boolean := false;
begin
  if p_agent is null then return null; end if;
  select x.* into n from deedstone_agent_lines l join deedstone_numbers x on x.id = l.number_id
   where l.agent_id = p_agent and x.active and x.pool = 'main';
  if n.id is not null then return n; end if;
  perform pg_advisory_xact_lock(hashtext('deedstone_assign'));
  need := deedstone_agent_load(p_agent);
  select x.* into n from deedstone_numbers x
   where x.active and x.pool = 'main' and deedstone_number_load(x.id) + need <= lim
   order by x.sort, x.created_at limit 1;
  if n.id is null then
    full_ := true;
    select x.* into n from deedstone_numbers x where x.active and x.pool = 'main'
     order by deedstone_number_load(x.id), x.sort, x.created_at limit 1;
  end if;
  if n.id is null then return null; end if;
  insert into deedstone_agent_lines (agent_id, number_id, assigned_at) values (p_agent, n.id, now())
  on conflict (agent_id) do update set number_id = excluded.number_id, assigned_at = now(), updated_at = now();
  if full_ then
    perform route_notify_admins('deedstone_number_hot', 'Every Kinward number is full',
      'A new agent was put on ' || n.phone || '. Add a Kinward number in Settings.', '/admin/settings?tab=numbers',
      'deedstone_full:' || deedstone_day(now())::text);
  end if;
  return n;
end;
$$;
revoke all on function public.deedstone_assign(uuid) from public, anon, authenticated;
grant execute on function public.deedstone_assign(uuid) to service_role;

-- deedstone_from (latest: 267)
create or replace function public.deedstone_from(p_agent uuid, p_kind text default null, p_ref text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare n public.deedstone_numbers; today int; lim int := (select daily_limit from deedstone_settings()); re boolean := false;
begin
  if p_ref ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    re := exists (select 1 from ai_calls c where c.id = p_ref::uuid and c.reactivation_contact_id is not null);
  end if;
  if re then
    n := reactivation_number();
    if n.id is null then return jsonb_build_object('phone', null, 'pool', 'reactivation'); end if;
    if p_kind is not null then
      insert into deedstone_number_use (number_id, kind, agent_id, ref) values (n.id, p_kind, p_agent, left(p_ref, 120));
      today := deedstone_today(n.id);
      if today >= ceil(lim * 0.9) then
        perform route_notify_admins('deedstone_number_hot', 'A reactivation number is running hot',
          n.phone || ' has placed ' || today || ' reactivation calls today (limit ' || lim || '). Add a reactivation number in Settings.',
          '/admin/settings?tab=numbers', 'deedstone_hot:' || n.id::text || ':' || deedstone_day(now())::text);
      end if;
    end if;
    return jsonb_build_object('phone', n.phone, 'provider_number_id', n.provider_number_id, 'number_id', n.id, 'pool', 'reactivation');
  end if;
  if p_agent is null then return null; end if;
  n := deedstone_assign(p_agent);
  if n.id is null then return null; end if;
  if p_kind is not null then
    insert into deedstone_number_use (number_id, kind, agent_id, ref) values (n.id, p_kind, p_agent, left(p_ref, 120));
    today := deedstone_today(n.id);
    if today >= ceil(lim * 0.9) then
      perform route_notify_admins('deedstone_number_hot', 'A Kinward number is running hot',
        n.phone || ' has placed ' || today || ' calls today (limit ' || lim || '). Add a number in Settings.',
        '/admin/settings?tab=numbers', 'deedstone_hot:' || n.id::text || ':' || deedstone_day(now())::text);
    end if;
  end if;
  return jsonb_build_object('phone', n.phone, 'provider_number_id', n.provider_number_id, 'number_id', n.id, 'pool', 'main');
end;
$$;
revoke all on function public.deedstone_from(uuid, text, text) from public, anon, authenticated;
grant execute on function public.deedstone_from(uuid, text, text) to service_role;

-- admin_deedstone_number_save (latest: 267)
create or replace function public.admin_deedstone_number_save(p_id uuid, p_phone text, p_label text default null,
  p_caller_name text default null, p_provider_number_id text default null, p_active boolean default true, p_pool text default null)
returns public.deedstone_numbers language plpgsql volatile security definer set search_path = public as $$
declare n deedstone_numbers; e text := sms_e164(p_phone);
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if e is null then raise exception 'Enter a 10-digit US number' using errcode = '22023'; end if;
  if p_pool is not null and p_pool not in ('main', 'reactivation') then raise exception 'Pick main or reactivation' using errcode = '22023'; end if;
  if p_id is null then
    insert into deedstone_numbers (phone, label, caller_name, provider_number_id, active, sort, created_by, pool)
    values (e, nullif(trim(p_label), ''), coalesce(nullif(upper(trim(p_caller_name)), ''), 'KINWARD PROTECT'),
            nullif(trim(p_provider_number_id), ''), coalesce(p_active, true),
            coalesce((select max(sort) + 1 from deedstone_numbers), 0), auth.uid(), coalesce(p_pool, 'main'))
    returning * into n;
  else
    if p_pool is not null and p_pool <> (select pool from deedstone_numbers where id = p_id)
       and exists (select 1 from deedstone_agent_lines where number_id = p_id) then
      raise exception 'Agents are on this number. Add a new number for reactivation instead.' using errcode = '22023';
    end if;
    update deedstone_numbers
       set phone = e, label = nullif(trim(p_label), ''),
           caller_name = coalesce(nullif(upper(trim(p_caller_name)), ''), caller_name),
           provider_number_id = nullif(trim(p_provider_number_id), ''), active = coalesce(p_active, active),
           pool = coalesce(p_pool, pool), updated_at = now()
     where id = p_id returning * into n;
    if n.id is null then raise exception 'Number not found' using errcode = 'P0002'; end if;
  end if;
  return n;
end;
$$;
revoke execute on function public.admin_deedstone_number_save(uuid, text, text, text, text, boolean, text) from public, anon;
grant execute on function public.admin_deedstone_number_save(uuid, text, text, text, text, boolean, text) to authenticated;

-- front_desk_callback (latest: 262)
create or replace function public.front_desk_callback(p_call_sid text, p_reason text default 'asked')
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  h public.help_calls; q public.call_queue; f public.front_desk_calls; due timestamptz; cb uuid; txt text;
begin
  select * into h from public.help_calls where call_sid = p_call_sid;
  if h.id is null then return jsonb_build_object('ok', false, 'why', 'no call'); end if;
  select * into f from public.front_desk_calls where call_sid = p_call_sid;
  if f.status = 'callback' then return jsonb_build_object('ok', true, 'duplicate', true, 'due', f.callback_at); end if;
  select * into q from public.call_queue where help_call_sid = p_call_sid and status in ('held', 'waiting', 'offered') limit 1;
  if q.id is not null then
    update public.call_queue set status = 'done', cancel_reason = 'callback_booked', offered_to = null where id = q.id;
    update public.va_presence set status = 'available', updated_at = now() where user_id = q.offered_to and status = 'ringing';
  end if;
  due := case when public.route_desk_open() then now() + make_interval(mins => greatest(coalesce(f.estimate_min, 10), 10))
              else public.route_desk_next(now()) end;
  cb := public.route_enqueue('callback', h.lead_id, p_phone => h.caller_number, p_name => coalesce(f.name, q.name), p_due => due,
          p_policy => f.policy_id,
          p_detail => jsonb_build_object('from', 'front_desk', 'reason', p_reason, 'help_call_sid', p_call_sid, 'front_desk', f.summary, 'need', f.need));
  txt := 'Kinward Protection: a specialist will call you back ' ||
         case when public.route_desk_open() then 'at ' || to_char(due at time zone 'America/Chicago', 'FMHH12:MI AM') || ' Central today.'
              else 'after 8 AM Central on ' || to_char(due at time zone 'America/Chicago', 'FMDay') || '.' end;
  perform public.front_desk_save(p_call_sid, jsonb_build_object('choice', 'callback', 'status', 'callback'));
  update public.front_desk_calls set callback_at = due, callback_text = left(txt, 320) where call_sid = p_call_sid;
  update public.help_calls set status = 'ended', ended_at = now(), end_reason = 'callback_booked', outcome = 'booked'
   where call_sid = p_call_sid and status in ('ringing', 'no_answer');
  return jsonb_build_object('ok', true, 'due', due, 'queue_id', cb, 'text', txt);
end;
$$;
revoke execute on function public.front_desk_callback(text, text) from public, anon, authenticated;

-- reactivation_hot_alert (latest: 286)
create or replace function public.reactivation_hot_alert(p_delivery uuid)
returns void language plpgsql security definer set search_path = public as $$
declare d reactivation_deliveries; l leads;
begin
  select * into d from reactivation_deliveries where id = p_delivery;
  select * into l from leads where id = d.lead_id;
  perform notify(d.agent_id, 'reactivation_hot_lead', 'Hot lead, call now',
    coalesce(nullif(l.contact_name, ''), 'Someone on your list') || ' replied to your old-lead text and wants to talk. Call them now from your Kinward number.',
    '/leads?lead=' || d.lead_id || '&hot=1', true, 'reactivation_hot_lead:' || d.id, jsonb_build_object('lead_id', d.lead_id, 'hot', true));
end;
$$;
revoke all on function public.reactivation_hot_alert(uuid) from public, anon, authenticated;
grant execute on function public.reactivation_hot_alert(uuid) to service_role;

-- reactivation_create (latest: 286)
create or replace function public.reactivation_create(p_name text, p_rows jsonb, p_attest boolean, p_attest_version text default 'p1100-draft',
  p_lead_type text default 'mortgage_protection')
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := auth.uid(); s reactivation_settings; lic text[]; lid uuid; x jsonb; ph text; st text; lim jsonb; room int;
  seen text[] := '{}'; rm jsonb := jsonb_build_object('bad_number', 0, 'duplicate', 0, 'existing', 0, 'unlicensed', 0, 'dnc', 0, 'over_limit', 0);
  kept int := 0; why text; d dnc_numbers; dup boolean; ndup int := 0; lt text := coalesce(nullif(p_lead_type, ''), 'mortgage_protection');
begin
  if me is null or (select role::text from profiles where id = me) is distinct from 'agent' then
    raise exception 'Agents only' using errcode = '42501';
  end if;
  if not coalesce(p_attest, false) then raise exception 'Tick the line about the list first' using hint = 'attest'; end if;
  if lt not in ('mortgage_protection', 'final_expense', 'iul', 'truckers', 'veterans', 'term_life') then
    raise exception 'Pick a lead type' using hint = 'lead_type';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'The list is empty' using hint = 'empty'; end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception 'Up to 5,000 people per list' using hint = 'too_many'; end if;
  if exists (select 1 from reactivation_deliveries where agent_id = me and status = 'failed') then
    raise exception 'Update your card first: a $% charge didn''t go through.', (select delivered_cents / 100 from reactivation_settings where id)
      using hint = 'card_owed';
  end if;
  select * into s from reactivation_settings where id;
  lim := reactivation_limits(me);
  room := (lim ->> 'room')::int;
  if room <= 0 then
    raise exception 'You can have up to % people in campaigns until % appointments are paid.', lim ->> 'max_callable', s.new_until_paid
      using hint = 'over_limit';
  end if;
  lic := coalesce((select coalesce(licensed_states, states) from agent_lead_settings where agent_id = me), '{}');
  insert into reactivation_lists (agent_id, name, status, uploaded, price_cents_each, attest_text, attest_version, attested_at, model, lead_type)
  values (me, left(coalesce(nullif(trim(p_name), ''), 'Old leads'), 120), 'draft', jsonb_array_length(p_rows), s.delivered_cents,
          case when s.channel = 'text'
               then 'These people asked to be contacted about life insurance, and they agreed to be contacted by phone and text. I have the right to have Kinward Protection text them for me, and I’m responsible for this list.'
               else 'These people asked to be contacted about life insurance, and I have the right to have them contacted by phone. I’m responsible for this list.' end,
          left(coalesce(p_attest_version, 'p1100-draft'), 40), now(), 'per_delivered', lt)
  returning id into lid;
  for x in select * from jsonb_array_elements(p_rows) loop
    ph := reactivation_phone(x ->> 'phone');
    st := upper(trim(coalesce(x ->> 'state', '')));
    why := null;
    if ph is null then why := 'bad_number';
    elsif ph = any(seen) then why := 'duplicate';
    elsif exists (select 1 from leads l where l.assigned_rep_id = me and sms_e164(l.phone) = ph)
       or exists (select 1 from policies p where p.agent_id = me and sms_e164(p.client_phone) = ph) then why := 'existing';
    elsif st !~ '^[A-Z]{2}$' or not (st = any(lic)) then why := 'unlicensed';
    else
      select * into d from dnc_numbers where phone = ph;
      if sms_is_opted_out(ph) or coalesce(d.internal, false) or coalesce(d.national, false) then why := 'dnc'; end if;
    end if;
    if why is null and kept >= room then why := 'over_limit'; end if;
    if ph is not null then seen := seen || ph; end if;
    if why is not null then rm := jsonb_set(rm, array[why], to_jsonb((rm ->> why)::int + 1)); continue; end if;
    dup := exists (select 1 from reactivation_contacts c where c.phone = ph and c.agent_id <> me);
    if dup then ndup := ndup + 1; end if;
    insert into reactivation_contacts (list_id, agent_id, first_name, last_name, phone, state, age, mortgage_cents, lead_date, source, dupe)
    values (lid, me, left(nullif(trim(x ->> 'first'), ''), 60), left(nullif(trim(x ->> 'last'), ''), 60), ph, st,
            case when (x ->> 'age') ~ '^\d{1,3}$' and (x ->> 'age')::int between 18 and 110 then (x ->> 'age')::int end,
            case when (x ->> 'mortgage_cents') ~ '^\d{1,12}$' and (x ->> 'mortgage_cents')::bigint > 0 then (x ->> 'mortgage_cents')::bigint end,
            left(nullif(trim(x ->> 'lead_date'), ''), 40), left(nullif(trim(x ->> 'source'), ''), 80), dup);
    kept := kept + 1;
  end loop;
  if kept = 0 then raise exception 'After cleaning, nobody is left to text.' using hint = 'empty'; end if;
  update reactivation_lists set removed = rm, callable = kept, amount_cents = 0, over_limit = (rm ->> 'over_limit')::int, dupes = ndup,
         updated_at = now() where id = lid;
  return jsonb_build_object('list_id', lid, 'uploaded', jsonb_array_length(p_rows), 'callable', kept, 'removed', rm, 'dupes', ndup,
                            'delivered_cents', s.delivered_cents, 'amount_cents', 0, 'limits', lim, 'lead_type', lt);
end;
$$;
revoke all on function public.reactivation_create(text, jsonb, boolean, text, text) from public, anon;
grant execute on function public.reactivation_create(text, jsonb, boolean, text, text) to authenticated;

commit;
