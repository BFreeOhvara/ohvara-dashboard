-- P1235 (Brayden, Dec 23) — Athena for every agent. OFF for everyone until an admin turns her on for a person.
--   * She has no rights of her own. Every read and every change runs as the signed-in person, through the same functions the
--     portal's buttons call (supabase/functions/athena). Nothing here can touch a lead, a client or a bill, except the two
--     Undos below, and those only take back what she wrote for that same person.
--   * A card that needs a tap is held here, not in the browser. The tap names the card; what it does was fixed when it was
--     shown, and a card runs once (athena_claim).
--   * Her words, her cost and her cards are written by the service role only. The person reads their own through athena_home.
--   * A monthly cap per person (athena_people.cap_cents, $5). Taps, Undo and to-dos cost nothing and work past the cap.
--   * Team Leaders keep the Tracker tools they have (migration 358): the same checks, the same team.

-- 1. Tables: no policies, no direct rights ----------------------------------------------------------------------------------
create table if not exists public.athena_people (
  agent_id   uuid primary key references public.profiles(id) on delete cascade,
  is_on      boolean not null default false,
  voice_ok   boolean not null default false,           -- an admin lets this person talk to her
  voice_on   boolean not null default false,           -- the person's own switch, off until they turn it on
  cap_cents  int not null default 500 check (cap_cents between 0 and 100000),
  updated_at timestamptz not null default now(), updated_by uuid references public.profiles(id) on delete set null
);
create table if not exists public.athena_messages (
  id       uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.profiles(id) on delete cascade,
  role     text not null check (role in ('you', 'athena')),
  text     text not null default '' check (char_length(text) <= 4000),
  cards    jsonb not null default '[]'::jsonb,
  at       timestamptz not null default clock_timestamp()
);
create index if not exists athena_messages_mine on public.athena_messages (agent_id, at desc);
create table if not exists public.athena_actions (
  id         uuid primary key default gen_random_uuid(),
  agent_id   uuid not null references public.profiles(id) on delete cascade,
  message_id uuid references public.athena_messages(id) on delete set null,
  kind       text not null check (char_length(kind) between 1 and 40),
  status     text not null default 'waiting' check (status in ('waiting', 'running', 'done', 'undone', 'no', 'stale', 'failed')),
  who        text, words text,                          -- "Denise Carter", "note added": what Activity shows
  lead_id    uuid references public.leads(id) on delete set null,
  policy_id  uuid references public.policies(id) on delete set null,
  payload    jsonb not null default '{}'::jsonb,        -- what the tap does, fixed when the card was made
  print      text,                                      -- what the card was based on; different at the tap = shown again
  undo       jsonb,                                     -- what Undo needs; null = can't be undone
  at         timestamptz not null default now(), claimed_at timestamptz, settled_at timestamptz
);
create index if not exists athena_actions_mine on public.athena_actions (agent_id, at desc);
create index if not exists athena_actions_message on public.athena_actions (message_id);
create table if not exists public.athena_todos (
  id         uuid primary key default gen_random_uuid(),
  agent_id   uuid not null references public.profiles(id) on delete cascade,
  text       text not null check (char_length(text) between 1 and 300),
  due        text check (due ~ '^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$'),   -- on their own clock
  remind_at  timestamptz, pinged_at timestamptz,
  done_at    timestamptz, created_at timestamptz not null default now()
);
create index if not exists athena_todos_due on public.athena_todos (remind_at) where done_at is null and pinged_at is null;
create index if not exists athena_todos_mine on public.athena_todos (agent_id) where done_at is null;
create table if not exists public.athena_calls (
  id          uuid primary key default gen_random_uuid(),
  agent_id    uuid not null references public.profiles(id) on delete cascade,
  status      text not null default 'live' check (status in ('live', 'done')),
  provider_id text unique, page jsonb, secs int, micros bigint check (micros >= 0),
  held        bigint not null default 0,                 -- the most it can cost, until it is priced
  final       boolean not null default false,            -- the voice company's own final price
  at          timestamptz not null default now(), ended_at timestamptz
);
create index if not exists athena_calls_mine on public.athena_calls (agent_id, at desc);
create table if not exists public.athena_usage (
  id       bigserial primary key,
  agent_id uuid not null references public.profiles(id) on delete cascade,
  at       timestamptz not null default now(),
  kind     text not null default 'chat' check (kind in ('chat', 'voice')),
  model    text not null, tokens jsonb not null default '{}'::jsonb,
  micros   bigint not null check (micros >= 0),         -- millionths of a dollar
  call_id  uuid unique references public.athena_calls(id) on delete set null
);
create index if not exists athena_usage_mine on public.athena_usage (agent_id, at);
create table if not exists public.athena_line (            -- the voice company's ids, one row
  id boolean primary key default true check (id), llm_id text, agent_id text, voice_id text, updated_at timestamptz not null default now()
);
do $$
declare t text;
begin
  foreach t in array array['athena_people', 'athena_messages', 'athena_actions', 'athena_todos', 'athena_calls', 'athena_usage', 'athena_line'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.athena_usage_id_seq from public, anon, authenticated;

insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select 'athena_todo', array['agent'], 'Reminders you asked Athena for', false, null, true, true, false, true, coalesce((select max(sort) from public.notification_types), 0) + 1, true
 where not exists (select 1 from public.notification_types where type = 'athena_todo');

-- 2. Helpers (nobody runs these directly) -----------------------------------------------------------------------------------
create or replace function public.athena_me() returns public.athena_people
language plpgsql stable security definer set search_path = public as $$
declare a athena_people;
begin
  select * into a from athena_people where agent_id = auth.uid();
  if auth.uid() is null or not coalesce(a.is_on, false) or not exists (select 1 from profiles p where p.id = auth.uid() and p.role::text = 'agent' and p.is_active) then
    raise exception 'Athena isn''t on for you yet' using errcode = '42501';
  end if;
  return a;
end; $$;
create or replace function public.athena_spent(p_agent uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(micros), 0)::bigint from athena_usage
   where agent_id = p_agent and at >= (date_trunc('month', now() at time zone 'America/Chicago')) at time zone 'America/Chicago'
$$;
-- One clock everywhere: the time zone in their Settings, the one their Calendar is shown in. Never the browser's.
create or replace function public.athena_zone(p_agent uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare z text;
begin
  select nullif(timezone, '') into z from profiles where id = p_agent;
  perform now() at time zone z; return coalesce(z, 'America/Chicago');
exception when others then return 'America/Chicago';
end; $$;

-- Talking: what a call that isn't priced yet could still cost, so two calls can never share the same money.
create or replace function public.athena_held(p_agent uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(held), 0)::bigint from athena_calls where agent_id = p_agent and micros is null and at > now() - interval '30 minutes'
$$;

-- 3. What the chat shows this person ----------------------------------------------------------------------------------------
create or replace function public.athena_home() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); a athena_people; msgs jsonb;
begin
  if me is null then raise exception 'Sign in again' using errcode = '42501'; end if;
  select * into a from athena_people where agent_id = me;
  if not coalesce(a.is_on, false) then return jsonb_build_object('on', false); end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'role', m.role, 'text', m.text, 'cards', m.cards, 'at', m.at) order by m.at), '[]'::jsonb) into msgs
    from (select * from athena_messages where agent_id = me and at > now() - interval '30 days' order by at desc limit 40) m;
  return jsonb_build_object('on', true, 'me', me, 'tz', athena_zone(me), 'voice_ok', a.voice_ok, 'voice_on', a.voice_ok and a.voice_on, 'messages', msgs,
    'actions', coalesce((select jsonb_object_agg(x.id, jsonb_build_object('status', x.status, 'undo', x.undo is not null and x.status = 'done')) from athena_actions x
                 where x.agent_id = me and x.id::text in (select c ->> 'action_id' from jsonb_array_elements(msgs) m, jsonb_array_elements(m -> 'cards') c where c ? 'action_id')), '{}'::jsonb)
      || coalesce((select jsonb_object_agg(x.id, jsonb_build_object('status', x.status, 'undo', x.status = 'done')) from team_ai_actions x   -- a leader's Tracker cards
                 where x.leader_id = me and x.id::text in (select c ->> 'action_id' from jsonb_array_elements(msgs) m, jsonb_array_elements(m -> 'cards') c where c ? 'action_id')), '{}'::jsonb),
    'todos', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'text', d.text, 'due', d.due, 'remind', d.remind_at is not null, 'done', d.done_at is not null) order by d.done_at nulls first, d.due nulls last, d.created_at)
                 from athena_todos d where d.agent_id = me and (d.done_at is null or d.done_at > now() - interval '2 days')), '[]'::jsonb),
    'capped', athena_spent(me) >= a.cap_cents::bigint * 10000);
