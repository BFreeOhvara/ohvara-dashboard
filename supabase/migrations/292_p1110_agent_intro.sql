-- Migration 292: the agent onboarding video (Prompt 1110)
--
-- A short "how Ohvara works" video opens full screen by itself ONCE, on an agent's first portal load after making
-- their account. Once per person, not per device: the row below is written the moment it opens, so a reload, the
-- phone app or another computer never opens it again. "Watch the intro" under Help plays it any time.
--
-- Switch app_settings.agent_intro_video_live is OFF: nothing opens by itself until Brayden says go.
-- Agents who already exist when this runs are marked 'existing', so only new accounts get it.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.app_settings
  add column if not exists agent_intro_video_live boolean not null default false;

comment on column public.app_settings.agent_intro_video_live is
  'P1110: the agent onboarding video opens by itself on a new agent''s first portal load. Off until Brayden says go.';

create table if not exists public.agent_intro_seen (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  how        text not null default 'shown' check (how in ('shown', 'closed', 'watched', 'existing')),
  first_at   timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.agent_intro_seen enable row level security;

drop policy if exists agent_intro_seen_read on public.agent_intro_seen;
create policy agent_intro_seen_read on public.agent_intro_seen
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- No insert/update/delete policies: writes only through mark_agent_intro().
revoke all on public.agent_intro_seen from anon;
grant select on public.agent_intro_seen to authenticated;

-- { live, seen } for the signed-in person. live = the switch; seen = it has opened for them before (any device).
create or replace function public.agent_intro_state()
 returns jsonb
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select jsonb_build_object(
    'live', coalesce((select s.agent_intro_video_live from public.app_settings s where s.id = 1), false),
    'seen', exists (select 1 from public.agent_intro_seen x where x.user_id = auth.uid())
  )
  where auth.uid() is not null
$function$;

-- Records that it opened / was closed / was watched to the end. Only moves forward: shown < closed < watched.
create or replace function public.mark_agent_intro(p_how text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  me uuid := auth.uid();
  rank_of constant jsonb := '{"existing": 0, "shown": 1, "closed": 2, "watched": 3}';
begin
  if me is null then raise exception 'not signed in'; end if;
  if p_how is null or p_how not in ('shown', 'closed', 'watched') then raise exception 'bad value'; end if;
  insert into public.agent_intro_seen as t (user_id, how)
  values (me, p_how)
  on conflict (user_id) do update set
    how = case when (rank_of ->> excluded.how)::int > (rank_of ->> t.how)::int then excluded.how else t.how end,
    updated_at = now();
end;
$function$;

revoke all on function public.agent_intro_state() from public, anon;
revoke all on function public.mark_agent_intro(text) from public, anon;
grant execute on function public.agent_intro_state() to authenticated;
grant execute on function public.mark_agent_intro(text) to authenticated;

-- Agents who are already here never get it by itself (they can still Watch the intro from Help).
insert into public.agent_intro_seen (user_id, how)
select p.id, 'existing'
from public.profiles p
join auth.users u on u.id = p.id
where p.role = 'agent'
on conflict (user_id) do nothing;
