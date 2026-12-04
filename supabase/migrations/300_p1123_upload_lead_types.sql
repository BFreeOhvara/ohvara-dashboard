-- P1123 — Uploaded leads of any type (Brayden, Dec 3). An agent picks the lead type when importing a list (one per
-- file, required): Mortgage protection, Final expense, Term life, IUL, Veterans, Truckers, or General life insurance /
-- not sure. Every type has its own text set (same days 0/1/3/7/14/21, same reply sorting and shared booked/link steps).
-- Fresh leads from our ads stay mortgage protection only (P1108, unchanged): this is only for the agent's own lists.
--
-- Switch per type (upload_lead_types.texts_live): only Mortgage protection is on. A list of another type can be
-- uploaded and started (card check as usual), but its people are not texted until an admin turns that type on: the
-- Twilio campaign (CM5ec4f…) is registered for mortgage protection only. Turning a type on marks its texts approved
-- (that is Brayden's sign-off). Turning it off again pauses that type's campaigns where they are (a kill switch).
-- New type texts are DRAFTS (approved = false) and live in brain/ohvara/Aged Leads Text Drafts.md for Brayden's OK.
-- Billing unchanged: same price per booked appointment or hot lead, any type.
begin;

-- 1. The upload types and their switch ---------------------------------------------------------------------------------
create table if not exists public.upload_lead_types (
  key        text primary key check (key ~ '^[a-z_]{2,30}$'),
  label      text not null check (char_length(label) between 1 and 60),
  sort       int not null default 0,
  texts_live boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
alter table public.upload_lead_types enable row level security;
revoke all on public.upload_lead_types from public, anon, authenticated;
grant select on public.upload_lead_types to authenticated;
drop policy if exists upload_lead_types_read on public.upload_lead_types;
create policy upload_lead_types_read on public.upload_lead_types for select to authenticated using (true);

insert into public.upload_lead_types (key, label, sort, texts_live) values
  ('mortgage_protection', 'Mortgage protection', 1, true),
  ('final_expense',       'Final expense', 2, false),
  ('term_life',           'Term life', 3, false),
  ('iul',                 'IUL', 4, false),
  ('veterans',            'Veterans', 5, false),
  ('truckers',            'Truckers', 6, false),
  ('general_life',        'General life insurance / not sure', 7, false)
on conflict (key) do nothing;

drop trigger if exists audit_upload_lead_types on public.upload_lead_types;
create trigger audit_upload_lead_types after insert or update or delete on public.upload_lead_types
  for each row execute function public.audit_row();

-- 2. 'general_life' everywhere a lead type is kept ----------------------------------------------------------------------
alter table public.reactivation_lists drop constraint if exists reactivation_lists_lead_type_check;
alter table public.reactivation_lists drop constraint if exists reactivation_lists_lead_type_fkey;
alter table public.reactivation_lists add constraint reactivation_lists_lead_type_fkey
  foreign key (lead_type) references public.upload_lead_types(key);

alter table public.sms_templates drop constraint if exists sms_templates_lead_type_check;
alter table public.sms_templates add constraint sms_templates_lead_type_check check (lead_type in ('any', 'mortgage_protection',
  'final_expense', 'iul', 'truckers', 'veterans', 'term_life', 'general_life'));

alter table public.leads drop constraint if exists leads_lead_type_check;
alter table public.leads add constraint leads_lead_type_check check (lead_type in ('cancellation', 'mortgage_protection', 'policy_help',
  'policy_review', 'final_expense', 'iul', 'truckers', 'veterans', 'term_life', 'general_life'));

-- 3. The words: one set per type (DRAFTS). Kinward Protection named in every text, no agent names, no price or approval
--    promises. {first} only. The shared 'any' steps (link, retext, booked, reminders) are type-neutral already; the
--    check-in becomes per type, and the shared fallback says "life insurance coverage" instead of mortgage protection.
insert into public.sms_templates (lead_type, step, body) values
  ('mortgage_protection', 'checkin', 'Hi {first}, this is Kinward Protection checking in like you asked. Is now a better time to look at mortgage protection? Reply STOP to opt out.'),
  -- Final expense
  ('final_expense', 'd0',  'Hi {first}, this is Kinward Protection. A while back you were looking into final expense coverage to help with funeral and burial costs. Is that still something you''d like to look at? Reply STOP to opt out.'),
  ('final_expense', 'd1',  'Hi {first}, Kinward Protection again. Would you like a quick call from a licensed agent about final expense coverage? Just reply yes or a good time.'),
  ('final_expense', 'd3',  'Hi {first}, it''s Kinward Protection. Final expense coverage helps pay for funeral costs and final bills so your family isn''t left with them. Want a quick call to go over your options?'),
  ('final_expense', 'd7',  'Hi {first}, Kinward Protection here. We''re still happy to help with final expense coverage whenever you''re ready. Reply with a day and time that works for a quick call.'),
  ('final_expense', 'd14', 'Hi {first}, checking in one more time from Kinward Protection. Do you still want a quote on final expense coverage? A simple yes or no is fine.'),
  ('final_expense', 'd21', 'Hi {first}, this is Kinward Protection with our last text about final expense coverage. If you ever want to talk it over, just reply here. Take care.'),
  ('final_expense', 'checkin', 'Hi {first}, this is Kinward Protection checking in like you asked. Is now a better time to look at final expense coverage? Reply STOP to opt out.'),
  -- Term life
  ('term_life', 'd0',  'Hi {first}, this is Kinward Protection. A while back you were looking into term life insurance. Is that still something you''d like to look at? Reply STOP to opt out.'),
  ('term_life', 'd1',  'Hi {first}, Kinward Protection again. Would you like a quick call from a licensed agent about term life coverage for your family? Just reply yes or a good time.'),
  ('term_life', 'd3',  'Hi {first}, it''s Kinward Protection. Term life insurance covers your family for a set number of years, like 10, 20 or 30. Want a quick call to go over your options?'),
  ('term_life', 'd7',  'Hi {first}, Kinward Protection here. We''re still happy to help with term life insurance whenever you''re ready. Reply with a day and time that works for a quick call.'),
  ('term_life', 'd14', 'Hi {first}, checking in one more time from Kinward Protection. Do you still want a quote on term life insurance? A simple yes or no is fine.'),
  ('term_life', 'd21', 'Hi {first}, this is Kinward Protection with our last text about term life insurance. If you ever want to talk it over, just reply here. Take care.'),
  ('term_life', 'checkin', 'Hi {first}, this is Kinward Protection checking in like you asked. Is now a better time to look at term life insurance? Reply STOP to opt out.'),
  -- IUL
  ('iul', 'd0',  'Hi {first}, this is Kinward Protection. A while back you were looking into an IUL, a type of life insurance that can build cash value. Is that still something you''d like to look at? Reply STOP to opt out.'),
  ('iul', 'd1',  'Hi {first}, Kinward Protection again. Would you like a quick call from a licensed agent to see how an IUL works? Just reply yes or a good time.'),
  ('iul', 'd3',  'Hi {first}, it''s Kinward Protection. An IUL is life insurance that covers your family and can also build cash value over time. Want a quick call to go over how it works?'),
  ('iul', 'd7',  'Hi {first}, Kinward Protection here. We''re still happy to walk you through an IUL whenever you''re ready. Reply with a day and time that works for a quick call.'),
  ('iul', 'd14', 'Hi {first}, checking in one more time from Kinward Protection. Do you still want to look at an IUL? A simple yes or no is fine.'),
  ('iul', 'd21', 'Hi {first}, this is Kinward Protection with our last text about the IUL. If you ever want to talk it over, just reply here. Take care.'),
  ('iul', 'checkin', 'Hi {first}, this is Kinward Protection checking in like you asked. Is now a better time to look at an IUL? Reply STOP to opt out.'),
  -- Veterans
  ('veterans', 'd0',  'Hi {first}, this is Kinward Protection. A while back you were looking into life insurance options for veterans. Is that still something you''d like to look at? Reply STOP to opt out.'),
  ('veterans', 'd1',  'Hi {first}, Kinward Protection again. Would you like a quick call from a licensed agent about life insurance for you and your family? Just reply yes or a good time.'),
  ('veterans', 'd3',  'Hi {first}, it''s Kinward Protection. We''re not part of the VA, but a licensed agent can go over life insurance options that work alongside any benefits you have. Want a quick call?'),
  ('veterans', 'd7',  'Hi {first}, Kinward Protection here. We''re still happy to help with life insurance whenever you''re ready. Reply with a day and time that works for a quick call.'),
  ('veterans', 'd14', 'Hi {first}, checking in one more time from Kinward Protection. Do you still want to look at your life insurance options? A simple yes or no is fine.'),
  ('veterans', 'd21', 'Hi {first}, this is Kinward Protection with our last text about life insurance for veterans. If you ever want to talk it over, just reply here. Thank you for your service.'),
  ('veterans', 'checkin', 'Hi {first}, this is Kinward Protection checking in like you asked. Is now a better time to look at your life insurance options? Reply STOP to opt out.'),
  -- Truckers
  ('truckers', 'd0',  'Hi {first}, this is Kinward Protection. A while back you were looking into life insurance for truck drivers. Is that still something you''d like to look at? Reply STOP to opt out.'),
  ('truckers', 'd1',  'Hi {first}, Kinward Protection again. Would you like a quick call from a licensed agent about life insurance that fits life on the road? Just reply yes or a good time.'),
  ('truckers', 'd3',  'Hi {first}, it''s Kinward Protection. A licensed agent can go over life insurance options for drivers and work around your route. Want a quick call?'),
  ('truckers', 'd7',  'Hi {first}, Kinward Protection here. We''re still happy to help with life insurance whenever you''re off the road. Reply with a day and time that works for a quick call.'),
  ('truckers', 'd14', 'Hi {first}, checking in one more time from Kinward Protection. Do you still want a life insurance quote for drivers? A simple yes or no is fine.'),
  ('truckers', 'd21', 'Hi {first}, this is Kinward Protection with our last text about life insurance for drivers. If you ever want to talk it over, just reply here. Safe travels.'),
  ('truckers', 'checkin', 'Hi {first}, this is Kinward Protection checking in like you asked. Is now a better time to look at life insurance for drivers? Reply STOP to opt out.'),
  -- General life insurance / not sure
  ('general_life', 'd0',  'Hi {first}, this is Kinward Protection. A while back you were looking into life insurance coverage. Is that still something you''d like to look at? Reply STOP to opt out.'),
  ('general_life', 'd1',  'Hi {first}, Kinward Protection again. Would you like a quick call from a licensed agent about the life insurance coverage you asked about? Just reply yes or a good time.'),
  ('general_life', 'd3',  'Hi {first}, it''s Kinward Protection. A licensed agent can go over the life insurance options that fit you and your family. Want a quick call?'),
  ('general_life', 'd7',  'Hi {first}, Kinward Protection here. We''re still happy to help with life insurance whenever you''re ready. Reply with a day and time that works for a quick call.'),
  ('general_life', 'd14', 'Hi {first}, checking in one more time from Kinward Protection. Do you still want a life insurance quote? A simple yes or no is fine.'),
  ('general_life', 'd21', 'Hi {first}, this is Kinward Protection with our last text about life insurance. If you ever want to talk it over, just reply here. Take care.'),
  ('general_life', 'checkin', 'Hi {first}, this is Kinward Protection checking in like you asked. Is now a better time to look at life insurance coverage? Reply STOP to opt out.')
on conflict (lead_type, step) do nothing;

update public.sms_templates set updated_at = now(),
       body = 'Hi {first}, this is Kinward Protection checking in like you asked. Is now a better time to look at your life insurance coverage? Reply STOP to opt out.'
 where lead_type = 'any' and step = 'checkin';

-- 4. Admin: turn a type's texts on or off. On = its texts are approved (Brayden's sign-off). Mortgage protection
--    is the registered product; the others wait for the updated Twilio campaign.
create or replace function public.admin_upload_type_texts(p_key text, p_on boolean)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if p_on is null then raise exception 'Say on or off' using hint = 'on'; end if;
  update upload_lead_types set texts_live = p_on, updated_at = now(), updated_by = auth.uid() where key = p_key;
  if not found then raise exception 'No such lead type' using hint = 'lead_type'; end if;
  if p_on then
    select count(*) into n from sms_templates where lead_type = p_key and step in ('d0', 'd1', 'd3', 'd7', 'd14', 'd21');
    if n < 6 then raise exception 'This type is missing texts' using hint = 'templates'; end if;
    update sms_templates set approved = true, updated_at = now() where lead_type = p_key and not approved;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('key', t.key, 'label', t.label, 'texts_live', t.texts_live) order by t.sort)
                     from upload_lead_types t), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_upload_type_texts(text, boolean) from public, anon, authenticated;
