-- 367_p1231_activity — one Activity log for every feature (P1231, Brayden Dec 22: "yes to all, with these changes").
--
--   activity_kinds   every kind of event: its filter group, who may see it, whether busy days fold it into one row.
--   activity_log     one row per thing that happened. Nobody reads or writes it directly: only the functions below.
--   activity_add     THE way to record an event. The same ref twice updates the row instead of adding one.
--   activity_take    turns a saved row of another table into its event(s). The triggers and the backfill both use it, so
--                    history and new events read the same.
--   activity_trg     one trigger on each source table. It can never stop the action it records (errors are a warning).
--   activity_feed / activity_roll / activity_day / activity_people   what the page reads. The rules live here:
--                    an agent sees their own rows. A Team Leader also sees their team's: team and recruiting events, and
--                    teammates' Dialer sessions, bookings and sales. Never a teammate's billing. Admin sees everyone
--                    (hidden accounts and the test team aside).
-- No message words, balances, commissions, card details or phone-number texts are stored.
-- A new feature that adds an action calls activity_add, or is listed in scripts/activity-decisions.mjs with the reason not to.

begin;

create table public.activity_kinds (
  kind   text primary key,
  grp    text not null check (grp in ('leads', 'calls', 'texts', 'clients', 'billing', 'team', 'recruiting', 'athena')),
  vis    text not null check (vis in ('agent', 'private', 'team', 'admin')),  -- agent: theirs (+ leaders when shared) · private: theirs only · team: leaders · admin
  shared boolean not null default false,   -- a Team Leader sees a teammate's
  roll   boolean not null default false    -- three or more in a day by the same person fold into one row
);
insert into public.activity_kinds (kind, grp, vis, shared, roll) values
  ('lead_in', 'leads', 'agent', false, true), ('booked', 'leads', 'agent', true, false), ('moved', 'leads', 'agent', false, true),
  ('no_show', 'leads', 'agent', false, false), ('outcome', 'leads', 'agent', false, false), ('sold', 'leads', 'agent', true, false),
  ('callback', 'leads', 'agent', false, false), ('dnc', 'leads', 'agent', false, false), ('day_off', 'leads', 'agent', false, false),
  ('note', 'leads', 'agent', false, true), ('list_added', 'leads', 'agent', false, false),
  ('dialer', 'calls', 'agent', true, false), ('agent_call', 'calls', 'agent', false, true), ('va_call', 'calls', 'agent', false, true),
  ('transfer', 'calls', 'agent', false, false), ('call_in', 'calls', 'agent', false, false), ('voicemail', 'calls', 'agent', false, false),
  ('text_auto', 'texts', 'agent', false, true), ('text_reply', 'texts', 'agent', false, true), ('campaign', 'texts', 'agent', false, false),
  ('hot', 'texts', 'agent', false, false), ('text_in', 'texts', 'agent', false, false),
  ('servicing', 'clients', 'agent', false, true), ('request', 'clients', 'agent', false, false), ('lapsed', 'clients', 'agent', false, false),
  ('clients_added', 'clients', 'agent', false, false), ('form', 'clients', 'agent', false, false),
  ('plan', 'billing', 'private', false, false), ('paid', 'billing', 'private', false, false), ('pay_failed', 'billing', 'private', false, false),
  ('spend', 'billing', 'private', false, false), ('refund', 'billing', 'private', false, false),
  ('coached', 'team', 'team', false, false), ('joined', 'team', 'team', false, false), ('left', 'team', 'team', false, false),
  ('leader', 'team', 'team', false, false), ('invite', 'team', 'team', false, false), ('deal', 'team', 'team', false, false),
  ('deal_fixed', 'team', 'team', false, false), ('linked', 'team', 'team', false, false),
  ('applied', 'recruiting', 'team', false, false), ('recruit_call', 'recruiting', 'team', false, false), ('stage', 'recruiting', 'team', false, false),
  ('assigned', 'recruiting', 'team', false, false), ('tracker_added', 'recruiting', 'team', false, false), ('tracker_step', 'recruiting', 'team', false, false),
  ('carrier', 'recruiting', 'team', false, false), ('tracker_file', 'recruiting', 'team', false, false), ('tracker_rules', 'recruiting', 'team', false, false),
  ('athena', 'athena', 'team', false, false),   -- P1235: what she does for an agent is recorded with p_vis => 'agent'
  ('admin', 'team', 'admin', false, false);

create table public.activity_log (
  id         bigint generated always as identity primary key,
  ref        text not null unique,
  at         timestamptz not null,
  kind       text not null references public.activity_kinds(kind),
  vis        text not null check (vis in ('agent', 'private', 'team', 'admin')),
  agent_id   uuid references public.profiles(id) on delete cascade,      -- whose work it is about
  team_id    uuid references public.agent_teams(id) on delete cascade,   -- the team they were on when it happened
  subject_id uuid references public.profiles(id) on delete set null,     -- the row is about this account: shows their name today
  who        text not null,
  what       text not null,
  actor_id   uuid references public.profiles(id) on delete set null,
  actor_name text,                                                       -- only for someone without an account
  lead_id    uuid references public.leads(id) on delete cascade,
  policy_id  uuid references public.policies(id) on delete cascade,
  person_id  uuid references public.team_people(id) on delete cascade,
  application_id uuid references public.team_applications(id) on delete cascade,
  meta       jsonb not null default '{}'::jsonb
);
create index activity_log_at on public.activity_log (at desc, id desc);
create index activity_log_agent on public.activity_log (agent_id, at desc, id desc);
create index activity_log_team on public.activity_log (team_id, at desc, id desc) where team_id is not null;
create index activity_log_roll on public.activity_log (agent_id, kind, at desc, id desc);
create index activity_log_lead on public.activity_log (lead_id) where lead_id is not null;
create index activity_log_policy on public.activity_log (policy_id) where policy_id is not null;
create index activity_log_person on public.activity_log (person_id) where person_id is not null;
create index activity_log_application on public.activity_log (application_id) where application_id is not null;
alter table public.activity_kinds enable row level security;
alter table public.activity_log enable row level security;
revoke all on public.activity_kinds, public.activity_log from public, anon, authenticated;
comment on table public.activity_log is 'P1231: everything the Activity page shows. Written only by activity_add, read only by activity_feed and its helpers.';

-- ── the one way to record an event ─────────────────────────────────────────────────────
create or replace function public.activity_add(
  p_kind text, p_ref text, p_at timestamptz, p_who text, p_what text,
  p_agent uuid default null, p_team uuid default null, p_actor uuid default null, p_actor_name text default null, p_subject uuid default null,
  p_lead uuid default null, p_policy uuid default null, p_person uuid default null, p_application uuid default null,
  p_meta jsonb default '{}'::jsonb, p_vis text default null)
returns void language plpgsql volatile security definer set search_path = public as $$
declare k activity_kinds; tid uuid := p_team;
begin
  select * into k from activity_kinds where kind = p_kind;
  if k.kind is null then raise exception 'activity_add: % is not in activity_kinds', p_kind using errcode = '22023'; end if;
  if p_at is null or p_what is null then return; end if;
  if tid is null and p_agent is not null then
    select m.team_id into tid from agent_team_members m where m.agent_id = p_agent and m.joined_at <= p_at limit 1;
  end if;
  insert into activity_log as a (ref, at, kind, vis, agent_id, team_id, subject_id, who, what, actor_id, actor_name, lead_id, policy_id, person_id, application_id, meta)
  values (p_ref, p_at, p_kind, coalesce(p_vis, k.vis), p_agent, tid, p_subject, left(coalesce(nullif(btrim(p_who), ''), 'Someone'), 120), left(p_what, 240),
          p_actor, case when p_actor is null then left(nullif(btrim(p_actor_name), ''), 80) end, p_lead, p_policy, p_person, p_application, coalesce(p_meta, '{}'::jsonb))
  on conflict (ref) do update set kind = excluded.kind, who = excluded.who, what = excluded.what, meta = excluded.meta, vis = excluded.vis
   where (a.kind, a.who, a.what, a.meta, a.vis) is distinct from (excluded.kind, excluded.who, excluded.what, excluded.meta, excluded.vis);
