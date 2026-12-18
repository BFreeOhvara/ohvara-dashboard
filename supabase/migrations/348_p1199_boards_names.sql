-- 348_p1199_boards_names (P1199, Dec 18) — Deal bot: daily / weekly / monthly leaderboard posts, the leaders' "unnamed
-- number" alert with an Add name button, and a leaders' roster.
--   * team_wa_senders.named_via ('self' = the agent named themselves by message or the /name page; 'leader' = a leader
--     named them from Discord or the Team page) + named_by_name (the leader's name). A trigger fills both whenever the
--     name changes, so the older name functions (345/346/347) need no change. team_wa_leader_name marks itself 'leader'.
--   * team_win_json adds 'sender', 'named', 'ends' (service role only; the bot uses them for the unnamed alert).
--   * team_wa_people adds named_via, named_by_name, deals_month, ap_month (this month in Central time).
--   * team_board_range(team, from, to, limit): ranked rows (agents count every sale once, as team_board) + team total.
--     A number with no name and no agent shows as "Unnamed (•••-1234)".
-- Service role only. Re-runnable. Data change: backfills named_via on already-named rows.

begin;

alter table public.team_wa_senders add column if not exists named_via text;
alter table public.team_wa_senders add column if not exists named_by_name text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'team_wa_senders_named_via_check') then
    alter table public.team_wa_senders add constraint team_wa_senders_named_via_check
      check (named_via is null or named_via in ('self', 'leader'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'team_wa_senders_named_by_name_check') then
    alter table public.team_wa_senders add constraint team_wa_senders_named_by_name_check
      check (named_by_name is null or length(named_by_name) <= 80);
  end if;
end $$;

update public.team_wa_senders
   set named_via = case when named_by is not null then 'leader' else 'self' end,
       named_by_name = case when named_by is not null then (select full_name from profiles p where p.id = named_by) end
 where nullif(btrim(real_name), '') is not null and named_via is null;

-- Who named it: a leader (Discord sets ohvara.named_via for its own transaction; the Team page sets named_by) or the
-- agent themselves. Clearing the name clears both.
create or replace function public.team_wa_senders_named_via() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.real_name is not distinct from old.real_name then return new; end if;
  if nullif(btrim(new.real_name), '') is null then
    new.named_via := null; new.named_by_name := null;
  elsif coalesce(current_setting('ohvara.named_via', true), '') = 'leader' then
    new.named_via := 'leader';
    new.named_by_name := left(nullif(btrim(current_setting('ohvara.named_by_name', true)), ''), 80);
  elsif new.named_by is not null then
    new.named_via := 'leader';
    new.named_by_name := (select left(full_name, 80) from profiles p where p.id = new.named_by);
  else
    new.named_via := 'self'; new.named_by_name := null;
  end if;
  return new;
end; $$;
revoke all on function public.team_wa_senders_named_via() from public, anon, authenticated;
drop trigger if exists team_wa_senders_named_via on public.team_wa_senders;
create trigger team_wa_senders_named_via before insert or update of real_name on public.team_wa_senders
  for each row execute function public.team_wa_senders_named_via();

-- 345's leader rename, now marked as a leader's (named_by_name = their Discord name).
create or replace function public.team_wa_leader_name(p_team uuid, p_sender text, p_name text, p_by text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare tid uuid := team_bot_team(p_team); old text;
        nm text := nullif(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), '');
begin
  if tid is null then raise exception 'No team' using errcode = 'P0001'; end if;
  if nm is not null and (length(nm) < 2 or length(nm) > 60 or nm !~ '[[:alpha:]]') then
    raise exception 'Type their name (2 to 60 letters)' using errcode = '22023';
  end if;
  select real_name into old from team_wa_senders where team_id = tid and sender_key = p_sender for update;
  if not found then raise exception 'That WhatsApp number isn''t on the team' using errcode = 'P0001'; end if;
  perform set_config('ohvara.named_via', 'leader', true);
  perform set_config('ohvara.named_by_name', coalesce(left(p_by, 80), ''), true);
  update team_wa_senders set real_name = nm, named_by = null, named_at = case when nm is null then null else now() end
   where team_id = tid and sender_key = p_sender;
  perform set_config('ohvara.named_via', '', true);
  perform set_config('ohvara.named_by_name', '', true);
  return jsonb_build_object('ok', true, 'name', nm, 'old', old, 'by', left(p_by, 80));
end; $$;

-- 344's win, plus who sent it (number key, named yes/no, last 4) for the bot's unnamed alert.
create or replace function public.team_win_json(w team_wins) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', w.id, 'msg', w.source_msg_id,
           'name', coalesce((select team_short_name(p.full_name) from profiles p where p.id = a.agent),
                            (select team_sender_label(s, true) from team_wa_senders s where s.team_id = w.team_id and s.sender_key = w.sender_key),
                            'Someone'),
           'matched', a.agent is not null, 'carrier', w.carrier, 'product', w.product, 'ap', w.ap, 'draft', w.draft_date,
           'posted_at', w.posted_at, 'discord_message_id', w.discord_message_id, 'discord_state', w.discord_state,
           'deleted', w.deleted_at is not null,
           'sender', w.sender_key,
           'named', exists (select 1 from team_wa_senders s where s.team_id = w.team_id and s.sender_key = w.sender_key
                                                          and nullif(btrim(s.real_name), '') is not null),
           'ends', case when w.sender_key like '+%' then right(w.sender_key, 4) end)
    from (select team_sender_agent(w.team_id, w.sender_key) agent) a