end; $$;

-- 4. They say something. Refused past the month's cap (or a runaway day), before any money is spent. -------------------------
create or replace function public.athena_say(p_text text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a athena_people := athena_me(); me uuid := auth.uid(); t text := btrim(coalesce(p_text, '')); mid uuid; hist jsonb;
begin
  if char_length(t) not between 1 and 2000 then raise exception 'Keep it under 2,000 characters' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('athena:' || me));
  if athena_spent(me) >= a.cap_cents::bigint * 10000 then raise exception 'I''ve hit your limit for this month, so I''m back on the 1st. Everything in Ohvara still works as normal.' using errcode = 'P0001', hint = 'cap'; end if;
  if athena_spent(me) + athena_held(me) >= a.cap_cents::bigint * 10000 then raise exception 'Finish the call we''re on first, then type. If you just hung up, give it a minute' using errcode = 'P0001'; end if;
  if (select count(*) from athena_messages where agent_id = me and role = 'you' and at > now() - interval '1 day') >= 200 then raise exception 'That''s 200 messages in a day. Try again tomorrow' using errcode = 'P0001'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('role', m.role, 'text', m.text, 'cards', m.cards,
           'settled', (select jsonb_object_agg(x.id, x.status) from athena_actions x where x.id::text in (select c ->> 'action_id' from jsonb_array_elements(m.cards) c))) order by m.at), '[]'::jsonb) into hist
    from (select * from athena_messages where agent_id = me and at > now() - interval '12 hours' order by at desc limit 10) m;
  insert into athena_messages (agent_id, role, text) values (me, 'you', t) returning id into mid;
  return jsonb_build_object('id', mid, 'history', hist);