end;
$$;
revoke all on function public.activity_add(text, text, timestamptz, text, text, uuid, uuid, uuid, text, uuid, uuid, uuid, uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.activity_add(text, text, timestamptz, text, text, uuid, uuid, uuid, text, uuid, uuid, uuid, uuid, uuid, jsonb, text) to service_role;

-- ── words ──────────────────────────────────────────────────────────────────────────
create or replace function public.activity_phone(p text) returns text language sql immutable set search_path = public as $$
  select case when d ~ '^1?[0-9]{10}$' then '(' || left(right(d, 10), 3) || ') ' || substr(right(d, 10), 4, 3) || '-' || right(d, 4) else 'Unknown number' end
    from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') d) x
$$;
create or replace function public.activity_lead_name(p_lead uuid) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select case when n ~ '[0-9]{5}' then activity_phone(n) else n end
                     from (select coalesce(nullif(btrim(contact_name), ''), nullif(btrim(business_name), '')) n from leads where id = p_lead) x), 'A lead')
$$;
create or replace function public.activity_policy_name(p_policy uuid) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select nullif(btrim(coalesce(client_first_name, '') || ' ' || coalesce(client_last_name, '')), '') from policies where id = p_policy), 'A client')
$$;
create or replace function public.activity_result_word(p text) returns text language sql immutable set search_path = public as $$
  select case p when 'no_answer' then 'No answer' when 'not_reached' then 'No answer' when 'follow_up' then 'Follow up' when 'not_interested' then 'Not interested' when 'hard_no' then 'Not interested' when 'not_now' then 'Not now' when 'transferred' then 'Sent over live'
    when 'sold' then 'Sold' when 'booked' then 'Booked' when 'no_show' then 'No-show' when 'callback' then 'Call back later' when 'voicemail' then 'Voicemail'
    else initcap(left(replace(p, '_', ' '), 1)) || substr(replace(p, '_', ' '), 2) end
$$;
create or replace function public.activity_bill_word(p text) returns text language sql immutable set search_path = public as $$
  select case when p in ('nightly', 'weekly', 'change') then 'Lead spend' when p = 'dialer_month' then 'Dialer plan' when p = 'dialer_overage' then 'Dialer extra time'
    when p like 'reactivation%' then 'Your own leads' when p like 'agency%' then 'Agency plan' when p = 'servicing' then 'Servicing' when p = 'reactivation' then 'Your own leads'
    else 'Your plan' end
$$;
-- What a Tracker log line may say here: notes are never quoted.
create or replace function public.activity_tracker_words(p_kind text, p_text text) returns text language sql immutable set search_path = public as $$
  select case when p_kind = 'confirm' then null when p_kind <> 'note' then p_text
    when p_text ~ '^.{2,40}: (still )?(Completed|Partial|Sent to Carrier|Sent to Producer|Rejected|Not Started)$' then regexp_replace(p_text, ': (still )?', ' → ')
    when p_text ~ '^(Course [0-9]+%|Check on them .{3,20}|No check date|Blocker cleared)$' then p_text
    when p_text like 'Blocker: %' then 'Blocker added' else 'Note added' end
$$;

-- ── one saved row → its event(s). o = the row before the change (null for a new row and for the backfill). ───────────────
create or replace function public.activity_take(p_src text, n jsonb, o jsonb default null)
returns void language plpgsql volatile security definer set search_path = public as $$
declare
  d jsonb := case when jsonb_typeof(n -> 'detail') = 'object' then n -> 'detail' else '{}'::jsonb end;
  id_ text := n ->> 'id'; ag uuid := (n ->> 'agent_id')::uuid; lead uuid := (n ->> 'lead_id')::uuid; pol uuid := (n ->> 'policy_id')::uuid;
  at_ timestamptz := (n ->> 'at')::timestamptz; k text := n ->> 'kind'; k2 text; nm text; w text; x text; num int; num2 int; num3 int; num4 int; num5 int;
  me uuid := auth.uid(); ts timestamptz; app team_applications; per team_people; by_ uuid; tid uuid; af jsonb; secs int; al_ uuid;