grant execute on function public.admin_upload_type_texts(text, boolean) to authenticated;

-- 5. The person's lead row carries the type (coverage_type too when it is one of our products, else null).
create or replace function public.reactivation_lead_for(p_contact uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare rc reactivation_contacts; rl reactivation_lists; lid uuid;
begin
  select * into rc from reactivation_contacts where id = p_contact for update;
  if rc.lead_id is not null then return rc.lead_id; end if;
  select * into rl from reactivation_lists where id = rc.list_id;
  insert into leads (business_name, contact_name, phone, state, lead_type, coverage_type, assigned_rep_id, inbound_stage, reactivation_id, qualifier_answers)
  values ('Reactivation', nullif(trim(coalesce(rc.first_name, '') || ' ' || coalesce(rc.last_name, '')), ''), rc.phone, rc.state,
          rl.lead_type, (select ct.key from coverage_types ct where ct.key = rl.lead_type), rc.agent_id, 'contacting', rc.id,
          jsonb_strip_nulls(jsonb_build_object('reactivation', true, 'reactivation_list', rc.list_id, 'reactivation_channel', 'text',
            'consent_at', rl.attested_at, 'consent_source', 'agent_attested', 'consent_text_version', rl.attest_version, 'age', rc.age,
            'mortgage_balance_cents', rc.mortgage_cents, 'lead_date', rc.lead_date, 'source', rc.source)))
  returning id into lid;
  update reactivation_contacts set lead_id = lid where id = rc.id;
  return lid;
end;
$$;
revoke all on function public.reactivation_lead_for(uuid) from public, anon, authenticated;
grant execute on function public.reactivation_lead_for(uuid) to service_role;

-- 6. Upload: any of the seven types (one per list, required by the portal; the default stays mortgage protection).
--    The answer says whether that type's texts are on, so the portal can say "texts start once approved".
--    Body as 298 (team prices), only the type check and the answer change.
create or replace function public.reactivation_create(p_name text, p_rows jsonb, p_attest boolean, p_attest_version text default 'p1100-draft'::text, p_lead_type text default 'mortgage_protection'::text)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare
  me uuid := auth.uid(); s reactivation_settings; lic text[]; lid uuid; x jsonb; ph text; st text; lim jsonb; room int;
  seen text[] := '{}'; rm jsonb := jsonb_build_object('bad_number', 0, 'duplicate', 0, 'existing', 0, 'unlicensed', 0, 'dnc', 0, 'over_limit', 0);
  kept int := 0; why text; d dnc_numbers; dup boolean; ndup int := 0; lt text := coalesce(nullif(p_lead_type, ''), 'mortgage_protection');
begin
  if me is null or (select role::text from profiles where id = me) is distinct from 'agent' then
    raise exception 'Agents only' using errcode = '42501';
  end if;
  if not coalesce(p_attest, false) then raise exception 'Tick the line about the list first' using hint = 'attest'; end if;
  if not exists (select 1 from upload_lead_types where key = lt) then
    raise exception 'Pick a lead type' using hint = 'lead_type';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'The list is empty' using hint = 'empty'; end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception 'Up to 5,000 people per list' using hint = 'too_many'; end if;
  s := reactivation_settings_for(me);
  if exists (select 1 from reactivation_deliveries where agent_id = me and status = 'failed') then
    raise exception 'Update your card first: a $% charge didn''t go through.', s.delivered_cents / 100
      using hint = 'card_owed';
  end if;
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
                            'delivered_cents', s.delivered_cents, 'amount_cents', 0, 'limits', lim, 'lead_type', lt,
                            'texts_live', (select texts_live from upload_lead_types where key = lt));
