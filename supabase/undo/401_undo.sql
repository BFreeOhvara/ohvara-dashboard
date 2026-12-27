-- Undo for 401 (P1275). Put the site back first. What VAs finished since then is lost from their account; each browser still has its own.
begin;
drop function if exists public.save_va_training(jsonb);
alter table public.training_progress drop column if exists va_lessons;
commit;