begin
  case p_src
  -- ── leads ──
  when 'leads' then
    ag := coalesce((n ->> 'assigned_rep_id')::uuid, (n ->> 'transfer_agent_id')::uuid);
    if ag is null or n ->> 'lead_type' = 'cancellation' or n ->> 'reactivation_id' is not null then return; end if;
    ts := coalesce((n ->> 'delivered_at')::timestamptz, (n ->> 'created_at')::timestamptz);
    if o is not null and coalesce(o ->> 'assigned_rep_id', o ->> 'transfer_agent_id') is not null
       and coalesce(o ->> 'assigned_rep_id', o ->> 'transfer_agent_id') <> ag::text then ts := now(); end if;
    perform activity_add('lead_in', 'lead:' || id_ || ':' || ag, ts, activity_lead_name(id_::uuid), 'New lead', p_agent => ag, p_lead => id_::uuid);

  when 'inbound_events' then
    if n ->> 'state' <> 'done' then return; end if;
    if ag is null then select coalesce(assigned_rep_id, transfer_agent_id) into ag from leads where id = lead; end if;
    if ag is null then return; end if;
    by_ := (n ->> 'actor_id')::uuid; nm := activity_lead_name(lead); x := n ->> 'label';
    case k
    when 'booked' then
      ts := coalesce(d ->> 'appointment_at', d ->> 'at')::timestamptz;
      k2 := 'booked'; w := case when d ->> 'callback' = 'true' then 'Callback booked' when x like 'Booked by text%' then 'Booked by text' else 'Appointment booked' end;
      d := case when ts is not null then jsonb_build_object('when', ts) else '{}'::jsonb end;
    when 'rebooked' then k2 := 'booked'; w := 'Appointment rebooked'; d := '{}';
    when 'no_show' then k2 := 'no_show'; w := 'No-show'; d := '{}';
    when 'missed' then k2 := 'transfer'; w := 'Missed live call'; d := '{}';
    when 'transferred' then k2 := 'transfer'; w := case d ->> 'status' when 'connected' then 'Live call connected' when 'dropped' then 'Live call dropped' else 'Live call sent over' end; d := '{}';
    when 'va_call' then
      w := coalesce(d ->> 'outcome', d ->> 'result', '');
      k2 := 'va_call'; d := jsonb_build_object('connected', w <> '' and w not in ('no_answer', 'not_reached', 'voicemail', 'failed', 'busy'));
      w := 'Our team called' || case when w <> '' then ' · ' || activity_result_word(w) else '' end;
    when 'outcome' then
      if d ->> 'outcome' = 'sold' then k2 := 'sold'; w := 'Sold. Now a client';
      elsif d ->> 'outcome' is not null then k2 := 'outcome'; w := activity_result_word(d ->> 'outcome');
      elsif d ->> 'call_back' = 'true' then k2 := 'callback'; w := 'Called back';
      elsif x like 'You blocked%' then k2 := 'moved'; w := 'Appointment moved. That day was blocked off';
      elsif x like 'Moved %' then k2 := 'moved'; w := 'Appointment moved. Outside working hours';
      elsif d ->> 'flow_closed' is not null then k2 := 'outcome'; w := 'Closed. No answer after every try';
      else return; end if;
      d := '{}';
    when 'note' then
      if d ->> 'do_not_call' = 'true' then k2 := 'dnc'; w := 'Marked Do not call';
      elsif d ? 'task_id' or d ? 'reactivation' or d ? 'dialer' or coalesce(d ->> 'note', '') = '' then return;
      else k2 := 'note'; w := 'Note added'; end if;
      d := '{}';
    when 'text_sent', 'reminder' then
      if coalesce(d ->> 'twilio_sid', '') = '' then return; end if;
      x := coalesce(d ->> 'step', ''); k2 := 'text_auto'; d := '{}';
      w := case when x = 'instant' then 'Welcome text sent' when x like 'not_reached%' then 'Follow-up text sent' when x = 'confirm' then 'Confirmation text sent'
                when x like 'reminder%' then 'Reminder text sent' when x in ('no_show_rebook', 'cant_make_it') then 'Rebook text sent' else 'Text sent' end;
    else return;   -- came_in: leads · agent_call: deedstone_calls · became_client: the Sold row · follow_up: a plan, not something that happened
    end case;
    perform activity_add(k2, 'inb:' || id_, at_, nm, w, p_agent => ag, p_lead => lead, p_actor => by_, p_meta => d);

  when 'lead_followup_sms_log' then
    if n ->> 'status' <> 'sent' then return; end if;
    select coalesce(assigned_rep_id, transfer_agent_id) into ag from leads where id = lead;
    if ag is not null then
      perform activity_add('text_auto', 'fsms:' || id_, (n ->> 'created_at')::timestamptz, activity_lead_name(lead),
        case when n ->> 'stage' = 'just_submitted' then 'Welcome text sent' else 'Follow-up text sent' end, p_agent => ag, p_lead => lead);
    end if;
  when 'recovery_sms_log' then
    if n ->> 'ok' is distinct from 'true' or n ->> 'skipped' is not null then return; end if;
    select agent_id into ag from policies where id = pol;
    if ag is not null then
      perform activity_add('text_auto', 'rsms:' || id_, (n ->> 'created_at')::timestamptz, activity_policy_name(pol),
        case when k in ('text2', 'apology2') then 'Reminder text sent' when k = 'confirm' then 'Confirmation text sent' else 'Text sent after a missed call' end, p_agent => ag, p_policy => pol);
    end if;
  when 'lead_sms_replies' then
    select coalesce(assigned_rep_id, transfer_agent_id) into ag from leads where id = lead;
    if ag is not null then perform activity_add('text_reply', 'reply:' || id_, (n ->> 'received_at')::timestamptz, activity_lead_name(lead), 'Texted back', p_agent => ag, p_lead => lead); end if;
  when 'agent_blocked_days' then
    perform activity_add('day_off', 'block:' || ag || ':' || (n ->> 'day') || case when o is null then ':' || extract(epoch from (n ->> 'created_at')::timestamptz) else ':open:' || extract(epoch from now()) end,
      case when o is null then (n ->> 'created_at')::timestamptz else now() end, to_char((n ->> 'day')::date, 'Dy, Mon FMDD'),
      case when o is null then 'Blocked off' else 'Opened again' end, p_agent => ag, p_meta => '{"link":"calendar"}');

  -- ── calls ──
  when 'deedstone_calls' then
    if n ->> 'status' <> 'ended' or n ->> 'dial_by' is not null then return; end if;
    if lead is not null then nm := activity_lead_name(lead); else nm := coalesce(nullif(btrim(n ->> 'client_name'), ''), activity_phone(n ->> 'client_phone')); end if;
    secs := (n ->> 'talk_secs')::int; ts := coalesce((n ->> 'ended_at')::timestamptz, (n ->> 'created_at')::timestamptz);
    if n ->> 'direction' = 'in' then
      if n ->> 'voicemail_sid' is not null then perform activity_add('voicemail', 'call:' || id_, ts, nm, 'Left a voicemail', p_agent => ag, p_lead => lead, p_policy => pol, p_meta => '{"link":"kinward"}');
      else perform activity_add('call_in', 'call:' || id_, ts, nm, case when n ->> 'connected_at' is not null then 'Called the Kinward number' || coalesce(' · ' || call_len_words(secs), '') else 'Missed call on the Kinward number' end,
        p_agent => ag, p_lead => lead, p_policy => pol, p_meta => '{"link":"kinward"}'); end if;
    elsif n ->> 'connected_at' is not null then
      perform activity_add('agent_call', 'call:' || id_, ts, nm, 'Called · ' || call_len_words(secs) || coalesce(' · ' || activity_result_word(n ->> 'outcome'), ''),
        p_agent => ag, p_actor => ag, p_lead => lead, p_policy => pol, p_meta => '{"connected":true}');
    elsif n ->> 'outcome_auto' = 'true' then
      perform activity_add('agent_call', 'call:' || id_, ts, nm, 'Called · No answer' || case when n ->> 'texted' = 'true' then ' · Texted them' else '' end,
        p_agent => ag, p_actor => ag, p_lead => lead, p_policy => pol, p_meta => '{"connected":false}');
    end if;
  when 'dialer_sessions' then
    if n ->> 'status' <> 'ended' or n ->> 'ended_at' is null then return; end if;
    ts := (n ->> 'ended_at')::timestamptz;
    select count(*), count(*) filter (where connected_at is not null and coalesce(answered_by, '') not like 'machine%' and status not in ('machine', 'abandoned')),
           count(*) filter (where outcome = 'sold'), count(*) filter (where outcome = 'follow_up'),
           (select count(distinct e.lead_id) from inbound_events e where e.agent_id = ag and e.kind = 'booked' and e.lead_id in (select z.lead_id from dialer_calls z where z.session_id = id_::uuid)
              and e.at between (n ->> 'created_at')::timestamptz and ts + interval '1 hour')
      into num, num2, num3, num4, num5 from dialer_calls where session_id = id_::uuid;
    if num = 0 then return; end if;
    secs := greatest(0, extract(epoch from ts - coalesce((n ->> 'live_at')::timestamptz, (n ->> 'created_at')::timestamptz))::int);
    perform activity_add('dialer', 'dial:' || id_, ts, 'Dialer', '', p_agent => ag, p_actor => ag,
      p_meta => jsonb_build_object('calls', num, 'connected', num2, 'sold', num3, 'follow', num4, 'booked', num5, 'secs', secs, 'link', 'dialer'));
  when 'dialer_calls' then
    select to_jsonb(s) into af from dialer_sessions s where s.id = (n ->> 'session_id')::uuid and s.status = 'ended';
    if af is not null then perform activity_take('dialer_sessions', af); end if;
  when 'team_listens' then
    if n ->> 'ended_at' is null then return; end if;
    ts := (n ->> 'started_at')::timestamptz; secs := extract(epoch from (n ->> 'ended_at')::timestamptz - ts)::int;
    perform activity_add('coached', 'listen:' || id_, ts, 'A teammate', case when n ->> 'mode' = 'listen' then 'Listened to a call' else 'Coached a call' end || ' · ' || call_len_words(secs),
      p_team => (n ->> 'team_id')::uuid, p_subject => ag, p_actor => (n ->> 'leader_id')::uuid);

  -- ── texts ──
  when 'reactivation_lists' then
    x := n ->> 'status'; nm := coalesce(nullif(btrim(n ->> 'name'), ''), 'Your list'); num := (n ->> 'uploaded')::int; d := '{"link":"outreach"}';
    if x not in ('draft', 'cancelled') and coalesce(num, 0) > 0 then
      num2 := greatest(0, num - coalesce((n ->> 'callable')::int, num));
      perform activity_add('list_added', 'list:' || id_ || ':added', (n ->> 'created_at')::timestamptz, nm, num || case when num = 1 then ' lead' else ' leads' end || ' uploaded' || case when num2 > 0 then ', ' || num2 || ' removed' else '' end,
        p_agent => ag, p_actor => ag, p_meta => d);
    end if;
    if n ->> 'mode' <> 'dialer' then
      if n ->> 'started_at' is not null then
        perform activity_add('campaign', 'list:' || id_ || ':start', (n ->> 'started_at')::timestamptz, nm, 'Text campaign started · ' || coalesce((n ->> 'callable')::int, num, 0) || ' leads', p_agent => ag, p_meta => d);
      end if;
      if n ->> 'done_at' is not null and x = 'done' then
        select count(*) filter (where txt_started_at is not null), count(*) filter (where replied_at is not null) into num, num2 from reactivation_contacts where list_id = id_::uuid;
        select count(distinct contact_id) into num3 from reactivation_deliveries where list_id = id_::uuid and kind = 'booked';
        perform activity_add('campaign', 'list:' || id_ || ':done', (n ->> 'done_at')::timestamptz, nm, 'Text campaign finished · ' || num || ' texted, ' || num2 || ' replied, ' || num3 || ' booked', p_agent => ag, p_meta => d);
      end if;
      if o is not null and x = 'paused' and o ->> 'status' <> 'paused' then
        perform activity_add('campaign', 'list:' || id_ || ':pause:' || extract(epoch from now()), now(), nm, 'Text campaign paused' || case n ->> 'pause_kind' when 'card' then '. Card needs a look' when 'stop_rate' then '. Too many asked to stop' else '' end, p_agent => ag, p_actor => me, p_meta => d);
      elsif o is not null and x = 'working' and o ->> 'status' = 'paused' then
        perform activity_add('campaign', 'list:' || id_ || ':again:' || extract(epoch from now()), now(), nm, 'Text campaign started again', p_agent => ag, p_actor => me, p_meta => d);
      end if;
    end if;
  when 'reactivation_deliveries' then
    if k <> 'hot_lead' or not exists (select 1 from leads where id = lead and reactivated_at is not null) then return; end if;
    perform activity_add('hot', 'hot:' || id_, (n ->> 'created_at')::timestamptz, activity_lead_name(lead), 'Replied to your texts. Hot lead', p_agent => ag, p_lead => lead);
  when 'reactivation_replies' then
    if k in ('interested', 'time') then return; end if;   -- those turn hot or book: their own row
    select nullif(btrim(coalesce(first_name, '') || ' ' || coalesce(last_name, '')), '') into nm from reactivation_contacts where id = (n ->> 'contact_id')::uuid;
    perform activity_add('text_reply', 'rreply:' || id_, (n ->> 'created_at')::timestamptz, coalesce(nm, 'Someone on your list'),
      case k when 'stop' then 'Asked to stop texts' when 'wrong_number' then 'Said it’s the wrong number' when 'question' then 'Texted back with a question' else 'Texted back. Not now' end, p_agent => ag, p_meta => '{"link":"outreach"}');
  when 'team_number_texts' then
    if lead is not null then nm := activity_lead_name(lead); else nm := coalesce(nullif(btrim(n ->> 'name'), ''), activity_phone(n ->> 'from_phone')); end if;
    perform activity_add('text_in', 'ktext:' || id_, (n ->> 'created_at')::timestamptz, nm, 'Texted the Kinward number', p_agent => ag, p_lead => lead, p_policy => pol, p_meta => '{"link":"kinward"}');

  -- ── clients ──
  when 'policy_events' then
    by_ := (n ->> 'actor_id')::uuid; k2 := 'servicing'; af := '{}'::jsonb;
    if d ->> 'correction' = 'true' then w := case when k = 'cancelled' then 'Call result fixed: Cancelled' else 'Call result fixed: No-show' end;
    else
      case k
      when 'booked' then k2 := 'booked'; w := case when n ->> 'from_status' is not null then 'Call booked again' else 'Call booked' end; if d ->> 'scheduled_call_at' is not null then af := jsonb_build_object('when', d ->> 'scheduled_call_at'); end if;
      when 'moved' then k2 := 'moved'; w := 'Call moved'; if d ->> 'to' is not null then af := jsonb_build_object('when', d ->> 'to'); end if;
      when 'no_answer' then w := 'Our call: no answer';
      when 'in_progress' then w := 'Our call started';
      when 'edited' then w := 'Details changed';
      when 'reassigned' then w := 'Given to another of our team';
      when 'cancelled' then w := 'Old policy confirmed cancelled';
      when 'submitted' then w := 'Submitted for servicing';
      when 'lapsed' then k2 := 'lapsed'; w := 'Policy lapsed. Payments stopped';
      when 'servicing' then if d ->> 'action' = 'done' then return; end if; w := regexp_replace(coalesce(d ->> 'label', 'Servicing updated'), '\.$', '');
      else return; end case;
    end if;
    select agent_id into ag from policies where id = pol;
    perform activity_add(k2, 'pol:' || id_, at_, activity_policy_name(pol), w, p_agent => ag, p_policy => pol, p_actor => by_, p_meta => af);
  when 'servicing_tasks' then
    if pol is null and lead is null then return; end if;
    nm := case when pol is not null then activity_policy_name(pol) else activity_lead_name(lead) end;
    k2 := case when k = 'lapse_save' then 'lapsed' when n ->> 'requested_by' in ('agent', 'client') then 'request' else 'servicing' end;
    x := case k when 'chargeback_watch' then 'Payment watch' when 'other' then 'Request' else initcap(left(replace(k, '_', ' '), 1)) || substr(replace(k, '_', ' '), 2) end;
    if coalesce((n ->> 'watch_month')::int, 1) = 1 then
      perform activity_add(k2, 'task:' || id_ || ':add', (n ->> 'created_at')::timestamptz, nm, case k2 when 'lapsed' then 'Payment didn’t go through. Save call opened' when 'request' then x || ' requested' else x || ' planned' end,
        p_agent => ag, p_lead => lead, p_policy => pol, p_actor => (n ->> 'requested_by_id')::uuid);
    end if;
    if n ->> 'done_at' is not null then
      perform activity_add(k2, 'task:' || id_ || ':done', (n ->> 'done_at')::timestamptz, nm,
        case when k2 = 'lapsed' then case n ->> 'outcome' when 'saved' then 'Policy saved' when 'lapsed' then 'Policy lapsed' when 'client_cancelled' then 'Client cancelled the policy' else 'Save call done' end else x || ' done' end,
        p_agent => ag, p_lead => lead, p_policy => pol);
    end if;
  when 'policies' then
    if o is null or nullif(btrim(n ->> 'notes'), '') is null or n ->> 'notes' is not distinct from o ->> 'notes' or me is null then return; end if;
    perform activity_add('note', 'pnote:' || id_ || ':' || extract(epoch from now()), now(), activity_policy_name(id_::uuid), 'Note added', p_agent => ag, p_policy => id_::uuid, p_actor => me);
  when 'client_import_batches' then
    num := (n ->> 'added')::int; if coalesce(num, 0) < 1 then return; end if;
    perform activity_add('clients_added', 'clients:' || id_, (n ->> 'created_at')::timestamptz, case when num = 1 then 'Clients' else 'Client file' end, num || case when num = 1 then ' client added' else ' clients added' end, p_agent => ag, p_meta => '{"link":"clients"}');
  when 'doc_audit' then
    w := case k when 'sent_for_signature' then 'Form sent to sign' when 'signed' then 'Signed a form' when 'declined' then 'Said no to signing a form' when 'client_uploaded' then 'Sent in a signed form' end;
    if w is null or pol is null then return; end if;
    select agent_id into ag from policies where id = pol;
    perform activity_add('form', 'doc:' || id_, at_, activity_policy_name(pol), w, p_agent => ag, p_policy => pol, p_actor => (n ->> 'actor_id')::uuid);

  -- ── plans and billing: never an amount or a card ──
  when 'agent_billing_events' then
    af := coalesce(n -> 'after', '{}'::jsonb); if jsonb_typeof(af) <> 'object' then af := '{}'::jsonb; end if; x := af ->> 'kind'; by_ := (n ->> 'by_user')::uuid;
    if k = 'billing_settings' then perform activity_add('admin', 'bill:' || id_, at_, 'Billing settings', 'Changed', p_actor => coalesce(by_, ag)); return; end if;
    nm := activity_bill_word(x);
    case k
    when 'charge_paid' then k2 := 'paid'; w := case when x in ('plan_month', 'dialer_month', 'agency_month') then 'Renewed. Payment went through' when x = 'signup' then 'Started. Payment went through' else 'Payment went through' end;
    when 'charge_failed' then k2 := 'pay_failed'; w := 'Payment failed';
    when 'reactivation_paid' then k2 := 'paid'; nm := 'Your own leads'; w := 'Payment went through';
    when 'refund' then k2 := 'refund'; nm := 'Refund'; w := 'Sent back to your card';
    when 'signup_free' then k2 := 'plan'; w := 'Started';
    when 'plan_cancel' then k2 := 'plan'; w := 'Canceled';
    when 'plan_keep' then k2 := 'plan'; w := 'Kept. No longer canceled';
    when 'tier' then k2 := 'plan'; w := 'Changed' || coalesce(' to ' || initcap(af ->> 'tier'), '');
    when 'tier_next' then k2 := 'plan'; w := case when af ->> 'tier' is null then 'Staying on the same plan' else 'Changes to ' || initcap(af ->> 'tier') || ' on the next bill' end;
    when 'accepted_paid' then k2 := 'plan'; w := 'Paid plan accepted';
    when 'pilot' then if af ->> 'plan' is distinct from 'paid' then return; end if; k2 := 'plan'; w := 'Paid plan started';
    when 'product_added', 'product_add' then k2 := 'plan'; w := 'Product added';
    when 'product_remove' then k2 := 'plan'; w := 'Product comes off on the next bill';
    when 'product_removed' then k2 := 'plan'; w := 'Product removed';
    when 'product_keep' then k2 := 'plan'; nm := activity_bill_word(af ->> 'product'); w := 'Kept';
    when 'spend' then k2 := 'spend'; nm := 'Lead spend'; w := 'Changed';
    when 'pause' then k2 := 'spend'; nm := 'Lead spend'; w := case when af ->> 'paused' = 'true' then 'Paused' else 'Started again' end;
    else return; end case;
    perform activity_add(k2, 'bill:' || id_, at_, nm, w, p_agent => ag, p_actor => by_, p_meta => '{"link":"billing"}');
  when 'agent_inbound_spend_log' then
    if n ->> 'old_paused' is not distinct from n ->> 'new_paused' and n ->> 'old_cents' is not distinct from n ->> 'new_cents' then return; end if;
    perform activity_add('spend', 'spendlog:' || id_, (n ->> 'created_at')::timestamptz, 'Lead spend', case when n ->> 'old_paused' is not distinct from n ->> 'new_paused' then 'Changed' when n ->> 'new_paused' = 'true' then 'Paused' else 'Started again' end, p_agent => ag, p_meta => '{"link":"billing"}');
  when 'agent_lead_pause_log' then
    x := to_char((n ->> 'resume_on')::date, 'Dy, Mon FMDD');
    perform activity_add('spend', 'pause:' || id_, at_, 'Leads', case n ->> 'what' when 'paused' then 'Paused' || coalesce(' until ' || x, '') when 'resume_set' then coalesce('Start again ' || x, 'Paused until turned on') else 'Started again' end, p_agent => ag, p_meta => '{"link":"billing"}');
  when 'dialer_subscriptions' then
    if o is null or o ->> 'status' = 'ended' then
      if n ->> 'status' <> 'ended' or o is null then perform activity_add('plan', 'dsub:' || ag || ':' || extract(epoch from case when o is null then (n ->> 'started_at')::timestamptz else now() end), case when o is null then (n ->> 'started_at')::timestamptz else now() end, 'Dialer plan', 'Started', p_agent => ag, p_meta => '{"link":"billing"}'); end if;
    elsif n ->> 'status' is distinct from o ->> 'status' then
      w := case when n ->> 'status' = 'canceling' then 'Canceled. Works until ' || to_char((n ->> 'cancel_at')::timestamptz, 'Dy, Mon FMDD') when n ->> 'status' = 'ended' then 'Ended' when o ->> 'status' = 'canceling' then 'Kept. No longer canceled' end;
      if w is not null then perform activity_add('plan', 'dsub:' || ag || ':' || (n ->> 'status') || ':' || extract(epoch from now()), now(), 'Dialer plan', w, p_agent => ag, p_actor => me, p_meta => '{"link":"billing"}'); end if;
    end if;

  -- ── team ──
  when 'agent_team_log' then
    tid := (n ->> 'team_id')::uuid; by_ := (n ->> 'by_id')::uuid; if tid is null then return; end if;
    case n ->> 'what'
    when 'joined' then k2 := 'joined'; w := 'Joined the team';
    when 'left' then k2 := 'left'; w := case when by_ is not null and by_ <> ag then 'Taken off the team' else 'Left the team' end;
    when 'leader_on' then k2 := 'leader'; w := 'Made a Team Leader';
    when 'leader_off' then k2 := 'leader'; w := 'No longer a Team Leader';
    when 'agency_start', 'agency_on', 'agency_off', 'agency_cancel', 'agency_keep' then
      perform activity_add('plan', 'team:' || id_, at_, 'Agency plan', case n ->> 'what' when 'agency_start' then 'Started' when 'agency_on' then 'On' when 'agency_off' then 'Ended' when 'agency_cancel' then 'Canceled' else 'Kept. No longer canceled' end,
        p_agent => ag, p_team => tid, p_actor => by_, p_meta => '{"link":"billing"}'); return;
    else return; end case;
    perform activity_add(k2, 'team:' || id_, at_, 'A teammate', w, p_team => tid, p_subject => ag, p_actor => case when by_ is distinct from ag then by_ end, p_meta => '{"link":"team:agents"}');
  when 'rep_invites' then
    tid := (n ->> 'team_id')::uuid; by_ := (n ->> 'created_by')::uuid;
    nm := coalesce(nullif(btrim(coalesce(n -> 'prefill' ->> 'first_name', '') || ' ' || coalesce(n -> 'prefill' ->> 'last_name', '')), ''), nullif(n ->> 'invited_email', ''), case when n ->> 'invited_phone' is not null then activity_phone(n ->> 'invited_phone') end, 'Invite link');
    k2 := case when tid is null then 'admin' else 'invite' end;
    perform activity_add(k2, 'invite:' || id_, (n ->> 'created_at')::timestamptz, nm, 'Invite sent', p_team => tid, p_actor => by_, p_meta => '{"link":"team:agents"}');
    if o is not null and n ->> 'used_at' is null and (o ->> 'expires_at')::timestamptz > now() and (n ->> 'expires_at')::timestamptz <= now() then
      perform activity_add(k2, 'invite:' || id_ || ':off', now(), nm, 'Invite canceled', p_team => tid, p_actor => me, p_meta => '{"link":"team:agents"}');
    end if;
  when 'team_wins' then
    tid := (n ->> 'team_id')::uuid; al_ := team_sender_agent(team_bot_team(tid), n ->> 'sender_key');
    nm := coalesce(team_win_label(tid, n ->> 'sender_key'), n ->> 'sender_name', 'A teammate');
    w := concat_ws(' · ', nullif(concat_ws(', ', n ->> 'carrier', n ->> 'product'), ''), '$' || to_char(round((n ->> 'ap')::numeric), 'FM999,999,990') || ' AP');
    if o is null then
      perform activity_add('deal', 'win:' || id_, (n ->> 'posted_at')::timestamptz, nm, concat_ws(' · ', 'Deal posted on WhatsApp', nullif(w, '')), p_team => tid, p_subject => al_, p_meta => '{"link":"team:agents"}');
    elsif n ->> 'deleted_at' is null and (n ->> 'ap', n ->> 'carrier', n ->> 'product') is distinct from (o ->> 'ap', o ->> 'carrier', o ->> 'product') then
      perform activity_add('deal_fixed', 'win:' || id_ || ':fix:' || extract(epoch from now()), now(), nm, concat_ws(' · ', 'Deal corrected on WhatsApp', 'now ' || nullif(w, '')), p_team => tid, p_subject => al_, p_actor => me, p_meta => '{"link":"team:agents"}');
    end if;
    if n ->> 'deleted_at' is not null and (o is null or o ->> 'deleted_at' is null) then
      perform activity_add('deal_fixed', 'win:' || id_ || ':off:' || extract(epoch from (n ->> 'deleted_at')::timestamptz), (n ->> 'deleted_at')::timestamptz, nm, concat_ws(' · ', 'Deal taken down', nullif(w, '')), p_team => tid, p_subject => al_, p_actor => (n ->> 'deleted_by')::uuid, p_meta => '{"link":"team:agents"}');
    end if;
  when 'team_wa_senders' then
    if ag is null or n ->> 'linked_at' is null or (o is not null and o ->> 'agent_id' is not distinct from n ->> 'agent_id') then return; end if;
    perform activity_add('linked', 'wa:' || (n ->> 'team_id') || ':' || (n ->> 'sender_key') || ':' || (n ->> 'linked_at'), (n ->> 'linked_at')::timestamptz, 'A teammate', 'WhatsApp name linked' || coalesce(': ' || nullif(btrim(coalesce(n ->> 'real_name', n ->> 'wa_name')), ''), ''),
      p_team => (n ->> 'team_id')::uuid, p_subject => ag, p_actor => (n ->> 'linked_by')::uuid, p_meta => '{"link":"team:agents"}');

  -- ── recruiting and the Tracker ──
  when 'team_applications' then
    nm := btrim(coalesce(n ->> 'first_name', '') || ' ' || coalesce(n ->> 'last_name', ''));
    perform activity_add('applied', 'app:' || id_, (n ->> 'created_at')::timestamptz, nm, 'Applied', p_team => (n ->> 'team_id')::uuid, p_application => id_::uuid, p_meta => '{"link":"team:recruit"}');
  when 'team_application_log' then
    select * into app from team_applications where id = (n ->> 'application_id')::uuid; if app.id is null then return; end if;
    nm := btrim(coalesce(app.first_name, '') || ' ' || coalesce(app.last_name, '')); by_ := (n ->> 'by_id')::uuid; x := coalesce(n ->> 'note', ''); w := null;
    if n ->> 'by_name' like '%(told %' then return; end if;   -- Athena's own row says it
    k2 := id_;
    case k
    when 'call' then
      if x like '%test call%' or x like '% asked to take the call' or x like '% kept the call' then return; end if;
      w := case when x like '% took the call' then 'Took the recruiting call' when x like '% gave the call to %' then 'Gave the recruiting call' || substr(x, position(' to ' in x))
                when x like 'Call %' then 'Recruiting c' || substr(x, 2) when x like 'Booked a call%' then 'Booked a recruiting call' || substr(x, 14) when x like 'Moved the call%' then 'Moved the recruiting call' || substr(x, 15)
                when x like 'Canceled the call%' then 'Canceled the recruiting call' || substr(x, 18) end;
      k := 'recruit_call';
    when 'stage' then
      -- steps from Studying on come from the Tracker's own log; Call booked from the call.
      w := case n ->> 'to_stage' when 'contacted' then 'Contacted' when 'interview' then 'Met with them' when 'joined' then 'Moved to Joined'
                when 'not_fit' then case when exists (select 1 from team_application_log z where z.application_id = app.id and z.at = (n ->> 'at')::timestamptz and z.note = 'Withdrew their application') then 'Withdrew' else 'Marked not a fit' end end;
      if n ->> 'to_stage' = 'not_fit' then k2 := 'end:' || extract(epoch from at_); end if;
      k := 'stage';
    when 'note' then if x <> 'Withdrew their application' then return; end if; w := 'Withdrew'; k2 := 'end:' || extract(epoch from at_); k := 'stage';
    when 'assign' then w := case when x like '% is handling it' then 'Given to ' || replace(x, ' is handling it', '') else 'Nobody is handling them' end; k2 := 'assign:' || extract(epoch from at_); k := 'assigned';
    when 'invite' then if x not like 'Let them in%' then return; end if; w := 'Offered a spot'; k := 'stage';
    else return; end case;
    if w is null then return; end if;
    perform activity_add(k, 'app:' || app.id || ':' || k2, at_, nm, w, p_team => app.team_id, p_application => app.id, p_actor => by_, p_actor_name => case when n ->> 'by_name' is distinct from app.first_name then n ->> 'by_name' end, p_meta => '{"link":"team:recruit"}');
  when 'team_people_log' then
    select * into per from team_people where id = (n ->> 'person_id')::uuid; if per.id is null then return; end if;
    x := n ->> 'text'; by_ := (n ->> 'by_id')::uuid;
    if n ->> 'by_name' like '%(told %' or x like '%(test entry)' then return; end if;
    if k = 'import' then
      select count(*) filter (where z.text like 'Updated%'), count(*) filter (where z.text like 'Added%') into num, num2
        from team_people_log z join team_people p on p.id = z.person_id where p.team_id = per.team_id and z.kind = 'import' and z.at = at_;
      perform activity_add('tracker_file', 'file:' || per.team_id || ':' || extract(epoch from at_), at_, initcap(left(regexp_replace(x, '^(Updated|Added) from ', ''), 1)) || substr(regexp_replace(x, '^(Updated|Added) from ', ''), 2),
        concat_ws(', ', case when num > 0 then num || ' updated' end, case when num2 > 0 then num2 || ' added' end), p_team => per.team_id, p_actor => by_, p_meta => '{"link":"team:tracker"}');
      return;
    end if;
    if x in ('Moved to Applied', 'Moved to Call booked') then return; end if;   -- the application and the booked call say it
    w := activity_tracker_words(k, x);
    if w is null or (k = 'note' and w !~ ' → ') then return; end if;
    if k = 'assign' then
      perform activity_add('assigned', case when per.application_id is not null then 'app:' || per.application_id else 'person:' || per.id end || ':assign:' || extract(epoch from at_), at_, per.name,
        case when x like '% is handling them' then 'Given to ' || replace(x, ' is handling them', '') else 'Nobody is handling them' end, p_team => per.team_id, p_person => per.id, p_actor => by_, p_meta => '{"link":"team:tracker"}');
      return;
    end if;
    perform activity_add(case when k = 'note' then 'carrier' when x like 'Added%' then 'tracker_added' else 'tracker_step' end, 'plog:' || id_, at_, per.name, w,
      p_team => per.team_id, p_person => per.id, p_actor => by_, p_actor_name => case when n ->> 'by_name' <> 'Deal posted' then n ->> 'by_name' end, p_meta => '{"link":"team:tracker"}');
  when 'team_tracker_settings' then
    if o is null or o -> 'rules' is not distinct from n -> 'rules' then return; end if;
    perform activity_add('tracker_rules', 'rules:' || (n ->> 'team_id') || ':' || extract(epoch from now()), now(), 'Tracker rules', 'Changed', p_team => (n ->> 'team_id')::uuid, p_actor => coalesce((n ->> 'updated_by')::uuid, me), p_meta => '{"link":"team:tracker"}');

  -- ── Athena: only what she changed, for whom, and the answer that led to it. Never a question, never the chat. ──
  when 'team_ai_actions' then
    x := n ->> 'status'; if x not in ('done', 'undone') then return; end if;
    tid := (n ->> 'team_id')::uuid; by_ := (n ->> 'leader_id')::uuid; ts := coalesce(case when x = 'done' then (n ->> 'settled_at')::timestamptz end, at_);
    if x = 'undone' then update activity_log set meta = meta || '{"undone":true}' where ref = 'ai:' || id_; if found then return; end if; end if;
    if k = 'rule' then nm := 'Tracker rules'; w := coalesce(nullif(btrim(n ->> 'title'), ''), 'Changed');
    else
      select * into per from team_people where id = (n ->> 'person_id')::uuid; if per.id is null then return; end if;
      nm := per.name;
      select string_agg(t, ', ' order by i) into w from (select activity_tracker_words(z.kind, z.text) t, min(z.id) i from team_people_log z where z.person_id = per.id and z.at = ts and z.by_name like '%(told %' group by 1) q where t is not null;
      if k = 'add' then w := coalesce(w, 'Added to the Tracker'); end if;
      if w is null then return; end if;   -- "still true": nothing changed
    end if;
    select jsonb_strip_nulls(jsonb_build_object('said', left(q.said, 120), 'said_by', q.said_by)) into af from team_ai_asks q
      where q.team_id = tid and q.ask_key = n ->> 'ask_key' and q.said is not null and q.said_at between ts - interval '10 minutes' and ts + interval '10 minutes';
    perform activity_add('athena', 'ai:' || id_, ts, nm, w, p_team => tid, p_person => per.id, p_actor => by_,
      p_meta => jsonb_build_object('action', id_, 'link', 'team:tracker') || case when x = 'undone' then '{"undone":true}'::jsonb else '{}'::jsonb end || coalesce(af, '{}'::jsonb));
  when 'team_ai_asks' then
    if n ->> 'said' is null then return; end if;
    for af in select to_jsonb(z) from team_ai_actions z where z.team_id = (n ->> 'team_id')::uuid and z.ask_key = n ->> 'ask_key' and z.status = 'done' order by z.at desc limit 1 loop perform activity_take('team_ai_actions', af); end loop;

  -- ── admin ──
  when 'admin_audit_log' then
    by_ := (n ->> 'actor')::uuid; x := n ->> 'target_table';
    if by_ is null or x in ('rep_invites', 'policies') or not exists (select 1 from profiles where id = by_ and role::text = 'admin') then return; end if;
    al_ := case when x = 'profiles' and n ->> 'target_id' ~ '^[0-9a-f-]{36}$' then (select p.id from profiles p where p.id = (n ->> 'target_id')::uuid) end;
    perform activity_add('admin', 'audit:' || id_, at_, case when x in ('profiles', 'auth.users') then 'An account' else initcap(left(replace(x, '_', ' '), 1)) || substr(replace(x, '_', ' '), 2) end,
      case n ->> 'action' when 'insert' then 'Added' when 'delete' then 'Removed' when 'account_deleted' then 'Deleted' else 'Changed' end || coalesce(': ' || (select string_agg(replace(j, '_', ' '), ', ' order by j) from (select j from jsonb_object_keys(case when n ->> 'action' = 'update' and jsonb_typeof(n -> 'new_values') = 'object' then n -> 'new_values' else '{}'::jsonb end) j limit 3) z), ''),
      p_actor => by_, p_subject => al_);
  else raise exception 'activity_take: no mapping for %', p_src;
  end case;
