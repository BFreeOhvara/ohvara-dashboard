-- P1275 — A VA's training stays with their account, so the phone knows what was done on a computer. Add-only.
--   * It's one more column on training_progress, which already belongs to one person, goes with their account (397) and has the right rules:
--     each person reads and writes only their own row, an admin can read everyone's. Nobody can see more than before.
--   * save_va_training puts what this browser knows together with what's saved. A passed lesson is never taken back, so a phone and a computer
--     can both save without one undoing the other. It runs as the person themself: the row rules above decide what it may touch.

alter table public.training_progress add column if not exists va_lessons jsonb not null default '{}'::jsonb;

create or replace function public.save_va_training(p jsonb)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare
  me  uuid := auth.uid();
  old jsonb;
  res jsonb;
  pra jsonb;
begin
  if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if p is null or jsonb_typeof(p) <> 'object' or octet_length(p::text) > 40000
     or jsonb_typeof(coalesce(p->'results', '{}')) <> 'object' or jsonb_typeof(coalesce(p->'practised', '{}')) <> 'object'
     or exists (select 1 from jsonb_each(coalesce(p->'results', '{}')) e where char_length(e.key) > 40 or jsonb_typeof(e.value) <> 'object')
     or exists (select 1 from jsonb_each(coalesce(p->'practised', '{}')) e where char_length(e.key) > 40 or jsonb_typeof(e.value) <> 'string') then
    raise exception 'That is not a training record' using errcode = '22023';
  end if;
  insert into public.training_progress (rep_id) values (me) on conflict (rep_id) do nothing;
  select va_lessons into old from public.training_progress where rep_id = me for update;   -- the second of two saves waits, then adds to the first

  -- each lesson: a pass beats no pass, else the newer one
  select coalesce(jsonb_object_agg(k, case
           when a is null then b when b is null then a
           when (a->>'pass') is not distinct from 'true' and (b->>'pass') is distinct from 'true' then a
           when (b->>'pass') is not distinct from 'true' and (a->>'pass') is distinct from 'true' then b
           when coalesce(b->>'at', '') >= coalesce(a->>'at', '') then b else a end), '{}')
    into res
    from (select coalesce(x.key, y.key) k, x.value a, y.value b
            from jsonb_each(coalesce(old->'results', '{}')) x full join jsonb_each(coalesce(p->'results', '{}')) y on x.key = y.key) t;
  pra := coalesce(p->'practised', '{}') || coalesce(old->'practised', '{}');
  update public.training_progress set va_lessons = jsonb_build_object('results', res, 'practised', pra), updated_at = now() where rep_id = me;
  return jsonb_build_object('results', res, 'practised', pra);
end $$;

revoke all on function public.save_va_training(jsonb) from public, anon;
grant execute on function public.save_va_training(jsonb) to authenticated;