end; $$;

-- 5. Written by the service role (supabase/functions/athena), for the person whose sign-in it just checked ------------------
create or replace function public.athena_post(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare who uuid := (p ->> 'agent_id')::uuid; mid uuid;
begin
  if p ? 'usage' then
    insert into athena_usage (agent_id, kind, model, tokens, micros) values (who, coalesce(p -> 'usage' ->> 'kind', 'chat'), p -> 'usage' ->> 'model', coalesce(p -> 'usage' -> 'tokens', '{}'::jsonb), (p -> 'usage' ->> 'micros')::bigint);
  end if;
  if coalesce(p ->> 'text', '') = '' and jsonb_array_length(coalesce(p -> 'cards', '[]'::jsonb)) = 0 then return null; end if;
  insert into athena_messages (agent_id, role, text, cards) values (who, coalesce(p ->> 'role', 'athena'), left(coalesce(p ->> 'text', ''), 4000), coalesce(p -> 'cards', '[]'::jsonb)) returning id into mid;
  return mid;
end; $$;
-- A card waiting for a tap (status waiting), or something she just did (status done).
create or replace function public.athena_act(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare a athena_actions; st text := coalesce(p ->> 'status', 'waiting');
begin
  if st not in ('waiting', 'done') then raise exception 'waiting or done'; end if;
  insert into athena_actions (agent_id, message_id, kind, status, who, words, lead_id, policy_id, payload, print, undo, settled_at)
  values ((p ->> 'agent_id')::uuid, (p ->> 'message_id')::uuid, p ->> 'kind', st, left(p ->> 'who', 120), left(p ->> 'words', 300), (p ->> 'lead_id')::uuid, (p ->> 'policy_id')::uuid,
          coalesce(p -> 'payload', '{}'::jsonb), p ->> 'print', nullif(p -> 'undo', 'null'::jsonb), case when st = 'done' then now() end) returning * into a;
  -- a newer card about the same thing: the older one can't be tapped any more
  if st = 'waiting' then update athena_actions x set status = 'stale', settled_at = now() where x.agent_id = a.agent_id and x.status = 'waiting' and x.kind = a.kind and x.id <> a.id
      and (a.message_id is null or x.message_id is distinct from a.message_id) and x.lead_id is not distinct from a.lead_id and x.policy_id is not distinct from a.policy_id; end if;
  perform athena_log(a);
  return a.id;
end; $$;
-- One tap runs a card once: the second tap (or a second phone) finds nothing waiting. A card is good for an hour.
create or replace function public.athena_claim(p_agent uuid, p_action uuid, p_undo boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a athena_actions;
begin
  if p_undo then
    update athena_actions set status = 'running', claimed_at = clock_timestamp() where id = p_action and agent_id = p_agent and status = 'done' and undo is not null and settled_at > now() - interval '1 day' returning * into a;
    if a.id is null then raise exception 'That can''t be undone now' using errcode = 'P0001'; end if;
  else
    update athena_actions set status = 'running', claimed_at = clock_timestamp() where id = p_action and agent_id = p_agent and status = 'waiting' and at > now() - interval '1 hour' returning * into a;
    if a.id is null then
      update athena_actions set status = 'stale', settled_at = now() where id = p_action and agent_id = p_agent and status = 'waiting';
      raise exception '%', case when found then 'That card is old. Ask me again and I''ll make a fresh one' else 'That one is already settled' end using errcode = 'P0001';
    end if;
  end if;
  return to_jsonb(a);
end; $$;
-- One line in Activity: "Athena for you". What the button itself just logged about the same person becomes that line.
create or replace function public.athena_log(a public.athena_actions) returns void
language plpgsql security definer set search_path = public as $$
begin
  if a.words is null or a.kind = 'open' then return; end if;
  if a.status = 'undone' then update activity_log set meta = meta || '{"undone":true}' where ref = 'athena:' || a.id; return; end if;
  if a.status <> 'done' then return; end if;
  delete from activity_log l where l.agent_id = a.agent_id and l.kind <> 'athena' and l.at >= coalesce(a.claimed_at, a.at) - interval '15 seconds' and l.at <= now() + interval '5 seconds'
     and l.actor_id = a.agent_id and (l.lead_id = a.lead_id or l.policy_id = a.policy_id);
  perform activity_add('athena', 'athena:' || a.id, now(), coalesce(a.who, 'Your account'), a.words, p_agent => a.agent_id, p_actor => a.agent_id, p_lead => a.lead_id, p_policy => a.policy_id, p_vis => 'agent');
exception when others then raise warning 'athena_log: %', sqlerrm;   -- never in the way of what was done
end; $$;
create or replace function public.athena_settle(p_agent uuid, p_action uuid, p_status text, p_words text default null, p_undo jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare a athena_actions;
begin
  update athena_actions set status = p_status, settled_at = now(), words = coalesce(left(p_words, 300), words), undo = case when p_status = 'done' then coalesce(p_undo, undo) else undo end
   where id = p_action and agent_id = p_agent and status in ('running', 'waiting') returning * into a;
  if a.id is not null then perform athena_log(a); end if;
end; $$;
-- Takes back a note she wrote: that note and nothing else. Refused if it was edited or is gone.
create or replace function public.athena_unnote(p_agent uuid, p_undo jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare ln text := p_undo ->> 'line'; n text; pid uuid := (p_undo ->> 'policy')::uuid;
begin
  if p_undo ? 'event' then
    delete from inbound_events where id = (p_undo ->> 'event')::uuid and kind = 'note' and actor_id = p_agent;
    if not found then raise exception 'That note is already gone' using errcode = 'P0001'; end if;
    return;
  end if;
  select notes into n from policies where id = pid and agent_id = p_agent for update;
  if coalesce(ln, '') = '' or position(E'\n' || ln || E'\n' in E'\n' || coalesce(n, '') || E'\n') = 0 then raise exception 'That note was changed since. Fix it on their page' using errcode = 'P0001'; end if;
  n := E'\n' || n || E'\n';
  n := overlay(n placing E'\n' from length(n) - position(reverse(E'\n' || ln || E'\n') in reverse(n)) - length(ln) for length(ln) + 2);
  update policies set notes = nullif(btrim(n, E'\n'), '') where id = pid;
end; $$;

-- 6. To-dos and reminders ---------------------------------------------------------------------------------------------------
create or replace function public.athena_todo_add(p_text text, p_due text default null, p_remind boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a athena_people := athena_me(); d athena_todos; at_ timestamptz;
begin
  if btrim(coalesce(p_text, '')) = '' then raise exception 'What''s the to-do?' using errcode = 'P0001'; end if;
  if p_due is not null and p_due !~ '^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$' then raise exception 'That needs a date' using errcode = 'P0001'; end if;
  if (select count(*) from athena_todos where agent_id = a.agent_id and done_at is null) >= 200 then raise exception 'Finish a few to-dos first' using errcode = 'P0001'; end if;
  begin
    -- a day with no time reminds at 9 in the morning, their time
    at_ := case when p_remind and p_due is not null then (case when char_length(p_due) = 10 then p_due || 'T09:00' else p_due end)::timestamp at time zone athena_zone(a.agent_id) end;
  exception when others then raise exception 'That isn''t a real date' using errcode = 'P0001'; end;
  if at_ < now() - interval '1 minute' then raise exception 'That time has passed' using errcode = 'P0001'; end if;
  insert into athena_todos (agent_id, text, due, remind_at) values (a.agent_id, left(btrim(p_text), 300), p_due, at_) returning * into d;
  return jsonb_build_object('id', d.id, 'text', d.text, 'due', d.due);
end; $$;
create or replace function public.athena_todo_done(p_id uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  update athena_todos set done_at = case when p_on is true then now() end where id = p_id and agent_id = (athena_me()).agent_id;
  if not found then raise exception 'That to-do is gone' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end; $$;
create or replace function public.athena_todo_drop(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  delete from athena_todos where id = p_id and agent_id = (athena_me()).agent_id;
  return jsonb_build_object('ok', found);
end; $$;
-- Every five minutes, no AI: the reminders that are due. A reminder goes out once.
create or replace function public.athena_remind() returns int
language plpgsql security definer set search_path = public as $$
declare d athena_todos; n int := 0;
begin
  for d in update athena_todos t set pinged_at = now() from athena_people a
            where a.agent_id = t.agent_id and a.is_on and t.remind_at <= now() and t.pinged_at is null and t.done_at is null returning t.* loop
    perform notify(d.agent_id, 'athena_todo', left(d.text, 120), 'You asked Athena to remind you.', '/agent?athena=1', true, 'athena_todo:' || d.id, '{}'::jsonb); n := n + 1;
  end loop;
  return n;
end; $$;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') or to_regnamespace('cron') is not null then
    perform cron.schedule('athena-remind', '*/5 * * * *', 'select public.athena_remind()');
  end if;
end $$;

-- 7. Their own voice switch -------------------------------------------------------------------------------------------------
create or replace function public.athena_voice_set(p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a athena_people := athena_me();
begin
  if p_on and not a.voice_ok then raise exception 'Talking isn''t on for you yet' using errcode = 'P0001'; end if;
  update athena_people set voice_on = coalesce(p_on, false) where agent_id = a.agent_id;
  if p_on is not true then update athena_calls set status = 'done', ended_at = now() where agent_id = a.agent_id and status = 'live'; end if;
  return jsonb_build_object('ok', true);
end; $$;

-- 8. What she reads: only this person's own things, whatever team they lead -------------------------------------------------
create or replace function public.athena_facts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a athena_people := athena_me(); me uuid := auth.uid(); tid uuid; leads_ jsonb; ids uuid[];
begin
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb), array_agg(x.lead_id) into leads_, ids from agent_inbounds() x where exists (select 1 from leads l where l.id = x.lead_id and l.assigned_rep_id = me);
  tid := case when exists (select 1 from agent_teams t where t.id = team_recruit_team() and me in (select team_leaders(t.id))) then team_recruit_team() end;
  return jsonb_build_object('name', (select full_name from profiles where id = me), 'tz', athena_zone(me),
    'products', (select jsonb_build_object('leads', x.has_leads, 'servicing', x.has_servicing) from agent_products(me) x),
    'leads', leads_,
    'events', coalesce((select jsonb_agg(to_jsonb(e)) from (select id, lead_id, kind, state, at, label, detail, actor_name, actor_role, created_at from inbound_events
                 where lead_id = any (ids) and kind in ('booked', 'no_show', 'note', 'text_received', 'va_call', 'transferred') order by at desc limit 4000) e), '[]'::jsonb),
    'hot', coalesce((select jsonb_agg(h) from jsonb_array_elements(to_jsonb(my_hot_leads())) h where (h ->> 'lead_id')::uuid = any (ids)), '[]'::jsonb),
    'clients', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'client_first_name', p.client_first_name, 'client_last_name', p.client_last_name, 'client_phone', p.client_phone, 'carrier_name', p.carrier_name, 'product_name', p.product_name,
                 'state', p.state, 'monthly_premium', p.monthly_premium, 'annual_premium', p.annual_premium, 'status', p.status, 'created_at', p.created_at, 'draft_day', p.draft_day, 'notes', right(p.notes, 1500)) order by p.created_at desc)
                 from policies p where p.agent_id = me and p.archived_at is null), '[]'::jsonb),
    'status', coalesce((select jsonb_agg(to_jsonb(s)) from (select policy_id, stage, next_step, next_date, open_requests from policy_servicing_status where agent_id = me and not coalesce(is_sample, false)) s), '[]'::jsonb),
    'calls', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'policy_id', c.policy_id, 'at', c.at, 'label', c.label) order by c.at) from agent_calendar_calls c where c.agent_id = me and c.cancelled_at is null and c.at > now() - interval '7 days'), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('policy_id', t.policy_id, 'kind', t.kind, 'status', t.status, 'due_at', t.due_at, 'done_at', t.done_at)) from agent_servicing_items(null) t where exists (select 1 from policies p where p.id = t.policy_id and p.agent_id = me)), '[]'::jsonb),
    'blocked', coalesce((select jsonb_agg(day order by day) from agent_blocked_days where agent_id = me and day >= current_date), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('weekday', w.weekday, 'start', w.start_time, 'end', w.end_time) order by w.weekday) from agent_working_hours w where w.agent_id = me), '[]'::jsonb),
    'live', to_jsonb(my_live_transfers()),
    'todos', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'text', d.text, 'due', d.due) order by d.due nulls last) from athena_todos d where d.agent_id = me and d.done_at is null), '[]'::jsonb),
    'team', case when tid is not null then jsonb_build_object('id', tid, 'name', (select name from agent_teams where id = tid), 'tracker', coalesce((select is_on from team_ai where team_id = tid), false), 'cfg', (select cfg from team_ai where team_id = tid)) end,
    'on_team', exists (select 1 from agent_team_members m where m.agent_id = me));