end;
$$;
revoke all on function public.activity_take(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.activity_take(text, jsonb, jsonb) to service_role;

-- The action always goes through: a problem here is a warning in the log, never an error for the person.
create or replace function public.activity_trg() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if tg_op = 'DELETE' then
      if tg_table_name = 'team_ai_actions' then delete from activity_log where ref = 'ai:' || (to_jsonb(old) ->> 'id');
      else perform activity_take(tg_table_name, to_jsonb(old), to_jsonb(old)); end if;
    elsif tg_op = 'UPDATE' then perform activity_take(tg_table_name, to_jsonb(new), to_jsonb(old));
    else perform activity_take(tg_table_name, to_jsonb(new), null); end if;
  exception when others then raise warning 'activity (% on %): %', tg_op, tg_table_name, sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function public.activity_trg() from public, anon, authenticated;

create trigger zz_activity after insert or update of assigned_rep_id, transfer_agent_id, delivered_at on public.leads for each row execute function public.activity_trg();
create trigger zz_activity after insert or update of state, detail on public.inbound_events for each row execute function public.activity_trg();
create trigger zz_activity after insert or update of status on public.lead_followup_sms_log for each row execute function public.activity_trg();
create trigger zz_activity after insert or update of ok, skipped on public.recovery_sms_log for each row execute function public.activity_trg();
create trigger zz_activity after insert or update of lead_id on public.lead_sms_replies for each row execute function public.activity_trg();
create trigger zz_activity after insert or delete on public.agent_blocked_days for each row execute function public.activity_trg();
create trigger zz_activity after insert or update of status, outcome, voicemail_sid, texted, talk_secs on public.deedstone_calls for each row execute function public.activity_trg();
create trigger zz_activity after insert or update of status, ended_at on public.dialer_sessions for each row execute function public.activity_trg();
create trigger zz_activity after insert or update of status, outcome on public.dialer_calls for each row execute function public.activity_trg();
create trigger zz_activity after insert or update of ended_at on public.team_listens for each row execute function public.activity_trg();
create trigger zz_activity after insert or update of status, started_at, done_at, uploaded, callable, name on public.reactivation_lists for each row execute function public.activity_trg();
create trigger zz_activity after insert or update of status on public.reactivation_deliveries for each row execute function public.activity_trg();
create trigger zz_activity after insert on public.reactivation_replies for each row execute function public.activity_trg();
create trigger zz_activity after insert on public.team_number_texts for each row execute function public.activity_trg();
create trigger zz_activity after insert on public.policy_events for each row execute function public.activity_trg();
create trigger zz_activity after insert or update of done_at, outcome on public.servicing_tasks for each row execute function public.activity_trg();
create trigger zz_activity after update of notes on public.policies for each row when (new.notes is distinct from old.notes) execute function public.activity_trg();
create trigger zz_activity after insert or update of added on public.client_import_batches for each row execute function public.activity_trg();
create trigger zz_activity after insert on public.doc_audit for each row execute function public.activity_trg();
create trigger zz_activity after insert on public.agent_billing_events for each row execute function public.activity_trg();
create trigger zz_activity after insert on public.agent_inbound_spend_log for each row execute function public.activity_trg();
create trigger zz_activity after insert on public.agent_lead_pause_log for each row execute function public.activity_trg();
create trigger zz_activity after insert or update of status on public.dialer_subscriptions for each row execute function public.activity_trg();
create trigger zz_activity after insert on public.agent_team_log for each row execute function public.activity_trg();
create trigger zz_activity after insert or update of expires_at on public.rep_invites for each row execute function public.activity_trg();
create trigger zz_activity after insert or update of ap, carrier, product, deleted_at on public.team_wins for each row execute function public.activity_trg();
create trigger zz_activity after insert or update of agent_id on public.team_wa_senders for each row execute function public.activity_trg();
create trigger zz_activity after insert on public.team_applications for each row execute function public.activity_trg();
create trigger zz_activity after insert on public.team_application_log for each row execute function public.activity_trg();
create trigger zz_activity after insert on public.team_people_log for each row execute function public.activity_trg();
create trigger zz_activity after update of rules on public.team_tracker_settings for each row execute function public.activity_trg();
create trigger zz_activity after insert or update of status or delete on public.team_ai_actions for each row execute function public.activity_trg();
create trigger zz_activity after update of said on public.team_ai_asks for each row execute function public.activity_trg();
create trigger zz_activity after insert on public.admin_audit_log for each row execute function public.activity_trg();

-- ── what's already saved ───────────────────────────────────────────────────────────────
-- Safe to run again (the ref). A row that can't be read is a warning, not a failed migration.
create or replace function public.activity_backfill() returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare t text; r jsonb; bad int := 0; seen int := 0;
begin
  foreach t in array array['leads', 'inbound_events', 'lead_followup_sms_log', 'recovery_sms_log', 'lead_sms_replies', 'agent_blocked_days', 'deedstone_calls', 'dialer_sessions', 'team_listens',
    'reactivation_lists', 'reactivation_deliveries', 'reactivation_replies', 'team_number_texts', 'policy_events', 'servicing_tasks', 'client_import_batches', 'doc_audit', 'agent_billing_events',
    'agent_inbound_spend_log', 'agent_lead_pause_log', 'dialer_subscriptions', 'agent_team_log', 'rep_invites', 'team_wins', 'team_wa_senders', 'team_applications', 'team_application_log',
    'team_people_log', 'team_ai_actions', 'admin_audit_log'] loop
    for r in execute format('select to_jsonb(x) from public.%I x', t) loop
      seen := seen + 1;
      begin perform activity_take(t, r); exception when others then bad := bad + 1; raise warning 'activity backfill (%): %', t, sqlerrm; end;
    end loop;
  end loop;
  return jsonb_build_object('read', seen, 'bad', bad, 'rows', (select count(*) from activity_log));
end;
$$;
revoke all on function public.activity_backfill() from public, anon, authenticated;

-- ── what the page reads ────────────────────────────────────────────────────────────────
-- The rows the caller may see between two moments. THE access rule: every reader goes through this one.
create or replace function public.activity_mine(p_from timestamptz, p_to timestamptz)
returns setof public.activity_log language plpgsql stable security definer rows 2000 set search_path = public as $$
declare me uuid := auth.uid(); led uuid; mates uuid[]; hidden uuid[]; tests uuid[];
begin
  if me is null or not exists (select 1 from profiles where id = me and coalesce(is_active, true) and role::text in ('admin', 'agent')) then return; end if;
  if coalesce(is_admin(), false) then
    hidden := array(select id from profiles where role::text = 'agent' and not coalesce(profile_shown(id), false));
    tests := array(select id from agent_teams where is_test);
    return query select a.* from activity_log a where a.at >= p_from and a.at < p_to and (a.agent_id is null or a.agent_id <> all (hidden))
      and (a.team_id is null or a.team_id <> all (tests)) and (a.subject_id is null or a.subject_id <> all (hidden));
    return;
  end if;
  return query select a.* from activity_log a where a.agent_id = me and a.at >= p_from and a.at < p_to and a.vis in ('agent', 'private');
  led := agent_team_led_by(me);
  if led is null then return; end if;
  mates := array(select agent_id from agent_team_members where team_id = led and agent_id <> me);
  return query select a.* from activity_log a join activity_kinds k on k.kind = a.kind
    where a.team_id = led and a.at >= p_from and a.at < p_to and (a.vis = 'team' or (a.vis = 'agent' and k.shared and a.agent_id = any (mates)));
end;
$$;
revoke all on function public.activity_mine(timestamptz, timestamptz) from public, anon, authenticated;

-- Can this Athena change still be undone by the caller? The same rule as team_ai_undo: theirs, done, and unchanged since.
create or replace function public.activity_can_undo(p_action uuid) returns boolean language plpgsql stable security definer set search_path = public as $$
declare a team_ai_actions; cur jsonb;
begin
  select * into a from team_ai_actions where id = p_action;
  if a.id is null or a.status <> 'done' or a.leader_id is distinct from auth.uid() or team_recruit_team() is distinct from a.team_id then return false; end if;
  if a.kind = 'rule' then return true; end if;
  cur := team_ai_snap(a.person_id);
  return cur -> 'p' is not distinct from a.after -> 'p' and cur -> 'a' is not distinct from a.after -> 'a';
exception when others then return false;
end;
$$;
revoke all on function public.activity_can_undo(uuid) from public, anon, authenticated;

create or replace function public.activity_tz() returns text language plpgsql stable security definer set search_path = public as $$
declare z text := (select timezone from profiles where id = auth.uid());
begin
  perform now() at time zone z;   -- a name the server doesn't know falls back (reading pg_timezone_names is slow)
  return coalesce(nullif(z, ''), 'America/Chicago');
exception when others then return 'America/Chicago';
end;
$$;
revoke all on function public.activity_tz() from public, anon, authenticated;

-- One row as the page gets it. by = whose: the agent for their own work, else who did it.
create or replace function public.activity_json(a public.activity_log) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object('id', a.id, 'at', a.at, 'kind', a.kind,
    'who', coalesce((select full_name from profiles where id = a.subject_id), a.who), 'what', a.what,
    'by', case when a.vis in ('agent', 'private') then a.agent_id else a.actor_id end,
    'by_name', coalesce((select full_name from profiles where id = case when a.vis in ('agent', 'private') then a.agent_id else a.actor_id end), a.actor_name),
    'lead', case when a.agent_id = auth.uid() or is_admin() then a.lead_id end, 'policy', case when a.agent_id = auth.uid() or is_admin() then a.policy_id end, 'agent', a.agent_id,
    'undo', case when a.kind = 'athena' and a.meta ? 'action' and activity_can_undo((a.meta ->> 'action')::uuid) then a.meta ->> 'action' end,
    'said_name', case when a.meta ? 'said_by' then (select full_name from profiles where id = (a.meta ->> 'said_by')::uuid) end,
    'meta', nullif(a.meta - 'action', '{}'::jsonb)))
