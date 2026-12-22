-- 359_p1227_deal_post_words (P1227, Dec 21) — Deal bot: keep a deal post's own words for 60 days, and let the leaderboard
-- posts already on Discord correct themselves.
--   * team_win_posts: the words of WhatsApp posts the bot read as DEALS (never the rest of the chat). RLS on with no
--     policy and no grants: only the bot reads it, and it only quotes a post in the leaders' Discord channel.
--     Deleted after 60 days, when the post is deleted, or when every deal of the post is gone.
--   * team_post_save / team_post_get / team_posts_blank / team_posts_purge: the bot's calls.
--   * team_board_days: one fingerprint per Central day of every counted sale, so the bot sees which posted boards changed.
--   * team_sales_all: a sale logged in both WhatsApp and the portal now sits on the day it was POSTED in WhatsApp (was the
--     portal time). Same sales, same AP, still counted once.
-- Service role only. Re-runnable. No change to existing rows.

begin;

create table if not exists public.team_win_posts (
  msg_id      text primary key check (length(msg_id) between 1 and 120),
  team_id     uuid not null references public.agent_teams(id) on delete cascade,
  sender_key  text not null check (length(sender_key) <= 80),
  sender_name text check (length(sender_name) <= 60),
  body        text not null check (length(body) between 1 and 2000),
  edited      boolean not null default false,
  posted_at   timestamptz not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists team_win_posts_posted on public.team_win_posts (posted_at);
alter table public.team_win_posts enable row level security;
revoke all on public.team_win_posts from public, anon, authenticated;

-- Save a deal post's words (an edit replaces them and keeps the day it was posted). No words = forget them.
create or replace function public.team_post_save(p_team uuid, p_msg text, p_sender text, p_sender_name text,
                                                 p_posted_at timestamptz, p_body text, p_edited boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare tid uuid := team_bot_team(p_team); b text := left(nullif(btrim(p_body), ''), 2000);
begin
  if b is null then delete from team_win_posts where msg_id = p_msg; return; end if;
  if tid is null then raise exception 'No team' using errcode = 'P0001'; end if;
  insert into team_win_posts (msg_id, team_id, sender_key, sender_name, body, edited, posted_at)
  values (p_msg, tid, p_sender, left(nullif(btrim(p_sender_name), ''), 60), b, coalesce(p_edited, false), coalesce(p_posted_at, now()))
  on conflict (msg_id) do update
    set body = excluded.body, edited = team_win_posts.edited or excluded.edited, updated_at = now(),
        sender_name = coalesce(excluded.sender_name, team_win_posts.sender_name);
end; $$;

-- One post: its words (null once they're gone), who posted it now (a number that was moved to a new one, 347, counts as
-- the new one), when it was first posted, and its live deals in order. Null when the bot knows nothing about it.
create or replace function public.team_post_get(p_team uuid, p_msg text) returns jsonb
language sql stable security definer set search_path = public as $$
  with w as (select t.*, substr(t.source_msg_id, length(p_msg) + 2)::int n from team_wins t
              where t.team_id = team_bot_team(p_team) and t.source = 'whatsapp' and left(t.source_msg_id, length(p_msg) + 1) = p_msg || '#'
                and substr(t.source_msg_id, length(p_msg) + 2) ~ '^[0-9]{1,3}$'),
  p as (select * from team_win_posts x where x.team_id = team_bot_team(p_team) and x.msg_id = p_msg and x.posted_at > now() - interval '60 days')
  select case when exists (select 1 from w) or exists (select 1 from p) then jsonb_build_object(
    'msg', p_msg, 'body', (select body from p), 'edited', coalesce((select edited from p), false),
    'sender', coalesce((select sender_key from w order by n limit 1), (select sender_key from p)),
    'sender_name', (select sender_name from p),
    'posted_at', coalesce((select min(posted_at) from w), (select posted_at from p)),
    'wins', coalesce((select jsonb_agg(team_win_json(t) || jsonb_build_object('n', w.n) order by w.n)
                        from w join team_wins t on t.id = w.id where w.deleted_at is null), '[]'::jsonb)) end
$$;

-- Posts that still need reading again: a live deal with no carrier, or a leaders' question still open. Last 60 days.
create or replace function public.team_posts_blank(p_team uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(m order by m), '[]'::jsonb) from (
    select regexp_replace(w.source_msg_id, '#[0-9]{1,3}$', '') m from team_wins w
     where w.team_id = team_bot_team(p_team) and w.source = 'whatsapp' and w.deleted_at is null and w.carrier is null
       and w.posted_at > now() - interval '60 days'
    union
    select substr(s.key, 9) from team_bot_state s
     where s.key like 'confirm:%' and (s.value->>'open') = 'true' and s.updated_at > now() - interval '60 days') x
$$;

-- Forget words older than p_days, and words of posts whose deals are all gone. Returns the posts forgotten.
create or replace function public.team_posts_purge(p_days int default 60) returns jsonb
language sql volatile security definer set search_path = public as $$
  with gone as (
    delete from team_win_posts p
     where p.posted_at < now() - make_interval(days => greatest(1, least(coalesce(p_days, 60), 61)))
        or (exists (select 1 from team_wins w where w.source = 'whatsapp' and left(w.source_msg_id, length(p.msg_id) + 1) = p.msg_id || '#')
            and not exists (select 1 from team_wins w where w.source = 'whatsapp' and w.deleted_at is null
                                                       and left(w.source_msg_id, length(p.msg_id) + 1) = p.msg_id || '#'))
    returning p.msg_id)
  select coalesce(jsonb_agg(msg_id), '[]'::jsonb) from gone
$$;

-- 343's sales, now dated by the WhatsApp post when there is one (coalesce(w.at, p.at)); nothing else changed.
create or replace function public.team_sales_all(p_team uuid)
returns table (agent uuid, at timestamptz, ap numeric, carrier text, product text, sources text[], win_id uuid)
language sql stable security definer set search_path = public as $$
  with p as (
    select 'L' || l.id pid, l.assigned_rep_id agent, coalesce(l.outcome_at, l.created_at) at, l.sale_ap ap,
           nullif(btrim(l.sale_carrier), '') carrier, nullif(btrim(l.sale_product), '') product
      from leads l join agent_team_members m on m.agent_id = l.assigned_rep_id and m.team_id = p_team
     where l.outcome = 'sold' and l.lead_type <> 'cancellation'
    union all
    select 'P' || c.id, c.agent_id, c.created_at, c.sale_ap, nullif(btrim(c.carrier_name), ''), nullif(btrim(coalesce(c.sale_product, c.product_name)), '')
      from policies c join agent_team_members m on m.agent_id = c.agent_id and m.team_id = p_team
     where c.sale_ap is not null and c.archived_at is null and c.status::text not in ('Follow-up', 'Not Interested', 'Not Approved')),
  w as (select r.id, r.agent, r.at, r.ap, r.carrier, r.product from team_wins_resolved(p_team) r where r.agent is not null),
  cand as (
    select w.id wid, p.pid, abs(extract(epoch from (w.at - p.at))) gap
      from w join p on p.agent = w.agent and p.ap = w.ap and abs(extract(epoch from (w.at - p.at))) <= 86400),
  pair as (
    select c.wid, c.pid from (
      select cand.*, row_number() over (partition by wid order by gap, pid) rw,
                     row_number() over (partition by pid order by gap, wid) rp
        from cand) c
     where c.rw = 1 and c.rp = 1)
  select p.agent, coalesce(w.at, p.at), p.ap, coalesce(p.carrier, w.carrier), coalesce(p.product, w.product),
         case when w.id is null then array['portal'] else array['portal', 'whatsapp'] end, w.id
    from p left join pair on pair.pid = p.pid left join w on w.id = pair.wid
  union all
  select w.agent, w.at, w.ap, w.carrier, w.product, array['whatsapp'], w.id
    from w where not exists (select 1 from pair where pair.wid = w.id)
$$;

-- { '2026-12-18': '<md5>' }: every sale team_board_range counts since p_from, hashed per Central day (who, AP, time).
create or replace function public.team_board_days(p_team uuid, p_from timestamptz) returns jsonb
language sql stable security definer set search_path = public as $$
  with tid as (select team_bot_team(p_team) id),
  s as (
    select a.at, 'a:' || a.agent k, team_short_name(p.full_name) nm, a.ap
      from tid cross join lateral team_sales_all(tid.id) a join profiles p on p.id = a.agent where a.at >= p_from
    union all
    select d.at, 'w:' || d.sender_key, coalesce(nullif(btrim(x.real_name), ''), '?'), d.ap
      from tid cross join lateral team_sender_deals(tid.id) d join team_wa_senders x on x.team_id = tid.id and x.sender_key = d.sender_key
     where d.at >= p_from),
  d as (select (s.at at time zone 'America/Chicago')::date::text d,
               md5(string_agg(concat_ws('|', s.k, s.nm, s.ap, extract(epoch from s.at)), ';' order by s.at, s.k, s.ap)) h
          from s group by 1)
  select coalesce(jsonb_object_agg(d.d, d.h), '{}'::jsonb) from d
$$;

do $$ declare f text; begin
  foreach f in array array['team_post_save(uuid, text, text, text, timestamptz, text, boolean)', 'team_post_get(uuid, text)',
                           'team_posts_blank(uuid)', 'team_posts_purge(int)', 'team_board_days(uuid, timestamptz)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
revoke all on function public.team_sales_all(uuid) from public, anon, authenticated;

-- The bot forgets old words itself (hourly); this is the backstop if it's ever down.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'team-win-posts-purge';
    perform cron.schedule('team-win-posts-purge', '23 9 * * *', 'select public.team_posts_purge(61)');
  end if;
exception when others then raise warning 'team-win-posts-purge schedule: %', sqlerrm;
end $$;

commit;
