-- P1286 — Team Leaders see an agent's pay: comp level, what was submitted, what's expected and what Eterna paid, for every agent in our Eterna, with or
-- without an Ohvara account (Brayden, Dec 29 and 30). Never another leader's, never the owner's. Add-only. Undo: supabase/undo/417_undo.sql.
--
-- Where things live. What an account says about its own pay (its level, its fixes, what it owes) stays with the account, in pay_people and pay_marks: a leader and
-- the owner have an account and no row on the Agents page. What Eterna says about a person hangs on the person now (pay_persons, by their row in team_people), so
-- nobody needs an account for it, and the row is still theirs the day they sign up. An account itself reads Eterna's data only once it's settled who it is there
-- (pay_ties, P1284). A leader reads the person.
--
-- One calculation. pay_page works out a page. The agent's own (pay_of) and the leader's copy both come from it, so the numbers can't drift apart. The leader's copy
-- is put together from named fields only: what they owe, their balance, their reserve, what a line put in reserve, a client's name, a policy number and who opened
-- the page before aren't in it, and aren't read for it where they don't have to be.
-- No level, rate or name is in this file: the repo is public.
set local lock_timeout = '4s';
-- every lock up front and in one order, so this can't get stuck against a page that's being opened: it waits at most 4 seconds, or stops and nothing changed
lock table public.team_people in share row exclusive mode;
lock table public.pay_slips, public.pay_runs, public.pay_held in access exclusive mode;

-- 1. Where a person's own things are ---------------------------------------------------------------------------------------------------------
create table if not exists public.pay_persons (
  person_id uuid primary key references public.team_people (id) on delete cascade,
  name text check (char_length(name) <= 120),                                      -- how Eterna writes it, the newest
  names text[] not null default '{}',                                              -- every way Eterna writes it
  npn text check (npn ~ '^[0-9]{4,10}$'),                                          -- Eterna's own license number for them
  twin boolean,                                                                    -- somebody else in Eterna goes by this name too. null: not looked at yet
  levels jsonb not null default '[]' check (jsonb_typeof(levels) = 'array'),       -- the same shape as an account's
  eterna jsonb check (eterna is null or jsonb_typeof(eterna) = 'object'),
  real_at timestamptz,                                                             -- their first whole page of payments came in
  read_on date,
  updated_at timestamptz not null default now()
);
alter table public.pay_persons enable row level security;
revoke all on public.pay_persons from public, anon, authenticated, service_role;

alter table public.pay_held add column if not exists levels jsonb not null default '[]';

-- Somebody who had an account and is off the team, or deleted it. Their own row in Eterna stays, so this is what it has to know.
-- who: Eterna's own license number for them. While Eterna shows none: the letters of their name there, and only as long as their account exists.
-- agent_id: that account. As long as it isn't on this team, the row isn't on Team either. gone: they were off the team already when they deleted it, so the row stays off,
-- unless a leader follows it again. off: they had turned their payments off, so nobody reads or sees them after that, also when the account is gone.
-- Not linked to profiles: that would lock it for everybody while this goes on.
create table if not exists public.pay_left (
  team_id uuid not null references public.pay_teams (team_id) on delete cascade,
  who text not null check (who ~ '^[0-9]{4,10}$' or agent_id is not null),
  agent_id uuid,
  off boolean not null default false,
  gone boolean not null default false,
  at timestamptz not null default now(),
  primary key (team_id, who)
);
alter table public.pay_left enable row level security;
revoke all on public.pay_left from public, anon, authenticated, service_role;

-- a line of what Eterna paid belongs to an account, or to a person without one. who: whichever it is
alter table public.pay_slips add column if not exists person_id uuid references public.team_people (id) on delete cascade;
alter table public.pay_slips alter column agent_id drop not null;
alter table public.pay_slips add column if not exists who uuid generated always as (coalesce(agent_id, person_id)) stored;
alter table public.pay_runs add column if not exists person_id uuid references public.team_people (id) on delete cascade;
alter table public.pay_runs add column if not exists who uuid generated always as (coalesce(agent_id, person_id)) stored;
do $do$ begin
  if not exists (select 1 from pg_constraint where conname = 'pay_slips_one' and conrelid = 'public.pay_slips'::regclass) then alter table public.pay_slips add constraint pay_slips_one check ((agent_id is null) <> (person_id is null)); end if;
end $do$;
create unique index if not exists pay_slips_who on public.pay_slips (who, same);
create index if not exists pay_slips_person on public.pay_slips (person_id) where person_id is not null;
create index if not exists pay_runs_person on public.pay_runs (person_id) where person_id is not null;

-- 2. Who's on Team --------------------------------------------------------------------------------------------------------------------------
-- The team whose agents this person may open: the one they lead right now, or ours for the owner. Asked on every call, so a change of who leads counts right away.
-- An admin who helps isn't let in here: that's pay_look, with a reason, one page at a time.
create or replace function public.pay_lead_team() returns uuid language plpgsql stable security definer set search_path = public as $$
declare tid uuid := team_tracker_scope();
begin
  if team_recruit_team() is null and not coalesce(is_owner(), false) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  if not exists (select 1 from pay_teams t where t.team_id = tid and t.is_on) then raise exception 'The Pay page isn’t on for this team yet' using errcode = 'P0001', hint = 'off'; end if;
  return tid;
end $$;

-- What somebody in Eterna is kept under in pay_left: their number there, or the letters of their name. The same letters are the same name (team_name_same).
create or replace function public.pay_left_key(p_npn text, p_name text) returns text language sql immutable set search_path = public as $$ select coalesce(p_npn, nullif(team_name_letters(p_name), ''), lower(btrim(p_name))) $$;
-- Whose pay no leader ever opens: the owner's and every Team Leader's, also one whose account is paused or who helps as an admin.
create or replace function public.pay_never(p_team uuid) returns setof uuid language sql stable security definer set search_path = public as $$
  select f.id from profiles f where f.is_owner union select t.leader_id from agent_teams t where t.id = p_team and t.leader_id is not null
  union select m.agent_id from agent_team_members m where m.team_id = p_team and m.role = 'leader' union select l from team_leaders(p_team) l $$;
-- One person on two rows: Eterna's own row, and the account an admin or their email said they are (pay_ties). By Eterna's own license number, never by a name.
create or replace function public.pay_tied(p_team uuid) returns table (person uuid, agent uuid) language sql stable security definer set search_path = public as $$
  select q.id, k.agent_id from pay_ties k join team_people q on q.team_id = k.team_id and q.npn = k.npn
   where k.team_id = p_team and k.status = 'yes' and q.agent_id is null and q.eterna_seen ? 'npn' and q.eterna_gone is null $$;
-- May this name be a leader's own (y: the leader)? p_open: nobody knows yet which row in Eterna is theirs, so a nickname, a typo, a second last name or a company's name
-- counts too: their last name anywhere in it, one last name in common, or a first name and a last name that both start the same. Once it's known, only the very same person's name.
create or replace function public.pay_alike(x text[], y text[], p_open boolean) returns boolean language sql immutable set search_path = public as $$
  select case when not p_open then coalesce(team_parts_say(x, y, x = y) = 'full', false)
              when cardinality(y) > 2 and x[1] = y[cardinality(y)] then true
              when cardinality(x) > 2 and cardinality(y) > 2 and (team_last_same(x[3:], y[3:]) or length(x[cardinality(x)]) > 3 and left(x[cardinality(x)], 4) = left(y[cardinality(y)], 4) and left(x[1], 2) = left(y[1], 2)) then true
              else length(x[1]) > 1 and length(y[1]) > 1 and (starts_with(x[1], y[1]) or starts_with(y[1], x[1])) and (least(cardinality(x), cardinality(y)) = 2 or left(x[cardinality(x)], 3) = left(y[cardinality(y)], 3)) end $$;

