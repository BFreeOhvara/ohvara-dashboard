-- Undo for p1260_everyone.sql: back to the test team only, and the two permanent records take no change at all. Names already taken off stay off.
begin;
update public.app_settings set delete_clears_all = false;
create or replace function public.account_gone_clear() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if account_clear_on(new.id) then perform account_clear(old); end if;
  return null;
end; $$;
CREATE OR REPLACE FUNCTION public.log_append_only()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if tg_level = 'ROW' and tg_nargs > 0 and tg_argv[0] = 'cascade_ok' then
    if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
      return old;
    end if;
    if tg_op = 'UPDATE' and old.at = now() then
      return new;
    end if;
  end if;
  raise exception '% is a permanent record and can''t be changed', tg_table_name using errcode = '42501';
end;
$function$;
drop function if exists public.account_clear_logs(public.profiles), public.log_unnamed(text, jsonb), public.account_gone(text);
commit;
