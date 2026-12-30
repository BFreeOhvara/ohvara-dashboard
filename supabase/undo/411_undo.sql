-- Undo for 411 (P1229, second part). Run whole, after the eterna-door function is put back. The notes keep the names of their pages.
begin;
do $do$
declare f record;
begin
  for f in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'handbook\_%' and p.prosrc like '%door_today()%' loop
    execute replace(replace(pg_get_functiondef(f.oid), E'\r', ''), 'door_today()', 'current_date');
  end loop;
end $do$;
alter table public.handbook_sections alter column checked set default current_date;
drop function if exists public.handbook_todo_one(uuid, uuid, text, text, text);
create or replace function public.handbook_todo_one(p_door uuid, p_id uuid, p_words text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare x handbook_live; tid uuid; q tsquery;
begin
  select * into x from handbook_live where id = p_id and door = p_door and kind = 'question'; if x.id is null then return null; end if;
  tid := coalesce((select f from handbook_fed(p_door) f where f = p_door), (select f from handbook_fed(p_door) f where f = x.team_id), (select f from handbook_fed(p_door) f limit 1));
  select to_tsquery('english', string_agg(quote_literal(w), ' | ')) into q from unnest(tsvector_to_array(to_tsvector('english', x.question || ' ' || left(coalesce(p_words, ''), 600)))) w;
  return jsonb_build_object('question', x.question, 'open', x.status in ('waiting', 'sent'), 'agency', (select agency from handbook_teams where team_id = tid), 'topics', (select jsonb_agg(distinct topic) from handbook_sections where team_id = tid),
    'sections', coalesce((select jsonb_agg(jsonb_build_object('title', s.title, 'body', s.body, 'leaders', s.leaders, 'from', s.source)) from (select * from handbook_sections s where s.team_id = tid and q is not null and s.find @@ q order by ts_rank(s.find, q) desc limit 8) s), '[]'::jsonb));
end; $$;
revoke all on function public.handbook_todo_one(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.handbook_todo_one(uuid, uuid, text) to service_role;
drop function if exists public.handbook_page(uuid, text, text);
commit;