-- Everybody a leader may open: seen in Eterna, or with an account or a deal of their own. Not a leader, not the owner, nobody taken off the team or gone from Eterna,
-- and nobody whose account is on another team. id: their row on the Agents page, or their account when they have none.
create or replace function public.pay_lead_people(p_team uuid) returns table (id uuid, person uuid, agent uuid, name text) language sql stable security definer set search_path = public as $$
  with never as materialized (select n from pay_never(p_team) n),
  boss as materialized (select f.id, btrim(f.full_name) nm, nullif(regexp_replace(coalesce(f.npn, ''), '\D', '', 'g'), '') num, lower(btrim(f.email)) mail from never n join profiles f on f.id = n.n where f.deleted_at is null),
  -- every name and number a leader or the owner goes by, also one that's still being asked about. sure: Eterna's own number for them, not one they typed
  known as materialized (
    select b.id, b.nm, b.num, false sure from boss b
    union select k.agent_id, v, k.npn, k.npn is not null and k.status = 'yes' from pay_ties k join boss b on b.id = k.agent_id cross join unnest(k.name || k.names) v where k.team_id = p_team and k.status <> 'no'
    union select q.agent_id, v, q.npn, q.npn is not null and q.eterna_seen ? 'npn' from team_people q join boss b on b.id = q.agent_id cross join unnest(q.name || q.aliases || q.eterna_as) v where q.team_id = p_team),
  theirs as materialized (select k.id, team_name_parts(k.nm) p, not bool_or(k.sure) over (partition by k.id) open from (select n.id, n.nm, bool_or(n.sure) sure from known n where coalesce(btrim(n.nm), '') <> '' group by n.id, n.nm) k),
  -- an account that's on another team, or was taken off this one, and isn't on it now. sure: the license registry says that number is theirs
  away as materialized (select nullif(regexp_replace(coalesce(f.npn, ''), '\D', '', 'g'), '') num, f.npn_status = 'verified' sure, lower(btrim(f.email)) mail, team_name_parts(btrim(f.full_name)) p from profiles f
                         where f.id in (select m.agent_id from agent_team_members m where m.team_id <> p_team union select x.agent_id from team_people x where x.team_id = p_team and x.agent_id is not null)
                           and f.deleted_at is null and not coalesce(f.is_demo, false) and not exists (select 1 from agent_team_members z where z.agent_id = f.id and z.team_id = p_team)),
  -- rows without an account. Not a leader's or the owner's own in Eterna, not somebody's second row, not somebody of another team
  bare as materialized (select q.id, q.name, q.npn, team_people_names(q) || q.eterna_as nms from team_people q
     where q.team_id = p_team and q.agent_id is null and q.out is distinct from 'left' and q.eterna_gone is null and (q.eterna_seen <> '{}'::jsonb or cardinality(q.sender_keys) > 0)
       and not exists (select 1 from known n where n.num = q.npn) and not (q.eterna_seen ? 'npn' and exists (select 1 from pay_ties k where k.team_id = p_team and k.status = 'yes' and k.npn = q.npn))
       and not exists (select 1 from unnest(team_people_emails(q)) e where e in (select b.mail from boss b union all select a.mail from away a))
       -- nor somebody whose account was taken off this team, or left it. Deleted after that: not until a leader follows them again
       and not exists (select 1 from pay_left l left join profiles f on f.id = l.agent_id and f.deleted_at is null where l.team_id = p_team and case when l.who ~ '^[0-9]' then l.who = q.npn else l.who in (select pay_left_key(null, v) from unnest(team_people_names(q) || q.eterna_as) v) end
                         and (l.gone and coalesce(q.followed_at <= l.at, true) or f.id is not null and not exists (select 1 from agent_team_members m where m.agent_id = f.id and m.team_id = p_team)))),
  parts as materialized (select distinct b.id, b.npn, team_name_parts(v) p from bare b cross join unnest(b.nms) v),
  -- who of them stays off, worked out once: comparing names is the slow part of this
  hid as materialized (
    select w.id from parts w join theirs n on (n.open or w.npn is null) and pay_alike(w.p, n.p, n.open)
     -- an admin already said that one isn't them
     where not exists (select 1 from pay_ties k where k.team_id = p_team and k.agent_id = n.id and k.status = 'no' and case when k.npn is null or w.npn is null then team_name_parts(k.name) = w.p else k.npn = w.npn end)
    -- on another team, or taken off this one: by their number (one that's only typed can be wrong, so then the name has to look like theirs)
    union select w.id from parts w join away a on a.num = w.npn where a.sure or pay_alike(w.p, a.p, true)
    -- or by the very same name while no number says it's somebody else. The first name goes first, so it's looked up and not tried against every account there is
    union select w.id from parts w join away a on a.p[1] = w.p[1] where (a.num = w.npn) is not true and not coalesce(a.sure and a.num <> w.npn, false) and pay_alike(w.p, a.p, false))
  select q.id, q.id, q.agent_id, q.name from team_people q join profiles f on f.id = q.agent_id
   where q.team_id = p_team and q.out is distinct from 'left' and q.eterna_gone is null and not coalesce(f.ghost, false) and f.deleted_at is null and q.agent_id not in (select n from never) and exists (select 1 from agent_team_members m where m.agent_id = q.agent_id and m.team_id = p_team)
  union all
  select b.id, b.id, null, b.name from bare b where b.id not in (select h.id from hid h)
  union all
  select f.id, null, f.id, btrim(f.full_name) from agent_team_members m join profiles f on f.id = m.agent_id
   where m.team_id = p_team and pay_team_of(m.agent_id) = p_team and not coalesce(f.ghost, false) and f.id not in (select n from never) and not exists (select 1 from team_people q where q.team_id = p_team and q.agent_id = f.id) $$;

-- 3. A person's level, from Eterna's Contracting page ----------------------------------------------------------------------------------------------
-- What a read does to somebody's levels: the first one counts for everything they sold, a new one from its day on, and one they picked themselves is never touched.
-- One rule, for an account and for a person. null: a newer read was saved before this one.
create or replace function public.pay_level_step(p_levels jsonb, p_eterna jsonb, p_day date, p_level int, p_program text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ls jsonb := coalesce(p_levels, '[]'); e jsonb := p_eterna; cur jsonb; add_ jsonb; d text := p_day::text;
begin
  if (e ->> 'on')::date > p_day then return null; end if;
  e := jsonb_strip_nulls(jsonb_build_object('level', coalesce(p_level, (e ->> 'level')::int), 'program', coalesce(p_program, e ->> 'program'),
         'since', case when p_level is not null and p_level is distinct from (e ->> 'level')::int then d else e ->> 'since' end, 'on', d));
  if p_level is not null then
    cur := pay_level_on(ls, door_today());
    if ls = '[]'::jsonb then add_ := jsonb_build_object('from', '2000-01-01', 'level', p_level, 'program', coalesce(p_program, e ->> 'program', 'Not sure'), 'by', 'eterna', 'seen', d);
    elsif cur ->> 'by' = 'eterna' then
      if (cur ->> 'level')::int = p_level and cur ->> 'program' = 'Not sure' and p_program is not null then   -- the program came later: the same level, filled in
        ls := (select jsonb_agg(case when l = cur then l || jsonb_build_object('program', p_program) else l end order by l ->> 'from') from jsonb_array_elements(ls) l);
      elsif (cur ->> 'level')::int <> p_level or p_program is not null and cur ->> 'program' <> p_program then add_ := jsonb_build_object('from', d, 'level', p_level, 'program', coalesce(p_program, cur ->> 'program', 'Not sure'), 'by', 'eterna', 'seen', d); end if;
    end if;
  end if;
  if add_ is not null then ls := (select jsonb_agg(l order by l ->> 'from') from ((select l from jsonb_array_elements(ls) l where l ->> 'from' <> add_ ->> 'from' order by l ->> 'from' desc limit 39) union all select add_) q); end if;
  return jsonb_build_object('levels', ls, 'eterna', e, 'add', add_);
end $$;
create or replace function public.pay_level_in(p_agent uuid, p_day date, p_level int, p_program text) returns jsonb language plpgsql security definer set search_path = public as $$
declare pp pay_people; o jsonb; s jsonb;
begin
  insert into pay_people (agent_id) values (p_agent) on conflict do nothing; select * into pp from pay_people where agent_id = p_agent for update;
  s := pay_level_step(pp.levels, pp.eterna, p_day, p_level, p_program); if s is null then return null; end if;
  o := jsonb_build_object('levels', pp.levels, 'eterna', pp.eterna); pp.levels := s -> 'levels'; pp.eterna := s -> 'eterna';
  update pay_people set levels = pp.levels, eterna = pp.eterna, updated_at = now() where agent_id = p_agent;
  if pp.levels = o -> 'levels' and pp.eterna - 'on' is not distinct from nullif(o -> 'eterna', 'null'::jsonb) - 'on' then return null; end if;
  if exists (select 1 from pay_slips where agent_id = p_agent and kind = 'own') then perform pay_fit_run(); end if;   -- their payments are checked at this level now
  return jsonb_strip_nulls(jsonb_build_object('t', 'level', 'a', p_agent, 'b', o, 'n', jsonb_build_object('levels', pp.levels, 'eterna', pp.eterna), 'add', s -> 'add'));
end $$;
-- x: { p: their row, name, also, npn, twin, level, program }. A row the door just made can have got another id (door_new), so Eterna's own license number finds it too.
create or replace function public.pay_person_in(p_run uuid, x jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare r door_runs; q uuid; o pay_persons; n pay_persons; s jsonb;
begin
  select * into r from door_runs where id = p_run;
  select t.id into q from team_people t where t.team_id = r.team_id and t.out is distinct from 'left' and (t.id::text = x ->> 'p' or t.npn = x ->> 'npn' and t.eterna_seen ? 'npn') order by t.id::text = x ->> 'p' desc, t.agent_id is not null desc, t.created_at limit 1;
  if q is null then return null; end if;
  insert into pay_persons (person_id) values (q) on conflict do nothing; select * into o from pay_persons where person_id = q for update; n := o;
  if o.npn <> x ->> 'npn' then perform pay_person_forget(q); n.real_at := null; n.read_on := null; end if;   -- another license number: what was read before was read for that one
  n.name := coalesce(x ->> 'name', n.name); n.names := pay_spellings(n.names, x); n.npn := coalesce(x ->> 'npn', n.npn); n.twin := coalesce((x ->> 'twin')::boolean, n.twin);
  s := pay_level_step(n.levels, n.eterna, r.day, (x ->> 'level')::int, x ->> 'program');
  if s is not null then n.levels := s -> 'levels'; n.eterna := s -> 'eterna'; end if;
  update pay_persons set name = n.name, names = n.names, npn = n.npn, twin = n.twin, levels = n.levels, eterna = n.eterna, updated_at = now() where person_id = q;
  if s is null or n.levels = o.levels and n.eterna - 'on' is not distinct from o.eterna - 'on' then return null; end if;
  return jsonb_strip_nulls(jsonb_build_object('t', 'person', 'p', q, 'b', jsonb_build_object('levels', o.levels, 'eterna', o.eterna), 'n', jsonb_build_object('levels', n.levels, 'eterna', n.eterna), 'add', s -> 'add'));
end $$;
-- that read was undone
create or replace function public.pay_person_back(x jsonb) returns void language plpgsql security definer set search_path = public as $$
declare n pay_persons;
begin
  select * into n from pay_persons where person_id = (x ->> 'p')::uuid for update; if n.person_id is null then return; end if;
  if n.levels = x -> 'n' -> 'levels' then n.levels := x -> 'b' -> 'levels';
  elsif x ? 'add' then n.levels := (select coalesce(jsonb_agg(l order by l ->> 'from'), '[]') from jsonb_array_elements(n.levels) l where l <> x -> 'add'); end if;
  if n.eterna = x -> 'n' -> 'eterna' then n.eterna := x -> 'b' -> 'eterna'; end if;
  update pay_persons set levels = coalesce(n.levels, '[]'), eterna = n.eterna, updated_at = now() where person_id = n.person_id;
end $$;
-- What the door sent, checked before it waits with its run. Anything that isn't a level, a program, a number or a name isn't kept.
create or replace function public.pay_hold_levels(p_run uuid, p jsonb) returns void language sql security definer set search_path = public as $$
  update pay_held h set levels = (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('p', x ->> 'p', 'name', left(x ->> 'name', 120), 'also', case when jsonb_typeof(x -> 'also') = 'array' then (select jsonb_agg(left(v, 120)) from (select v from jsonb_array_elements_text(x -> 'also') v where btrim(v) <> '' limit 5) l) end,
           'npn', case when x ->> 'npn' ~ '^[0-9]{4,10}$' then x ->> 'npn' end, 'twin', case when jsonb_typeof(x -> 'twin') = 'boolean' then x -> 'twin' end, 'program', case when x ->> 'program' in ('Limitless', 'Spark', 'Spark+', 'SparkX') then x ->> 'program' end,
           'level', case when door_num(x, 'level', 50, 145) % 5 = 0 then door_num(x, 'level', 50, 145)::int end)) order by i), '[]')
      from jsonb_array_elements(case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end) with ordinality q(x, i) where i <= 1000 and x ->> 'p' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
   where h.run_id = p_run $$;

-- 4. What Eterna paid somebody without an account ---------------------------------------------------------------------------------------------------
-- Whose data from Eterna counts for one entry: what's on their row. With an account, what an admin or their email said (pay_ties) wins: a row that turned out to be
-- somebody else in Eterna gives nothing, and somebody's second row counts for their account.
create or replace function public.pay_eterna(p_team uuid, p_person uuid, p_agent uuid) returns pay_persons language sql stable security definer set search_path = public as $$
  select y.* from pay_persons y join team_people q on q.id = y.person_id
   where q.team_id = p_team and (q.id = p_person or q.id in (select t.person from pay_tied(p_team) t where t.agent = p_agent))
     and not exists (select 1 from pay_ties k where k.team_id = p_team and k.status = 'yes' and case when k.agent_id is distinct from p_agent then k.npn = y.npn
                        when k.npn is null and y.npn is not null then not exists (select 1 from unnest(y.names || y.name) v where team_name_same(v, k.name))   -- settled by name, before Eterna showed a number
                        else k.npn <> y.npn end)
     and not exists (select 1 from pay_ties k where k.team_id = p_team and k.status = 'no' and k.agent_id = p_agent and case when k.npn is null or y.npn is null then exists (select 1 from unnest(y.names || y.name || q.name) v where team_name_same(v, k.name)) else k.npn = y.npn end)
   order by y.npn is null, q.id = p_person desc limit 1 $$;
-- An account that is this person in Eterna, or may be (an admin was asked), turned its payments off. Then nobody sees or reads this person's either, also not after that
-- account left the team or was deleted (pay_left). Back with an account that's surely them: what that one says counts.
create or replace function public.pay_person_off(p_team uuid, y pay_persons) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from pay_ties k join pay_people z on z.agent_id = k.agent_id and z.real_off is not null
                  where k.team_id = p_team and k.status <> 'no' and case when k.npn is null or y.npn is null then exists (select 1 from unnest(y.names || y.name) v where team_name_same(v, k.name)) else k.npn = y.npn end)
      or exists (select 1 from pay_left l where l.team_id = p_team and l.off and case when l.who ~ '^[0-9]' then l.who = y.npn else l.who in (select pay_left_key(null, v) from unnest(y.names || y.name) v) end and not exists (select 1 from pay_ties k where k.team_id = p_team and k.status = 'yes' and pay_left_key(k.npn, k.name) = l.who)
                    and not exists (select 1 from team_people q join agent_team_members m on m.agent_id = q.agent_id and m.team_id = q.team_id where q.id = y.person_id)) $$;
