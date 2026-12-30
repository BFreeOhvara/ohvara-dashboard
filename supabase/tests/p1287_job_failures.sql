-- p1287_job_failures — pgTAP checks for 412: the check for failed timers reads only what's new, tells the same things, and the 8 AM email has the same lines.
-- RUN: `npm run test:sql -- supabase/tests/p1287_job_failures.sql` (PGlite, in memory). Never against live.
begin;
create extension if not exists pgtap with schema extensions;
select no_plan();
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'a1287000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'p1287_z@example.com', now(), '{"provider":"email","role":"admin"}', '{"full_name":"Zed Admin"}', now(), now());
update profiles set role = 'admin', is_active = true, timezone = 'America/Chicago' where id = 'a1287000-0000-4000-8000-000000000001';
update profiles set is_active = false where role::text = 'admin' and id <> 'a1287000-0000-4000-8000-000000000001';
delete from cron.job_run_details; delete from job_failures; delete from job_failures_place; delete from notifications;
-- A fixed day, so no check here straddles midnight: noon Central today.
create function pg_temp.at(m numeric) returns timestamptz language sql stable as $$ select ((now() at time zone 'America/Chicago')::date + time '12:00') at time zone 'America/Chicago' + m * interval '1 minute' $$;
create function pg_temp.job(nm text) returns bigint language sql as $$ select coalesce((select jobid from cron.job where jobname = nm), cron.schedule(nm, '* * * * *', 'select 1')) $$;
create function pg_temp.run(nm text, st text, a numeric, b numeric default null, msg text default null) returns bigint language sql as $$
  insert into cron.job_run_details (jobid, status, start_time, end_time, return_message) values (pg_temp.job(nm), st, pg_temp.at(a), pg_temp.at(b), msg) returning runid $$;
create function pg_temp.ends(r bigint, st text, b numeric, msg text default null) returns void language sql as $$ update cron.job_run_details set status = st, end_time = pg_temp.at(b), return_message = msg where runid = r $$;
create function pg_temp.told(nm text) returns text language sql as $$ select string_agg(detail, ' | ' order by created_at, detail) from notifications where type = 'job_failed' and dedupe_key like 'job:' || nm || ':%' $$;
create function pg_temp.place() returns bigint language sql as $$ select next_runid from job_failures_place $$;
create temp table ids (k text primary key, r bigint);
-- The email's lines the old way, made out of today's function, so both say exactly the same words.
do $do$ declare v text := replace(pg_get_functiondef('public.notify_trouble_lines(timestamptz)'::regprocedure), E'\r', ''); w text;
begin
  w := regexp_replace(v, 'from \(select f\.jobid.*?where d\.finished > p_since', $x$from cron.job_run_details d join cron.job jb on jb.jobid = d.jobid where d.status = 'failed' and d.start_time > p_since$x$);
  if w = v then raise exception 'the old lines were not made'; end if;
  execute replace(w, 'public.notify_trouble_lines(', 'public.p1287_old_lines(');
end $do$;
create function pg_temp.same() returns boolean language sql as $$
  select (select array_agg(x order by x) from unnest(notify_trouble_lines(pg_temp.at(-1440))) x) is not distinct from (select array_agg(x order by x) from unnest(p1287_old_lines(pg_temp.at(-1440))) x) $$;