$$;
revoke all on function public.activity_json(public.activity_log) from public, anon, authenticated;

-- A page of rows, newest first: from the end of p_day (or now), or after the cursor. Busy kinds come folded: the newest row of
-- the day with n (how many) and x (how many people, or how many connected).
create or replace function public.activity_feed(p_day date default null, p_before timestamptz default null, p_before_id bigint default null,
  p_who uuid default null, p_group text default null, p_limit int default 40)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tz text := activity_tz(); lim int := greatest(1, least(coalesce(p_limit, 40), 100)); top timestamptz; day_end timestamptz; since timestamptz; span int := 7; first_ timestamptz; out jsonb; got int;
begin
  if auth.uid() is null then return jsonb_build_object('rows', '[]'::jsonb, 'more', false); end if;
  select min(at) into first_ from activity_log;
  top := coalesce(p_before, ((coalesce(p_day, (now() at time zone tz)::date) + 1)::timestamp at time zone tz));
  day_end := ((top at time zone tz)::date + 1)::timestamp at time zone tz;   -- whole days, so a fold never splits
  loop
    since := (((top at time zone tz)::date - span)::timestamp at time zone tz);
    with v as materialized (
      select a, (a.at at time zone tz)::date as d, k.roll and not (a.meta ? 'action') as r
        from activity_mine(since, day_end) a join activity_kinds k on k.kind = a.kind
       where (p_group is null or k.grp = p_group) and (p_who is null or p_who in (a.agent_id, a.subject_id) or (a.actor_id = p_who and a.agent_id is null))),
    f as materialized (   -- once, not once per row
      select (v.a).kind kind, v.d, (v.a).agent_id ag, count(*) n, case when (v.a).kind = 'text_auto' then count(distinct (v.a).who) else count(*) filter (where (v.a).meta ->> 'connected' = 'true') end x, (array_agg((v.a).id order by (v.a).at desc, (v.a).id desc))[1] head
        from v where v.r group by 1, 2, 3 having count(*) >= 3),
    h as (
      select v.a, f.n, f.x from v left join f on v.r and f.kind = (v.a).kind and f.d = v.d and f.ag is not distinct from (v.a).agent_id
       where (f.head is null or f.head = (v.a).id) and (v.a).at < day_end
         and (p_before is null or ((v.a).at, (v.a).id) < (p_before, coalesce(p_before_id, 9223372036854775807)))
       order by (v.a).at desc, (v.a).id desc limit lim + 1)
    select coalesce(jsonb_agg(activity_json(h.a) || case when h.n is not null then jsonb_build_object('n', h.n, 'x', h.x) else '{}'::jsonb end order by (h.a).at desc, (h.a).id desc), '[]'::jsonb), count(*) into out, got from h;
    exit when got > lim or first_ is null or since <= first_;
    span := span * 4;
  end loop;
  return jsonb_build_object('rows', case when got > lim then out - lim else out end, 'more', got > lim);