-- An account leaves this team, or is deleted (p_gone, p_team null = every team). Before its yes goes: what their own row in Eterna has to know after that (pay_left).
-- Deleted while on the team: Eterna still has them, so they're on Team like anybody without an account, and only that their payments are off stays. Deleted after they were
-- off the team: they stay off. By Eterna's number alone, never who it was.
create or replace function public.pay_left_note(p uuid, p_team uuid, p_gone boolean) returns void language plpgsql security definer set search_path = public as $$
declare off_ boolean := exists (select 1 from pay_people where agent_id = p and real_off is not null); n record;
begin
  for n in select x.team_id, x.who, bool_or(x.sure) sure from (
        -- settled by name, before Eterna showed a number: the number it shows now
        select k.team_id, coalesce(k.npn, (select min(q.npn) from team_people q where q.team_id = k.team_id and q.agent_id is null and q.eterna_seen ? 'npn' and team_name_same(q.name, k.name) having count(*) = 1), pay_left_key(null, k.name)) who, k.status = 'yes' sure from pay_ties k where k.agent_id = p and k.status <> 'no'
        union all select q.team_id, q.npn, true from team_people q where q.agent_id = p and q.eterna_seen ? 'npn') x
              join pay_teams t on t.team_id = x.team_id where coalesce(x.who, '') <> '' and (p_team is null or x.team_id = p_team) and (x.who ~ '^[0-9]{4,10}$' or x.sure and not p_gone) group by 1, 2 loop
    if off_ or n.sure and not p_gone then
      insert into pay_left as l (team_id, who, agent_id, off) values (n.team_id, n.who, case when n.sure and not p_gone then p end, off_)
        on conflict (team_id, who) do update set agent_id = coalesce(excluded.agent_id, l.agent_id), off = excluded.off or l.off and not n.sure, gone = l.gone and not n.sure, at = now();
    elsif n.sure then delete from pay_left where team_id = n.team_id and who = n.who; end if;   -- deleted, with their payments on
  end loop;
  if p_gone then
    delete from pay_left l where l.agent_id = p and (l.who !~ '^[0-9]' or not l.off and exists (select 1 from agent_team_members m where m.agent_id = p and m.team_id = l.team_id));
    update pay_left l set gone = not exists (select 1 from agent_team_members m where m.agent_id = p and m.team_id = l.team_id), agent_id = null, at = now() where l.agent_id = p;
  end if;
end $$;
-- The lines go, the level stays: that's what Eterna shows today.
create or replace function public.pay_person_forget(p uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  perform 1 from pay_persons where person_id = p for update;   -- a page of theirs that's being saved right now goes first, then this erases it
  update pay_persons set real_at = null, read_on = null, updated_at = now() where person_id = p and (real_at is not null or read_on is not null);
  delete from pay_slips where person_id = p; delete from pay_runs where person_id = p;
end $$;
-- everything of theirs goes: they deleted their account. That their payments were off, or that they were off the team, stays by Eterna's number, because the next read brings their row in again
create or replace function public.pay_person_gone(p uuid) returns void language sql security definer set search_path = public as $$
  insert into pay_left as l (team_id, who, off, gone) select q.team_id, q.npn, z.real_off is not null, q.out is not distinct from 'left' from team_people q join pay_teams t on t.team_id = q.team_id left join pay_people z on z.agent_id = q.agent_id
   where q.id = p and q.eterna_seen ? 'npn' and q.npn ~ '^[0-9]{4,10}$' and (z.real_off is not null or q.out = 'left') on conflict (team_id, who) do update set off = l.off or excluded.off, gone = l.gone or excluded.gone, at = now();
  delete from pay_slips where person_id = p; delete from pay_runs where person_id = p; delete from pay_persons where person_id = p;
  update pay_held h set levels = (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(h.levels) x where x ->> 'p' <> p::text), was = (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(h.was) x where x ->> 'p' is distinct from p::text)
   where position(p::text in concat(h.levels, h.was)) > 0 $$;
-- With every read: what was paid stays only while it counts for somebody a leader may open, whose account has no payments of its own yet and didn't turn them off.
-- And who left while Eterna showed no number for them is kept by that number once it does.
create or replace function public.pay_persons_tidy(p_team uuid) returns void language sql security definer set search_path = public as $$
  update pay_left l set who = n.npn from (select pay_left_key(null, v) k, min(q.npn) npn from team_people q cross join unnest(team_people_names(q) || q.eterna_as) v where q.team_id = p_team and exists (select 1 from pay_left x where x.team_id = p_team and x.who !~ '^[0-9]')
           and q.agent_id is null and q.eterna_seen ? 'npn' and q.npn ~ '^[0-9]{4,10}$' group by 1 having count(distinct q.npn) = 1) n
   where l.team_id = p_team and l.who !~ '^[0-9]' and l.who = n.k and not exists (select 1 from pay_left z where z.team_id = p_team and z.who = n.npn);
  with counts as materialized (select (pay_eterna(p_team, l.person, l.agent)).person_id id from pay_lead_people(p_team) l left join pay_people z on z.agent_id = l.agent where z.real_at is null and z.real_off is null)
  select pay_person_forget(x.person_id) from pay_persons x join team_people q on q.id = x.person_id
   where q.team_id = p_team and (x.real_at is not null or x.read_on is not null) and (x.person_id not in (select c.id from counts c where c.id is not null) or pay_person_off(p_team, x)) $$;
-- Whose payments are read without them saying yes: Brayden's yes, Dec 30. Only somebody a leader may open, once a week, only when they sold in the last 90 days, and only
-- under Eterna's own license number while nobody else in Eterna goes by their name. With an account that isn't matched to Eterna yet it's the same, unless they turned it
-- off. An account that is matched is read every day, from its own list (pay_readable), and is never in this one: not by its number and not by its name.
-- Spread over the week, the ones never read and the latest sales first.
create or replace function public.pay_to_read(p_team uuid) returns table (id uuid, name text, names text[], whole boolean, today boolean) language sql stable security definer set search_path = public as $$
  with w as materialized (select z.id, z.number, z.names || z.eterna nms from pay_who(p_team) z where z.tie is not null),
  taken as materialized (select distinct coalesce(nullif(team_name_letters(v), ''), lower(btrim(v))) k from w cross join unnest(w.nms) v where v is not null),   -- the same name, as team_name_same has it
  q as materialized (
    select p.person_id id, l.agent, (select max(coalesce(s.sold_on, save_day(s.created_at))) from save_policies s where s.person_id = p.person_id) sold
      from pay_lead_people(p_team) l join pay_persons p on p.person_id = l.person join team_people t on t.id = l.person left join pay_people z on z.agent_id = l.agent
     where p.npn is not null and t.npn = p.npn and t.eterna_seen ? 'npn' and p.twin is false and coalesce(p.name, '') <> '' and z.real_off is null and z.real_at is null and not exists (select 1 from w where w.id = l.agent or w.number = p.npn)),
  r as materialized (
    select p.person_id id, p.name, p.names, p.real_at, p.read_on, q.sold from (select * from q where q.sold > door_today() - 90 offset 0) q join pay_persons p on p.person_id = q.id
     where not exists (select 1 from unnest(p.names || p.name) v join taken on taken.k = coalesce(nullif(team_name_letters(v), ''), lower(btrim(v)))) and not pay_person_off(p_team, p) and (q.agent is null or (pay_eterna(p_team, q.id, q.agent)).person_id = q.id)),
  due as (select r.id, row_number() over (order by r.read_on is null desc, r.sold desc, r.id) i from r where r.read_on is null or r.read_on <= door_today() - 7)
  select r.id, r.name, r.names, r.real_at is null, coalesce(d.i <= greatest(12, ceil((select count(*) from r) / 6.0)) - (select count(*) from r x where x.read_on = door_today()), false) from r left join due d on d.id = r.id
$$;
-- Everybody whose page may be read. person: without an account, or with one that isn't matched yet
create or replace function public.pay_read_list(p_team uuid) returns table (id uuid, person boolean, name text, names text[], owner boolean, whole boolean, today boolean) language sql stable security definer set search_path = public as $$
  select r.id, false, r.name, r.names, r.owner, r.whole, r.today from pay_readable(p_team) r union all select r.id, true, r.name, r.names, false, r.whole, r.today from pay_to_read(p_team) r $$;
create or replace function public.pay_ask(p_team uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('on', coalesce((select t.is_on and t.real_on from pay_teams t where t.team_id = p_team), false),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'aliases', to_jsonb(r.names), 'owner', r.owner, 'all', r.whole, 'read', r.today) || case when r.person then '{"person": true}'::jsonb else '{}'::jsonb end order by r.owner desc, r.person, r.name) from pay_read_list(p_team) r), '[]'::jsonb)) $$;

