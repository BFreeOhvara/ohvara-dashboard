-- Migration 314: Get the app on arrival (Prompt 1140)
--
-- Right after someone makes their account (invite or self sign-up, any role) and lands in the portal on a phone's web
-- browser, the "Get the phone app" sheet opens by itself, once per person. On a computer nothing changes (the first
-- load just records 'skipped'). The phone app records that the person opened it, so the agent onboarding video is
-- saved for the app: a phone browser plays it only on a later visit, and only if they still haven't opened the app.
-- The video's own record (agent_intro_seen, migration 292) is untouched: the sheet never marks the video watched.
-- People who already exist when this runs are marked 'existing', so only new accounts get the sheet.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.app_arrival (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  sheet         text check (sheet in ('shown', 'skipped', 'existing')),
  sheet_at      timestamptz,
  app_opened_at timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

alter table public.app_arrival enable row level security;

drop policy if exists app_arrival_read on public.app_arrival;
create policy app_arrival_read on public.app_arrival
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- No insert/update/delete policies: writes only through mark_app_arrival().
revoke all on public.app_arrival from anon;
grant select on public.app_arrival to authenticated;

-- { sheet, sheet_at, app_opened } for the signed-in person. sheet null = never decided (a brand-new account).
create or replace function public.app_arrival_state()
 returns jsonb
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select jsonb_build_object(
    'sheet', a.sheet,
    'sheet_at', a.sheet_at,
    'app_opened', a.app_opened_at is not null
  )
  from (select auth.uid() as me) u
  left join public.app_arrival a on a.user_id = u.me
  where u.me is not null
$function$;

-- 'sheet_shown' / 'sheet_skipped': the first decision sticks (later calls change nothing).
-- 'app_opened': stamps the first time the phone app opened, and settles the sheet as skipped if it was never decided.
create or replace function public.mark_app_arrival(p_what text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  if p_what is null or p_what not in ('sheet_shown', 'sheet_skipped', 'app_opened') then raise exception 'bad value'; end if;
  if p_what = 'app_opened' then
    insert into public.app_arrival as t (user_id, sheet, sheet_at, app_opened_at)
    values (me, 'skipped', now(), now())
    on conflict (user_id) do update set
      app_opened_at = coalesce(t.app_opened_at, now()),
      sheet = coalesce(t.sheet, 'skipped'),
      sheet_at = coalesce(t.sheet_at, now()),
      updated_at = now();
  else
    insert into public.app_arrival as t (user_id, sheet, sheet_at)
    values (me, case when p_what = 'sheet_shown' then 'shown' else 'skipped' end, now())
    on conflict (user_id) do update set
      sheet = coalesce(t.sheet, excluded.sheet),
      sheet_at = coalesce(t.sheet_at, excluded.sheet_at),
      updated_at = now();
  end if;
end;
$function$;

revoke all on function public.app_arrival_state() from public, anon;
revoke all on function public.mark_app_arrival(text) from public, anon;
grant execute on function public.app_arrival_state() to authenticated;
grant execute on function public.mark_app_arrival(text) to authenticated;

-- Everyone already here never gets the sheet by itself (Get the phone app stays in their menu).
insert into public.app_arrival (user_id, sheet, sheet_at)
select p.id, 'existing', now()
from public.profiles p
join auth.users u on u.id = p.id
on conflict (user_id) do nothing;
