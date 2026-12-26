-- P1271 — Policies that need saving, ready for Saint Imperial. Only functions change; no table, no switch, no row.
--   * No flood on day one: Eterna's page has no status date, so a policy that's already lapsed or lost and was reported over 60 days ago isn't listed the first time.
--   * The 8:40 AM alert says the right thing for Action needed, lapsed and lost.
--   * Action needed never waits, even where a leader makes pending ones wait.
--   * A lost policy (Eterna cancelled it or charged it back) never opens a save call for our VAs, and no leader is asked who tries next.
do $$ begin if to_regprocedure('public.retention_word(text)') is null or to_regprocedure('public.save_to_vas(uuid, uuid)') is null then raise exception 'P1271: needs 389 and 396 first'; end if; end $$;

-- The same rule the screens use (eternaWord in src/lib/doorPolicies1240.js), by Eterna's own word: 'act' = waiting on somebody, 'cancelled' or
-- 'charged' = gone for good. Null = neither. A word is kept to 40 letters, so the last small tag may be cut short.
create or replace function public.save_kind(p_cls text, p_word text) returns text language sql immutable set search_path = public as $$
  select case when h is null or not (r = '' or char_length(p_word) >= 40 and ('action' like r || '%' or 'conservation' like r || '%' or 'chargeback' like r || '%')) then null
              when h = 'uwactionneeded' then case when p_cls = 'underwriting' then 'act' end when p_cls <> 'lapsed' then null when h = 'effrcb' then 'charged' else 'cancelled' end
    from (select h, regexp_replace(substr(w, char_length(h) + 1), '^(action|conservation|chargeback)+', '') r
            from (select w, substring(w from '^(?:effcancell?ed|effrcb|uwactionneeded)') h from (select retention_word(p_word) w) a) b) c $$;
create or replace function public.save_lost(s save_policies) returns boolean language sql immutable set search_path = public as $$
  select coalesce(save_kind(s.cls, s.word) in ('cancelled', 'charged'), false) $$;

-- On the list today? A pending one waits pending_days first, Action needed never does.
create or replace function public.save_open(s save_policies, t save_teams) returns boolean language sql stable set search_path = public as $$
  select s.open_on is not null and s.closed_on is null and (save_rank(s.cls) > 3 or s.holder is not null or door_today() - s.cls_on >= t.pending_days or coalesce(save_kind(s.cls, s.word) = 'act', false)) $$;
-- 0 the agent's turn, 1 a leader should know, 2 a leader picks. Counted from the last thing anyone did, or the day it joined the list. Nobody tries next on a lost one.
create or replace function public.save_level(s save_policies, t save_teams) returns int language sql stable security definer set search_path = public as $$
  select case when save_lost(s) or save_vas(s) or s.offer_to is not null and door_today() - save_day(s.offer_at) < t.leader_days then 0
    when save_owner(s) is null then 2
    else (select case when d >= t.decide_days then 2 when d >= t.leader_days then 1 else 0 end from (select door_today() - greatest(save_day(s.moved_at), case when save_rank(s.cls) <= 3 and save_kind(s.cls, s.word) is distinct from 'act' then s.cls_on + t.pending_days end) d) x) end $$;

