-- Undo for 392 (P1229). Run whole, after the athena and eterna-door functions are put back. The handbook's words go with it:
-- they are also kept in the private vault.
begin;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') or to_regnamespace('cron') is not null then perform cron.unschedule('handbook-week'); end if;
end $$;
do $do$
declare d text := pg_get_functiondef('public.athena_call_as(uuid, text, jsonb)'::regprocedure);
begin
  execute replace(replace(d, ' ''handbook_mine'', ''handbook_read'',', ''), '
    when ''handbook_mine'' then handbook_mine()
    when ''handbook_read'' then handbook_read(array(select jsonb_array_elements_text(coalesce(p_args -> ''p_titles'', ''[]''::jsonb))), p_args ->> ''p_words'')', '');
end $do$;
do $do$
begin
  execute replace(pg_get_functiondef('public.door_admin()'::regprocedure), ' ''documents'', exists (select 1 from handbook_teams hb where hb.team_id = t.id and hb.is_on),', '');
end $do$;
drop trigger if exists handbook_account_gone on public.profiles;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'handbook\_%' loop execute format('drop function %s cascade', f); end loop;
end $$;
drop table if exists public.handbook_asks, public.handbook_questions, public.handbook_changes, public.handbook_docs, public.handbook_was, public.handbook_sections, public.handbook_teams;
delete from public.notifications where type in ('handbook_week', 'handbook_change');
delete from public.notification_types where type in ('handbook_week', 'handbook_change');
commit;