end; $$;
-- Is that time free on their calendar? The same two checks the booking buttons make.
create or replace function public.athena_time_ok(p_at timestamptz, p_lead uuid default null) returns text
language plpgsql stable security definer set search_path = public as $$
declare me uuid := (athena_me()).agent_id;
begin
  return case when p_at < now() + interval '15 minutes' then 'soon' when not agent_in_working_hours(me, p_at) then 'hours' when not agent_gap_ok(me, p_at, p_lead) then 'gap' else 'ok' end;
end; $$;

-- 9. Talking to her: the call reads and notes as the person it is with, only while it is live, only from this list ----------
create or replace function public.athena_call_as(p_call uuid, p_fn text, p_args jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c athena_calls; res jsonb; was text := current_setting('request.jwt.claims', true); was_sub text := current_setting('request.jwt.claim.sub', true);
begin
  select * into c from athena_calls where id = p_call;
  if c.id is null or c.status <> 'live' or c.at < now() - interval '30 minutes' then raise exception 'That call is over' using errcode = 'P0001'; end if;
  if p_fn not in ('athena_facts', 'athena_time_ok', 'my_reactivation_lists', 'my_dialer', 'my_sales', 'my_lead_results', 'my_bills', 'my_campaign_weeks', 'my_notification_list', 'my_agent_settings', 'team_tracker',
                  'add_inbound_note', 'agent_add_client_note', 'athena_todo_add', 'set_notification_mute') then raise exception 'Not while talking' using errcode = '42501'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', c.agent_id, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', c.agent_id::text, true);
  if not ((select x.voice_ok and x.voice_on from athena_me() x)) then raise exception 'That call is over' using errcode = 'P0001'; end if;
  res := case p_fn
    when 'athena_facts' then athena_facts()
    when 'athena_time_ok' then to_jsonb(athena_time_ok((p_args ->> 'p_at')::timestamptz, (p_args ->> 'p_lead')::uuid))
    when 'my_dialer' then to_jsonb(my_dialer())
    when 'my_lead_results' then to_jsonb(my_lead_results())
    when 'my_bills' then to_jsonb(my_bills())
    when 'my_agent_settings' then to_jsonb(my_agent_settings())
    when 'team_tracker' then team_tracker()
    when 'add_inbound_note' then to_jsonb(add_inbound_note((p_args ->> 'p_lead')::uuid, p_args ->> 'p_note'))
    when 'agent_add_client_note' then agent_add_client_note((p_args ->> 'p_policy')::uuid, p_args ->> 'p_note')
    when 'athena_todo_add' then athena_todo_add(p_args ->> 'p_text', p_args ->> 'p_due', (p_args ->> 'p_remind')::boolean)
  end;
  if p_fn = 'my_reactivation_lists' then select to_jsonb(x) into res from my_reactivation_lists() x;
  elsif p_fn = 'my_sales' then select to_jsonb(x) into res from my_sales() x;
  elsif p_fn = 'my_campaign_weeks' then select to_jsonb(x) into res from my_campaign_weeks(coalesce((p_args ->> 'p_weeks')::int, 8)) x;
  elsif p_fn = 'my_notification_list' then select to_jsonb(x) into res from my_notification_list() x;
  elsif p_fn = 'set_notification_mute' then select to_jsonb(x) into res from set_notification_mute(p_args ->> 'p_type', (p_args ->> 'p_muted')::boolean) x; end if;
  perform set_config('request.jwt.claims', coalesce(was, ''), true), set_config('request.jwt.claim.sub', coalesce(was_sub, ''), true);
  return res;
