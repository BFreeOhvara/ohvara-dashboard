-- P1287: the check for failed timers no longer reads the whole timer history (110,000 rows, 2 seconds) every 5 minutes.
-- It keeps the failures in a table of our own and reads only what's new since last time: `runid` only goes up and has the index.
-- The alerts and the 8 AM email keep their words. Undo: supabase/undo/412_undo.sql
create table if not exists public.job_failures (runid bigint primary key, jobid bigint not null, finished timestamptz not null, message text);
create table if not exists public.job_failures_place (one boolean primary key default true check (one), next_runid bigint not null, read_at timestamptz not null default now());
alter table public.job_failures enable row level security;
alter table public.job_failures_place enable row level security;
revoke all on public.job_failures, public.job_failures_place from public, anon, authenticated;
comment on table public.job_failures is 'Timer runs that failed, kept 2 days (P1287). Written by notify_job_failures().';
comment on table public.job_failures_place is 'Where notify_job_failures() reads on from: the lowest run that had not finished yet (P1287). No row: it reads the whole history once.';

-- Every run from our place on. waiting: not finished, and younger than a day. A run that never got a start time is as old as the next one that did.
-- (Counting back from the newest, each row is looked at once. The other way round it took over 2 minutes on 111,000 rows.)
-- A run cut off by a restart has no end time: it counts from when we see it, and on the very first read from when it started.
create or replace function public.job_runs_new(p_now timestamptz default now())
returns table (runid bigint, jobid bigint, failed boolean, waiting boolean, finished timestamptz, message text)
language sql stable security definer set search_path = public, cron set plan_cache_mode = force_custom_plan as $$
  with p as (select (select next_runid from public.job_failures_place) at)
  select d.runid, d.jobid, d.status = 'failed' and d.start_time is not null,
         d.status not in ('failed', 'succeeded') and coalesce(d.start_time, min(d.start_time) over (order by d.runid desc rows unbounded preceding), p_now) > p_now - interval '1 day',
         coalesce(d.end_time, case when (select at from p) is null then d.start_time end, p_now), left(d.return_message, 140)
    from cron.job_run_details d where d.runid >= coalesce((select at from p), 0) $$;

create or replace function public.notify_job_failures(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, cron as $$
declare
  j     record;
  a     uuid;
  n     integer := 0;
  fresh bigint[];
begin
  -- The history started over (a new database): our place is past its end, and we would never see a failure again. Start over too.
  if exists (select 1 from job_failures_place where next_runid > (select coalesce(max(d.runid), 0) + 1 from cron.job_run_details d)) then
    delete from job_failures; delete from job_failures_place;
  end if;
  -- One statement, so one look at the history: a run that ends while we read is either a failure now or still waiting, never neither.
  with r as materialized (select * from job_runs_new(p_now)),
  kept as (
    insert into job_failures as f (runid, jobid, finished, message)
    select r.runid, r.jobid, r.finished, r.message from r where r.failed and r.finished > p_now - interval '24 hours'
    on conflict do nothing returning f.runid, f.finished),
  place as (
    insert into job_failures_place (next_runid, read_at)
    select coalesce(min(r.runid) filter (where r.waiting), max(r.runid) + 1), p_now from r having count(*) > 0
    on conflict (one) do update set next_runid = excluded.next_runid, read_at = excluded.read_at)
  -- The very first read only tells about the last 10 minutes, like before. After that: everything we hadn't seen.
  select array_agg(k.runid) into fresh from kept k where k.finished > p_now - interval '10 minutes' or exists (select 1 from job_failures_place);
  delete from job_failures where finished < p_now - interval '2 days';
  if fresh is null then return 0; end if;
  for j in
    select jb.jobname, count(*) today
      from job_failures f join cron.job jb on jb.jobid = f.jobid
     where f.finished > p_now - interval '24 hours'
     group by jb.jobname
    having bool_or(f.runid = any (fresh))
  loop
    for a in select * from public.notify_admins() loop
      if public.notify(a, 'job_failed', 'Something broke: ' || public.job_words(j.jobname),
           'It failed ' || j.today || ' time' || case when j.today = 1 then '' else 's' end || ' today (job ' || j.jobname || ').',
           '/admin', false, 'job:' || j.jobname || ':' || to_char(p_now at time zone public.notify_tz(a), 'YYYY-MM-DD')) is not null then
        n := n + 1;
      end if;
    end loop;
  end loop;
  return n;
end;
$$;
revoke all on function public.job_runs_new(timestamptz) from public, anon, authenticated;
grant execute on function public.job_runs_new(timestamptz) to service_role;

-- The 8 AM email: the same lines, from our table plus whatever failed since the last check. Only its first loop changes.
do $do$
declare
  v    text := replace(pg_get_functiondef('public.notify_trouble_lines(timestamptz)'::regprocedure), E'\r', '');
  old_ text := $x$      from cron.job_run_details d join cron.job jb on jb.jobid = d.jobid
     where d.status = 'failed' and d.start_time > p_since
$x$;
  new_ text := $x$      from (select f.jobid, f.finished, f.message return_message from job_failures f
            union all select w.jobid, w.finished, w.message from job_runs_new() w where w.failed and not exists (select 1 from job_failures f where f.runid = w.runid)) d
      join cron.job jb on jb.jobid = d.jobid
     where d.finished > p_since
$x$;
begin
  if position('job_runs_new' in v) > 0 then return; end if;
  if position(old_ in v) = 0 then raise exception 'P1287: notify_trouble_lines is not what this change was written for'; end if;
  execute replace(v, old_, new_);
end $do$;

-- Fill the table and save our place, and only then keep 1 day of history instead of 3.
select public.notify_job_failures();
do $do$ begin
  if not exists (select 1 from public.job_failures_place) and exists (select 1 from cron.job_run_details) then raise exception 'P1287: the first read saved no place'; end if;
end $do$;
select cron.schedule('cron-history-cleanup', '30 4 * * *', $$delete from cron.job_run_details where start_time < now() - interval '1 day'$$);