$$;

-- 345's list, plus who named them and this month's deals (Central time).
create or replace function public.team_wa_people(p_team uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with mo as (select (date_trunc('month', now() at time zone 'America/Chicago'))::timestamp at time zone 'America/Chicago' s)
  select coalesce(jsonb_agg(x order by x->>'last_at' desc), '[]'::jsonb) from (
    select jsonb_build_object(
             'sender_key', s.sender_key, 'wa_name', s.wa_name, 'real_name', nullif(btrim(s.real_name), ''),
             'named', nullif(btrim(s.real_name), '') is not null, 'agent', p.full_name,
             'named_via', s.named_via, 'named_by_name', s.named_by_name,
             'ends', case when s.sender_key like '+%' then right(s.sender_key, 4) end,
             'deals', coalesce(w.n, 0), 'ap', coalesce(w.ap, 0),
             'deals_month', coalesce(w.n_mo, 0), 'ap_month', coalesce(w.ap_mo, 0), 'last_at', s.last_at) x
      from team_wa_senders s
      cross join mo
      cross join lateral (select team_sender_agent(s.team_id, s.sender_key) a) ag
      left join profiles p on p.id = ag.a
      left join lateral (select count(*) n, sum(t.ap) ap,
                                count(*) filter (where t.posted_at >= mo.s) n_mo, sum(t.ap) filter (where t.posted_at >= mo.s) ap_mo
                           from team_wins t
                          where t.team_id = s.team_id and t.sender_key = s.sender_key and t.deleted_at is null) w on true
     where s.team_id = team_bot_team(p_team)) z
$$;

-- One leaderboard for any window [from, to): rank, name, AP, deals (top p_limit) + the team total. Same counting as
-- team_board (343): agents' portal + WhatsApp sales once; other numbers by their name, or "Unnamed (•••-1234)".
create or replace function public.team_board_range(p_team uuid, p_from timestamptz, p_to timestamptz, p_limit int)
returns jsonb
language sql stable security definer set search_path = public as $$
  with tid as (select team_bot_team(p_team) id),
  a as (
    select 'a:' || s.agent k, team_short_name(max(p.full_name)) name, coalesce(sum(s.ap), 0) ap, count(*) deals, false unnamed
      from tid cross join lateral team_sales_all(tid.id) s join profiles p on p.id = s.agent
     where s.at >= p_from and s.at < p_to group by s.agent
    union all
    select 'w:' || d.sender_key,
           max(case when nullif(btrim(x.real_name), '') is not null then team_sender_label(x, true)
                    when d.sender_key like '+%' then 'Unnamed (•••-' || right(d.sender_key, 4) || ')'
                    else 'Unnamed (hidden number)' end),
           coalesce(sum(d.ap), 0), count(*), bool_and(nullif(btrim(x.real_name), '') is null)
      from tid cross join lateral team_sender_deals(tid.id) d join team_wa_senders x on x.team_id = tid.id and x.sender_key = d.sender_key
     where d.at >= p_from and d.at < p_to group by d.sender_key),
  r as (select a.*, row_number() over (order by a.ap desc, a.deals desc, a.name, a.k) rk from a where a.ap > 0)
  select jsonb_build_object(
    'team', (select t.name from agent_teams t, tid where t.id = tid.id),
    'from', p_from, 'to', p_to,
    'total', jsonb_build_object('ap', coalesce((select sum(ap) from r), 0), 'deals', coalesce((select sum(deals) from r), 0),
                                'people', (select count(*) from r)),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('rank', r.rk, 'name', r.name, 'ap', r.ap, 'deals', r.deals, 'unnamed', r.unnamed)
                                       order by r.rk)
                        from r where r.rk <= greatest(1, least(coalesce(p_limit, 10), 50))), '[]'::jsonb))
$$;

-- The #wins posts on Discord now (live, last p_days days, oldest first): the bot re-posts them once with the logo.
create or replace function public.team_bot_posted_wins(p_team uuid, p_days int) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(team_win_json(w) order by w.posted_at), '[]'::jsonb)
    from team_wins w
   where w.team_id = team_bot_team(p_team) and w.deleted_at is null and w.discord_state = 'posted'
     and w.discord_message_id is not null and w.posted_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 60), 365)))
$$;
revoke all on function public.team_bot_posted_wins(uuid, int) from public, anon, authenticated;
grant execute on function public.team_bot_posted_wins(uuid, int) to service_role;

revoke all on function public.team_wa_leader_name(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.team_wa_leader_name(uuid, text, text, text) to service_role;
revoke all on function public.team_win_json(public.team_wins) from public, anon, authenticated;
grant execute on function public.team_win_json(public.team_wins) to service_role;
revoke all on function public.team_wa_people(uuid) from public, anon, authenticated;
grant execute on function public.team_wa_people(uuid) to service_role;
revoke all on function public.team_board_range(uuid, timestamptz, timestamptz, int) from public, anon, authenticated;
grant execute on function public.team_board_range(uuid, timestamptz, timestamptz, int) to service_role;

commit;
