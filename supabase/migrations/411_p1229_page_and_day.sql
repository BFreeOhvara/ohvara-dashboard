-- P1229, second part, found with the first real answers on Dec 29.
-- 1. A note's day is the day here. At 6 PM Central the database's own day is already tomorrow, so a note from the evening run said it was read tomorrow.
-- 2. An answer's page is the page on the bot's list. It wrote "Calendar (Hours, Availability & booking)" for "Availability & booking", so that note
--    would never have changed along with its page, and a better answer for a part that was there already would have waited for a person.
-- Undo: supabase/undo/411_undo.sql
do $do$
declare f record;
begin
  for f in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'handbook\_%' and p.prosrc like '%current_date%' loop
    execute replace(replace(pg_get_functiondef(f.oid), E'\r', ''), 'current_date', 'door_today()');
  end loop;
end $do$;
alter table public.handbook_sections alter column checked set default door_today();
update handbook_sections set checked = door_today() where checked > door_today();
update handbook_docs set read_on = door_today() where read_on > door_today();

-- The page somebody means: the same name, or a page at the same address whose name is in there. The longest name wins. Nothing sure: null.
create or replace function public.handbook_page(p_door uuid, p_page text, p_link text) returns text
language sql stable security definer set search_path = public as $$
  with p as (select btrim(regexp_replace(lower(coalesce(p_page, '')), '[^a-z0-9]+', ' ', 'g')) n, rtrim(regexp_replace(lower(coalesce(p_link, '')), '[?#].*$', ''), '/') l),
  d as (select x.title, btrim(regexp_replace(lower(x.title), '[^a-z0-9]+', ' ', 'g')) n, rtrim(regexp_replace(lower(coalesce(x.link, '')), '[?#].*$', ''), '/') l from handbook_docs x where x.team_id = p_door)
  select d.title from d, p where d.n <> '' and (d.n = p.n or (p.l <> '' and d.l = p.l and position(' ' || d.n || ' ' in ' ' || p.n || ' ') > 0)) order by (d.n = p.n) desc, length(d.n) desc, d.title limit 1 $$;
-- One question, for the door while it checks an answer: the words, what the notes have that comes close, and the page's name on the list.
drop function if exists public.handbook_todo_one(uuid, uuid, text);
create or replace function public.handbook_todo_one(p_door uuid, p_id uuid, p_words text default '', p_page text default null, p_link text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare x handbook_live; tid uuid; q tsquery;
begin
  select * into x from handbook_live where id = p_id and door = p_door and kind = 'question'; if x.id is null then return null; end if;
  tid := coalesce((select f from handbook_fed(p_door) f where f = p_door), (select f from handbook_fed(p_door) f where f = x.team_id), (select f from handbook_fed(p_door) f limit 1));
  select to_tsquery('english', string_agg(quote_literal(w), ' | ')) into q from unnest(tsvector_to_array(to_tsvector('english', x.question || ' ' || left(coalesce(p_words, ''), 600)))) w;
  return jsonb_strip_nulls(jsonb_build_object('page', handbook_page(p_door, p_page, p_link))) || jsonb_build_object('question', x.question, 'open', x.status in ('waiting', 'sent'), 'agency', (select agency from handbook_teams where team_id = tid), 'topics', (select jsonb_agg(distinct topic) from handbook_sections where team_id = tid),
    'sections', coalesce((select jsonb_agg(jsonb_build_object('title', s.title, 'body', s.body, 'leaders', s.leaders, 'from', s.source)) from (select * from handbook_sections s where s.team_id = tid and q is not null and s.find @@ q order by ts_rank(s.find, q) desc limit 8) s), '[]'::jsonb));
end; $$;
revoke all on function public.handbook_page(uuid, text, text), public.handbook_todo_one(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.handbook_page(uuid, text, text), public.handbook_todo_one(uuid, uuid, text, text, text) to service_role;
-- The notes from the first answers get the name on the list too. A name that's on it already stays.
update handbook_sections s set source = z.name from (select id, handbook_page(handbook_door(team_id), source, link) name from handbook_sections where source is not null) z
 where z.id = s.id and z.name is not null and z.name <> s.source and not exists (select 1 from handbook_docs d where d.team_id = handbook_door(s.team_id) and lower(d.title) = lower(s.source));
