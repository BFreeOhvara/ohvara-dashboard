-- 386: P1257 the full account list loads again.
-- Two accounts deleted by hand on Dec 2 were locked until 'infinity'. The sign-in service can't read that date, so listing all accounts failed with
-- "Database error finding users". Same lock, written as the far-off date admin_set_user_active already uses (144). They stay deleted and locked.
-- Undo: supabase/undo/386_undo.sql.
update auth.users set banned_until = '2999-12-31 00:00:00+00' where banned_until = 'infinity';
