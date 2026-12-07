-- P1128: keep pg_cron run history from filling the database.
-- cron.job_run_details gets a row for every job run and is never cleaned by pg_cron.
-- It had grown to 398 MB of a 433 MB database (free plan cap 500 MB).
-- Nightly at 04:30 UTC, delete run history older than 3 days (last 3 days kept for debugging;
-- notify_job_failures / notify_trouble_lines only look back 24 hours).
-- Autovacuum then reuses the freed pages, so the table stays around 15-20 MB.
select cron.schedule(
  'cron-history-cleanup',
  '30 4 * * *',
  $$delete from cron.job_run_details where start_time < now() - interval '3 days'$$
);