do $do$
declare d text; was text; now_ text; f text; i int;
  c constant text[] := array[
    -- what comes in: Eterna's word can change what to do without changing the kind of trouble
    'public.save_apply(uuid, date, uuid, jsonb, uuid)', 'new_ boolean; r jsonb := p_row;', 'new_ boolean; r jsonb := p_row; k0 text; k1 text;',
    'public.save_apply(uuid, date, uuid, jsonb, uuid)', E'  if new_ or s.cls is distinct from c then\n', E'  k0 := save_kind(o.cls, o.word); k1 := save_kind(c, s.word);\n  if new_ or s.cls is distinct from c or k1 = ''act'' and k0 is distinct from ''act'' then\n',
    'public.save_apply(uuid, date, uuid, jsonb, uuid)', 'and s.cls_on < p_day - 60)', 'and least(s.cls_on, case when at_ is null and c = ''lapsed'' then s.sold_on end) < p_day - 60)',
    'public.save_apply(uuid, date, uuid, jsonb, uuid)', E'  end if;\n  if new_ then insert into save_policies', E'  elsif k0 is distinct from k1 then   -- no longer waiting on us, or lost now: the days start again\n    s.moved_at := now(); s.fixed_at := null; s.told_at := null; s.decide_at := null;\n    if k0 = ''act'' then s.cls_on := coalesce(at_, p_day); end if;\n  end if;\n  if new_ then insert into save_policies',
    -- lost, then only lapsed again: now there's something to call about
    'public.save_apply(uuid, date, uuid, jsonb, uuid)', 'elsif new_ or o.cls is distinct from s.cls then perform save_to_vas(s.id);', 'elsif new_ or o.cls is distinct from s.cls or k0 in (''cancelled'', ''charged'') and k1 is null and retention_word(s.word) like ''uwlapsed%'' then perform save_to_vas(s.id);',
    'public.save_to_vas(uuid, uuid)', 'or s.holder is not null or save_stopped(s) then return false;', 'or s.holder is not null or save_stopped(s) or save_lost(s) then return false;',
    'public.save_json(save_policies, save_teams, boolean)', '''can_vas'', s.policy_id is not null and not save_stopped(s)', '''can_vas'', s.policy_id is not null and not save_stopped(s) and not save_lost(s)',
    'public.save_choose(uuid, text, uuid)', E'elsif p_what = ''vas'' then\n', E'elsif p_what = ''vas'' then\n    if save_lost(s) then raise exception ''There’s nothing left to save on this one'' using errcode = ''P0001''; end if;\n',
    -- the 8:40 AM alert: what can still be saved is counted and said first, what's lost is said as lost
    'public.save_daily()', 'count(*) c, (array_agg(save_who(x.s) || case (x.s).cls when ''lapsed''', 'count(*) filter (where not save_lost(x.s)) c, count(*) filter (where save_lost(x.s)) l, (array_agg(save_who(x.s) || case coalesce(save_kind((x.s).cls, (x.s).word), (x.s).cls) when ''act'' then '' needs action in Eterna'' when ''cancelled'' then '' was cancelled'' when ''charged'' then '' was charged back'' when ''lapsed''',
    'public.save_daily()', 'order by save_rank((x.s).cls) desc, (x.s).ap desc nulls last))[1] w', 'order by case when save_lost(x.s) then 0.5 when save_kind((x.s).cls, (x.s).word) = ''act'' then 3.5 else save_rank((x.s).cls) end desc, (x.s).ap desc nulls last))[1] w',
    'public.save_daily()', 'case when r.c = 1 then ''1 policy needs saving'' else r.c || '' policies need saving'' end, r.w || case when r.c > 1 then '', and '' || (r.c - 1) || '' more.'' else ''.'' end,',
      'case when r.c = 0 and r.l = 1 then ''1 policy was lost'' when r.c = 0 then r.l || '' policies were lost'' when r.c = 1 then ''1 policy needs saving'' else r.c || '' policies need saving'' end,' || E'\n        ' ||
      'case when r.c = 0 then r.w || case when r.l > 1 then '', and '' || (r.l - 1) || '' more. There’s nothing to save, so take them off your list.'' else ''. There’s nothing to save, so take it off your list.'' end' || E'\n             ' ||
      'else r.w || case when r.c > 1 then '', and '' || (r.c - 1) || '' more.'' else ''.'' end || case when r.l = 1 then '' 1 other was lost.'' when r.l > 1 then '' '' || r.l || '' others were lost.'' else '''' end end,'];
begin
  for i in 1 .. array_length(c, 1) / 3 loop
    f := c[i * 3 - 2]; was := c[i * 3 - 1]; now_ := c[i * 3];
    d := replace(pg_get_functiondef(f::regprocedure), E'\r', '');
    continue when position(now_ in d) > 0;
    if position(was in d) = 0 then raise exception 'P1271: % changed since this was written: %', f, was; end if;
    execute replace(d, was, now_);
  end loop;
end $do$;
revoke all on function public.save_kind(text, text), public.save_lost(save_policies) from public, anon, authenticated;
grant execute on function public.save_kind(text, text), public.save_lost(save_policies) to service_role;