end;
$$;

-- The rows inside a folded one.
create or replace function public.activity_roll(p_id bigint) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tz text := activity_tz(); h activity_log; d date; a0 timestamptz;
begin
  select * into h from activity_log where id = p_id; if h.id is null then return '[]'::jsonb; end if;
  d := (h.at at time zone tz)::date; a0 := d::timestamp at time zone tz;
  return coalesce((select jsonb_agg(activity_json(q.r) order by (q.r).at desc, (q.r).id desc) from (
    select a as r from activity_mine(a0, (d + 1)::timestamp at time zone tz) a where a.kind = h.kind and a.agent_id is not distinct from h.agent_id order by a.at desc, a.id desc limit 200) q), '[]'::jsonb);
end;
$$;

-- How many of each on one day (the filter box).
create or replace function public.activity_day(p_day date, p_who uuid default null) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(grp, n), '{}'::jsonb) from (
    select k.grp, count(*) n from (select activity_tz() z) t cross join lateral activity_mine(p_day::timestamp at time zone t.z, (p_day + 1)::timestamp at time zone t.z) a join activity_kinds k on k.kind = a.kind
     where p_who is null or p_who in (a.agent_id, a.subject_id) or (a.actor_id = p_who and a.agent_id is null) group by 1) x
$$;

