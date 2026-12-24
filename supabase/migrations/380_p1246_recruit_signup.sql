-- P1246 fix (Dec 24) — a recruit's account can be made on the real sign-in server, and "quiet" counts from the day they first got in.
--   * handle_new_user reads the role from pending_signups. recruit-path now writes that row, so the check has to allow 'recruit'.
--     Only the service role can write there, as before: nobody can sign themselves up as anything new.
--   * team_path.opened_at = the first time they got into their portal. A look at the old My Path page before the portal doesn't count.
--   * Nobody is emailed, charged, added or removed by this file. Undo: supabase/undo/380_undo.sql.
alter table public.pending_signups drop constraint pending_signups_role_check;
alter table public.pending_signups add constraint pending_signups_role_check check (role in ('agent', 'fulfillment', 'admin', 'recruit'));

do $do$
declare d text; a text;
begin
  -- the account is tied to them = the portal starts here
  d := pg_get_functiondef('public.recruit_account(uuid, uuid)'::regprocedure); a := 'update team_path set user_id = p_user where person_id = p_person;';
  if position(a in d) = 0 then raise exception 'P1246: recruit_account changed since this was written'; end if;
  execute replace(d, a, 'update team_path set user_id = p_user, opened_at = null where person_id = p_person;');

  -- the evening email knows when they first got in
  d := pg_get_functiondef('public.my_path_mail_list(timestamptz)'::regprocedure); a := 'jsonb_build_object(''pace'', w.pace, ';
  if position(a in d) = 0 then raise exception 'P1246: my_path_mail_list changed since this was written'; end if;
  execute replace(d, a, a || '''opened_at'', w.opened_at, ');

  -- the leader's bell: never about someone who hasn't been in, and never counting days from before they were
  d := pg_get_functiondef('public.my_path_quiet(timestamptz)'::regprocedure); a := 'greatest(coalesce((w.course ->> ''at'')::timestamptz, w.opened_at), (';
  if position(a in d) = 0 or position('where p.step = ''studying'' and ' in d) = 0 then raise exception 'P1246: my_path_quiet changed since this was written'; end if;
  execute replace(replace(d, a, 'greatest((w.course ->> ''at'')::timestamptz, w.opened_at, ('), 'where p.step = ''studying'' and ', 'where p.step = ''studying'' and w.opened_at is not null and ');
end $do$;

update public.team_path set opened_at = null where user_id is null and opened_at is not null;