-- 1. The first read: the last 24 hours go in the table, what was told today isn't told again, our place is saved.
select pg_temp.run('old-one', 'failed', -2000, -1999, 'too old');
select pg_temp.run('told-one', 'failed', -300, -299, 'ERROR: a');
select pg_temp.run('told-now', 'failed', -4, -3, 'ERROR: b');
select pg_temp.run('new-now', 'failed', -2, -1, 'ERROR: c');
select pg_temp.run('fine', 'succeeded', -1, -1);
select pg_temp.run('cut-off', 'failed', -900, null, 'server restarted');
select notify('a1287000-0000-4000-8000-000000000001', 'job_failed', 'x', 'already told', '/admin', false, 'job:told-now:' || to_char(pg_temp.at(0) at time zone 'America/Chicago', 'YYYY-MM-DD'));
select ok(pg_temp.same(), 'before the first read the email already has the old lines');
select is(notify_job_failures(pg_temp.at(0)), 1, 'first read: one alert, for the one nobody was told about');
select is(pg_temp.told('told-now'), 'already told', 'told today stays told once');
select is(pg_temp.told('new-now'), 'It failed 1 time today (job new-now).', 'the same words as before');
select is(pg_temp.told('told-one'), null, 'a failure from hours ago is not told on the first read');
select is((select count(*)::int from job_failures), 4, 'the last 24 hours are in the table, the older one is not');
select is((select finished from job_failures where message = 'server restarted'), pg_temp.at(-900), 'first read: a run with no end counts from its start');
select is(pg_temp.place(), (select max(runid) + 1 from cron.job_run_details), 'our place is after the last run');
select ok(pg_temp.same(), 'after the first read the email has the same lines');
select is(notify_job_failures(pg_temp.at(1)), 0, 'nothing new, nothing told');

-- 2. A job that fails, and one that fails 3 times.
select pg_temp.run('once', 'failed', 2, 3, 'ERROR: division by zero'), pg_temp.run('thrice', 'failed', 2, 2, 'x'), pg_temp.run('thrice', 'failed', 3, 3, 'x'), pg_temp.run('thrice', 'failed', 4, 4, repeat('y', 200));
select ok(pg_temp.same(), 'the email has a failure the check has not read yet');
select is(notify_job_failures(pg_temp.at(5)), 2, 'both jobs told');
select is(pg_temp.told('once'), 'It failed 1 time today (job once).', 'once');
select is(pg_temp.told('thrice'), 'It failed 3 times today (job thrice).', 'three times');
select is((select max(length(message)) from job_failures), 140, 'only the first 140 letters are kept');
select is(notify_job_failures(pg_temp.at(10)), 0, 'not told again');
select pg_temp.run('thrice', 'failed', 11, 11, 'x');
select is(notify_job_failures(pg_temp.at(15)), 0, 'once a day for each job');
select is((select count(*)::int from job_failures f join cron.job j using (jobid) where jobname = 'thrice'), 4, 'but it is counted');
select ok(pg_temp.same(), 'the same lines');

-- 3. A long one that fails after 20 minutes. The old check never told about it.
insert into ids select 'long', pg_temp.run('long', 'running', 16);
select pg_temp.run('fine', 'succeeded', 17, 17);
select is(notify_job_failures(pg_temp.at(20)), 0, 'still running, nothing told');
select is(pg_temp.place(), (select r from ids where k = 'long'), 'our place waits at the long run');
select pg_temp.run('while-waiting', 'failed', 21, 21, 'x');
select is(notify_job_failures(pg_temp.at(25)), 1, 'a failure behind the long run is told right away');
select is(notify_job_failures(pg_temp.at(30)), 0, 'and not again while we wait');
select pg_temp.ends((select r from ids where k = 'long'), 'failed', 36, 'ERROR: gave up');
select ok(pg_temp.same(), 'the email has it at once');
select is(notify_job_failures(pg_temp.at(40)), 1, 'told when it finished');
select is(pg_temp.told('long'), 'It failed 1 time today (job long).', 'the long one');
select is((select finished from job_failures where runid = (select r from ids where k = 'long')), pg_temp.at(36), 'it counts from when it finished');
select is(pg_temp.place(), (select max(runid) + 1 from cron.job_run_details), 'our place moved on');

-- 4. One cut off by a restart: no end time, it counts from when we see it.
insert into ids select 'cut', pg_temp.run('restart', 'running', 41);
select notify_job_failures(pg_temp.at(45));
update cron.job_run_details set status = 'failed', return_message = 'server restarted' where runid = (select r from ids where k = 'cut');
select is(notify_job_failures(pg_temp.at(250)), 1, 'told after the restart, however long it took');
select is((select finished from job_failures where runid = (select r from ids where k = 'cut')), pg_temp.at(250), 'from when we saw it');

