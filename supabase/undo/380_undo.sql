-- Undo for 380. Run whole. Put recruit-path back first (master 6e85dad9), or it will write a role this check refuses.
-- Not put back: opened_at from before the portal (it was a look at the old page, not at this one).
begin;
delete from public.pending_signups where role = 'recruit';
alter table public.pending_signups drop constraint pending_signups_role_check;
alter table public.pending_signups add constraint pending_signups_role_check check (role in ('agent', 'fulfillment', 'admin'));
do $do$
begin
  execute replace(pg_get_functiondef('public.recruit_account(uuid, uuid)'::regprocedure), 'user_id = p_user, opened_at = null where', 'user_id = p_user where');
  execute replace(pg_get_functiondef('public.my_path_mail_list(timestamptz)'::regprocedure), '''opened_at'', w.opened_at, ', '');
  execute replace(replace(pg_get_functiondef('public.my_path_quiet(timestamptz)'::regprocedure), 'greatest((w.course ->> ''at'')::timestamptz, w.opened_at, (', 'greatest(coalesce((w.course ->> ''at'')::timestamptz, w.opened_at), ('), 'w.opened_at is not null and ', '');
end $do$;
delete from supabase_migrations.schema_migrations where name = '380_p1246_recruit_signup';
commit;