-- As in 413, for an account and for a person: a (who) is the account's id, or the person's row. A person's balance, reserve and debt are never kept.
create or replace function public.pay_take(p_team uuid, p_run text, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare t pay_teams; rid uuid; x jsonb; a uuid := (p ->> 'agent')::uuid; per boolean := false; w record; real_ timestamptz; ids uuid[]; parts_ int := greatest(1, coalesce((p ->> 'parts')::int, 1)); part_ int := coalesce((p ->> 'part')::int, 1); total_ int := (p ->> 'total')::int; name_ text := p ->> 'run';
        n int := 0; in_ int; got_ int; bad_ int; twice_ int; gone int; had int; since date; sure_ boolean; why text; short text; seen uuid[] := '{}';
begin
  select * into t from pay_teams where team_id = p_team for update;
  if t.team_id is null or not (t.is_on and t.real_on) then raise exception 'off' using errcode = 'P0001'; end if;
  if a is not null then   -- asked again here: they can turn it off while the bot is reading. Off waits for this, then erases it
    perform 1 from pay_people where agent_id = a for update;
    select * into w from pay_read_list(p_team) r where r.id = a; if w.id is null then return jsonb_build_object('ok', true, 'result', 'they turned it off, so nothing was kept'); end if;
    per := w.person;
    if per then select real_at into real_ from pay_persons where person_id = a for update;
    else insert into pay_people (agent_id) values (a) on conflict do nothing; select real_at into real_ from pay_people where agent_id = a for update; end if;
    if per and not w.today and not exists (select 1 from pay_runs r where r.team_id = p_team and r.of_run = name_ and r.who = a) then return jsonb_build_object('ok', true, 'result', 'not their turn yet, so nothing was kept. The answer to “payments” says whose page to read today.'); end if;
    if real_ is null and p ->> 'range' is distinct from 'all' then return jsonb_build_object('error', 'Send all time for that person first. The answer to “payments” says how much to read.'); end if;
  end if;
  update pay_runs set wait = null where team_id = p_team and wait is not null and at < now() - interval '1 day';
  insert into pay_runs (team_id, run, rows, left_out, of_run, agent_id, person_id, part, wait, sure) values (p_team, p_run, coalesce((p ->> 'got')::int, 0), coalesce((p ->> 'left_out')::int, 0), name_, case when not per then a end, case when per then a end, part_, case when a is not null then coalesce(p -> 'slips', '[]'::jsonb) end, coalesce((p ->> 'sure')::boolean, false)) on conflict do nothing returning id into rid;
  if rid is null then return jsonb_build_object('ok', true, 'result', 'already had this run, nothing changed'); end if;
  if a is not null then
    delete from pay_runs where team_id = p_team and of_run = name_ and who = a and id <> rid and (part = part_ or part > parts_ or wait is null);   -- the same part, sent again
    select array_agg(r.id), count(distinct r.part), sum(r.rows), sum(r.left_out), bool_or(r.sure) into ids, in_, got_, bad_, sure_ from pay_runs r where r.team_id = p_team and r.of_run = name_ and r.who = a;
    if in_ < parts_ then return jsonb_build_object('ok', true, 'result', 'part ' || part_ || ' of ' || parts_ || ' is in. Send the rest with the same run'); end if;
    with l as (select r.part, e.v ->> 'same' same from pay_runs r cross join lateral jsonb_array_elements(r.wait) e(v) where r.id = any (ids)), d as (select distinct part, same from l)
      select (select count(*) - count(distinct same) from l), case
        when total_ is null then 'Send total: how many lines the page has. Then send it once more.'
        when got_ < total_ then 'Eterna shows ' || total_ || ' lines and only ' || got_ || ' came in. Go through every page, then send them all once more.'
        when got_ > total_ then 'Eterna shows ' || total_ || ' lines and ' || got_ || ' came in, so some came in twice. Send every line once.'
        when exists (select 1 from (select distinct part from d) p1 join (select distinct part from d) p2 on p1.part <> p2.part where not exists (select 1 from d where d.part = p1.part and d.same not in (select y.same from d y where y.part = p2.part))) then 'Two parts have the same lines in them. Send every line once, all in one message if they fit.'
        when got_ > 0 and not sure_ and not w.owner and not exists (select 1 from l join pay_slips z on z.who = a and z.same = l.same) then 'Nothing was kept: no line on that page says it’s theirs. Check that it’s the page of the person you named.' end into twice_, why;
    if why is null and twice_ > greatest(1, got_ / 10) then why := twice_ || ' lines came in more than once. Send every line once, all in one message if they fit.'; end if;
    if why is not null then delete from pay_runs where id = any (ids); return jsonb_build_object('error', why); end if;   -- all of it goes, so the same lines sent again are looked at again
    -- an empty page is a page that didn't load as often as it's an empty one: read today, and nothing else changes
    if got_ = 0 then
      if per then update pay_persons set read_on = door_today(), updated_at = now() where person_id = a; else update pay_people set read_on = door_today(), updated_at = now() where agent_id = a; end if;
    else
      with l as (select r.part, e.i, e.v from pay_runs r cross join lateral jsonb_array_elements(r.wait) with ordinality e(v, i) where r.id = any (ids)),
           q as (select s.*, row_number() over (partition by s.same order by l.part, l.i) k   -- two equal lines on one page stay two
                   from l cross join lateral jsonb_to_record(l.v) s(same text, day text, kind text, entry text, num text, car text, prod text, ap numeric, gross numeric, paid numeric, reserve numeric, rate numeric, split numeric) where pay_day(s.day) is not null and s.paid between -1000000 and 1000000),
           i as (insert into pay_slips as z (agent_id, person_id, same, day, kind, entry, num, carrier, product, ap, gross, paid, reserve, rate, split, run_id)
                 select case when not per then a end, case when per then a end, left(q.same, 70) || case when q.k > 1 then '#' || q.k else '' end, pay_day(q.day), q.kind, q.entry, case when q.kind = 'own' then left(q.num, 30) end, left(q.car, 60), case when q.kind = 'own' then left(q.prod, 160) end, case when q.kind = 'own' and q.ap between 0 and 1000000 then q.ap end,
                        case when q.kind = 'own' and abs(q.gross) <= 1000000 then q.gross end, q.paid, case when abs(q.reserve) <= 1000000 then q.reserve end, case when q.kind = 'own' and q.rate between 0 and 300 then q.rate end, case when q.kind = 'own' and q.split between 0 and 100 then q.split end, rid from q
                 on conflict (who, same) do update set kind = excluded.kind, entry = excluded.entry, num = excluded.num, carrier = excluded.carrier, product = excluded.product, ap = excluded.ap, gross = excluded.gross, rate = excluded.rate, split = excluded.split, run_id = excluded.run_id returning (z.xmax = 0) new_)
      select count(*) filter (where new_) into n from i;
      since := case when p ->> 'range' = 'all' then '-infinity'::date else door_today() - 58 end;
      select count(*), count(*) filter (where z.run_id is distinct from rid) into had, gone from pay_slips z where z.who = a and z.day >= since;
      if bad_ > 0 then short := bad_ || ' lines couldn’t be read' || case when gone > 0 then ', so nothing was taken away' else '' end;
      elsif gone > greatest(3, n + (had - gone) / 5) then short := gone || ' lines from before weren’t on the page, so nothing was taken away';
      elsif gone > 0 then delete from pay_slips z where z.who = a and z.day >= since and z.run_id is distinct from rid; end if;
      update pay_runs set wait = null, fresh = case when id = rid then n else 0 end, people = 1 where id = any (ids);   -- the lines are on their page now, so they don't wait here any more
      if per then update pay_persons set real_at = case when p ->> 'range' = 'all' then coalesce(real_at, now()) else real_at end, read_on = door_today(), updated_at = now() where person_id = a;
      else
        update pay_people set real_at = case when p ->> 'range' = 'all' then coalesce(real_at, now()) else real_at end, read_on = door_today(), updated_at = now() where agent_id = a;
        -- a person's lines never count in the check of our math: only an account that has a page and can turn it off is part of that
        if t.real_seen is null then perform pay_tell(p_team, 'The first payments came in from Eterna', 'Nobody on the team sees them yet. Look at yours on your Pay page, then open Pay for the team and tap Show them.', 'eterna_pay_first:' || p_team); else perform pay_fit_run(); end if;
      end if;
    end if;
  end if;
  for x in select b from jsonb_array_elements(coalesce(p -> 'balances', '[]'::jsonb)) b order by b ->> 'agent' limit 500 loop
    perform 1 from pay_people where agent_id = (x ->> 'agent')::uuid for update;
    if not exists (select 1 from pay_readable(p_team) r where r.id = (x ->> 'agent')::uuid) then continue; end if;
    insert into pay_balances (agent_id, balance, reserve, debt) values ((x ->> 'agent')::uuid, door_num(x, 'balance', -1000000, 1000000), door_num(x, 'reserve', -1000000, 1000000), door_num(x, 'debt', -1000000, 1000000))
      on conflict (agent_id) do update set balance = excluded.balance, reserve = excluded.reserve, debt = excluded.debt, at = now();
    seen := seen || (x ->> 'agent')::uuid;
  end loop;
  if a is null then update pay_runs set people = (select count(distinct u) from unnest(seen) u) where id = rid; end if;
  -- somebody who left every team that has this keeps nothing here
  perform pay_forget(k.agent_id) from (select agent_id from pay_slips where agent_id is not null union select agent_id from pay_balances) k where not pay_is_owner(k.agent_id) and not exists (select 1 from agent_team_members m join pay_teams z on z.team_id = m.team_id and z.real_on where m.agent_id = k.agent_id);
  perform pay_persons_tidy(p_team);
  update pay_teams set last_at = now(), stopped = null where team_id = p_team;
  delete from pay_runs where team_id = p_team and at < now() - interval '60 days';
  return jsonb_build_object('ok', true, 'result', 'saved' || coalesce('. ' || short, ''), 'new', n);
end $$;

-- 5. The page -----------------------------------------------------------------------------------------------------------------------------------------
-- p_agent: their account, or null. p_person: their row on the Agents page, or null. p_lead: the leader's copy. p_row: only its level and sums, for the list.
-- What a leader's copy has that the agent's own may not: the level and the product Eterna shows for the person, while their account isn't matched to Eterna yet.
create or replace function public.pay_page(p_team uuid, p_agent uuid, p_person uuid, p_month date, p_lead boolean, p_row boolean default false) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tid uuid := p_team; me pay_people; t pay_teams; m0 date := date_trunc('month', coalesce(p_month, door_today()))::date; m1 date := (date_trunc('month', coalesce(p_month, door_today())) + interval '1 month')::date; now_ date := door_today(); late date := door_today() - 5; lead boolean := false; person uuid := p_person;
        acc jsonb[] := '{}'; items jsonb; paid jsonb := '[]'; lines jsonb[] := '{}'; i jsonb; x jsonb; q record; z record; used text[] := '{}'; got boolean[] := '{}'; k int; by_ record; left_ numeric; owes numeric; owe_day date; take numeric; bal pay_balances; real boolean; how_ text; own_ boolean := coalesce(pay_is_owner(p_agent), false); cur jsonb; tie pay_ties;
        per pay_persons; src uuid := p_agent; early boolean; sums jsonb; fit jsonb; timing jsonb; amt_ numeric;
begin
  if tid is null or p_lead is null or coalesce(p_agent, p_person) is null then return null; end if;
  select * into t from pay_teams where team_id = tid; select * into per from pay_eterna(tid, person, p_agent);
  if p_lead then
    if p_agent in (select pay_never(tid)) then return null; end if;   -- never, whoever asks
    -- what they typed about owing isn't even read
    select y.levels, y.how, y.real_at, y.real_off, y.read_on into me.levels, me.how, me.real_at, me.real_off, me.read_on from pay_people y where y.agent_id = p_agent;
    if coalesce(me.levels, '[]') = '[]'::jsonb then me.levels := per.levels; end if;
  else
    select * into me from pay_people where agent_id = p_agent;
  end if;
  me.agent_id := p_agent; me.levels := coalesce(me.levels, '[]'); me.how := coalesce(me.how, 'advance'); me.over := coalesce(me.over, '{}'); cur := pay_level_on(me.levels, now_);
  if p_lead then
    -- Eterna's lines: only once the owner showed the team theirs, and never when they turned it off. Their account's own, or the person's
    real := coalesce(t.real_on and t.real_seen is not null and me.real_off is null and (me.real_at is not null or per.real_at is not null and not pay_person_off(tid, per)), false);
  else
    select * into tie from pay_ties where agent_id = p_agent and team_id = tid and status = 'yes';
    -- the owner's overrides are only what Eterna really paid him: never an estimate for a teammate
    lead := not own_ and exists (select 1 from team_leaders(tid) l where l = p_agent); owe_day := (me.owe_at at time zone 'America/Chicago')::date;
    -- Eterna's own lines: on for the team, looked at once (the owner sees his own before that), not turned off by them, and their whole page came in
    -- what was read for them before they were matched counts until their own first page is in
    real := coalesce(t.real_on and (t.real_seen is not null or own_) and me.real_off is null and (me.real_at is not null or tie.id is not null and per.real_at is not null), false);
    -- P1286: signed up, and not matched to Eterna yet. true: their payments are in and their leaders see them. false: they'll be read. Their page says so, and has the switch
    if t.real_on and tie.id is null and person is not null and me.real_at is null and me.real_off is null and p_agent not in (select pay_never(tid)) then
      if per.real_at is not null and not pay_person_off(tid, per) then early := t.real_seen is not null;
      elsif exists (select 1 from pay_to_read(tid) y where y.id = person) then early := false; end if;
    end if;
  end if;
  if me.real_at is null then src := per.person_id; end if;
  for x in select * from jsonb_array_elements(pay_deals(tid, p_agent, person, m0 - 150)) loop
    if (p_lead or tie.id is not null) and x ->> 'eprod' is null and x ->> 'tprod' is not null then x := x || jsonb_build_object('eprod', x ->> 'tprod'); end if;   -- what Eterna calls it, from the team's list
    acc := array_append(acc, pay_item(x, me, true, null, null));
  end loop;
  if lead then
    for q in select pp.id, pp.agent_id, pp.name from team_people pp where pp.team_id = tid and me.over ? pp.id::text and pp.agent_id is distinct from p_agent and pay_here(pp)
        -- P1286: one person on two rows, and both were picked: their account's row has it all. And never the leader's own second row
        and not exists (select 1 from pay_tied(tid) b where b.person = pp.id and (b.agent = p_agent or exists (select 1 from team_people z_ where z_.team_id = tid and z_.agent_id = b.agent and me.over ? z_.id::text and pay_here(z_)))) loop
      for x in select * from jsonb_array_elements(pay_deals(tid, q.agent_id, q.id, m0 - 150)) loop
        i := pay_item(x, me, false, team_short_name(q.name), (me.over ->> q.id::text)::int);
        -- the gap between two comp levels is never listed: next to Eterna's own line, the AP would give the teammate's level away
        if i ->> 'no' is distinct from 'override' then acc := array_append(acc, i); end if;
      end loop;
    end loop;
  end if;
  -- what really came in: Eterna's own lines, else what they tapped
  if real then
    if not p_lead then select * into bal from pay_balances where agent_id = p_agent; end if;
    -- what a line is held against, worked out once: a page can have thousands of lines
    select coalesce(array_agg(a ->> 'kind' = 'own' and a ->> 'state' <> 'twice' order by o), '{}') own, array_agg(payment_norm_policy(a ->> 'num') order by o) num, array_agg(a ->> 'carrier' order by o) car, array_agg((a ->> 'ap')::numeric order by o) ap,
           array_agg(coalesce((a ->> 'pay')::date, (a ->> 'sold')::date) order by o) due, array_agg((a ->> 'slip')::date order by o) slip, array_agg(case when a ->> 'kind' = 'override' then (a -> 'est' ->> 'net')::numeric end order by o) share, array_agg((a -> 'est' ->> 'gross')::numeric order by o) gross,
           array_agg((a -> 'paid' ->> 'amt')::numeric order by o) said, array_agg((a -> 'paid' ->> 'on')::date order by o) said_on, coalesce(array_agg(o::int order by o) filter (where a ->> 'kind' = 'own' and a ->> 'state' <> 'twice' and payment_norm_policy(a ->> 'num') is null), '{}') bare,
           coalesce(array_agg(o::int order by o) filter (where a ->> 'kind' = 'own' and a ->> 'state' <> 'twice'), '{}') every, coalesce(array_agg(o::int order by o) filter (where a ->> 'kind' = 'override' and a ? 'est'), '{}') shares, coalesce(array_agg(o::int order by o) filter (where a ? 'paid' and a ->> 'state' <> 'twice'), '{}') tapped
      into by_ from unnest(acc) with ordinality v(a, o);
    got := array_fill(false, array[greatest(1, cardinality(acc))]);
    for z in with c as materialized (select d.carrier, pay_car(d.carrier) car from (select distinct carrier from pay_slips where who = src and carrier is not null) d)
             select s.*, payment_norm_policy(s.num) nn, c.car, pay_workday(s.day, 1) lands from pay_slips s left join c on c.carrier = s.carrier where s.who = src and s.day >= m0 - 150 and s.entry <> 'payout'
                -- a line that isn't about a deal is about their balance: a debt that moved or was paid, reserve that came back. Eterna can write one as their own line or as an
                -- override, so a leader's copy has only what was earned or taken back on a deal: with a carrier, and something earned (paid and held back together, where
                -- Eterna's own amount isn't there). The door calls anything with debt, reserve or balance in it 'other', with nothing earned
                and (not p_lead or s.carrier is not null and case when s.kind = 'own' and s.entry = 'other' then s.gross > 0 when s.kind = 'own' and s.gross is not null then s.gross <> 0
                       when s.kind = 'own' or s.kind = 'override' and s.entry <> 'other' then case when s.entry = 'chargeback' then s.paid + coalesce(s.reserve, 0) <> 0 else s.paid + coalesce(s.reserve, 0) > 0 end else false end)
              order by s.day, s.id loop
      k := null;
      if z.kind = 'own' then
        -- the policy number; no number on one of the two: the same carrier, nearly the same AP, near its day
        if z.nn is not null then select o into k from unnest(array_positions(by_.num, z.nn)) o where by_.own[o] order by got[o], abs(by_.ap[o] - z.ap), abs(z.day - by_.due[o]), acc[o] ->> 'key' limit 1; end if;
        if k is null then select o into k from unnest(case when z.nn is null then by_.every else by_.bare end) o where by_.car[o] = z.car and abs(by_.ap[o] - z.ap) <= greatest(12, z.ap * 0.02) and abs(z.day - by_.due[o]) <= 60 order by got[o], abs(by_.ap[o] - z.ap), abs(z.day - by_.due[o]), acc[o] ->> 'key' limit 1; end if;
      elsif z.kind = 'override' and z.paid > 0 then   -- it says no deal, so: the same carrier, the amount we expected, near its day
        select o into k from unnest(by_.shares) o where not got[o] and by_.car[o] = z.car and abs(by_.share[o] - z.paid) <= greatest(1, z.paid * 0.02) and abs(z.day - by_.slip[o]) <= 10 order by abs(z.day - by_.slip[o]), abs(by_.share[o] - z.paid), acc[o] ->> 'key' limit 1;
      end if;
      -- they tapped it paid before Eterna's line came in: the same money, never counted twice
      if k is null and z.kind in ('own', 'override') and z.paid > 0 then
        select o into k from unnest(by_.tapped) o where not got[o] and acc[o] ->> 'kind' = z.kind and by_.car[o] = z.car and abs(by_.said_on[o] - z.lands) <= 7 and abs(by_.said[o] - z.paid) <= greatest(5, by_.said[o] * 0.05) order by abs(by_.said[o] - z.paid), abs(by_.said_on[o] - z.lands), acc[o] ->> 'key' limit 1;
      end if;
      i := case when k is not null then acc[k] end;
      -- all of it went to what they owe, or to the reserve. A leader's copy is from before that: what was earned, less what's always held back. Nothing at all: no line, and not paid
      amt_ := case when p_lead and z.paid = 0 and z.gross > 0 then round(z.gross * (100 - coalesce(pay_rule(z.car, null, 'reserve', z.day), 0)) / 100, 2) else z.paid end;
      if p_lead and amt_ = 0 then continue; end if;
      -- paid: its advance or its month, also when all of it went to the reserve. A few dollars later on (a bonus, a renewal) aren't the deal being paid
      if k is not null and (z.kind = 'override' or z.entry in ('advance', 'monthly')) and greatest(z.paid, z.gross) > 0 and coalesce(greatest(z.paid, z.gross) >= by_.gross[k] * 0.1, true) and not got[k] then got[k] := true; used := array_append(used, i ->> 'key'); end if;
      lines := array_append(lines, jsonb_strip_nulls(jsonb_build_object('id', z.id, 'on', z.lands, 'slip', z.day, 'amt', amt_, 'held', z.reserve, 'kind', z.kind, 'entry', z.entry, 'carrier', z.car, 'product', z.product, 'ap', case when z.kind = 'own' then z.ap end, 'by', 'eterna',
        'key', i ->> 'key', 'who', i ->> 'who', 'first', i ->> 'first', 'last1', i ->> 'last1', 'said', i -> 'est' -> 'net', 'fell', case when z.paid > 0 then pay_fell(i) end)));
    end loop;
  end if;
  items := to_jsonb(acc); acc := '{}';
  for i in select * from jsonb_array_elements(items) loop
    if i ? 'paid' and i ->> 'state' <> 'twice' and not (i ->> 'key') = any (used) then
      amt_ := (i -> 'paid' ->> 'amt')::numeric; if p_lead and amt_ = 0 then amt_ := (i -> 'est' ->> 'net')::numeric; if amt_ is null then continue; end if; end if;   -- "nothing landed" says they owe
      lines := array_append(lines, jsonb_strip_nulls(jsonb_build_object('id', i ->> 'key', 'on', i -> 'paid' ->> 'on', 'amt', amt_, 'kind', i ->> 'kind', 'entry', 'advance', 'carrier', i ->> 'carrier', 'product', i ->> 'product', 'ap', case when i ->> 'kind' = 'own' then (i ->> 'ap')::numeric end, 'by', 'me', 'key', i ->> 'key', 'who', i ->> 'who', 'first', i ->> 'first', 'last1', i ->> 'last1', 'said', i -> 'est' -> 'net', 'fell', pay_fell(i))));
      used := array_append(used, i ->> 'key');
    end if;
  end loop;
  paid := to_jsonb(lines);
  -- What they still owe comes out of the next pay first. Eterna's balance when it's here; else what they typed, less what went to it since:
  -- a deal they said paid after that, for less than it should have. A leader's copy leaves all of that out: a deal shows its whole estimate
  if p_lead then left_ := 0;
  elsif real and bal.agent_id is not null then left_ := greatest(0, -coalesce(bal.balance, 0)); else
    left_ := coalesce(me.owe, 0);
    select greatest(0, left_ - coalesce(sum(greatest(0, (a -> 'est' ->> 'net')::numeric - (a -> 'paid' ->> 'amt')::numeric)), 0)) into left_ from jsonb_array_elements(items) a
     where a ? 'paid' and a ? 'est' and a ->> 'state' <> 'twice' and (a -> 'paid' ->> 'at')::timestamptz > me.owe_at and (a -> 'paid' ->> 'on')::date >= owe_day;
  end if;
  owes := left_;
  -- a few days late is still on its way; after that it's asked about, not counted
  for i in select a from jsonb_array_elements(items) a order by (a ->> 'pay')::date nulls last, a ->> 'key' loop
    if i ->> 'state' = 'twice' then acc := array_append(acc, i - array['paid', 'num', 'est', 'self', 'no']); continue; end if;
    how_ := case when (i ->> 'key') = any (used) then 'paid' when i ->> 'state' in ('declined', 'canceled', 'lapsed', 'back') then 'out' when i ? 'self' then 'self' when not i ? 'pay' or not i ? 'est' then 'unsure' when (i ->> 'pay')::date < late then 'late' else 'expected' end;
    i := i - array['paid', 'num'] || jsonb_build_object('how', how_);
    if i ? 'est' then
      -- one that was due before they typed what they owe is already in that number
      take := case when how_ = 'expected' or how_ = 'late' and (real or coalesce((i ->> 'pay')::date >= owe_day, true)) then least(left_, (i -> 'est' ->> 'net')::numeric) else 0 end; left_ := left_ - take;
      i := i || jsonb_build_object('amt', (i -> 'est' ->> 'net')::numeric - take) || case when take > 0 then jsonb_build_object('owed', take) else '{}'::jsonb end;
    end if;
    acc := array_append(acc, i);
  end loop;
  items := to_jsonb(acc);
  sums := jsonb_build_object('paid', coalesce((select sum((a ->> 'amt')::numeric) from jsonb_array_elements(paid) a where (a ->> 'on')::date >= m0 and (a ->> 'on')::date < m1), 0),
    'expected', coalesce((select sum((a ->> 'amt')::numeric) from jsonb_array_elements(items) a where a ->> 'how' = 'expected' and (a ->> 'pay')::date >= m0 and (a ->> 'pay')::date < m1), 0),
    'unchecked', coalesce((select sum((a ->> 'amt')::numeric) from jsonb_array_elements(items) a where a ->> 'how' = 'expected' and a -> 'est' ? 'grid' and (a ->> 'pay')::date >= m0 and (a ->> 'pay')::date < m1), 0),
    'late', (select count(*) from jsonb_array_elements(items) a where a ->> 'how' = 'late' and (a ->> 'pay')::date >= m0 and (a ->> 'pay')::date < m1),
    'unsure', (select count(*) from jsonb_array_elements(items) a where a ->> 'how' = 'unsure' and not a ? 'est' and coalesce(a ->> 'pay', a ->> 'draft', a ->> 'sold')::date >= m0 and coalesce(a ->> 'pay', a ->> 'draft', a ->> 'sold')::date < m1));
  if p_lead then
    -- submitted, the way the page itself counts it: every policy they sold that month, whatever happened to it since
    select sums || jsonb_build_object('sold', coalesce(sum((a ->> 'ap')::numeric), 0), 'deals', count(*)) into sums from jsonb_array_elements(items) a where a ->> 'state' <> 'twice' and (a ->> 'sold')::date >= m0 and (a ->> 'sold')::date < m1;
    cur := case when cur is not null then jsonb_strip_nulls(jsonb_build_object('level', (cur ->> 'level')::int, 'program', cur ->> 'program', 'by', cur ->> 'by')) end;
    if p_row then return jsonb_build_object('now', cur, 'sums', sums, 'real', real); end if;
  end if;
  -- everything that touches the month; on this month also what still needs an answer from the last 60 days
  items := coalesce((select jsonb_agg(a order by o) from jsonb_array_elements(items) with ordinality v(a, o) where (a ->> 'sold')::date between m0 - 7 and m1 + 6 or (a ->> 'draft')::date between m0 - 7 and m1 + 6 or (a ->> 'pay')::date between m0 - 7 and m1 + 6 or (a ->> 'on')::date between m0 and m1 - 1
        or now_ >= m0 and now_ < m1 and coalesce(a ->> 'pay', a ->> 'draft', a ->> 'sold')::date >= now_ - 60 and (a ->> 'how' = 'late' or a ->> 'how' = 'unsure' and (a ->> 'no' = 'product' or a ? 'est'))), '[]'::jsonb);
  fit := coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('carrier', c.name, 'ok', coalesce(f.ok, false), 'n', coalesce(f.n, 0), 'close', f.close, 'note', c.note, 'fails', case when not c.self then f.fails end, 'self', case when c.self then true end, 'grid', exists (select 1 from pay_rates r where r.carrier = c.name))) order by coalesce(f.ok, false) desc, f.n desc nulls last, c.name) from pay_carriers c left join pay_fit f on f.carrier = c.name where c.name <> 'Overrides'), '[]'::jsonb);
  timing := (select jsonb_strip_nulls(jsonb_build_object('days', pay_rule('*', null, 'lag', now_), 'sure', not exists (select 1 from pay_rules where kind = 'lag' and source ~* '^guess'), 'limit', pay_rule('*', null, 'limit', now_))));
  if p_lead then
    -- Only these fields, one by one. A new field on the agent's page isn't on the leader's until somebody writes it here. key and id are only a row number: the real ones
    -- name the policy, and a leader can open that one with the client's first name on it. Counted after what's left out, so no gap says there was more. said: only what
    -- Eterna calls the product. What the agent typed themselves can be anything, a client's name too
    return jsonb_build_object('on', true, 'month', m0, 'today', now_, 'any', (select count(*) > 0 from jsonb_array_elements(to_jsonb(acc)) a where a ->> 'state' <> 'twice') or paid <> '[]'::jsonb,
      'me', jsonb_strip_nulls(jsonb_build_object('set', cur is not null, 'now', cur, 'how', me.how)),
      'real', jsonb_strip_nulls(jsonb_build_object('open', t.real_on and t.real_seen is not null, 'here', real, 'day', case when real then case when me.real_at is not null then me.read_on else per.read_on end end)),
      'items', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('key', 'd' || o, 'kind', a -> 'kind', 'carrier', a -> 'carrier', 'product', a -> 'product', 'said', case when a ->> 'said_by' = 'eterna' then a -> 'said' end, 'said_by', a -> 'said_by', 'choices', case when a ? 'choices' then true end, 'ap', a -> 'ap', 'sold', a -> 'sold', 'draft', a -> 'draft', 'slip', a -> 'slip', 'pay', a -> 'pay',
          'state', a -> 'state', 'on', a -> 'on', 'word', a -> 'word', 'eterna', a -> 'eterna', 'how', a -> 'how', 'no', a -> 'no', 'amt', a -> 'amt', 'self', case when a ? 'self' then jsonb_build_object('year', a -> 'self' -> 'year', 'pct', a -> 'self' -> 'pct', 'level', a -> 'self' -> 'level') end,
          'est', case when a ? 'est' then jsonb_build_object('pct', a -> 'est' -> 'pct', 'adv', a -> 'est' -> 'adv', 'hold_pct', a -> 'est' -> 'hold_pct', 'gross', a -> 'est' -> 'gross', 'net', a -> 'est' -> 'net', 'top', a -> 'est' -> 'top', 'level', a -> 'est' -> 'level', 'how', a -> 'est' -> 'how', 'checked', a -> 'est' -> 'checked', 'grid', a -> 'est' -> 'grid') end)) order by o)
        from (select a, row_number() over (order by i_) o from jsonb_array_elements(items) with ordinality v(a, i_) where a ->> 'state' <> 'twice') v), '[]'::jsonb),
      'paid', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', 'p' || o, 'on', a -> 'on', 'slip', a -> 'slip', 'amt', a -> 'amt', 'kind', a -> 'kind', 'entry', a -> 'entry', 'carrier', a -> 'carrier', 'product', a -> 'product', 'ap', a -> 'ap', 'by', a -> 'by', 'said', a -> 'said', 'fell', a -> 'fell')) order by a ->> 'on', o)
        from (select a, row_number() over (order by a ->> 'on', i_) o from jsonb_array_elements(paid) with ordinality v(a, i_) where (a ->> 'on')::date between m0 - 7 and m1 + 6) v), '[]'::jsonb),
      'sums', sums, 'fit', fit, 'timing', timing);
  end if;
  -- leads: they may open Team here too, the same rule as pay_lead_team
  return jsonb_build_object('on', true, 'month', m0, 'today', now_, 'leader', lead, 'owner', own_, 'leads', own_ or lead and exists (select 1 from agent_teams g where g.id = tid and g.kind = 'house'), 'any', to_jsonb(acc) <> '[]'::jsonb or paid <> '[]'::jsonb,   -- any: they have a deal or a payment at all, this month or before
    'me', jsonb_strip_nulls(jsonb_build_object('set', jsonb_array_length(me.levels) > 0, 'levels', me.levels, 'now', cur, 'how', me.how, 'owe', case when real and bal.agent_id is not null then coalesce(me.owe, 0) else owes end, 'owe_on', owe_day, 'over', me.over,
      -- what Eterna shows, and if they should be asked about it: only when they picked another one, and once for each new one
      'eterna', case when me.eterna ? 'level' then jsonb_build_object('level', (me.eterna ->> 'level')::int, 'program', me.eterna ->> 'program', 'since', me.eterna ->> 'since') end,
      'ask', case when me.levels <> '[]'::jsonb and me.eterna ? 'level' and cur ->> 'by' is distinct from 'eterna' and (me.eterna ->> 'level')::int <> (cur ->> 'level')::int and (me.eterna ->> 'level')::int is distinct from me.eterna_no then true end)),
    -- what each step down pays on their program, from the rules. Empty = that program's overrides aren't a share of AP, so they're never worked out
    'gens', case when lead then coalesce((select jsonb_agg(jsonb_build_object('gen', g, 'pct', v) order by g) from (select g, pay_rule('*', (cur ->> 'program') || case when g > 1 then ' ' || g else '' end, 'override', now_) v from generate_series(1, 7) g) z where v is not null), '[]'::jsonb) end,
    'people', case when lead then coalesce((select jsonb_agg(jsonb_build_object('id', pp.id, 'name', pp.name) order by pp.name) from team_people pp where pp.team_id = tid and pp.agent_id is distinct from p_agent and pay_here(pp) and (pp.agent_id is not null or cardinality(pp.sender_keys) > 0 or exists (select 1 from save_policies s where s.person_id = pp.id))), '[]'::jsonb) end,
    -- open: Eterna can bring their payments at all. yes: they didn't turn it off. here: they're on this page. team: not here yet, and their leaders see them already
    'real', jsonb_strip_nulls(jsonb_build_object('open', t.real_on and (own_ or tie.id is not null and tie.twin is false or me.real_at is not null or me.real_off is not null or early is not null), 'yes', me.real_off is null, 'here', real, 'team', case when early then true end, 'at', case when real then t.last_at end, 'balance', case when real then bal.balance end, 'reserve', case when real then bal.reserve end, 'debt', case when real then bal.debt end)),
    'items', items,
    'paid', coalesce((select jsonb_agg(a order by a ->> 'on', a ->> 'id') from jsonb_array_elements(paid) a where (a ->> 'on')::date between m0 - 7 and m1 + 6), '[]'::jsonb),
    'sums', sums, 'fit', fit, 'timing', timing,
    'looks', coalesce((select jsonb_agg(jsonb_build_object('by', l.by_name, 'why', l.why, 'at', l.at) order by l.at desc) from (select * from pay_looks where agent_id = p_agent order by at desc limit 20) l), '[]'::jsonb));
