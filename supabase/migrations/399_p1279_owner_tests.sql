-- P1279 — Tests that need you: one tap by the person who owns the test, and Ohvara checks the rest. Add-only.
--   * owner_test_setup says whose test it is, the one phone it may ring (their own verified cell) and the made-up lead it calls. Nobody is in it
--     until a row is written by hand, so for every other admin the page says so and nothing can ring.
--   * The first test is the real Call button (P1190): the same functions, the same webhooks, the same records. Test Agent's account is a sample
--     account and the Call button refuses those, so one line of deedstone_call_begin lets this test through. Only owner_test_begin can say it's one.
--   * How to add the next test: the vault, "Robot Tester P1248", part "Tests that need Brayden".

-- 1. Whose test, which phone, and what happened: no policies, no direct rights ---------------------------------------------------
create table if not exists public.owner_test_setup (
  test_key   text not null check (test_key ~ '^[a-z][a-z_]{1,39}$'),
  admin_id   uuid not null references public.profiles(id) on delete cascade,
  cell       text not null check (cell ~ '^\+1[0-9]{10}$'),   -- their own phone, typed in by nobody: copied from the verified one
  agent_id   uuid references public.profiles(id) on delete cascade,
  lead_id    uuid references public.leads(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (test_key, admin_id)
);
create table if not exists public.owner_test_runs (
  id          uuid primary key default gen_random_uuid(),
  test_key    text not null,
  admin_id    uuid not null references public.profiles(id) on delete cascade,
  call_id     uuid,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  result      text check (result in ('works', 'broke', 'not_done')),   -- not_done: nothing is wrong, the test just didn't get to its end
  why         text,
  checks      jsonb not null default '{}'::jsonb,
  heard       boolean,                                                  -- the one question a machine can't answer
  heard_at    timestamptz
);
create index if not exists owner_test_runs_last on public.owner_test_runs (admin_id, test_key, started_at desc);
create unique index if not exists owner_test_runs_one_open on public.owner_test_runs (test_key) where finished_at is null;   -- one at a time
alter table public.owner_test_setup enable row level security;
alter table public.owner_test_runs enable row level security;
revoke all on public.owner_test_setup, public.owner_test_runs from public, anon, authenticated;

-- 2. The Call button lets this one test through ----------------------------------------------------------------------------------
do $do$
declare d text; was text := 'if coalesce(me.is_demo, false) then return';
begin
  d := replace(pg_get_functiondef('public.deedstone_call_begin(uuid, uuid, uuid)'::regprocedure), E'\r', '');
  if position('ohvara.owner_test' in d) = 0 then
    if position(was in d) = 0 then raise exception 'P1279: deedstone_call_begin changed since this was written'; end if;
    execute replace(d, was, 'if coalesce(me.is_demo, false) and coalesce(current_setting(''ohvara.owner_test'', true), '''') <> ''on'' then return');
  end if;
end $do$;

-- 3. How a test call went, from Ohvara's own records -----------------------------------------------------------------------------
-- Closes the run once the call is over, or once it's clear the phone company never told us. Gives back the run.
create or replace function public.owner_test_settle(p_run uuid) returns public.owner_test_runs
language plpgsql volatile security definer set search_path = public as $$
declare r owner_test_runs; c deedstone_calls; k jsonb; res text; reason text; kept boolean; old_sub text; old_claims text; late boolean;
begin
  select * into r from owner_test_runs where id = p_run for update;
  if r.id is null or r.finished_at is not null then return r; end if;
  select * into c from deedstone_calls where id = r.call_id;
  if c.id is null then
    update owner_test_runs set finished_at = now(), result = 'broke', why = 'gone' where id = p_run returning * into r;
    return r;
  end if;
  late := case c.status when 'calling_agent' then c.created_at < now() - interval '90 seconds'
                        when 'agent_on' then coalesce(c.agent_on_at, c.created_at) < now() - interval '90 seconds'
                        when 'calling_client' then coalesce(c.agent_on_at, c.created_at) < now() - interval '2 minutes'
                        when 'live' then coalesce(c.connected_at, c.created_at) < now() - interval '6 minutes' else false end;
  if c.status = 'ended' and c.connected_at is not null and c.outcome is null then
    -- its result, saved the way the pop-up saves it: as the call's own agent. It also keeps that pop-up from waiting for Test Agent
    old_sub := current_setting('request.jwt.claim.sub', true); old_claims := current_setting('request.jwt.claims', true);
    perform set_config('request.jwt.claim.sub', c.agent_id::text, true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', c.agent_id, 'role', 'authenticated')::text, true);
    begin perform my_call_outcome(c.id, 'follow_up'); exception when others then raise warning 'owner_test_settle: %', sqlerrm; end;
    perform set_config('request.jwt.claim.sub', coalesce(old_sub, ''), true);
    perform set_config('request.jwt.claims', coalesce(old_claims, ''), true);
    select * into c from deedstone_calls where id = r.call_id;
  end if;
  kept := c.status = 'ended' and c.talk_secs is not null and exists (
    select 1 from inbound_events e where e.lead_id = c.lead_id and e.kind = 'agent_call' and e.detail ->> 'call_id' = c.id::text and e.detail ->> 'connected' = 'true');
  k := jsonb_build_object('rang', c.agent_on_at is not null or coalesce(c.end_reason, '') = 'agent_no_answer', 'pressed', c.conference is not null,
                          'connected', c.connected_at is not null, 'saved', kept, 'result', c.connected_at is not null and c.outcome is not null, 'secs', c.talk_secs);
  if c.status <> 'ended' and not late then
    update owner_test_runs set checks = k where id = p_run and checks is distinct from k returning * into r;
    if r.id is null then select * into r from owner_test_runs where id = p_run; end if;
    return r;
  end if;
  if c.status <> 'ended' then res := 'broke'; reason := 'no_word_' || c.status;
  elsif c.connected_at is not null then
    res := case when kept and c.outcome is not null then 'works' else 'broke' end;
    reason := case when not kept then 'not_saved' when c.outcome is null then 'result_not_saved' end;
  elsif c.conference is not null then   -- 1 was pressed, the robot never came on
    res := case when c.end_reason = 'agent_hung_up' then 'not_done' else 'broke' end; reason := coalesce(c.end_reason, 'ended');
  elsif c.end_reason like 'predial%' or c.end_reason in ('ring_failed', 'agent_failed') then res := 'broke'; reason := c.end_reason;
  elsif c.agent_on_at is not null then res := 'not_done'; reason := case when c.end_reason = 'agent_cancelled' then c.end_reason else 'no_press' end;
  else res := 'not_done'; reason := coalesce(c.end_reason, 'agent_no_answer'); end if;
  update owner_test_runs set finished_at = now(), result = res, why = reason, checks = k where id = p_run returning * into r;
  return r;
end;
$$;
revoke all on function public.owner_test_settle(uuid) from public, anon, authenticated;

-- 4. I'm ready: fulfillment-call only (the service role) -------------------------------------------------------------------------
-- What it would ring and call, before anything does. The function asks the phone company if that number is still Ohvara's.
create or replace function public.owner_test_target(p_admin uuid, p_test text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s owner_test_setup; dl text; l leads;
begin
  if not exists (select 1 from profiles where id = p_admin and role = 'admin' and is_active and deleted_at is null) then return jsonb_build_object('ok', false, 'reason', 'not_admin'); end if;
  select * into s from owner_test_setup where test_key = p_test and admin_id = p_admin;
  if s.admin_id is null then return jsonb_build_object('ok', false, 'reason', 'not_set_up'); end if;
  select call_phone into dl from deedstone_agent_lines where agent_id = s.agent_id;
  if dl is distinct from s.cell then return jsonb_build_object('ok', false, 'reason', 'cell_changed'); end if;
  select * into l from leads where id = s.lead_id and assigned_rep_id = s.agent_id;
  if l.id is null or sms_e164(l.phone) is null then return jsonb_build_object('ok', false, 'reason', 'no_robot'); end if;
  if sms_e164(l.phone) = s.cell then return jsonb_build_object('ok', false, 'reason', 'no_robot'); end if;
  return jsonb_build_object('ok', true, 'robot', sms_e164(l.phone));
end;
$$;
-- Starts one. A second tap while one is going gets that one back (already), never a second call.
create or replace function public.owner_test_begin(p_admin uuid, p_test text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare t jsonb; s owner_test_setup; r owner_test_runs; b jsonb; st text;
begin
  perform pg_advisory_xact_lock(hashtext('owner_test'));
  t := owner_test_target(p_admin, p_test);
  if not (t ->> 'ok')::boolean then return t; end if;
  select * into s from owner_test_setup where test_key = p_test and admin_id = p_admin;
  select * into r from owner_test_runs where test_key = p_test and finished_at is null;
  if r.id is not null then
    r := owner_test_settle(r.id);
    if r.finished_at is null then
      if r.admin_id <> p_admin then return jsonb_build_object('ok', false, 'reason', 'busy'); end if;
      return jsonb_build_object('ok', true, 'already', true, 'run_id', r.id, 'call_id', r.call_id);
    end if;
  end if;
  -- The robot isn't a person and lives nowhere, so it counts as living in a state where calling is allowed right now. Texas first, as it is.
  select x.state into st from state_call_rules x where x.max_attempts_24h is null and call_window_ok(x, now()) order by x.state <> 'TX', x.state limit 1;
  if st is not null then update leads set state = st where id = s.lead_id and state is distinct from st; end if;
  perform set_config('ohvara.owner_test', 'on', true);
  b := deedstone_call_begin(s.agent_id, s.lead_id, null);
  perform set_config('ohvara.owner_test', '', true);
  if not coalesce((b ->> 'ok')::boolean, false) then return b; end if;
  if b ->> 'agent_phone' is distinct from s.cell then raise exception 'owner_test_begin: not their own phone' using errcode = '42501'; end if;
  insert into owner_test_runs (test_key, admin_id, call_id) values (p_test, p_admin, (b ->> 'call_id')::uuid) returning * into r;
  return b || jsonb_build_object('run_id', r.id);
end;
$$;
revoke all on function public.owner_test_target(uuid, text), public.owner_test_begin(uuid, text) from public, anon, authenticated;
grant execute on function public.owner_test_target(uuid, text), public.owner_test_begin(uuid, text) to service_role;

-- 5. The page --------------------------------------------------------------------------------------------------------------------
create or replace function public.owner_tests() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); r owner_test_runs; out_ jsonb := '[]'::jsonb; s record; step text; live record;
begin
  if not is_admin() then raise exception 'Only admins can open this' using errcode = '42501'; end if;
  for s in select * from owner_test_setup where admin_id = me order by created_at loop
    r := null; step := null; live := null;
    select * into r from owner_test_runs where admin_id = me and test_key = s.test_key order by started_at desc limit 1;
    if r.id is not null and r.finished_at is null then
      r := owner_test_settle(r.id);
      select c.status, c.connected_at into live from deedstone_calls c where c.id = r.call_id;
      step := live.status;
    end if;
    out_ := out_ || jsonb_build_array(jsonb_build_object('key', s.test_key, 'cell', right(s.cell, 4), 'run', case when r.id is not null then
      jsonb_build_object('id', r.id, 'at', r.started_at, 'open', r.finished_at is null, 'step', step, 'result', r.result, 'why', r.why, 'checks', r.checks, 'heard', r.heard) end));
  end loop;
  return jsonb_build_object('tests', out_);
end;
$$;
create or replace function public.owner_test_heard(p_run uuid, p_heard boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Only admins can open this' using errcode = '42501'; end if;
  if p_heard is null then raise exception 'Pick yes or no' using errcode = '22023'; end if;
  update owner_test_runs set heard = p_heard, heard_at = now() where id = p_run and admin_id = auth.uid() and result = 'works';
  if not found then raise exception 'That test isn''t yours, or it isn''t finished' using errcode = '42501'; end if;
  return owner_tests();
end;
$$;
revoke all on function public.owner_tests(), public.owner_test_heard(uuid, boolean) from public, anon;
grant execute on function public.owner_tests(), public.owner_test_heard(uuid, boolean) to authenticated;

-- 6. An account that's deleted takes its test with it: the phone number first of all (P1260's rule) -------------------------------
create or replace function public.owner_test_account_gone() returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from owner_test_setup where admin_id = new.id or agent_id = new.id;
  delete from owner_test_runs where admin_id = new.id;
  return null;
end; $$;
revoke all on function public.owner_test_account_gone() from public, anon, authenticated;
drop trigger if exists owner_test_account_gone on public.profiles;
create trigger owner_test_account_gone after update of deleted_at on public.profiles for each row
  when (old.deleted_at is null and new.deleted_at is not null) execute function public.owner_test_account_gone();