-- What the page needs once: which view the caller gets, the people they can pick, and the first day there is anything.
create or replace function public.activity_view() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); adm boolean := coalesce(is_admin(), false); led uuid; ppl jsonb := '[]'::jsonb; f timestamptz;
begin
  if me is null or not exists (select 1 from profiles where id = me and coalesce(is_active, true) and role::text in ('admin', 'agent')) then raise exception 'Not for this account' using errcode = '42501'; end if;
  led := case when not adm then agent_team_led_by(me) end;
  if adm then
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', full_name) order by full_name), '[]'::jsonb) into ppl from profiles
     where role::text in ('agent', 'admin') and deleted_at is null and coalesce(is_active, true) and profile_shown(id);
    select min(at) into f from activity_log;
  else
    if led is not null then
      select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name), '[]'::jsonb) into ppl
        from agent_team_members m join profiles p on p.id = m.agent_id where m.team_id = led and p.id <> me;
    end if;
    select least((select min(at) from activity_log where agent_id = me), (select min(at) from activity_log where team_id = led and vis = 'team')) into f;
  end if;
  return jsonb_build_object('scope', case when adm then 'admin' when led is not null then 'leader' else 'agent' end, 'me', me, 'people', ppl,
    'ai', case when led is not null then team_ai_name(led) end,
    'athena', exists (select 1 from activity_log where kind = 'athena' and (adm or team_id = led or agent_id = me) and vis <> 'admin'),
    'first', to_char(f at time zone activity_tz(), 'YYYY-MM-DD'));
