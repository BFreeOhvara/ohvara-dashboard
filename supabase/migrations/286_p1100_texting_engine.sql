-- 286_p1100_texting_engine (Prompt 1100, Brayden Nov 29). Ohvara's own texting engine (Twilio) + aged leads by TEXT.
--
-- GoHighLevel is out (P1099), so Ohvara sends its own texts. Two parts:
--
--  A. The engine (every text Ohvara sends goes through sms_outbox):
--     * Daily send cap (sms_engine_settings.daily_cap, default 1,000), the day = midnight to midnight Pacific.
--     * Priority every day: 1 replies (a booking link someone asked for), 2 appointment confirmations/reminders,
--       3 follow-ups already in a campaign, 4 first texts to new people. Over the cap = held to the next day
--       (held_since), never dropped.
--     * Spread across the day: each minute sends at most (texts left today / minutes left until 8 PM Pacific),
--       capped by max_per_run. No bursts.
--     * Quiet hours: 8 AM-8 PM in the person's time zone (every zone of a two-zone state), plus the stricter
--       state rules already in state_call_rules (sms_window_ok).
--     * STOP (sms_opt_outs, Twilio's opt-out words) puts the number on our internal DNC forever and cancels
--       anything queued to it. START lifts Twilio's opt-out but our internal DNC stays: campaigns never text it again.
--     * Links on our own domain only (sms_engine_settings.link_domain): a body with any other link (bit.ly etc.)
--       is refused at insert.
--     * Nothing is handed to Twilio unless recovery_config.sms_live is on (off today).
--
--  B. Reactivation switches from AI calls to a TEXT campaign (reactivation_settings.channel = 'text'; the AI-caller
--     path stays in code, used only when channel = 'ai_call', which is CC-only):
--     * Campaign per lead type (6 types, reactivation_lists.lead_type): texts on days 0, 1, 3, 7, 14, 21; stops on
--       any reply. Words in sms_templates (ALL DRAFTS for Brayden's approval). Every first text names Deedstone
--       and says "Reply STOP to opt out".
--     * Reply sorting (twilio-sms-webhook sorts with keywords + a small Claude classifier, then
--       reactivation_text_reply): interested + the agent can call now (on duty, inside working hours) → "Hot lead,
--       call now" alert, NO link; the agent can't (or hasn't marked "called" within hot_wait_mins) → ONE booking-link
--       text. A time named → booked. Unclear question → the agent as a hot lead. "Not now" → paused, one check-in
--       after checkin_days. No / STOP / wrong number → internal DNC forever. Every decision is logged
--       (reactivation_replies) with the reply text.
--     * Charging: a delivery = a booking OR a hot lead sent to the agent, $20 (delivered_cents; optional intro price
--       for the first N, default off). A person is charged once, ever (also across the agent's lists). The agent sees
--       the name and number only after the charge succeeds (267's hidden-until-paid rule, unchanged).
--       "Said yes, then never answered": still charged, one free re-text, the agent keeps calling.
--     * Everything stays OFF: reactivation_live and sms_live are both off, and lists wait for the scrub provider.
--
-- Doc: brain/ohvara/Aged Leads Plan.md, brain/ohvara/Aged Leads Text Drafts.md. Tests: supabase/tests/p1100_texting.sql.

do $$ begin
  if to_regclass('public.reactivation_deliveries') is null or to_regclass('public.sms_opt_outs') is null then
    raise exception '286 needs 157 and 269 applied first';
  end if;
end $$;

-- ═══ A. THE ENGINE ═══════════════════════════════════════════════════════════════════════════════════════════════

create table if not exists public.sms_engine_settings (
  id          boolean primary key default true check (id),
  daily_cap   int not null default 1000 check (daily_cap between 0 and 100000),
  send_start  time not null default '08:00',
  send_end    time not null default '20:00',
  link_domain text not null default 'portal.ohvara.com' check (link_domain ~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$'),
  max_per_run int not null default 30 check (max_per_run between 1 and 200),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null
);
insert into public.sms_engine_settings (id) values (true) on conflict do nothing;
alter table public.sms_engine_settings enable row level security;
revoke all on public.sms_engine_settings from public, anon, authenticated;
grant select on public.sms_engine_settings to authenticated;
drop policy if exists sms_engine_settings_admin on public.sms_engine_settings;
create policy sms_engine_settings_admin on public.sms_engine_settings for select to authenticated using (public.is_admin());

-- Midnight Pacific that starts the day p_at is in (the daily cap's day).
create or replace function public.sms_day_start(p_at timestamptz default now())
returns timestamptz language sql stable set search_path = public as $$
  select ((p_at at time zone 'America/Los_Angeles')::date)::timestamp at time zone 'America/Los_Angeles'
$$;

-- Can we text someone in this state now? The engine's hours in every zone of the state + the state's own rules.
create or replace function public.sms_window_ok(p_state text, p_at timestamptz default now())
returns boolean language plpgsql stable security definer set search_path = public as $$
declare r state_call_rules; s sms_engine_settings; z text; lt time;
begin
  select * into r from state_call_rules where state = upper(trim(coalesce(p_state, '')));
  if r.state is null then return false; end if;
  select * into s from sms_engine_settings where id;
  if not call_window_ok(r, p_at) then return false; end if;
  foreach z in array r.tz loop
    lt := (p_at at time zone z)::time;
    if lt < s.send_start or lt >= s.send_end then return false; end if;
  end loop;
  return true;
end;
$$;

-- The first moment at or after p_at we may text this state (null for an unknown state).
create or replace function public.sms_window_next(p_state text, p_at timestamptz default now())
returns timestamptz language plpgsql stable security definer set search_path = public as $$
declare r state_call_rules; s sms_engine_settings; z text; d int; day date; st time; c timestamptz; best timestamptz;
begin
  if sms_window_ok(p_state, p_at) then return p_at; end if;
  select * into r from state_call_rules where state = upper(trim(coalesce(p_state, '')));
  if r.state is null then return null; end if;
  select * into s from sms_engine_settings where id;
  foreach z in array r.tz loop
    for d in 0..7 loop
      day := (p_at at time zone z)::date + d;
      st := greatest(s.send_start, case when extract(dow from day) = 0 and r.sun_start is not null then r.sun_start else r.call_start end);
      c := (day + st) at time zone z;
      if c >= p_at and sms_window_ok(p_state, c) and (best is null or c < best) then best := c; end if;
    end loop;
  end loop;
  return best;
end;
$$;

-- Every link in a text must be on our own domain (link_domain, or the domain it sits under). No shorteners.
create or replace function public.sms_link_ok(p_body text)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (
    select 1 from regexp_matches(coalesce(p_body, ''), '(?:https?://)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:/[^\s]*)?', 'gi') m, sms_engine_settings s
     where s.id and lower(m[1]) <> s.link_domain and s.link_domain not like '%.' || lower(m[1]))
$$;

create table if not exists public.sms_outbox (
  id          uuid primary key default gen_random_uuid(),
  to_phone    text not null check (to_phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'),
  state       text not null check (state ~ '^[A-Z]{2}$'),
  agent_id    uuid references public.profiles(id) on delete cascade,
  contact_id  uuid references public.reactivation_contacts(id) on delete cascade,
  priority    smallint not null check (priority between 1 and 4),   -- 1 reply · 2 appointment · 3 follow-up · 4 first text
  purpose     text not null check (char_length(purpose) between 1 and 40),
  body        text not null check (char_length(body) between 1 and 640),
  pool        text not null default 'reactivation' check (pool in ('reactivation')),
  not_before  timestamptz not null default now(),
  status      text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'cancelled')),
  held_since  timestamptz,                        -- due but over the day's cap: waits for tomorrow
  claimed_at  timestamptz,
  from_number text,
  provider_id text,
  failure     text check (char_length(failure) <= 300),
  sent_at     timestamptz,
  dedupe      text unique,
  created_at  timestamptz not null default now()
);
create index if not exists sms_outbox_due_idx on public.sms_outbox (priority, not_before, created_at) where status = 'queued';
create index if not exists sms_outbox_day_idx on public.sms_outbox (claimed_at) where status in ('sending', 'sent');
create index if not exists sms_outbox_contact_idx on public.sms_outbox (contact_id, status);
create index if not exists sms_outbox_phone_idx on public.sms_outbox (to_phone) where status = 'queued';
alter table public.sms_outbox enable row level security;
revoke all on public.sms_outbox from public, anon, authenticated;
grant select on public.sms_outbox to authenticated;
drop policy if exists sms_outbox_admin on public.sms_outbox;
create policy sms_outbox_admin on public.sms_outbox for select to authenticated using (public.is_admin());

create or replace function public.sms_outbox_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not sms_link_ok(new.body) then
    raise exception 'Links in texts must be on our own domain (%)', (select link_domain from sms_engine_settings where id) using errcode = '22023';
  end if;
  return new;
end;
$$;
drop trigger if exists sms_outbox_guard on public.sms_outbox;
create trigger sms_outbox_guard before insert or update of body on public.sms_outbox for each row execute function public.sms_outbox_guard();

-- Is this number off limits for texts (Twilio opt-out, or our internal do-not-contact list)?
create or replace function public.sms_blocked(p_phone text)
returns boolean language sql stable security definer set search_path = public as $$
  select sms_is_opted_out(p_phone) or exists (select 1 from dnc_numbers where phone = sms_e164(p_phone) and internal)
$$;

-- Queue one text. Null when the number is blocked, bad, or the same dedupe key is already queued/sent.
create or replace function public.sms_enqueue(p_to text, p_state text, p_agent uuid, p_contact uuid, p_priority int, p_purpose text,
  p_body text, p_not_before timestamptz default now(), p_dedupe text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare e text := sms_e164(p_to); oid uuid;
begin
  if e is null or p_body is null or sms_blocked(e) then return null; end if;
  if not sms_link_ok(p_body) then raise warning 'sms_enqueue: a link off our domain was refused (%)', p_purpose; return null; end if;
  insert into sms_outbox (to_phone, state, agent_id, contact_id, priority, purpose, body, not_before, dedupe)
  values (e, upper(p_state), p_agent, p_contact, p_priority, left(p_purpose, 40), p_body, coalesce(p_not_before, now()), p_dedupe)
  on conflict (dedupe) do nothing returning id into oid;
  return oid;
end;
$$;

-- Texts handed to Twilio today (Pacific day): what counts against the cap.
create or replace function public.sms_sent_today()
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from sms_outbox where status in ('sending', 'sent') and claimed_at >= sms_day_start(now())
$$;

-- How many texts one minute's run may hand over: today's room spread over the minutes left, never more than
-- max_per_run or the caller's limit, and at least 1 while there's room. No bursts.
create or replace function public.sms_run_allowance(p_room int, p_mins numeric, p_limit int, p_max int)
returns int language sql immutable set search_path = public as $$
  select case when coalesce(p_room, 0) <= 0 then 0
              else least(greatest(1, coalesce(p_limit, 30)), greatest(1, p_max), p_room, greatest(1, ceil(p_room / greatest(1, p_mins))::int)) end
$$;

-- The reactivation function (service role, every minute while sms_live) takes the texts to send now.
create or replace function public.sms_outbox_claim(p_limit int default 30)
returns setof jsonb language plpgsql security definer set search_path = public as $$
declare s sms_engine_settings; sent int; room int; end_at timestamptz; mins numeric; allow int; n int := 0; r sms_outbox; num record;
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
      select * into num from reactivation_number();
      exit when num.id is null;                       -- no number in the pool: everything waits (never a main number)
      update sms_outbox set status = 'sending', claimed_at = now(), from_number = num.phone, held_since = null where id = r.id;
      n := n + 1;
      return next jsonb_build_object('id', r.id, 'to', r.to_phone, 'from', num.phone, 'body', r.body, 'purpose', r.purpose);
    end loop;
  end if;
  if sent + n >= s.daily_cap then
    -- Over today's cap: whatever is due waits for tomorrow, in the same order. Never dropped.
    update sms_outbox set held_since = coalesce(held_since, now())
     where status = 'queued' and not_before <= now() and held_since is null;
  end if;
end;
$$;

create or replace function public.sms_outbox_sent(p_id uuid, p_ok boolean, p_provider_id text default null, p_failure text default null)
returns void language sql security definer set search_path = public as $$
  update sms_outbox set status = case when p_ok then 'sent' else 'failed' end, sent_at = case when p_ok then now() end,
         provider_id = left(p_provider_id, 80), failure = case when p_ok then null else left(coalesce(p_failure, 'send failed'), 300) end
   where id = p_id and status = 'sending'
$$;

-- pg_cron, every minute: only when texts are on and something is due, ask the function to send.
create or replace function public.sms_outbox_kick() returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not coalesce((select sms_live from recovery_config limit 1), false)
     or not exists (select 1 from sms_outbox where status = 'queued' and not_before <= now()) then return false; end if;
  perform fulfillment_cron_post('reactivation', jsonb_build_object('action', 'outbox'));
  return true;
exception when others then raise warning 'sms_outbox_kick: %', sqlerrm; return false;
end;
$$;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('sms-outbox', '* * * * *', 'select public.sms_outbox_kick()');
  end if;
exception when others then raise warning 'sms-outbox schedule: %', sqlerrm;
end $$;

-- STOP (any path into sms_opt_outs) = our internal do-not-contact list forever, and nothing queued to it goes out.
create or replace function public.sms_opt_out_dnc()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.opted_out then
    insert into dnc_numbers (phone, internal, source, note) values (new.phone, true, 'sms_stop', 'Texted STOP')
    on conflict (phone) do update set internal = true, source = coalesce(dnc_numbers.source, 'sms_stop');
    update sms_outbox set status = 'cancelled', failure = 'STOP' where to_phone = new.phone and status = 'queued';
    update reactivation_contacts set status = case when status in ('waiting_scrub', 'queued', 'texting', 'link_sent', 'not_now', 'no_answer')
                                                   then 'stop' else status end,
           txt_state = 'dnc', txt_next_at = null, next_at = null, updated_at = now()
     where phone = new.phone and status <> 'removed';
  end if;
  return new;
exception when others then raise warning 'sms_opt_out_dnc: %', sqlerrm; return new;
end;
$$;

-- ═══ B. REACTIVATION BY TEXT ═════════════════════════════════════════════════════════════════════════════════════

alter table public.reactivation_settings
  add column if not exists channel       text  not null default 'text' check (channel in ('text', 'ai_call')),
  add column if not exists text_days     int[] not null default '{0,1,3,7,14,21}',
  add column if not exists hot_wait_mins int   not null default 15   check (hot_wait_mins between 1 and 240),
  add column if not exists checkin_days  int   not null default 30   check (checkin_days between 1 and 180),
  add column if not exists intro_on      boolean not null default false,
  add column if not exists intro_cents   int   not null default 1000 check (intro_cents between 0 and 20000),
  add column if not exists intro_count   int   not null default 5    check (intro_count between 1 and 100);
comment on column public.reactivation_settings.channel is
  'P1100: text = the aged-lead text campaign (default). ai_call = the P952/P957 AI caller (kept in code, off for reactivation). CC-only.';

-- The lead the agent sees carries the list's lead type (166 allowed only the four inbound types).
alter table public.leads drop constraint if exists leads_lead_type_check;
alter table public.leads add constraint leads_lead_type_check check (lead_type in ('cancellation', 'mortgage_protection', 'policy_help', 'policy_review',
  'final_expense', 'iul', 'truckers', 'veterans', 'term_life'));

alter table public.reactivation_lists
  add column if not exists lead_type text not null default 'mortgage_protection'
    check (lead_type in ('mortgage_protection', 'final_expense', 'iul', 'truckers', 'veterans', 'term_life'));

alter table public.reactivation_contacts drop constraint if exists reactivation_contacts_status_check;
alter table public.reactivation_contacts add constraint reactivation_contacts_status_check check (status in ('waiting_scrub', 'queued', 'calling',
  'texting', 'link_sent', 'hot', 'booked', 'transferred', 'not_now', 'not_interested', 'stop', 'wrong_number', 'no_answer', 'removed'));
alter table public.reactivation_contacts
  add column if not exists txt_state      text check (txt_state in ('active', 'replied', 'paused', 'checked_in', 'done', 'dnc')),
  add column if not exists txt_step       int not null default 0 check (txt_step between 0 and 20),
  add column if not exists txt_started_at timestamptz,
  add column if not exists txt_next_at    timestamptz,
  add column if not exists book_token     text unique,
  add column if not exists replied_at     timestamptz,
  add column if not exists reply_kind     text,
  add column if not exists hot_at         timestamptz,
  add column if not exists hot_called_at  timestamptz,
  add column if not exists link_due_at    timestamptz,
  add column if not exists link_sent_at   timestamptz,
  add column if not exists retext_at      timestamptz,
  add column if not exists checkin_at     timestamptz;
create index if not exists reactivation_contacts_txt_idx on public.reactivation_contacts (txt_next_at) where status in ('queued', 'texting');
create index if not exists reactivation_contacts_hot_idx on public.reactivation_contacts (link_due_at) where status = 'hot';

alter table public.reactivation_deliveries drop constraint if exists reactivation_deliveries_kind_check;
alter table public.reactivation_deliveries add constraint reactivation_deliveries_kind_check check (kind in ('booked', 'transferred', 'hot_lead'));
alter table public.reactivation_deliveries add column if not exists appt_at timestamptz;

drop trigger if exists sms_opt_out_dnc on public.sms_opt_outs;
create trigger sms_opt_out_dnc after insert or update of opted_out on public.sms_opt_outs for each row execute function public.sms_opt_out_dnc();

-- Every reply and what we did with it (the classifier's decision, the reply text, the action).
create table if not exists public.reactivation_replies (
  id         uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.reactivation_contacts(id) on delete cascade,
  list_id    uuid not null references public.reactivation_lists(id) on delete cascade,
  agent_id   uuid not null references public.profiles(id) on delete cascade,
  twilio_sid text not null unique,
  body       text not null check (char_length(body) <= 1600),
  kind       text not null check (kind in ('interested', 'time', 'question', 'not_now', 'no', 'stop', 'wrong_number')),
  method     text not null check (method in ('keyword', 'ai', 'fallback')),
  at_named   timestamptz,
  note       text check (char_length(note) <= 300),
  action     text,
  created_at timestamptz not null default now()
);
create index if not exists reactivation_replies_day_idx on public.reactivation_replies (created_at desc);
alter table public.reactivation_replies enable row level security;
revoke all on public.reactivation_replies from public, anon, authenticated;
grant select on public.reactivation_replies to authenticated;
drop policy if exists reactivation_replies_admin on public.reactivation_replies;
create policy reactivation_replies_admin on public.reactivation_replies for select to authenticated using (public.is_admin());

-- The words. lead_type 'any' = shared steps. ALL DRAFTS (approved = false) until Brayden signs them off.
-- {first} first name or "there" · {agent} agent's first name · {link} the person's own booking link · {day} {time} {zone}.
create table if not exists public.sms_templates (
  lead_type  text not null check (lead_type in ('any', 'mortgage_protection', 'final_expense', 'iul', 'truckers', 'veterans', 'term_life')),
  step       text not null check (step ~ '^[a-z0-9_]{1,30}$'),
  body       text not null check (char_length(body) between 1 and 480),
  approved   boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (lead_type, step)
);
alter table public.sms_templates enable row level security;
revoke all on public.sms_templates from public, anon, authenticated;
grant select on public.sms_templates to authenticated;
drop policy if exists sms_templates_admin on public.sms_templates;
create policy sms_templates_admin on public.sms_templates for select to authenticated using (public.is_admin());

insert into public.sms_templates (lead_type, step, body) values
  -- Mortgage protection
  ('mortgage_protection', 'd0',  'Hi {first}, it''s {agent} with Deedstone. A while back you asked about mortgage protection for your home. Is that still something you want to look at? Reply STOP to opt out.'),
  ('mortgage_protection', 'd1',  'Hi {first}, {agent} from Deedstone again. Want me to give you a quick call about protecting your mortgage? Just reply yes or a good time.'),
  ('mortgage_protection', 'd3',  '{first}, mortgage protection pays your home off if something happens to you. It only takes a few minutes to see your price. Want me to call?'),
  ('mortgage_protection', 'd7',  'Hi {first}, still happy to help with mortgage protection whenever you''re ready. Reply with a day and time that works for a quick call.'),
  ('mortgage_protection', 'd14', '{first}, checking in one more time from Deedstone. Do you still want a quote on mortgage protection? A simple yes or no is fine.'),
  ('mortgage_protection', 'd21', 'Hi {first}, this is my last text about mortgage protection. If you ever want to talk it over, just reply here. Take care.'),
  -- Final expense
  ('final_expense', 'd0',  'Hi {first}, it''s {agent} with Deedstone. A while back you asked about final expense coverage. Is that still something you want to look at? Reply STOP to opt out.'),
  ('final_expense', 'd1',  'Hi {first}, {agent} from Deedstone again. Want a quick call about covering final expenses so your family isn''t left with the bill? Just reply yes or a good time.'),
  ('final_expense', 'd3',  '{first}, final expense coverage pays for funeral costs and final bills. Seeing your price takes a few minutes. Want me to call?'),
  ('final_expense', 'd7',  'Hi {first}, still happy to help with final expense coverage whenever you''re ready. Reply with a day and time that works for a quick call.'),
  ('final_expense', 'd14', '{first}, checking in one more time from Deedstone. Do you still want a quote on final expense coverage? A simple yes or no is fine.'),
  ('final_expense', 'd21', 'Hi {first}, this is my last text about final expense coverage. If you ever want to talk it over, just reply here. Take care.'),
  -- IUL
  ('iul', 'd0',  'Hi {first}, it''s {agent} with Deedstone. A while back you asked about life insurance that builds cash value (IUL). Is that still something you want to look at? Reply STOP to opt out.'),
  ('iul', 'd1',  'Hi {first}, {agent} from Deedstone again. Want a quick call to see how an IUL could work for you? Just reply yes or a good time.'),
  ('iul', 'd3',  '{first}, an IUL covers your family and builds cash value you can use later. It takes a few minutes to see your numbers. Want me to call?'),
  ('iul', 'd7',  'Hi {first}, still happy to walk you through an IUL whenever you''re ready. Reply with a day and time that works for a quick call.'),
  ('iul', 'd14', '{first}, checking in one more time from Deedstone. Do you still want to see your IUL numbers? A simple yes or no is fine.'),
  ('iul', 'd21', 'Hi {first}, this is my last text about the IUL. If you ever want to talk it over, just reply here. Take care.'),
  -- Truckers
  ('truckers', 'd0',  'Hi {first}, it''s {agent} with Deedstone. A while back you asked about life insurance for truck drivers. Is that still something you want to look at? Reply STOP to opt out.'),
  ('truckers', 'd1',  'Hi {first}, {agent} from Deedstone again. Want a quick call about coverage that works for drivers? I can work around your route. Just reply yes or a good time.'),
  ('truckers', 'd3',  '{first}, plenty of carriers cover drivers at fair prices. It takes a few minutes on the phone to see yours. Want me to call?'),
  ('truckers', 'd7',  'Hi {first}, still happy to help with coverage whenever you''re off the road. Reply with a day and time that works for a quick call.'),
  ('truckers', 'd14', '{first}, checking in one more time from Deedstone. Do you still want a life insurance quote for drivers? A simple yes or no is fine.'),
  ('truckers', 'd21', 'Hi {first}, this is my last text about coverage for drivers. If you ever want to talk it over, just reply here. Safe travels.'),
  -- Veterans
  ('veterans', 'd0',  'Hi {first}, it''s {agent} with Deedstone. A while back you asked about life insurance options for veterans. Is that still something you want to look at? Reply STOP to opt out.'),
  ('veterans', 'd1',  'Hi {first}, {agent} from Deedstone again. Want a quick call to compare coverage for veterans and your family? Just reply yes or a good time.'),
  ('veterans', 'd3',  '{first}, there are life insurance plans that work alongside your veteran benefits. It takes a few minutes to see your options. Want me to call?'),
  ('veterans', 'd7',  'Hi {first}, still happy to help with coverage whenever you''re ready. Reply with a day and time that works for a quick call.'),
  ('veterans', 'd14', '{first}, checking in one more time from Deedstone. Do you still want to see your coverage options? A simple yes or no is fine.'),
  ('veterans', 'd21', 'Hi {first}, this is my last text about coverage for veterans. If you ever want to talk it over, just reply here. Thank you for your service.'),
  -- Term life
  ('term_life', 'd0',  'Hi {first}, it''s {agent} with Deedstone. A while back you asked about term life insurance. Is that still something you want to look at? Reply STOP to opt out.'),
  ('term_life', 'd1',  'Hi {first}, {agent} from Deedstone again. Want a quick call about term life coverage for your family? Just reply yes or a good time.'),
  ('term_life', 'd3',  '{first}, term life is often less than people expect. It takes a few minutes to see your price. Want me to call?'),
  ('term_life', 'd7',  'Hi {first}, still happy to help with term life whenever you''re ready. Reply with a day and time that works for a quick call.'),
  ('term_life', 'd14', '{first}, checking in one more time from Deedstone. Do you still want a term life quote? A simple yes or no is fine.'),
  ('term_life', 'd21', 'Hi {first}, this is my last text about term life. If you ever want to talk it over, just reply here. Take care.'),
  -- Shared steps
  ('any', 'link',          'Thanks {first}! {agent} can''t call right this minute. Pick a time that suits you here: {link}'),
  ('any', 'retext',        'Hi {first}, {agent} tried to reach you about your quote. Pick a time that works better here: {link}'),
  ('any', 'checkin',       'Hi {first}, it''s {agent} with Deedstone checking in like you asked. Is now a better time to look at your coverage? Reply STOP to opt out.'),
  ('any', 'booked',        'You''re set, {first}. {agent} will call you {day} at {time} ({zone}). Need a different time? {link}'),
  ('any', 'remind_day',    'Hi {first}, a reminder: {agent} calls you tomorrow at {time} ({zone}). Need a different time? {link}'),
  ('any', 'remind_hour',   '{agent} calls you in about an hour, at {time} ({zone}). Need a different time? {link}')
on conflict (lead_type, step) do nothing;

-- The person's own booking link token (made once).
create or replace function public.reactivation_book_token(p_contact uuid)
returns text language plpgsql security definer set search_path = public as $$
declare t text;
begin
  select book_token into t from reactivation_contacts where id = p_contact;
  if t is null then
    t := substr(replace(gen_random_uuid()::text, '-', ''), 1, 16);
    update reactivation_contacts set book_token = t where id = p_contact;
  end if;
  return t;
end;
$$;

-- The person's time zone (the state's first zone).
create or replace function public.reactivation_tz(p_state text)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select r.tz[1] from state_call_rules r where r.state = upper(p_state)), 'America/Chicago')
$$;

-- One text's words for one person. p_at = the appointment (for booked/remind steps).
create or replace function public.reactivation_text_body(p_contact uuid, p_step text, p_at timestamptz default null)
returns text language plpgsql security definer set search_path = public as $$
declare rc reactivation_contacts; lt text; b text; tz text; ag text;
begin
  select * into rc from reactivation_contacts where id = p_contact;
  if rc.id is null then return null; end if;
  lt := coalesce((select lead_type from reactivation_lists where id = rc.list_id), 'mortgage_protection');
  select body into b from sms_templates where lead_type = lt and step = p_step;
  if b is null then select body into b from sms_templates where lead_type = 'any' and step = p_step; end if;
  if b is null then return null; end if;
  ag := coalesce(nullif(split_part(trim((select full_name from profiles where id = rc.agent_id)), ' ', 1), ''), 'your agent');
  tz := reactivation_tz(rc.state);
  -- Letters, spaces, apostrophes and hyphens only: an uploaded name can never put a link or junk into a text.
  b := replace(b, '{first}', coalesce(nullif(trim(regexp_replace(coalesce(rc.first_name, ''), '[^A-Za-z'' -]', '', 'g')), ''), 'there'));
  b := replace(b, '{agent}', ag);
  if position('{link}' in b) > 0 then
    b := replace(b, '{link}', (select link_domain from sms_engine_settings where id) || '/b/' || reactivation_book_token(rc.id));
  end if;
  if p_at is not null then
    b := replace(b, '{day}', trim(to_char(p_at at time zone tz, 'Day')));
    b := replace(b, '{time}', trim(to_char(p_at at time zone tz, 'FMHH12:MI AM')));
    b := replace(b, '{zone}', coalesce((select abbrev from pg_timezone_names where name = tz), tz));
  end if;
  return b;
end;
$$;

-- Can the agent pick up a hot lead right now? On duty AND inside their working hours.
create or replace function public.reactivation_can_call_now(p_agent uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select on_duty from agent_duty where agent_id = p_agent), false) and agent_in_working_hours(p_agent, now())
$$;

-- The lead row the agent will see (hidden until paid: reactivated_at stays null). Made on the first delivery.
create or replace function public.reactivation_lead_for(p_contact uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare rc reactivation_contacts; rl reactivation_lists; lid uuid;
begin
  select * into rc from reactivation_contacts where id = p_contact for update;
  if rc.lead_id is not null then return rc.lead_id; end if;
  select * into rl from reactivation_lists where id = rc.list_id;
  insert into leads (business_name, contact_name, phone, state, lead_type, assigned_rep_id, inbound_stage, reactivation_id, qualifier_answers)
  values ('Reactivation', nullif(trim(coalesce(rc.first_name, '') || ' ' || coalesce(rc.last_name, '')), ''), rc.phone, rc.state,
          rl.lead_type, rc.agent_id, 'contacting', rc.id,
          jsonb_strip_nulls(jsonb_build_object('reactivation', true, 'reactivation_list', rc.list_id, 'reactivation_channel', 'text',
            'consent_at', rl.attested_at, 'consent_source', 'agent_attested', 'consent_text_version', rl.attest_version, 'age', rc.age,
            'mortgage_balance_cents', rc.mortgage_cents, 'lead_date', rc.lead_date, 'source', rc.source)))
  returning id into lid;
  update reactivation_contacts set lead_id = lid where id = rc.id;
  return lid;
end;
$$;

-- A delivery from the text campaign: a hot lead sent to the agent, or a booking. Charged once per person, ever
-- (this contact, or the same number on another of the agent's lists). The intro price (off by default) applies to
-- the agent's first intro_count paid deliveries.
create or replace function public.reactivation_deliver_text(p_contact uuid, p_kind text, p_appt timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare rc reactivation_contacts; s reactivation_settings; did uuid; free_ boolean; shown boolean; lid uuid; amt int; paid int;
begin
  if p_kind not in ('hot_lead', 'booked') then raise exception 'bad kind %', p_kind using errcode = '22023'; end if;
  select * into rc from reactivation_contacts where id = p_contact;
  if rc.id is null then return null; end if;
  select * into s from reactivation_settings where id;
  lid := reactivation_lead_for(rc.id);
  if p_kind = 'booked' then
    update leads set inbound_stage = 'booked', appointment_at = p_appt, va_outcome = 'booked' where id = lid;
  end if;
  if exists (select 1 from reactivation_deliveries where contact_id = rc.id and status in ('pending', 'charging', 'failed')) then
    return jsonb_build_object('status', 'already_owed', 'lead_id', lid);
  end if;
  -- Already paid for (this list or another of the agent's lists, same number): free, and the person shows.
  -- Still owed on another list: free here too, but hidden until that charge goes through.
  shown := exists (select 1 from reactivation_deliveries d join reactivation_contacts c on c.id = d.contact_id
                    where d.agent_id = rc.agent_id and c.phone = rc.phone and d.status in ('paid', 'waived'));
  free_ := shown or exists (select 1 from reactivation_deliveries d join reactivation_contacts c on c.id = d.contact_id
                    where d.agent_id = rc.agent_id and c.phone = rc.phone and d.status in ('pending', 'charging', 'failed'));
  select count(*) into paid from reactivation_deliveries where agent_id = rc.agent_id and status = 'paid';
  amt := case when s.intro_on and paid < s.intro_count then s.intro_cents else s.delivered_cents end;
  if not free_ and amt = 0 then shown := true; end if;              -- an intro price of $0: free, shows at once
  insert into reactivation_deliveries (contact_id, list_id, agent_id, lead_id, kind, status, amount_cents, bill_after, appt_at)
  values (rc.id, rc.list_id, rc.agent_id, lid, p_kind, case when free_ or amt = 0 then 'free_rebook' else 'pending' end,
          case when free_ then 0 else amt end, now(), p_appt)
  returning id into did;
  if free_ or amt = 0 then
    if shown then update leads set reactivated_at = coalesce(reactivated_at, now()), delivered_at = coalesce(delivered_at, now()) where id = lid; end if;
    insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_name, actor_role)
    values (lid, rc.agent_id, 'note', case when p_kind = 'booked' then 'Booked by text. No charge (already delivered).' else 'Replied again. No charge (already delivered).' end,
            jsonb_build_object('reactivation', true, 'free_rebook', true), 'Our team', 'team');
    if shown and p_kind = 'hot_lead' then perform reactivation_hot_alert(did); end if;
    if shown and p_kind = 'booked' then
      perform notify(rc.agent_id, 'appointment_booked', 'Booked from your old-lead texts',
        coalesce((select nullif(contact_name, '') from leads where id = lid), 'Someone on your list') || ' booked a call with you. No charge (already delivered).',
        '/leads?lead=' || lid, false, 'reactivation_booked_free:' || did, jsonb_build_object('lead_id', lid));
    end if;
    return jsonb_build_object('status', 'free', 'delivery_id', did, 'lead_id', lid);
  end if;
  perform reactivation_bill(did);
  return jsonb_build_object('status', 'pending', 'delivery_id', did, 'lead_id', lid);
end;
$$;

-- The agent's "Hot lead, call now" alert (push + bell), once the person is theirs to see.
create or replace function public.reactivation_hot_alert(p_delivery uuid)
returns void language plpgsql security definer set search_path = public as $$
declare d reactivation_deliveries; l leads;
begin
  select * into d from reactivation_deliveries where id = p_delivery;
  select * into l from leads where id = d.lead_id;
  perform notify(d.agent_id, 'reactivation_hot_lead', 'Hot lead, call now',
    coalesce(nullif(l.contact_name, ''), 'Someone on your list') || ' replied to your old-lead text and wants to talk. Call them now from your Deedstone number.',
    '/leads?lead=' || d.lead_id || '&hot=1', true, 'reactivation_hot_lead:' || d.id, jsonb_build_object('lead_id', d.lead_id, 'hot', true));
end;
$$;

-- Book a time for one person (a time they named, or picked on their booking link). Only an open slot in the agent's
-- hours that is also inside the person's calling hours. Queues the confirmation + reminders (priority 2).
create or replace function public.reactivation_text_slots(p_contact uuid, p_days int default 3, p_limit int default 48)
returns setof timestamptz language plpgsql stable security definer set search_path = public as $$
declare rc reactivation_contacts; cand timestamptz[];
begin
  select * into rc from reactivation_contacts where id = p_contact;
  if rc.id is null then return; end if;
  select array_agg(g) into cand
    from generate_series(date_trunc('hour', now()) + interval '90 minutes', now() + make_interval(days => greatest(1, least(p_days, 14))), interval '30 minutes') g;
  return query select s from agents_slots_in_hours(rc.agent_id, cand) s
                where reactivation_window_ok(rc.state, s)
                  and not exists (select 1 from ai_calls o where o.agent_id = rc.agent_id and o.booked_for = s)
                  and not exists (select 1 from reactivation_deliveries d where d.agent_id = rc.agent_id and d.appt_at = s and d.kind = 'booked'
                                    and d.status not in ('short', 'refunded'))
                order by s limit greatest(1, least(coalesce(p_limit, 48), 400));
end;
$$;

create or replace function public.reactivation_text_book(p_contact uuid, p_at timestamptz, p_via text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare rc reactivation_contacts; dl jsonb; tz text; local_day date; lid uuid;
begin
  select * into rc from reactivation_contacts where id = p_contact for update;
  if rc.id is null or rc.status in ('removed', 'stop', 'not_interested', 'wrong_number') or rc.txt_state = 'dnc' then
    return jsonb_build_object('ok', false, 'code', 'closed');
  end if;
  if p_at is null or not exists (select 1 from reactivation_text_slots(rc.id, 14, 400) s where s = p_at) then
    return jsonb_build_object('ok', false, 'code', 'not_open');
  end if;
  update reactivation_contacts set status = 'booked', txt_state = 'replied', txt_next_at = null, reached = true, updated_at = now() where id = rc.id;
  -- A new time replaces any earlier booking texts.
  update sms_outbox set status = 'cancelled', failure = 'rebooked'
   where contact_id = rc.id and status = 'queued' and purpose in ('rx_booked', 'rx_remind_day', 'rx_remind_hour', 'rx_link', 'rx_retext');
  dl := reactivation_deliver_text(rc.id, 'booked', p_at);
  lid := (dl ->> 'lead_id')::uuid;
  insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_name, actor_role)
  values (lid, rc.agent_id, 'booked', 'Booked by text for ' || to_char(p_at at time zone coalesce((select timezone from profiles where id = rc.agent_id), 'America/Chicago'), 'Dy, Mon FMDD at FMHH12:MI AM'),
          jsonb_build_object('at', p_at, 'via', p_via, 'reactivation', true), 'Our team', 'team');
  tz := reactivation_tz(rc.state);
  local_day := (p_at at time zone tz)::date;
  perform sms_enqueue(rc.phone, rc.state, rc.agent_id, rc.id, 2, 'rx_booked', reactivation_text_body(rc.id, 'booked', p_at), now(),
                      'rx:' || rc.id || ':booked:' || extract(epoch from p_at)::bigint);
  if ((local_day - 1) + time '18:30') at time zone tz > now() + interval '1 hour' then
    perform sms_enqueue(rc.phone, rc.state, rc.agent_id, rc.id, 2, 'rx_remind_day', reactivation_text_body(rc.id, 'remind_day', p_at),
                        ((local_day - 1) + time '18:30') at time zone tz, 'rx:' || rc.id || ':remind_day:' || extract(epoch from p_at)::bigint);
  end if;
  if p_at - interval '1 hour' > now() + interval '15 minutes' then
    perform sms_enqueue(rc.phone, rc.state, rc.agent_id, rc.id, 2, 'rx_remind_hour', reactivation_text_body(rc.id, 'remind_hour', p_at),
                        p_at - interval '1 hour', 'rx:' || rc.id || ':remind_hour:' || extract(epoch from p_at)::bigint);
  end if;
  perform reactivation_list_check(rc.list_id);
  return jsonb_build_object('ok', true, 'at', p_at, 'delivery', dl);
end;
$$;

-- One sorted reply (twilio-sms-webhook). Only for someone our campaign texted. Logs the decision, then routes it.
create or replace function public.reactivation_text_reply(p_phone text, p_sid text, p_body text, p_kind text,
  p_at timestamptz default null, p_method text default 'keyword', p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e text := sms_e164(p_phone); rc reactivation_contacts; s reactivation_settings; rid uuid; act text; bk jsonb; kind text := p_kind;
begin
  select * into rc from reactivation_contacts where phone = e and txt_step > 0 and status <> 'removed'
   order by txt_started_at desc nulls last limit 1 for update;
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
end;
$$;

-- Who a reply belongs to, for the webhook (the person's state → time zone for reading a named time).
create or replace function public.reactivation_reply_target(p_phone text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('contact_id', rc.id, 'tz', reactivation_tz(rc.state), 'first', rc.first_name)
    from reactivation_contacts rc where rc.phone = sms_e164(p_phone) and rc.txt_step > 0 and rc.status <> 'removed'
   order by rc.txt_started_at desc nulls last limit 1
$$;

-- Campaign steps, hot-lead fallbacks and check-ins (from reactivation_tick, only while reactivation_live).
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
            limit 200 for update skip locked loop
    perform sms_enqueue(r.phone, r.state, r.agent_id, r.id, 3, 'rx_checkin', reactivation_text_body(r.id, 'checkin'), now(), 'rx:' || r.id || ':checkin');
    update reactivation_contacts set txt_state = 'checked_in', checkin_at = null, updated_at = now() where id = r.id;
    checkins := checkins + 1;
  end loop;
  for r in select distinct x as id from unnest(lists) x loop perform reactivation_list_check(r.id); end loop;
  return jsonb_build_object('queued', queued, 'ended', ended, 'links', links, 'checkins', checkins);
end;
$$;

-- The agent called the hot lead: no booking link goes out.
create or replace function public.reactivation_hot_called(p_lead uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rc reactivation_contacts;
begin
  select c.* into rc from reactivation_contacts c join leads l on l.reactivation_id = c.id
   where l.id = p_lead and l.assigned_rep_id = me and l.reactivated_at is not null for update of c;
  if rc.id is null then raise exception 'Not your lead' using errcode = '42501'; end if;
  update reactivation_contacts set hot_called_at = coalesce(hot_called_at, now()), updated_at = now() where id = rc.id;
  insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_name, actor_role)
  values (p_lead, me, 'note', 'Called the hot lead', jsonb_build_object('reactivation', true, 'hot_called', true), 'You', 'agent');
  return jsonb_build_object('ok', true, 'link_sent', rc.link_sent_at is not null);
end;
$$;

-- "Said yes, then never answered": like a no-show. Still charged; one free re-text with their booking link; the agent
-- can keep calling.
create or replace function public.reactivation_hot_unreached(p_lead uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rc reactivation_contacts;
begin
  select c.* into rc from reactivation_contacts c join leads l on l.reactivation_id = c.id
   where l.id = p_lead and l.assigned_rep_id = me and l.reactivated_at is not null for update of c;
  if rc.id is null then raise exception 'Not your lead' using errcode = '42501'; end if;
  if rc.retext_at is not null then raise exception 'We already sent them one free re-text.' using hint = 'retext_used'; end if;
  if rc.txt_state = 'dnc' then raise exception 'They asked not to be texted.' using hint = 'dnc'; end if;
  perform sms_enqueue(rc.phone, rc.state, rc.agent_id, rc.id, 1, 'rx_retext', reactivation_text_body(rc.id, 'retext'), now(), 'rx:' || rc.id || ':retext');
  update reactivation_contacts set retext_at = now(), hot_called_at = coalesce(hot_called_at, now()), updated_at = now() where id = rc.id;
  insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_name, actor_role)
  values (p_lead, me, 'note', 'Couldn''t reach them. We texted their booking link (free, once).', jsonb_build_object('reactivation', true, 'retext', true), 'Our team', 'team');
  return jsonb_build_object('ok', true);
end;
$$;

-- The agent's hot leads (only paid ones: before that the agent can't see who it is).
create or replace function public.my_hot_leads()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('lead_id', l.id, 'name', l.contact_name, 'phone', l.phone, 'state', l.state,
           'lead_type', l.lead_type, 'hot_at', rc.hot_at, 'called_at', rc.hot_called_at, 'link_sent_at', rc.link_sent_at,
           'retext_at', rc.retext_at, 'status', rc.status, 'appt_at', l.appointment_at,
           'reply', (select r.body from reactivation_replies r where r.contact_id = rc.id order by r.created_at desc limit 1))
           order by rc.hot_at desc), '[]'::jsonb)
    from reactivation_contacts rc join leads l on l.id = rc.lead_id
   where rc.agent_id = auth.uid() and l.reactivated_at is not null and rc.hot_at > now() - interval '14 days'
$$;

-- The public booking link (portal.ohvara.com/b/<token>): who it's for and the open times. No sign-in.
create or replace function public.book_link_view(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare rc reactivation_contacts; tz text; appt timestamptz;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{16}$' then return jsonb_build_object('ok', false); end if;
  select * into rc from reactivation_contacts where book_token = p_token;
  if rc.id is null or rc.status in ('removed', 'stop', 'not_interested', 'wrong_number') or rc.txt_state = 'dnc' then
    return jsonb_build_object('ok', false);
  end if;
  tz := reactivation_tz(rc.state);
  select appt_at into appt from reactivation_deliveries where contact_id = rc.id and kind = 'booked' and appt_at > now()
   order by created_at desc limit 1;
  return jsonb_build_object('ok', true, 'first', coalesce(nullif(trim(rc.first_name), ''), null),
    'agent', coalesce(nullif(split_part(trim((select full_name from profiles where id = rc.agent_id)), ' ', 1), ''), 'Your agent'),
    'tz', tz, 'booked_at', appt,
    'slots', coalesce((select jsonb_agg(s order by s) from reactivation_text_slots(rc.id, 5, 60) s), '[]'::jsonb));
end;
$$;

create or replace function public.book_link_pick(p_token text, p_at timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare rc reactivation_contacts;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{16}$' then return jsonb_build_object('ok', false, 'code', 'closed'); end if;
  select * into rc from reactivation_contacts where book_token = p_token;
  if rc.id is null then return jsonb_build_object('ok', false, 'code', 'closed'); end if;
  return reactivation_text_book(rc.id, p_at, 'link') - 'delivery';
end;
$$;

-- ── Charging: the bill's words and the paid result know a hot lead ────────────────────────────────────────────────
create or replace function public.reactivation_bill(p_delivery uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare d reactivation_deliveries; ch uuid; n int;
begin
  select * into d from reactivation_deliveries where id = p_delivery for update;
  if d.id is null or d.status <> 'pending' or d.bill_after > now() then return null; end if;
  select count(*) into n from lead_spend_charges where key like 'reactivation_delivery:' || d.id || ':%';
  insert into lead_spend_charges (agent_id, week_start, kind, amount_cents, key, note)
  values (d.agent_id, billing_week_of(billing_today()), 'reactivation_delivery', d.amount_cents, 'reactivation_delivery:' || d.id || ':' || (n + 1),
          left('Reactivation · ' || case d.kind when 'booked' then 'appointment booked' when 'hot_lead' then 'hot lead' else 'live call' end
               || ' · $' || to_char(d.amount_cents / 100.0, 'FM999,990.00'), 300))
  returning id into ch;
  update reactivation_deliveries set status = 'charging', charge_id = ch, updated_at = now() where id = d.id;
  begin
    perform fulfillment_cron_post('lead-spend', jsonb_build_object('action', 'reactivation_charge', 'agent_id', d.agent_id));
  exception when others then raise warning 'reactivation_bill post: %', sqlerrm;
  end;
  return ch;
end;
$$;

create or replace function public.reactivation_delivery_result(c lead_spend_charges, p_status text, p_pi text, p_failure text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d reactivation_deliveries; l leads; n int; what text; via_text boolean;
begin
  update lead_spend_charges set status = p_status, stripe_pi = coalesce(p_pi, stripe_pi),
         failure = case when p_status = 'failed' then left(coalesce(p_failure, 'Declined'), 300) else null end, updated_at = now()
   where id = c.id;
  select * into d from reactivation_deliveries where charge_id = c.id for update;
  if d.id is null then return jsonb_build_object('status', p_status, 'code', 'no_delivery'); end if;
  what := case d.kind when 'booked' then 'appointment booked' when 'hot_lead' then 'hot lead' else 'live call' end;
  via_text := (select channel from reactivation_settings where id) = 'text';
  if p_status = 'paid' then
    update reactivation_deliveries set status = case when status = 'short' then 'short' else 'paid' end, paid_at = now(), failure = null,
           refund_due_cents = case when status = 'short' then amount_cents else refund_due_cents end, updated_at = now()
     where id = d.id;
    update leads set reactivated_at = coalesce(reactivated_at, now()), delivered_at = coalesce(delivered_at, now())
     where id = d.lead_id returning * into l;
    insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_name, actor_role)
    values (d.lead_id, d.agent_id, 'note', 'Reactivated: ' || what || '. $' || to_char(d.amount_cents / 100.0, 'FM999,990.00') || ' charged.',
            jsonb_build_object('reactivation', true, 'delivery', d.id), 'Our team', 'team');
    if d.kind = 'hot_lead' then
      perform reactivation_hot_alert(d.id);
    else
      -- A booking uses the catalog's 'appointment_booked' (282 stopped 'reactivation_delivered' from firing).
      perform notify(d.agent_id, case when d.kind = 'booked' then 'appointment_booked' else 'reactivation_delivered' end,
        case when d.kind = 'booked' then 'New appointment from your old leads' else 'Live call from your old leads' end,
        coalesce(nullif(l.contact_name, ''), 'Someone on your list') || case when d.kind = 'booked' then ' booked a call with you.' else ' was connected to you.' end
          || ' $' || to_char(d.amount_cents / 100.0, 'FM999,990.00') || ' charged.',
        '/leads?lead=' || d.lead_id, false, 'reactivation_delivered:' || d.id, jsonb_build_object('lead_id', d.lead_id));
    end if;
    perform billing_log(d.agent_id, 'reactivation_delivered', null, jsonb_build_object('charge', c.id, 'delivery', d.id, 'cents', c.amount_cents, 'kind', d.kind), null);
    perform reactivation_card_resume(d.agent_id);
  elsif p_status = 'failed' then
    update reactivation_deliveries set status = 'failed', failed_at = now(), failure = left(coalesce(p_failure, 'Declined'), 300), updated_at = now()
     where id = d.id and status in ('charging', 'pending');
    update reactivation_lists set status = 'paused', paused_at = now(), pause_kind = 'card', updated_at = now(),
           pause_reason = 'Your card was declined for a $' || to_char(d.amount_cents / 100.0, 'FM999,990.00') || ' '
                          || case d.kind when 'booked' then 'appointment' when 'hot_lead' then 'hot lead' else 'live call' end
                          || '. Update your card to keep ' || case when via_text then 'texting' else 'calling' end || '.'
     where agent_id = d.agent_id and status in ('working', 'waiting_scrub');
    get diagnostics n = row_count;
    perform notify(d.agent_id, 'reactivation_card_paused', 'Update your card to keep going',
      'We delivered ' || case d.kind when 'booked' then 'an appointment' when 'hot_lead' then 'a hot lead' else 'a live call' end || ' from your old leads, but the $'
        || to_char(d.amount_cents / 100.0, 'FM999,990.00') || ' charge was declined. Your old-lead ' || case when via_text then 'texts' else 'calls' end
        || ' are paused until your card is updated.',
      '/billing', true, 'reactivation_card_paused:' || d.id, '{}'::jsonb);
  elsif p_status = 'processing' then
    update reactivation_deliveries set status = 'charging', updated_at = now() where id = d.id and status = 'pending';
  end if;
  return jsonb_build_object('status', p_status, 'delivery_id', d.id);
end;
$$;

-- Like a live transfer: sent at once (money = true skips quiet hours) and can't be muted.
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select 'reactivation_hot_lead', array['agent'], 'Hot lead from your old leads: call now', false, null, true, true, true, true, 17, false
 where not exists (select 1 from public.notification_types where type = 'reactivation_hot_lead');

-- ── Progress, stop rate, the tick ────────────────────────────────────────────────────────────────────────────────
create or replace function public.reactivation_progress(p_list uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'total', count(*) filter (where status <> 'removed'),
    'worked', count(*) filter (where attempts > 0),
    'texted', count(*) filter (where txt_step > 0),
    'reached', count(*) filter (where reached),
    'replied', count(*) filter (where replied_at is not null),
    'hot', count(*) filter (where hot_at is not null),
    'booked', count(*) filter (where status = 'booked'),
    'transferred', count(*) filter (where status = 'transferred'),
    'stop', count(*) filter (where status = 'stop'),
    'not_interested', count(*) filter (where status = 'not_interested'),
    'wrong', count(*) filter (where status = 'wrong_number'),
    'remaining', count(*) filter (where status in ('queued', 'calling', 'waiting_scrub', 'texting')),
    'removed', count(*) filter (where status = 'removed'))
  from reactivation_contacts where list_id = p_list
$$;

-- 269's stop-rate pause; for a text list the base is everyone texted (an opt-out rate), not everyone reached.
create or replace function public.reactivation_list_check(p_list uuid)
returns text language plpgsql security definer set search_path = public as $$
declare p jsonb := reactivation_progress(p_list); s reactivation_settings; rl reactivation_lists; reached int; stops int; rate numeric; word text;
begin
  select * into rl from reactivation_lists where id = p_list for update;
  if rl.status <> 'working' then return rl.status; end if;
  select * into s from reactivation_settings where id;
  reached := case when s.channel = 'text' then (p ->> 'texted')::int else (p ->> 'reached')::int end;
  stops := (p ->> 'stop')::int;
  word := case when s.channel = 'text' then 'texted' else 'reached' end;
  rate := case when reached > 0 then stops::numeric / reached else 0 end;
  if reached >= s.pause_min_reached and rate > s.pause_stop_rate then
    update reactivation_lists set status = 'paused', paused_at = now(), pause_kind = 'stop_rate', updated_at = now(),
           pause_reason = left(stops || ' of ' || reached || ' people ' || word || ' asked us to stop (' || round(rate * 100) || '%, limit '
                               || round(s.pause_stop_rate * 100, 1) || '%)', 300)
     where id = p_list;
    perform route_notify_admins('reactivation_paused', 'A reactivation list paused itself',
      coalesce((select full_name from profiles where id = rl.agent_id), 'An agent') || '''s list "' || rl.name || '": ' || stops || ' of '
        || reached || ' ' || word || ' asked us to stop. Check it in Leads › Reactivation.', '/admin/inbounds?view=reactivation',
      'reactivation_paused:' || p_list::text);
    return 'paused';
  end if;
  if (p ->> 'remaining')::int = 0
     and not exists (select 1 from reactivation_contacts where list_id = p_list and status = 'not_now' and txt_state = 'paused') then
    update reactivation_lists set status = 'done', done_at = now(), updated_at = now() where id = p_list;
    return 'done';
  end if;
  return 'working';
end;
$$;

-- 269's tick, plus: with channel = 'text' (the default) NOTHING is dialed; the text campaign runs instead.
create or replace function public.reactivation_tick()
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; lid uuid; cid uuid; started int := 0; later int := 0; stale int := 0; capped int := 0; billed int := 0;
        rl reactivation_lists; lim jsonb; s reactivation_settings; tx jsonb;
begin
  if not coalesce((select reactivation_live from recovery_config limit 1), false) then return jsonb_build_object('off', true); end if;
  if not pg_try_advisory_xact_lock(hashtext('reactivation_tick')) then return jsonb_build_object('skipped', true); end if;
  select * into s from reactivation_settings where id;
  for r in select d.id from reactivation_deliveries d where d.status = 'pending' and d.bill_after <= now() order by d.bill_after limit 50 loop
    if reactivation_bill(r.id) is not null then billed := billed + 1; end if;
  end loop;
  for r in select c.id from ai_calls c where c.reactivation_contact_id is not null and c.status = 'queued' and c.created_at < now() - interval '2 minutes' loop
    perform ai_caller_to_va(r.id, 'not_started'); stale := stale + 1;
  end loop;
  update reactivation_contacts rc set status = 'queued', next_at = now(), updated_at = now()
   where rc.status = 'calling' and rc.updated_at < now() - interval '30 minutes'
     and not exists (select 1 from ai_calls c where c.reactivation_contact_id = rc.id and c.status not in ('done', 'to_va'));

  if s.channel = 'text' then
    tx := reactivation_text_tick();
    return jsonb_build_object('channel', 'text', 'text', tx, 'stale', stale, 'billed', billed);
  end if;

  -- channel = 'ai_call' (CC-only): 269's dialer, unchanged.
  for r in select rc.* from reactivation_contacts rc join reactivation_lists l on l.id = rc.list_id
            where rc.status = 'queued' and rc.next_at <= now() and (l.status = 'working' or (rc.rebook and l.status = 'done'))
              and not public.profile_is_test(rc.agent_id)
              and not exists (select 1 from reactivation_deliveries d where d.agent_id = rc.agent_id and d.status = 'failed')
            order by rc.next_at limit 30 for update of rc skip locked loop
    if not reactivation_window_ok(r.state, now()) then
      update reactivation_contacts set next_at = coalesce(reactivation_window_next(r.state, now()), now() + interval '1 day'), updated_at = now() where id = r.id;
      later := later + 1; continue;
    end if;
    lim := reactivation_limits(r.agent_id);
    if (lim ->> 'calls_today')::int >= (lim ->> 'daily_calls')::int then
      update reactivation_contacts set next_at = coalesce(reactivation_window_next(r.state,
               (((now() at time zone 'America/Chicago')::date + 1)::timestamp at time zone 'America/Chicago')), now() + interval '1 day'), updated_at = now()
       where id = r.id;
      capped := capped + 1; continue;
    end if;
    select * into rl from reactivation_lists where id = r.list_id;
    lid := r.lead_id;
    if lid is null then
      insert into leads (business_name, contact_name, phone, state, lead_type, assigned_rep_id, inbound_stage, reactivation_id, qualifier_answers)
      values ('Reactivation', nullif(trim(coalesce(r.first_name, '') || ' ' || coalesce(r.last_name, '')), ''), r.phone, r.state,
              'mortgage_protection', r.agent_id, 'contacting', r.id,
              jsonb_strip_nulls(jsonb_build_object('reactivation', true, 'reactivation_list', r.list_id, 'consent_at', rl.attested_at,
                'consent_source', 'agent_attested', 'consent_text_version', rl.attest_version, 'age', r.age,
                'mortgage_balance_cents', r.mortgage_cents, 'lead_date', r.lead_date, 'source', r.source)))
      returning id into lid;
      update reactivation_contacts set lead_id = lid where id = r.id;
    end if;
    insert into ai_calls (lead_id, agent_id, attempt, lead_in_at, provider, reactivation_contact_id)
    values (lid, r.agent_id, least(r.attempts + 1, 10), now(), (select provider from ai_caller_settings where id), r.id)
    on conflict do nothing returning id into cid;
    if cid is null then
      update reactivation_contacts set next_at = now() + interval '30 minutes', updated_at = now() where id = r.id; continue;
    end if;
    update reactivation_contacts set status = 'calling', updated_at = now() where id = r.id;
    perform ai_caller_post(jsonb_build_object('action', 'start', 'call_id', cid));
    started := started + 1;
  end loop;
  if coalesce((select sms_live from recovery_config limit 1), false)
     and exists (select 1 from reactivation_texts where status = 'queued' and send_at <= now()) then
    begin perform fulfillment_cron_post('reactivation', jsonb_build_object('action', 'texts'));
    exception when others then raise warning 'reactivation texts post: %', sqlerrm; end;
  end if;
  return jsonb_build_object('started', started, 'later', later, 'stale', stale, 'capped', capped, 'billed', billed);
end;
$$;

-- ── The agent's side: lead type, texting terms, the new tick-box words (DRAFT, legal: Brayden approves) ────────────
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
    'scrub_connected', s.scrub_provider <> 'none', 'limits', reactivation_limits(me),
    'card', case when c.id is null then null else jsonb_build_object('status', c.status, 'brand', c.brand, 'last4', c.last4, 'checked_at', c.checked_at) end,
    'owed', (select count(*) from reactivation_deliveries where agent_id = me and status = 'failed'),
    'licensed', to_jsonb(coalesce((select coalesce(licensed_states, states) from agent_lead_settings where agent_id = me), '{}'::text[])));
end;
$$;

drop function if exists public.reactivation_create(text, jsonb, boolean, text);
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
               then 'These people asked to be contacted about life insurance, and they agreed to be contacted by phone and text. I have the right to have Deedstone text them for me, and I’m responsible for this list.'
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

create or replace function public.my_reactivation_lists()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'status', l.status, 'created_at', l.created_at, 'model', l.model,
           'lead_type', l.lead_type, 'uploaded', l.uploaded, 'removed', l.removed, 'callable', l.callable, 'amount_cents', l.amount_cents,
           'price_cents_each', l.price_cents_each, 'refunded_cents', l.refunded_cents, 'paid_at', l.paid_at, 'started_at', l.started_at,
           'pause_kind', l.pause_kind, 'pause_reason', l.pause_reason, 'progress', reactivation_progress(l.id),
           'delivered', (select count(*) from reactivation_deliveries d where d.list_id = l.id and d.status = 'paid'),
           'charged_cents', (select coalesce(sum(d.amount_cents - d.refunded_cents), 0) from reactivation_deliveries d where d.list_id = l.id and d.status in ('paid', 'refunded')),
           'owed', (select count(*) from reactivation_deliveries d where d.list_id = l.id and d.status in ('failed', 'charging', 'pending')))
           order by l.created_at desc), '[]'::jsonb)
    from reactivation_lists l where l.agent_id = auth.uid() and l.status <> 'cancelled'
$$;

-- ── Admin: the texting panel ─────────────────────────────────────────────────────────────────────────────────────
create or replace function public.admin_sms_engine()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s sms_engine_settings; rs reactivation_settings; d0 timestamptz := sms_day_start(now()); texted int; stops int;
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into s from sms_engine_settings where id;
  select * into rs from reactivation_settings where id;
  select count(distinct contact_id) into texted from sms_outbox where status = 'sent' and sent_at > now() - interval '7 days' and contact_id is not null;
  select count(*) into stops from reactivation_replies where kind in ('stop', 'no', 'wrong_number') and created_at > now() - interval '7 days';
  return jsonb_build_object(
    'settings', jsonb_build_object('daily_cap', s.daily_cap, 'send_start', s.send_start, 'send_end', s.send_end, 'link_domain', s.link_domain,
                  'max_per_run', s.max_per_run),
    'reactivation', jsonb_build_object('channel', rs.channel, 'text_days', to_jsonb(rs.text_days), 'hot_wait_mins', rs.hot_wait_mins,
                  'checkin_days', rs.checkin_days, 'delivered_cents', rs.delivered_cents, 'intro_on', rs.intro_on, 'intro_cents', rs.intro_cents,
                  'intro_count', rs.intro_count),
    'switches', jsonb_build_object('sms_live', coalesce((select sms_live from recovery_config limit 1), false),
                  'reactivation_live', coalesce((select reactivation_live from recovery_config limit 1), false),
                  'numbers', (select count(*) from deedstone_numbers where active and pool = 'reactivation')),
    'today', jsonb_build_object('cap', s.daily_cap, 'sent', sms_sent_today(),
                  'held', (select count(*) from sms_outbox where status = 'queued' and held_since is not null),
                  'queued', (select count(*) from sms_outbox where status = 'queued'),
                  'failed', (select count(*) from sms_outbox where status = 'failed' and claimed_at >= d0),
                  'replies', (select count(*) from reactivation_replies where created_at >= d0),
                  'opt_outs', (select count(*) from sms_opt_outs where opted_out and changed_at >= d0),
                  'by_priority', (select coalesce(jsonb_object_agg(p, n), '{}'::jsonb) from (select priority::text p, count(*) n from sms_outbox
                                   where status = 'queued' group by priority) q)),
    'week', jsonb_build_object('texted', texted, 'stops', stops, 'stop_rate', case when texted > 0 then round(stops::numeric / texted, 4) else 0 end),
    'replies', coalesce((select jsonb_agg(x order by x ->> 'at' desc) from (
                  select jsonb_build_object('at', r.created_at, 'kind', r.kind, 'method', r.method, 'action', r.action, 'body', r.body,
                    'agent', (select full_name from profiles where id = r.agent_id)) x
                    from reactivation_replies r order by r.created_at desc limit 50) z), '[]'::jsonb),
    'templates', coalesce((select jsonb_agg(jsonb_build_object('lead_type', t.lead_type, 'step', t.step, 'body', t.body, 'approved', t.approved)
                  order by t.lead_type, t.step) from sms_templates t), '[]'::jsonb));
end;
$$;

create or replace function public.admin_sms_engine_save(p_daily_cap int default null, p_intro_on boolean default null,
  p_intro_cents int default null, p_intro_count int default null, p_hot_wait_mins int default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  update sms_engine_settings set daily_cap = coalesce(p_daily_cap, daily_cap), updated_at = now(), updated_by = auth.uid() where id;
  update reactivation_settings set intro_on = coalesce(p_intro_on, intro_on), intro_cents = coalesce(p_intro_cents, intro_cents),
         intro_count = coalesce(p_intro_count, intro_count), hot_wait_mins = coalesce(p_hot_wait_mins, hot_wait_mins), updated_at = now(), updated_by = auth.uid()
   where id;
  return admin_sms_engine();
end;
$$;

-- ── Doors ─────────────────────────────────────────────────────────────────────────────────────────────────────────
do $$
declare f text;
begin
  -- service role only (cron, the reactivation function, twilio-sms-webhook)
  foreach f in array array[
    'sms_window_ok(text,timestamptz)', 'sms_window_next(text,timestamptz)', 'sms_link_ok(text)', 'sms_blocked(text)',
    'sms_enqueue(text,text,uuid,uuid,integer,text,text,timestamptz,text)', 'sms_sent_today()', 'sms_outbox_claim(integer)',
    'sms_outbox_sent(uuid,boolean,text,text)', 'sms_outbox_kick()', 'sms_outbox_guard()', 'sms_opt_out_dnc()',
    'reactivation_book_token(uuid)', 'reactivation_tz(text)', 'reactivation_text_body(uuid,text,timestamptz)', 'reactivation_can_call_now(uuid)',
    'reactivation_lead_for(uuid)', 'reactivation_deliver_text(uuid,text,timestamptz)', 'reactivation_hot_alert(uuid)',
    'reactivation_text_slots(uuid,integer,integer)', 'reactivation_text_book(uuid,timestamptz,text)',
    'reactivation_text_reply(text,text,text,text,timestamptz,text,text)', 'reactivation_reply_target(text)', 'reactivation_text_tick()',
    'reactivation_bill(uuid)', 'reactivation_delivery_result(lead_spend_charges,text,text,text)', 'reactivation_progress(uuid)',
    'reactivation_list_check(uuid)', 'reactivation_tick()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  -- signed-in agents / admins
  foreach f in array array['reactivation_hot_called(uuid)', 'reactivation_hot_unreached(uuid)', 'my_hot_leads()', 'reactivation_terms()',
    'reactivation_create(text,jsonb,boolean,text,text)', 'my_reactivation_lists()', 'admin_sms_engine()',
    'admin_sms_engine_save(integer,boolean,integer,integer,integer)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  -- the public booking link (no sign-in)
  foreach f in array array['book_link_view(text)', 'book_link_pick(text,timestamptz)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