end; $$;
create or replace function public.athena_call_open(p_agent uuid, p_page jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a athena_people; cid uuid; left_ bigint;
begin
  select * into a from athena_people where agent_id = p_agent for update;
  if not coalesce(a.is_on and a.voice_ok and a.voice_on, false) then raise exception 'Turn on talking in her settings first' using errcode = 'P0001'; end if;
  left_ := a.cap_cents::bigint * 10000 - athena_spent(p_agent);
  if left_ >= 200000 and left_ - athena_held(p_agent) < 200000 then raise exception 'Your last call is still closing. Try again in a minute, or type' using errcode = 'P0001'; end if;
  left_ := least(left_ - athena_held(p_agent), 2400000);   -- 20 minutes at most
  if left_ < 200000 then raise exception 'I''ve hit your limit for this month, so I''m back on the 1st. Everything in Ohvara still works as normal.' using errcode = 'P0001', hint = 'cap'; end if;
  update athena_calls set status = 'done', ended_at = now() where agent_id = p_agent and status = 'live';   -- one at a time
  insert into athena_calls (agent_id, page, held) values (p_agent, p_page, left_) returning id into cid;
  return jsonb_build_object('id', cid, 'micros_left', left_, 'line', (select to_jsonb(l) from athena_line l));
end; $$;
create or replace function public.athena_call_get(p_call uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(c) || jsonb_build_object('on', a.is_on and a.voice_ok and a.voice_on,
           'waiting', (select count(*) from athena_actions x where x.agent_id = c.agent_id and x.status = 'waiting' and x.message_id is null and x.at >= c.at))
    from athena_calls c join athena_people a on a.agent_id = c.agent_id where c.id = p_call
$$;
-- The end of a call, told more than once: one line of cost per call. A first price is a guess until the final one replaces it.
create or replace function public.athena_call_done(p_call uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare c athena_calls; m bigint := (p ->> 'micros')::bigint; f boolean := coalesce((p ->> 'final')::boolean, false);
begin
  select * into c from athena_calls where id = p_call for update; if c.id is null then return; end if;
  if p ? 'live' then update athena_calls set provider_id = p ->> 'provider_id' where id = p_call; return; end if;
  if c.final then m := null; end if;
  update athena_calls set status = 'done', ended_at = coalesce(ended_at, now()), provider_id = coalesce(provider_id, p ->> 'provider_id'), secs = coalesce((p ->> 'secs')::int, secs),
         micros = coalesce(m, micros), final = final or (m is not null and f) where id = p_call;
  if m is not null then insert into athena_usage (agent_id, kind, model, micros, call_id) values (c.agent_id, 'voice', 'voice', m, c.id) on conflict (call_id) do update set micros = excluded.micros; end if;
end; $$;
-- Calls without a final price, looked at again before the next one: one still going is ended, one that ended is priced.
create or replace function public.athena_calls_unpaid(p_agent uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'provider_id', provider_id, 'old', coalesce(ended_at, at) < now() - interval '10 minutes')), '[]'::jsonb)
    from (select * from athena_calls where agent_id = p_agent and not final and provider_id is not null and at > now() - interval '30 days' order by at desc limit 10) c
$$;
create or replace function public.athena_line_set(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  insert into athena_line (id) values (true) on conflict do nothing;
  update athena_line set llm_id = coalesce(p ->> 'llm_id', llm_id), agent_id = coalesce(p ->> 'agent_id', agent_id), voice_id = coalesce(p ->> 'voice_id', voice_id), updated_at = now();
  return (select to_jsonb(l) from athena_line l);
end; $$;

-- A client note now also says the exact line it wrote, so Undo can take that line and nothing else back off (as in 297).
create or replace function public.agent_add_client_note(p_policy uuid, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v text := nullif(btrim(coalesce(p_note, '')), ''); ln text;
begin
  if me is null or not exists (select 1 from policies where id = p_policy and agent_id = me) then
    raise exception 'That isn''t your client' using errcode = '42501';
  end if;
  if v is null then raise exception 'Write the note first' using errcode = '22023'; end if;
  if char_length(v) > 1000 then raise exception 'Keep the note under 1,000 characters' using errcode = '22023'; end if;
  ln := to_char(now() at time zone 'America/Chicago', 'Mon FMDD') || ' · ' || v;
  update policies set notes = concat_ws(E'\n', nullif(notes, ''), ln) where id = p_policy;
  return jsonb_build_object('policy', p_policy, 'saved', true, 'line', ln);
end; $$;

-- The first text a campaign sends, as the person getting it reads it (agents can't read the templates themselves).
create or replace function public.athena_first_text(p_agent uuid, p_type text) returns text
language sql stable security definer set search_path = public as $$
  select replace(replace(replace(t.body, '{first}', '[their first name]'), '{agent}', coalesce(nullif(split_part(btrim((select full_name from profiles where id = p_agent)), ' ', 1), ''), 'your agent')), '{link}', '[their booking link]')
    from sms_templates t where t.step = 'd0' and t.lead_type in (p_type, 'any') order by (t.lead_type = p_type) desc limit 1
$$;

-- 10. Admins: on or off for a person, talking, the monthly cap ---------------------------------------------------------------
create or replace function public.athena_set(p_agent uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if not exists (select 1 from profiles where id = p_agent and role::text = 'agent') then raise exception 'Agents only' using errcode = 'P0001'; end if;
  if exists (select 1 from jsonb_object_keys(p) k where k not in ('on', 'voice', 'cap')) or (p ? 'cap' and (p ->> 'cap')::int not between 0 and 5000) then raise exception 'Nothing to save' using errcode = 'P0001'; end if;
  insert into athena_people (agent_id) values (p_agent) on conflict do nothing;
  update athena_people set is_on = coalesce((p ->> 'on')::boolean, is_on), voice_ok = coalesce((p ->> 'voice')::boolean, voice_ok), cap_cents = coalesce((p ->> 'cap')::int, cap_cents),
         updated_at = now(), updated_by = auth.uid() where agent_id = p_agent;
  update athena_calls c set status = 'done', ended_at = now() from athena_people x where x.agent_id = p_agent and c.agent_id = p_agent and c.status = 'live' and not (x.is_on and x.voice_ok);
  return (select jsonb_build_object('on', is_on, 'voice', voice_ok, 'cap', cap_cents, 'spent', round(athena_spent(p_agent) / 10000.0, 1)) from athena_people where agent_id = p_agent);
end; $$;

-- 11. Who may call what ------------------------------------------------------------------------------------------------------
do $$
declare f record; open_ text[] := array['athena_home', 'athena_say', 'athena_todo_add', 'athena_todo_done', 'athena_todo_drop', 'athena_voice_set', 'athena_set', 'athena_facts', 'athena_time_ok'];
begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'athena\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to %s', f.sig, case when f.proname = any (open_) then 'authenticated, service_role' else 'service_role' end);
  end loop;
end $$;
