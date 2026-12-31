-- Undo for 418 (P1281): the question, the call that books itself and the switch are gone; P1250's card is where call sheets are on again.
-- An old policy that came from a deal stays as a plain P1250 row. The booked cancel calls go, because a calendar call needs a client again.
begin;
set local lock_timeout = '4s';
drop trigger if exists old_call_follow on public.old_policies;
drop trigger if exists old_call_deal_follow on public.deals;
drop trigger if exists old_policy_from_sheet_call on public.call_sheets;

do $$
declare f record; r record; d text; n int;
begin
  create temp table p1281 on commit drop as select * from (values
    ('public.my_old_policies()', 'if not call_sheet_is_on(auth.uid()) then return null', 'if not old_policy_on(auth.uid()) then return null', 1, 1),
    ('public.old_policy_json(old_policies)', '''given'', exists (select 1 from policies p where p.id = r.policy_id and p.agent_id <> r.agent_id),', '''lead'', r.lead_id, ''given'', exists (select 1 from policies p where p.id = r.policy_id and p.agent_id <> r.agent_id),', 1, 2),
    ('public.old_policy_json(old_policies)', 'select jsonb_build_object(''id'', r.id,', 'select old_call_json(r) || jsonb_build_object(''id'', r.id,', 1, 3),
    ('public.old_policy_act(uuid,text,jsonb)', 'me uuid := call_sheet_me();', 'me uuid := old_policy_me();', 1, 4),
    ('public.old_policy_act(uuid,text,jsonb)', 'or o.policy_id = r.policy_id or o.sheet_id = r.sheet_id)', 'or o.policy_id = r.policy_id or o.sheet_id = r.sheet_id or o.deal_id = r.deal_id)', 1, 5),
    ('public.old_policy_act(uuid,text,jsonb)', '(o.sheet_id = r.sheet_id or o.policy_id = r.policy_id or o.id = r.id)', '(o.sheet_id = r.sheet_id or o.policy_id = r.policy_id or o.deal_id = r.deal_id or o.id = r.id)', 2, 6),
    ('public.old_policy_act(uuid,text,jsonb)', 'insert into old_policies (agent_id, sheet_id, policy_id, main,', 'insert into old_policies (lead_id, deal_id, want_call, pay_on, best, tz, st, agent_id, sheet_id, policy_id, main,', 1, 7),
    ('public.old_policy_act(uuid,text,jsonb)', 'values (me, r.sheet_id, r.policy_id, false,', 'values (r.lead_id, r.deal_id, r.want_call, r.pay_on, r.best, r.tz, r.st, me, r.sheet_id, r.policy_id, false,', 1, 8),
    ('public.old_policy_act(uuid,text,jsonb)', 'else raise exception ''Unknown'' using errcode = ''22023''; end if;', 'elsif p_act in (''not_yet'', ''no_answer'', ''pick'', ''told'', ''off'') then perform old_call_act(r, p_act, p);
  else raise exception ''Unknown'' using errcode = ''22023''; end if;', 1, 9),
    ('public.deal_submit(uuid,jsonb)', 'perform deal_wa_put(d);', 'perform deal_wa_put(d);
  d := old_call_deal(d, p -> ''old'');', 1, 10),
    ('public.deal_change(uuid,jsonb)', 'return deal_json(d);', 'd := old_call_deal(d, p -> ''old'');
  return deal_json(d);', 1, 11),
    ('public.deal_json(deals)', '''to_service'', d.policy_id is null', '''old'', d.old, ''old_card'', (select old_policy_json(o) from old_policies o where o.deal_id = d.id and o.main order by o.created_at limit 1), ''to_service'', d.policy_id is null', 1, 12),
    ('public.my_deals()', '''servicing'', deal_serves(me),', '''servicing'', deal_serves(me), ''old_on'', old_call_on(me),', 1, 13),
    ('public.call_sheet_sold(uuid,jsonb)', 'return call_sheet_json(s) || jsonb_build_object(''submit'', serv and pid is null);', 'perform old_call_sheet(s.id, p_sale -> ''old'');
  return call_sheet_json(s) || jsonb_build_object(''submit'', serv and pid is null);', 1, 14),
    ('public.athena_facts()', '''policy_id'', c.policy_id, ''at'', c.at, ''label'', c.label)', '''policy_id'', coalesce(c.policy_id, (select o.policy_id from old_policies o where o.id = c.old_id)), ''who'', c.who, ''old'', c.old_id is not null, ''at'', c.at, ''label'', c.label)', 1, 15),
    ('public.admin_clients_alone()', 'and call_sheet_is_on(p.id))', 'and old_policy_on(p.id))', 1, 16),
    ('public.admin_give_old_policy(uuid,uuid)', 'if not call_sheet_is_on(p_agent) or', 'if not old_policy_on(p_agent) or', 1, 17),
    ('public.team_start_with(uuid)', 'if k = ''house'' then', 'insert into old_call_teams (team_id, is_on) values (p_team, true) on conflict do nothing;                       -- P1281
  if k = ''house'' then', 1, 18),
    ('public.admin_whats_new(text)', '(''sheet'', t.call_sheets_on),', '(''sheet'', t.call_sheets_on),
          (''oldcall'', exists (select 1 from old_call_teams z where z.team_id = t.id and z.is_on)),       -- P1281', 1, 19),
    ('public.admin_whats_new(text)', '''same'', s.same_for_all, ''athena'',', '''same'', s.same_for_all, ''oldcall'', s.same_for_all and not exists (select 1 from agent_teams t where t.active and not exists (select 1 from old_call_teams z where z.team_id = t.id and z.is_on)), ''athena'',', 1, 20)
  ) x(fn, was, now, times, k);
  for f in select fn from p1281 group by fn order by min(k) loop
    d := replace(pg_get_functiondef(to_regprocedure(f.fn)), E'\r', '');
    if d is null then raise exception 'P1281 undo: % is missing', f.fn; end if;
    for r in select * from p1281 where fn = f.fn order by k desc loop
      n := (length(d) - length(replace(d, r.now, ''))) / length(r.now);
      if n <> r.times then raise exception 'P1281 undo: % changed since, put it back by hand: %', r.fn, left(r.now, 80); end if;
      d := replace(d, r.now, r.was);
    end loop;
    execute d;
  end loop;
  drop table p1281;
end $$;

CREATE OR REPLACE FUNCTION public.old_policy_settle(p_id uuid, p_mine boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r old_policies; w text;
begin
  select * into r from old_policies where id = p_id for update;
  if r.id is null or r.done_on is not null or r.kept_at is not null then return; end if;
  if old_policy_safe(r) then
    if r.ok_at is null then
      update old_policies set ok_at = now(), bad_told = null, nudged_at = null, updated_at = now() where id = r.id;
      perform old_policy_to_vas(r.id);
      if not p_mine then
        perform old_policy_tell(r, 'OK to cancel ' || old_policy_who(r) || '''s old policy', 'The new one is issued and paid. ' || case when old_policy_ours(r) then 'Our team makes the call.'
          else 'Call ' || coalesce(r.old_car, 'the old carrier') || ' with them on the line.' end, 'ok:' || r.issued_on || ':' || r.paid_on);
      end if;
    end if;
    return;
  end if;
  if r.ok_at is not null then
    update old_policies set ok_at = null, updated_at = now() where id = r.id;
    perform old_policy_from_vas(r.id, 'The new policy isn''t paid');
  end if;
  if r.bad is not null and r.bad is distinct from r.bad_told then
    update old_policies set bad_told = r.bad, updated_at = now() where id = r.id;
    w := case r.bad when 'declined' then 'The new one was declined' when 'withdrawn' then 'The new one was withdrawn' when 'lapsed' then 'The new one lapsed' else 'The new one missed a payment' end;
    if not p_mine then perform old_policy_tell(r, 'Don''t cancel ' || old_policy_who(r) || '''s old policy', w || '. They still need the old one.', 'bad:' || r.bad || ':' || coalesce(r.bad_on, old_policy_day())); end if;
  end if;
end; $function$
;

CREATE OR REPLACE FUNCTION public.old_policy_daily()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r old_policies; n int := 0; today date := old_policy_day();
begin
  for r in select * from old_policies where done_on is null and kept_at is null order by created_at limit 5000 loop
    begin
      if old_policy_safe(r) then
        perform old_policy_to_vas(r.id);                                                                      -- Servicing started after it was OK
        if not old_policy_ours(r) and r.ok_at < now() - interval '3 days' and r.nudged_at is null then
          update old_policies set nudged_at = now() where id = r.id;
          perform old_policy_tell(r, old_policy_who(r) || ' may be paying for two policies', 'The new one is paid. The old ' || coalesce(r.old_car || ' one', 'one') || ' is still open.', 'two'); n := n + 1;
        end if;
      else
        -- a cancel call booked for the next day and a half can't happen yet: let it go, so nobody is marked as missing it
        if old_policy_booked(r) < now() + interval '36 hours' and old_policy_from_vas(r.id, 'The new policy isn''t paid yet') then
          perform old_policy_tell(r, old_policy_who(r) || '''s cancel call is off for now', 'The new policy isn''t paid yet. Our team calls once it is.', 'unbooked:' || today); n := n + 1;
        end if;
        if r.main and r.bad is null and r.asked_at is null and r.ask_on <= today then
          update old_policies set asked_at = now() where id = r.id;
          perform old_policy_tell(r, 'Is ' || old_policy_who(r) || '''s new policy paid yet?', 'Tell us when the first payment clears, so you know when the old one is safe to cancel.', 'ask'); n := n + 1;
        end if;
      end if;
    exception when others then raise warning 'old_policy_daily %: %', r.id, sqlerrm; end;
  end loop;
  -- how long it's kept: the old policy's number and the phone go 90 days after it's settled, everything after 400 days
  update servicing_tasks t set note = replace(t.note, o.old_num, '(removed)') from old_policies o where t.id = o.task_id and o.old_num is not null and o.done_on < today - 90;
  update old_policies set old_num = null, phone = null where (old_num is not null or phone is not null) and (done_on < today - 90 or kept_at < now() - interval '90 days');
  delete from old_policies where created_at < now() - interval '400 days';
  return n;
end; $function$
;

drop function if exists public.old_call_answer(jsonb), public.old_call_preview(jsonb), public.old_call_act(public.old_policies, text, jsonb), public.old_call_json(public.old_policies), public.old_call_sheet_follow(), public.old_call_sheet(uuid, jsonb),
  public.old_call_deal_follow(), public.old_call_deal(public.deals, jsonb), public.old_call_save(uuid, jsonb, jsonb), public.old_call_follow(), public.old_call_fit(uuid, timestamptz), public.old_call_put(uuid, date, timestamptz),
  public.old_call_slot(uuid, date, text, text, text, text, timestamptz), public.old_call_when(timestamptz, text), public.old_call_wanted(public.old_policies), public.old_call_of(public.old_policies), public.old_call_kin(public.old_policies),
  public.old_call_window(text), public.old_call_carrier(text), public.old_call_days(date, int), public.old_call_agent_tz(uuid), public.old_call_zone(text), public.old_policy_me(), public.old_policy_on(uuid), public.old_call_on(uuid);

delete from public.agent_calendar_calls where policy_id is null;
drop index if exists public.agent_calendar_calls_old_idx;
alter table public.agent_calendar_calls drop constraint if exists agent_calendar_calls_whose, drop column if exists old_id, drop column if exists who, drop column if exists tz, drop column if exists moved_at, drop column if exists done_at, drop column if exists off_why;
alter table public.agent_calendar_calls alter column policy_id set not null;
alter table public.deals drop column if exists old;
alter table public.old_policies drop column if exists lead_id, drop column if exists deal_id, drop column if exists want_call, drop column if exists pay_on, drop column if exists best, drop column if exists tz, drop column if exists st,
  drop column if exists moves, drop column if exists misses, drop column if exists pick_why, drop column if exists asked_for, drop column if exists told_at, drop column if exists told_day;
drop table if exists public.old_call_teams;
commit;