end $$;
create or replace function public.pay_of(p_agent uuid, p_month date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tid uuid := pay_team_of(p_agent);
begin if tid is null then return null; end if; return pay_page(tid, p_agent, pay_person(tid, p_agent), p_month, false); end $$;

-- 6. What a leader opens ----------------------------------------------------------------------------------------------------------------------------------
create or replace function public.pay_team(p_month date default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tid uuid := pay_lead_team(); m0 date; r record; d jsonb; l jsonb; out_ jsonb[] := '{}';
begin
  if p_month is not null and p_month not between door_today() - 800 and door_today() + 400 then raise exception 'Pick a month closer to now' using errcode = '22023'; end if;
  m0 := date_trunc('month', coalesce(p_month, door_today()))::date;
  for r in select p.*, y.levels, p.agent is not null or y.real_at is not null or exists (select 1 from save_policies s where s.person_id = p.person and coalesce(s.sold_on, save_day(s.created_at)) >= m0 - 150)
                  or exists (select 1 from team_people q where q.id = p.person and cardinality(q.sender_keys) > 0) busy from pay_lead_people(tid) p left join pay_persons y on y.person_id = p.person loop
    -- nothing of theirs to add up: only their level
    if r.busy then d := pay_page(tid, r.agent, r.person, m0, true, true); if d is null then continue; end if; l := d -> 'now'; else d := null; l := pay_level_on(r.levels, door_today()); end if;
    out_ := array_append(out_, jsonb_strip_nulls(jsonb_build_object('id', r.id, 'name', r.name, 'account', r.agent is not null, 'level', (l ->> 'level')::int, 'program', l ->> 'program', 'by', l ->> 'by',
      'sold', coalesce((d -> 'sums' ->> 'sold')::numeric, 0), 'deals', coalesce((d -> 'sums' ->> 'deals')::int, 0), 'expected', coalesce((d -> 'sums' ->> 'expected')::numeric, 0), 'unchecked', coalesce((d -> 'sums' ->> 'unchecked')::numeric, 0), 'paid', coalesce((d -> 'sums' ->> 'paid')::numeric, 0),
      'late', coalesce((d -> 'sums' ->> 'late')::int, 0), 'unsure', coalesce((d -> 'sums' ->> 'unsure')::int, 0), 'real', coalesce((d ->> 'real')::boolean, false))));
  end loop;
  return jsonb_build_object('month', m0, 'today', door_today(), 'real', coalesce((select t.real_on and t.real_seen is not null from pay_teams t where t.team_id = tid), false),
    'people', coalesce((select jsonb_agg(a order by (a ->> 'sold')::numeric desc, (a ->> 'expected')::numeric desc, (a ->> 'paid')::numeric desc, lower(a ->> 'name'), a ->> 'id') from unnest(out_) a), '[]'::jsonb));
end $$;
-- p_who: their row on the Agents page, or their account. Somebody they may not open and somebody who isn't there get the same answer.
create or replace function public.pay_agent(p_who uuid, p_month date default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare tid uuid := pay_lead_team(); r record; d jsonb;
begin
  if p_month is not null and p_month not between door_today() - 800 and door_today() + 400 then raise exception 'Pick a month closer to now' using errcode = '22023'; end if;
  select * into r from pay_lead_people(tid) p where p.id = p_who or p.agent = p_who or p.agent = (select z.agent from pay_tied(tid) z where z.person = p_who limit 1) limit 1;
  if r.id is not null then d := pay_page(tid, r.agent, r.person, p_month, true); end if;
  if d is null then raise exception 'You can’t open that one' using errcode = 'P0001', hint = 'who'; end if;
  return d || jsonb_build_object('id', r.id, 'name', r.name, 'account', r.agent is not null);
end $$;

-- 7. Small changes in what's there ----------------------------------------------------------------------------------------------------------------------
do $do$
declare r record; d text; k int;
begin
  for r in select * from (values
    -- the product Eterna shows on the team's own list (P1289). Only a leader's copy reads it: an account gets its products once it's matched (pay_products)
    (1, 'public.pay_deals(uuid, uuid, uuid, date)', $a$where y.item_id = x.id and y.agent_id = p_agent), 'sh',$a$, $b$where y.item_id = x.id and y.agent_id = p_agent), 'tprod', x.product, 'sh',$b$, 1),
    (2, 'public.pay_deals(uuid, uuid, uuid, date)', $a$'eprod', b ->> 'eprod', 'sh', b -> 'sh',$a$, $b$'eprod', b ->> 'eprod', 'tprod', b ->> 'tprod', 'sh', b -> 'sh',$b$, 1),
    -- somebody's second row (Eterna's own, and their account's) is one person: its policies are on their page, and on the leader's copy
    (14, 'public.pay_deals(uuid, uuid, uuid, date)', $a$(p_agent is not null and q.agent_id = p_agent or p_agent is null and q.id = p_person)$a$, $b$(p_agent is not null and (q.agent_id = p_agent or p_person is not null and q.id in (select b_.person from pay_tied(p_team) b_ where b_.agent = p_agent)) or p_agent is null and q.id = p_person)$b$, 1),
    (15, 'public.pay_deals(uuid, uuid, uuid, date)', $a$y.key = x.key and y.agent_id is distinct from q.agent_id)$a$, $b$y.key = x.key and y.agent_id is distinct from coalesce(q.agent_id, p_agent))$b$, 1),
    (16, 'public.pay_deals(uuid, uuid, uuid, date)', $a$z.team_id = y.team_id and z.person_id = p_person and z.key = y.key)$a$, $b$z.team_id = y.team_id and (z.person_id = p_person or p_person is not null and z.person_id in (select b_.person from pay_tied(p_team) b_ where b_.agent = p_agent)) and z.key = y.key)$b$, 1),
    -- "start over" of one account took everybody without an account out of a read's undo
    (17, 'public.pay_erase(uuid)', $a$jsonb_array_elements(h.was) x where x ->> 'a' <> p::text)$a$, $b$jsonb_array_elements(h.was) x where x ->> 'a' is distinct from p::text)$b$, 1),
    -- what was posted from their second row's own WhatsApp number is theirs too
    (18, 'public.pay_deals(uuid, uuid, uuid, date)', $a$or p_agent is null and team_sender_agent(p_team, x.sender_key) is null and x.sender_key in (select unnest(sender_keys) from team_people where id = p_person and team_id = p_team)))$a$, $b$or x.sender_key = any (array(select unnest(b_.sender_keys) from team_people b_ where b_.team_id = p_team and (p_agent is null and b_.id = p_person or p_agent is not null and p_person is not null and b_.id in (select z_.person from pay_tied(p_team) z_ where z_.agent = p_agent)))) and team_sender_agent(p_team, x.sender_key) is null))$b$, 1),
    -- off the team, or deleted: their own row in Eterna has to know (pay_left)
    (19, 'public.pay_left_team()', $a$    perform pay_forget(old.agent_id); delete from pay_policies$a$, $b$    perform pay_left_note(old.agent_id, old.team_id, false);   -- P1286
    perform pay_forget(old.agent_id); delete from pay_policies$b$, 1),
    (20, 'public.pay_account_gone()', $a$begin perform pay_erase(new.id);$a$, $b$begin perform pay_left_note(new.id, null, true); perform pay_erase(new.id);$b$, 1),
    -- levels by person wait with their run, are saved with it and are undone with it
    (3, 'public.pay_hold(uuid, jsonb)', $a$coalesce(x ->> 'car', '') <> '');$a$, $b$coalesce(x ->> 'car', '') <> '');
  perform pay_hold_levels(r.id, p -> 'levels');   -- P1286$b$, 1),
    (4, 'public.pay_apply(uuid)', $a$  select * into h from pay_held where run_id = p_run for update; if h.run_id is null then return; end if;$a$, $b$  perform pay_persons_tidy((select run_.team_id from door_runs run_ where run_.id = p_run));   -- P1286: whoever isn't on the team or in Eterna any more
  select * into h from pay_held where run_id = p_run for update; if h.run_id is null then return; end if;$b$, 1),
    (5, 'public.pay_apply(uuid)', $a$loop kept := kept || pay_tie_in(p_run, x); end loop;$a$, $b$loop kept := kept || pay_tie_in(p_run, x); end loop;
  for x in select * from jsonb_array_elements(h.levels) loop o := pay_person_in(p_run, x); if o is not null then kept := kept || jsonb_build_array(o); end if; end loop;   -- P1286$b$, 1),
    (6, 'public.pay_apply(uuid)', $a$set who = '[]', products = '[]', own = '[]', was$a$, $b$set who = '[]', products = '[]', own = '[]', levels = '[]', was$b$, 1),
    (7, 'public.pay_unapply(uuid)', $a$    elsif x ->> 't' = 'tie' then$a$, $b$    elsif x ->> 't' = 'person' then perform pay_person_back(x);   -- P1286
    elsif x ->> 't' = 'tie' then$b$, 1),
    -- turning it off, erasing it, leaving the team or deleting the account takes what was read before they signed up along
    (8, 'public.pay_forget(uuid)', $a$delete from pay_runs where agent_id = p;$a$, $b$delete from pay_runs where agent_id = p;
  perform pay_person_forget(q.id) from team_people q where q.agent_id = p or q.agent_id is null and exists (select 1 from pay_ties k where k.agent_id = p and k.team_id = q.team_id and k.status <> 'no' and k.npn = q.npn);   -- P1286, also a second row that is them$b$, 1),
    (9, 'public.pay_real_set(uuid, boolean)', $a$and p_team = agent_team_ours()) w; end if;$a$, $b$and p_team = agent_team_ours()) w; perform pay_person_forget(q.id) from team_people q where q.team_id = p_team; end if;$b$, 1),
    (10, 'public.account_clear_person(uuid, profiles, boolean)', $a$  delete from team_call_days where person_id = p.id;$a$, $b$  delete from team_call_days where person_id = p.id;
  perform pay_person_gone(p.id);   -- P1286$b$, 1),
    -- the admin's page counts them too, never who
    (11, 'public.pay_admin()', $a$count(distinct z.agent_id) people, sum(z.rows) filter (where z.agent_id is not null) rows, sum(z.fresh) fresh, sum(z.left_out) filter (where z.agent_id is not null) left_out$a$, $b$count(distinct z.who) people, sum(z.rows) filter (where z.who is not null) rows, sum(z.fresh) fresh, sum(z.left_out) filter (where z.who is not null) left_out$b$, 1),
    (12, 'public.pay_admin()', $a$having count(z.agent_id) > 0$a$, $b$having count(z.who) > 0$b$, 1),
    (13, 'public.pay_admin()', $a$        'off', (select count(*) from agent_team_members m$a$, $b$        'more', (select jsonb_build_object('levels', count(*) filter (where y.levels <> '[]'::jsonb), 'read', count(*) filter (where y.real_at is not null)) from pay_lead_people(t.id) l join pay_persons y on y.person_id = l.person where l.agent is null),   -- P1286: without an account
        'off', (select count(*) from agent_team_members m$b$, 1)) v(i, fn, a, b, n) order by i loop
    r.a := replace(r.a, chr(13), ''); r.b := replace(r.b, chr(13), '');   -- git writes this file with Windows line endings on some computers
    d := replace(pg_get_functiondef(r.fn::regprocedure), chr(13), ''); continue when position(r.b in d) > 0; k := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if k <> r.n then raise exception 'P1286: % moved (%: % times)', r.fn, r.i, k; end if; execute replace(d, r.a, r.b);
  end loop;
end $do$;

-- Two rows became one: one level, the one Eterna was read for last. What was paid moves along, unless both had some, or under two license numbers: then it's read again.
create or replace function public.pay_person_joined(p_keep uuid, p_drop uuid) returns void language plpgsql security definer set search_path = public as $$
declare k pay_persons; d pay_persons;
begin
  update pay_people set over = (over - p_drop::text) || case when over ? p_keep::text then '{}'::jsonb else jsonb_build_object(p_keep::text, over -> p_drop::text) end where over ? p_drop::text;
  select * into k from pay_persons where person_id = p_keep for update; select * into d from pay_persons where person_id = p_drop for update;
  if d.person_id is not null then
    if k.npn <> d.npn or k.read_on is not null and d.read_on is not null then perform pay_person_forget(p_keep); perform pay_person_forget(p_drop); k.real_at := null; k.read_on := null; d.real_at := null; d.read_on := null; end if;
    update pay_slips set person_id = p_keep where person_id = p_drop; update pay_runs set person_id = p_keep where person_id = p_drop;
    if k.person_id is null or coalesce(d.eterna ->> 'on', '') > coalesce(k.eterna ->> 'on', '') then delete from pay_persons where person_id = p_keep; update pay_persons set person_id = p_keep where person_id = p_drop;
    else delete from pay_persons where person_id = p_drop; end if;
    update pay_persons set real_at = coalesce(k.real_at, d.real_at), read_on = coalesce(k.read_on, d.read_on), npn = coalesce(npn, k.npn, d.npn), updated_at = now() where person_id = p_keep;
  end if;
  update pay_held h set levels = replace(h.levels::text, p_drop::text, p_keep::text)::jsonb, was = replace(h.was::text, p_drop::text, p_keep::text)::jsonb where position(p_drop::text in concat(h.levels, h.was)) > 0;
end $$;

-- 8. They know -------------------------------------------------------------------------------------------------------------------------------------------
-- One bell, once, for everybody who has Pay the day this goes on, in the words their page has. Not a leader or the owner: nobody sees theirs. No email and no text.
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select 'pay_seen', array['agent'], 'Who can see your Pay page', false, null, true, false, false, true, coalesce((select max(sort) from public.notification_types), 0) + 1, true
 where not exists (select 1 from public.notification_types where type = 'pay_seen');
create or replace function public.pay_tell_agents() returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select m.agent_id from agent_team_members m join profiles f on f.id = m.agent_id where pay_team_of(m.agent_id) = m.team_id and not coalesce(f.ghost, false) and m.agent_id not in (select pay_never(m.team_id)) order by m.agent_id loop
    if notify(r.agent_id, 'pay_seen', 'You and your Team Leaders can see your Pay page', 'They see your comp level, deals, products and payments, not your balance or reserve.', '/agent/pay?open=how', false, 'pay_seen') is not null then n := n + 1; end if;
  end loop;
  return n;
end $$;

-- 9. Who may call what -------------------------------------------------------------------------------------------------------------------------------------
do $do$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('pay_lead_team', 'pay_never', 'pay_tied', 'pay_alike', 'pay_eterna', 'pay_person_off', 'pay_left_key', 'pay_left_note', 'pay_lead_people', 'pay_level_step', 'pay_level_in', 'pay_person_in', 'pay_person_back', 'pay_hold_levels', 'pay_person_forget', 'pay_person_gone', 'pay_persons_tidy',
             'pay_to_read', 'pay_read_list', 'pay_ask', 'pay_take', 'pay_page', 'pay_of', 'pay_team', 'pay_agent', 'pay_person_joined', 'pay_tell_agents') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $do$;
grant execute on function public.pay_team(date), public.pay_agent(uuid, date) to authenticated;      -- each asks pay_lead_team first
grant execute on function public.pay_ask(uuid), public.pay_take(uuid, text, jsonb) to service_role;   -- the Eterna door, as before