end;
$$;
revoke all on function public.activity_feed(date, timestamptz, bigint, uuid, text, int), public.activity_roll(bigint), public.activity_day(date, uuid), public.activity_view() from public, anon;
grant execute on function public.activity_feed(date, timestamptz, bigint, uuid, text, int), public.activity_roll(bigint), public.activity_day(date, uuid), public.activity_view() to authenticated;
revoke all on function public.activity_phone(text), public.activity_lead_name(uuid), public.activity_policy_name(uuid), public.activity_result_word(text), public.activity_bill_word(text), public.activity_tracker_words(text, text) from public, anon, authenticated;

-- ── the older feed (a client's own Activity on their page still reads it) ──────────────────────────────
-- Own rows only for an agent (it let an agent read the people they brought in), and never a piece of a client's text.
create or replace function public.agent_activity_feed(p_from timestamptz, p_to timestamptz, p_agent uuid default null, p_limit int default 1000)
returns table(id text, kind text, at timestamptz, lead_id uuid, agent_id uuid, title text, meta jsonb)
language sql stable security definer set search_path = public as $$
  select t.id, t.kind, t.at, t.lead_id, t.agent_id, t.title, t.meta - 'preview' from public.agent_activity_feed_p1013(p_from, p_to, p_agent, p_limit) t
   where (t.agent_id is null or public.profile_shown(t.agent_id))
     and (t.agent_id = auth.uid() or not exists (select 1 from public.profiles me where me.id = auth.uid() and me.role::text = 'agent'))
  union all
  select 'agent_call:' || c.id::text, 'agent_call', coalesce(c.ended_at, c.created_at), c.lead_id, c.agent_id,
         case when c.connected_at is not null then 'You called them · ' || call_len_words(c.talk_secs)
              else 'You called · no answer' || case when c.texted then ' · texted them' else '' end end,
         jsonb_build_object('name', c.client_name, 'policy_id', c.policy_id, 'secs', c.talk_secs, 'outcome', c.outcome)
    from deedstone_calls c
   where c.direction = 'out' and c.dial_by is null and c.status = 'ended'
     and (c.connected_at is not null or c.outcome_auto)
     and coalesce(c.ended_at, c.created_at) >= p_from and coalesce(c.ended_at, c.created_at) < p_to
     and ((p_agent is null and (c.agent_id = auth.uid() or public.is_admin()))
          or (c.agent_id = p_agent and (p_agent = auth.uid() or public.is_admin())))
     and public.profile_shown(c.agent_id)
$$;
revoke execute on function public.agent_activity_feed(timestamptz, timestamptz, uuid, int) from public, anon;
grant execute on function public.agent_activity_feed(timestamptz, timestamptz, uuid, int) to authenticated;

select public.activity_backfill();
commit;