-- 5. A job that fails while the check runs: it was still running when we looked, so the next check has it. (One statement reads both; see the copy for two sessions.)
insert into ids select 'during', pg_temp.run('during', 'running', 251);
insert into ids select 'self', pg_temp.run('self', 'running', 252);
select notify_job_failures(pg_temp.at(253));
select pg_temp.ends((select r from ids where k = 'during'), 'failed', 254, 'x'), pg_temp.ends((select r from ids where k = 'self'), 'succeeded', 254);
select is(notify_job_failures(pg_temp.at(255)), 1, 'the next check has it');
select is(pg_temp.told('during'), 'It failed 1 time today (job during).', 'told once');

-- 6. One that never finishes, and one that never got a start time: a day later we stop waiting.
insert into ids select 'never', pg_temp.run('never', 'running', 256);
insert into ids select 'nostart', pg_temp.run('nostart', 'starting', null);
select pg_temp.run('fine', 'succeeded', 257, 257);
select notify_job_failures(pg_temp.at(256 + 1439));
select is(pg_temp.place(), (select r from ids where k = 'never'), 'just under a day: still waiting');
select notify_job_failures(pg_temp.at(256 + 1440));
select is(pg_temp.place(), (select r from ids where k = 'nostart'), 'a day: no longer for the first');
select notify_job_failures(pg_temp.at(257 + 1440));
select is(pg_temp.place(), (select max(runid) + 1 from cron.job_run_details), 'nor for the one with no start');
select is(pg_temp.told('never'), null, 'neither is told as a failure');

-- 7. Another day: told again, counted over 24 hours. Two days: gone from the table.
select pg_temp.run('thrice', 'failed', 1800, 1800, 'x');
select is(notify_job_failures(pg_temp.at(1801)), 1, 'the next day it is told again');
select matches(pg_temp.told('thrice'), 'It failed 1 time today', 'with that day''s count');
select notify_job_failures(pg_temp.at(1800 + 2881));
select is((select count(*)::int from job_failures), 0, 'nothing older than 2 days is kept');

-- 8. The history started over with low numbers: we start over too, instead of seeing nothing.
delete from cron.job_run_details; delete from notifications;
insert into cron.job_run_details (jobid, runid, status, start_time, end_time, return_message) values (pg_temp.job('once'), 1, 'failed', pg_temp.at(-1), pg_temp.at(-1), 'x');
select is(notify_job_failures(pg_temp.at(0)), 1, 'a new history is read from its start');
select is(pg_temp.place(), 2::bigint, 'with a new place');
delete from cron.job_run_details;
select is(notify_job_failures(pg_temp.at(1)), 0, 'an empty history is fine');

-- 9. A job that was taken off isn't told, like before.
insert into ids select 'gone', pg_temp.run('gone', 'failed', 2, 2, 'x');
select cron.unschedule('gone');
select is(notify_job_failures(pg_temp.at(3)), 0, 'no alert for a job that is gone');
select ok(pg_temp.same(), 'and no line');

-- 10. Who can reach it: nobody signed in or out.
select ok(not has_table_privilege(r, t, 'select,insert,update,delete'), r || ' cannot touch ' || t) from unnest(array['anon', 'authenticated']) r, unnest(array['public.job_failures', 'public.job_failures_place']) t;
select ok(not has_function_privilege(r, f, 'execute'), r || ' cannot run ' || f) from unnest(array['anon', 'authenticated']) r, unnest(array['public.job_runs_new(timestamptz)', 'public.notify_job_failures(timestamptz)', 'public.notify_trouble_lines(timestamptz)']) f;
select ok((select relrowsecurity from pg_class where oid = t::regclass), t || ' has row security') from unnest(array['public.job_failures', 'public.job_failures_place']) t;
select matches((select command from cron.job where jobname = 'cron-history-cleanup'), 'interval ''1 day''', 'one day of history is kept');
select * from finish();
rollback;