end;
$function$;

revoke all on function public.reactivation_create(text, jsonb, boolean, text, text) from public, anon;
grant execute on function public.reactivation_create(text, jsonb, boolean, text, text) to authenticated;

-- 7. The campaign only texts people whose list type is switched on (campaign steps and the "not now" check-in). The
--    rest stay queued, untouched, and start on the next run after an admin turns their type on. Booking-link texts to
--    someone who already asked for a call still go. Body as 286 plus those two conditions.
create or replace function public.reactivation_text_tick()
returns jsonb language plpgsql security definer set search_path = public as $$
declare s reactivation_settings; r record; k int; d int; st0 timestamptz; oid uuid; queued int := 0; ended int := 0; links int := 0; checkins int := 0;
        n int; lists uuid[] := '{}';
begin
  select * into s from reactivation_settings where id;
  if s.channel <> 'text' then return jsonb_build_object('channel', s.channel); end if;
  n := cardinality(s.text_days);
  for r in select rc.* from reactivation_contacts rc join reactivation_lists l on l.id = rc.list_id
            where rc.status in ('queued', 'texting') and coalesce(rc.txt_state, 'active') = 'active'
              and coalesce(rc.txt_next_at, rc.next_at, now()) <= now() and l.status = 'working'
              and exists (select 1 from upload_lead_types ut where ut.key = l.lead_type and ut.texts_live)
              and not public.profile_is_test(rc.agent_id)
              and not exists (select 1 from reactivation_deliveries x where x.agent_id = rc.agent_id and x.status = 'failed')
              and not exists (select 1 from sms_outbox o where o.contact_id = rc.id and o.status in ('queued', 'sending'))
            order by coalesce(rc.txt_next_at, rc.next_at) limit 500 for update of rc skip locked loop
    k := r.txt_step + 1;
    lists := lists || r.list_id;
    if k > n then
      update reactivation_contacts set status = 'no_answer', txt_state = 'done', txt_next_at = null, updated_at = now() where id = r.id;
      ended := ended + 1; continue;
    end if;
    d := s.text_days[k];
    oid := sms_enqueue(r.phone, r.state, r.agent_id, r.id, case when k = 1 then 4 else 3 end, 'rx_d' || d,
                       reactivation_text_body(r.id, 'd' || d), now(), 'rx:' || r.id || ':d' || d);
    if oid is null and sms_blocked(r.phone) then
      update reactivation_contacts set status = 'stop', txt_state = 'dnc', txt_next_at = null, updated_at = now() where id = r.id;
      continue;
    end if;
    st0 := coalesce(r.txt_started_at, now());
    update reactivation_contacts set status = 'texting', txt_state = 'active', txt_step = k, txt_started_at = st0, attempts = least(k, 10),
           next_at = null, txt_next_at = case when k < n then st0 + make_interval(days => s.text_days[k + 1])
                                              else st0 + make_interval(days => s.text_days[k] + 2) end,
           updated_at = now()
     where id = r.id;
    queued := queued + 1;
  end loop;
  -- Hot leads the agent hasn't marked "called" in time: ONE booking-link text.
  for r in select rc.* from reactivation_contacts rc where rc.status = 'hot' and rc.hot_called_at is null and rc.link_sent_at is null
              and rc.link_due_at <= now() and coalesce(rc.txt_state, '') <> 'dnc' limit 200 for update skip locked loop
    perform sms_enqueue(r.phone, r.state, r.agent_id, r.id, 1, 'rx_link', reactivation_text_body(r.id, 'link'), now(), 'rx:' || r.id || ':link');
    update reactivation_contacts set link_sent_at = now(), updated_at = now() where id = r.id;
    links := links + 1;
  end loop;
  -- "Not now": one check-in after checkin_days.
  for r in select rc.* from reactivation_contacts rc where rc.status = 'not_now' and rc.txt_state = 'paused' and rc.checkin_at <= now()
              and exists (select 1 from reactivation_lists l join upload_lead_types ut on ut.key = l.lead_type
                           where l.id = rc.list_id and ut.texts_live)
            limit 200 for update skip locked loop
    perform sms_enqueue(r.phone, r.state, r.agent_id, r.id, 3, 'rx_checkin', reactivation_text_body(r.id, 'checkin'), now(), 'rx:' || r.id || ':checkin');
    update reactivation_contacts set txt_state = 'checked_in', checkin_at = null, updated_at = now() where id = r.id;
    checkins := checkins + 1;
  end loop;
  for r in select distinct x as id from unnest(lists) x loop perform reactivation_list_check(r.id); end loop;
  return jsonb_build_object('queued', queued, 'ended', ended, 'links', links, 'checkins', checkins);
end;
$$;

revoke all on function public.reactivation_text_tick() from public, anon, authenticated;
grant execute on function public.reactivation_text_tick() to service_role;

commit;
