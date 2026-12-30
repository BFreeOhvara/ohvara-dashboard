-- Undo for 412 (P1287). Run whole. The history needs only 24 hours for the old check, so nothing is missed.
begin;
select cron.schedule('cron-history-cleanup', '30 4 * * *', $$delete from cron.job_run_details where start_time < now() - interval '3 days'$$);
do $do$
declare
  v    text := replace(pg_get_functiondef('public.notify_trouble_lines(timestamptz)'::regprocedure), E'\r', '');
  new_ text := $x$      from (select f.jobid, f.finished, f.message return_message from job_failures f
            union all select w.jobid, w.finished, w.message from job_runs_new() w where w.failed and not exists (select 1 from job_failures f where f.runid = w.runid)) d
      join cron.job jb on jb.jobid = d.jobid
     where d.finished > p_since
$x$;
begin
  if position(new_ in v) = 0 then raise exception 'P1287 undo: notify_trouble_lines changed since'; end if;
  execute replace(v, new_, $x$      from cron.job_run_details d join cron.job jb on jb.jobid = d.jobid
     where d.status = 'failed' and d.start_time > p_since
$x$);
end $do$;
CREATE OR REPLACE FUNCTION public.notify_job_failures(p_now timestamp with time zone DEFAULT now())
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'cron'
AS $function$
declare
  j  record;
  a  uuid;
  n  integer := 0;
begin
  for j in
    select jb.jobname, count(*) filter (where d.start_time > p_now - interval '10 minutes') recent, count(*) today
      from cron.job_run_details d join cron.job jb on jb.jobid = d.jobid
     where d.status = 'failed' and d.start_time > p_now - interval '24 hours'
     group by jb.jobname
    having count(*) filter (where d.start_time > p_now - interval '10 minutes') > 0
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
$function$;
drop function if exists public.job_runs_new(timestamptz);
drop table if exists public.job_failures, public.job_failures_place;
commit;
