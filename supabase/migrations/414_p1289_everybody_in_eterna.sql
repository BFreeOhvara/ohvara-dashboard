-- P1289. Everybody in Eterna is in Ohvara, with all their numbers: whoever is on Contracting, in Onboarding (never an Invalid one) or on a policy gets a row on the
-- Agents page by itself. Add-only. Undo: supabase/undo/414_undo.sql
--
-- They come in quietly: out = 'eterna'. Everything that emails, texts, reminds, asks, alerts or counts a team already goes by "out is null", so none of it sees them.
-- That stays so until a leader taps "Follow them" or they sign up. Submitted and Retention count them. Comp level is never on a row here (see pay_*).
--
-- Who's who: a license number, an email, a leader's answer, or the name Eterna itself wrote for somebody (eterna_as). Never a name somebody has in Ohvara: that's asked.

set local lock_timeout = '4s';   -- a table somebody is using: stop, with nothing changed, before the portal has to wait behind this

-- 1. Room for it ---------------------------------------------------------------------------------------------------------------------------------
alter table public.team_people drop constraint if exists team_people_out_check;
alter table public.team_people add constraint team_people_out_check check (out in ('left', 'eterna'));   -- eterna: came in from Eterna, and nobody follows them yet
alter table public.team_people add column if not exists eterna_as text[] not null default '{}';          -- the names Eterna itself writes for them, the way the door compares them
alter table public.team_people add column if not exists eterna_seen jsonb not null default '{}';         -- { contracting, onboarding, calls, policies: when that page last had them, npn: true = their license number is Eterna's own }
alter table public.team_people add column if not exists eterna_new timestamptz;                          -- they came in by themselves
alter table public.team_people add column if not exists eterna_gone date;                                -- Eterna's own lists don't have them any more
alter table public.team_people add column if not exists followed_at timestamptz;                         -- a leader follows them, or they signed up
alter table public.door_asks add column if not exists unsure boolean not null default false;             -- the leader said "Not sure" which of two people with that name it is
alter table public.save_policies add column if not exists product text;                                  -- for that team's leaders, on the person's own page
alter table public.save_policies drop constraint if exists save_policies_product_check;
alter table public.save_policies add constraint save_policies_product_check check (char_length(product) <= 160);
alter table public.door_teams add column if not exists whole jsonb not null default '{}';                -- when each page last came in whole: only then is somebody who isn't on it gone
alter table public.door_teams add column if not exists came jsonb;                                       -- the one line for leaders: { at, seen: [who closed it] }
create index if not exists team_people_npn on public.team_people (team_id, npn) where npn is not null;

-- 2. Who somebody is ------------------------------------------------------------------------------------------------------------------------------
-- What an account has proven about itself: the email it confirmed, a phone it was invited on or answered on, and a license number the registry said is theirs.
-- License numbers are public and anybody can type one (P1284). A row nobody signed in to is what a leader wrote or an applicant sent.
create or replace function public.eterna_proof(q public.team_people) returns table (num text, sure boolean, mails text[], cells text[]) language sql stable security definer set search_path to 'public' as $$
  select coalesce(nullif(btrim(q.npn), ''), nullif(btrim(f.npn), '')), q.agent_id is null or (q.eterna_seen ? 'npn' and nullif(btrim(q.npn), '') is not null) or coalesce(f.npn_status = 'verified' and btrim(f.npn) = coalesce(nullif(btrim(q.npn), ''), btrim(f.npn)), false),
         case when q.agent_id is null then team_people_emails(q) else array_remove(array[account_email(q.agent_id)], null) end,
         case when q.agent_id is null then array_remove(coalesce(q.sender_keys, '{}') || sms_e164(q.phone), null) else account_cells(q.agent_id) end
    from (select 1) o left join profiles f on f.id = q.agent_id $$;
-- p is a row Eterna says things about: contracts, clients, calls. Is q surely that person? By a license number or an email it has proven, and a phone too where a leader put
-- them on the list. Anything else is asked on the Agents page. Two people with one email are nobody's proof. (The names are looked at by whoever asks.)
create or replace function public.eterna_may_be(p public.team_people, q public.team_people) returns boolean language sql stable security definer set search_path to 'public' as $$
  select case when coalesce(p.out, '') <> 'eterna' and (coalesce(p.eterna_as, '{}') = '{}' or q.agent_id is null) then true
    else coalesce((select case when x.sure and p.npn <> x.num then false when x.sure and p.npn = x.num then true
        else team_people_emails(p) && x.mails and not exists (select 1 from team_people z where z.team_id = p.team_id and z.id <> p.id and z.id is distinct from q.id and z.out = 'eterna' and lower(z.email) = any (x.mails))
          or coalesce(p.out, '') <> 'eterna' and (sms_e164(p.phone) = any (x.cells) or p.sender_keys && x.cells) end from eterna_proof(q) x), false) end $$;
-- "Mike Stone" signs up with the license number of Eterna's "Michael Stone": the number and the last name are enough, or the number and the email. team_people_match wants
-- first names that begin alike, which is right for a phone two people share, and wrong for a license number.
create or replace function public.eterna_same(p public.team_people, q public.team_people) returns boolean language sql stable set search_path to 'public' as $$
  select coalesce(p.out = 'eterna' and p.npn = q.npn and team_people_match(p, q) <> 'no' and (lower(p.email) = lower(q.email)
    or q.agent_id is not null and p.eterna_seen ? 'npn' and (select x.sure from eterna_proof(q) x)     -- the registry says it's theirs, however each place writes the name
    or not team_names_apart(array[p.name], array[q.name]) and team_name_whole(p.name) and team_name_whole(q.name)), false) $$;
-- The owner is nobody's teammate, also where Pay is off: never somebody who comes in from Eterna.
create or replace function public.door_owner(p_team uuid) returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('id', f.id, 'name', btrim(f.full_name), 'npn', nullif(btrim(f.npn), ''), 'owner', true) from profiles f
   where f.is_owner and f.role::text = 'admin' and f.deleted_at is null and coalesce(btrim(f.full_name), '') <> '' and p_team = agent_team_ours() limit 1 $$;
-- From now on they're followed. What was open before is on the list, and is nobody's alert tomorrow morning.
create or replace function public.eterna_on(p_person uuid) returns void language sql security definer set search_path to 'public' as $$
  update save_policies set moved_at = now(), told_at = now(), decide_at = now() where person_id = p_person and open_on is not null and closed_on is null $$;
create or replace function public.eterna_turned() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare nm text;
begin
  if old.out = 'eterna' and new.out is null then
    new.followed_at := coalesce(new.followed_at, now());
    if coalesce(current_setting('ohvara.ask', true), '') <> 'joined' then perform eterna_on(new.id); end if;   -- two rows becoming one: team_people_merge did it, for the quiet one alone
  end if;
  -- Their account is on it now, so it goes by their own name. What Eterna writes for them stays in eterna_as. Somebody who deletes their account takes what's under their name with them (P1260).
  if old.eterna_new is not null and old.agent_id is null and new.agent_id is not null then
    select left(btrim(full_name), 120) into nm from profiles where id = new.agent_id;
    if coalesce(nm, '') <> '' and nm <> new.name then new.aliases := array(select distinct v from unnest(new.aliases || new.name) v where not team_name_same(v, nm)); new.name := nm; end if;
  end if;
  return new;
end $$;
drop trigger if exists eterna_turned on public.team_people;
create trigger eterna_turned before update of out, agent_id on public.team_people for each row
  when (old.out = 'eterna' and new.out is null or old.eterna_new is not null and old.agent_id is null and new.agent_id is not null) execute function public.eterna_turned();

-- 3. Somebody new comes in ------------------------------------------------------------------------------------------------------------------------
create or replace function public.eterna_add(p_team uuid, p jsonb, p_kind text, p_at timestamptz, p_step text default 'contracting', p_new uuid[] default '{}', p_not uuid[] default '{}') returns uuid language plpgsql security definer set search_path to 'public' as $$
-- One quiet row, or the row they have by now. p: { id, name, npn, email, as, acc }, acc = an account on the team that has no row yet and is surely this one.
-- p_new: came in with this very read, which keeps two people with one name apart. p_not: a leader said it isn't them, or that very read has them as somebody else.
-- What an account only typed (a number nobody checked, an email it didn't confirm) never puts Eterna's own row on it: that's asked.
declare num text := case when p ->> 'npn' ~ '^\d{4,8}$|^\d{10}$' then p ->> 'npn' end; em text := case when p ->> 'email' ~ '^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,20}$' then left(lower(p ->> 'email'), 200) end;
        keys text[] := array(select left(v, 120) from jsonb_array_elements_text(case when jsonb_typeof(p -> 'as') = 'array' then p -> 'as' else '[]'::jsonb end) v where v <> '' limit 8);
        nm text := left(btrim(p ->> 'name'), 120); seen jsonb; pid uuid; f profiles;
begin
  if coalesce(nm, '') = '' then return null; end if;
  seen := case when p_kind is not null then jsonb_build_object(p_kind, p_at) else '{}'::jsonb end || case when num is not null then '{"npn":true}'::jsonb else '{}'::jsonb end;
  if p ->> 'acc' is not null then
    select x.* into f from profiles x join agent_team_members m on m.agent_id = x.id and m.team_id = p_team where x.id = (p ->> 'acc')::uuid and coalesce(x.is_active, true) and x.deleted_at is null;
    select id into pid from team_people where team_id = p_team and agent_id = f.id;
  end if;
  -- they came in since this run was read: their number, their email, or the name Eterna has for them, when it's one person
  if pid is null and num is not null then select q.id into pid from team_people q where q.team_id = p_team and q.npn = num and q.id <> all (p_not) and (q.eterna_seen ? 'npn' or (select o.sure from eterna_proof(q) o) and not team_names_apart(team_people_names(q), array[nm])) order by q.eterna_seen ? 'npn' desc, q.out is distinct from 'left' desc, q.created_at, q.id limit 1; end if;
  if pid is null then
    with c as (select id, out, npn from team_people where team_id = p_team and id <> all (p_new || p_not) and (npn is null or num is null or npn = num) and (lower(email) = em and (agent_id is null or lower(account_email(agent_id)) = em) and team_names_agree(team_people_names(team_people), array[nm]) in ('same', 'full', 'first') or eterna_as && keys and (email is null or em is null or lower(email) = em)))
    select (array_agg(id))[1] into pid from c x   -- somebody taken off the team only counts when it's nobody else on it; two license numbers are two people
     where out is distinct from 'left' or not exists (select 1 from c y where y.out is distinct from 'left' and (x.npn is null or y.npn is null or x.npn = y.npn)) having count(*) = 1;
  end if;
  if pid is not null then
    update team_people q set eterna_as = array(select distinct v from unnest(q.eterna_as || keys) v), eterna_seen = q.eterna_seen || case when q.npn is distinct from num and q.npn is not null then seen - 'npn' else seen end, npn = coalesce(q.npn, num), eterna_gone = null where q.id = pid;
  elsif f.id is not null then   -- on the team in Ohvara already, so their own row and nothing quiet about it
    insert into team_people (id, team_id, agent_id, name, phone, email, npn, step, step_at, step_dates, eterna_as, eterna_seen)
    select (p ->> 'id')::uuid, p_team, f.id, left(btrim(f.full_name), 120), f.phone, f.email, coalesce(num, nullif(btrim(f.npn), '')), 'selling', m.joined_at, jsonb_build_object('selling', m.joined_at), keys, seen
      from agent_team_members m where m.agent_id = f.id and m.team_id = p_team returning id into pid;
    perform team_people_say(pid, null, 'Eterna', 'import', 'Added from Eterna');
  else
    insert into team_people (id, team_id, name, email, npn, step, step_at, step_dates, out, eterna_as, eterna_seen, eterna_new)
    values ((p ->> 'id')::uuid, p_team, nm, em, num, p_step, now(), jsonb_build_object(p_step, now()), 'eterna', keys, seen, now()) returning id into pid;
    perform team_people_say(pid, null, 'Eterna', 'import', 'Added from Eterna');
  end if;
  delete from door_others where team_id = p_team and (npn <> '' and npn = num or npn = '' and key = any (keys));
  -- a question that's open about that very name alone can mean them too from now on: "which one", never "someone else"
  update door_asks z set options = z.options || pid where z.team_id = p_team and z.status = 'open' and z.npn is null and z.key = any (keys) and not pid = any (z.options);
  return pid;
end $$;
-- Everybody new in a run gets their row when it's saved. The run knows their id already; where they had a row by then, the run is told whose it is.
create or replace function public.door_new(p_run uuid) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare r door_runs; x jsonb; a text; b uuid; made uuid[] := '{}'; came jsonb := '[]';
begin
  select * into r from door_runs where id = p_run;
  for x in select i -> 'new' from jsonb_array_elements(r.items) i where jsonb_typeof(i -> 'new') = 'object' limit 500 loop
    a := x ->> 'id'; if exists (select 1 from team_people where id = a::uuid) then continue; end if;
    b := eterna_add(r.team_id, x, r.kind, r.at, case when r.kind = 'policies' then 'selling' else 'contracting' end, made, coalesce(r.found, '{}') || array(select v::uuid from jsonb_array_elements_text(case when jsonb_typeof(x -> 'not') = 'array' then x -> 'not' else '[]'::jsonb end) v));
    if b is null then continue; end if;
    if b::text = a then made := made || b; came := came || jsonb_build_array(jsonb_build_object('p', b, 'new', true));
    else update door_runs q set items = replace(q.items::text, a, b::text)::jsonb, found = array_replace(q.found, a::uuid, b), seen = array(select replace(v, a, b::text) from unnest(q.seen) with ordinality z(v, i) order by i) where q.id = p_run; end if;
  end loop;
  -- their leaders read it on the Agents page, the first time only: a line there, never a bell
  if cardinality(made) > 0 then update door_teams set came = jsonb_build_object('at', now(), 'seen', '[]'::jsonb) where team_id = r.team_id and door_teams.came is null; end if;
  return came;
end $$;
-- Two people here have that very name in Eterna, so the question is which of them.
create or replace function public.door_which(a public.door_asks) returns boolean language sql stable security definer set search_path to 'public' as $$
  select count(*) > 1 from team_people p where p.id = any (a.options) and a.key = any (p.eterna_as) and (a.npn is null or p.npn is null or p.npn = a.npn) $$;
-- "Someone else" is somebody new. Where two people here have that name in Eterna it means "Not sure", and then nobody comes in.
create or replace function public.door_someone(a public.door_asks) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare k text; em text;
begin
  if door_which(a) then return null; end if;
  k := case when a.rows ? 'contracting' then 'contracting' when a.rows ? 'policies' then 'policies' when a.rows ? 'onboarding' and a.rows #>> '{onboarding,row,onb,status}' is distinct from 'Invalid' then 'onboarding' end;
  if k is null then return null; end if;
  em := coalesce(a.rows #>> '{onboarding,row,email}', a.rows #>> '{contracting,row,email}');
  if exists (select 1 from team_people where id = any (a.options) and lower(email) = lower(em)) then em := null; end if;   -- that email is somebody else's here, a leader just said
  return eterna_add(a.team_id, jsonb_build_object('id', gen_random_uuid(), 'name', a.name, 'npn', a.npn, 'email', em, 'as', jsonb_build_array(a.key)), k, a.at, case when k = 'policies' then 'selling' else 'contracting' end, p_not => a.options);
end $$;

-- What a run proved about the people on it: the names Eterna has for them, when each page last had them, who's gone, and two rows that turned out to be one person.
create or replace function public.eterna_tags(p_team uuid, p_kind text, p jsonb) returns void language plpgsql security definer set search_path to 'public' as $$
declare j jsonb; w jsonb;
begin
  update team_people q set eterna_as = array(select distinct v from unnest(q.eterna_as || t.keys) v where v <> ''), eterna_seen = q.eterna_seen || jsonb_build_object(p_kind, now()) || case when q.npn = t.num then '{"npn":true}'::jsonb else '{}'::jsonb end, eterna_gone = null
    from (select key::uuid id, array(select left(v, 120) from jsonb_array_elements_text(value -> 'as') v limit 8) keys, value ->> 'npn' num from jsonb_each(case when jsonb_typeof(p -> 'tags') = 'object' then p -> 'tags' else '{}'::jsonb end)) t
   where q.id = t.id and q.team_id = p_team;
  for j in select * from jsonb_array_elements(case when jsonb_typeof(p -> 'joins') = 'array' then p -> 'joins' else '[]'::jsonb end) limit 200 loop
    if exists (select 1 from team_people where id = (j ->> 0)::uuid and team_id = p_team) and exists (select 1 from team_people where id = (j ->> 1)::uuid and team_id = p_team and out = 'eterna' and agent_id is null and application_id is null) then
      perform team_people_merge((j ->> 0)::uuid, (j ->> 1)::uuid, true); end if;
  end loop;
  delete from door_others o where o.team_id = p_team and exists (select 1 from team_people q where q.team_id = p_team and (o.npn <> '' and q.npn = o.npn or o.npn = '' and o.key = any (q.eterna_as)));
  if coalesce((p ->> 'full')::boolean, false) then
    -- a question this page doesn't ask any more is answered by the page itself
    update door_asks a set rows = a.rows - p_kind where a.team_id = p_team and a.status = 'open' and a.at < now() and a.rows ? p_kind;
    delete from door_asks a where a.team_id = p_team and a.status = 'open' and a.rows = '{}'::jsonb;
    update door_teams set whole = whole || jsonb_build_object(p_kind, now()) where team_id = p_team returning whole into w;
    -- gone: they were on Contracting or in Onboarding, and the newest whole look at both doesn't have them. Nothing is deleted, and they're back the day Eterna has them again.
    if p_kind in ('contracting', 'onboarding') and w ?& array['contracting', 'onboarding'] then
      update team_people q set eterna_gone = door_today() where q.team_id = p_team and q.eterna_gone is null and q.eterna_seen ?| array['contracting', 'onboarding']
         and coalesce((q.eterna_seen ->> 'contracting')::timestamptz, '-infinity') < (w ->> 'contracting')::timestamptz and coalesce((q.eterna_seen ->> 'onboarding')::timestamptz, '-infinity') < (w ->> 'onboarding')::timestamptz
         and not exists (select 1 from door_asks a where a.team_id = p_team and a.status = 'open' and q.id = any (a.options));
    end if;
  end if;
end $$;

-- 4. What the page shows ------------------------------------------------------------------------------------------------------------------------
-- A policy Eterna took off its list, and the same one is there under another number: one policy, so it counts and shows once.
create or replace function public.eterna_twice(s public.save_policies) returns boolean language sql stable set search_path to 'public' as $$
  select s.gone_on is not null and exists (select 1 from save_policies z where z.person_id = s.person_id and z.id <> s.id and z.gone_on is null and lower(z.carrier) = lower(s.carrier) and lower(coalesce(z.first, '')) = lower(coalesce(s.first, ''))
                                              and coalesce(z.last1, '') = coalesce(s.last1, '') and abs(coalesce(z.sold_on, s.sold_on) - coalesce(s.sold_on, z.sold_on)) <= 7) $$;
-- What each person submitted in Eterna: by the day it was sold there, whatever became of it. A policy Eterna took off its list still counts.
create or replace function public.eterna_subs(p_team uuid) returns table (person uuid, m_n int, m_ap numeric, l_n int, l_ap numeric, a_n int, a_ap numeric, last_on date) language sql stable security definer set search_path to 'public' as $$
  with t as (select date_trunc('month', door_today())::date m)
  select s.person_id, count(*) filter (where s.sold_on >= t.m)::int, coalesce(sum(s.ap) filter (where s.sold_on >= t.m), 0), count(*) filter (where s.sold_on >= (t.m - interval '1 month') and s.sold_on < t.m)::int, coalesce(sum(s.ap) filter (where s.sold_on >= (t.m - interval '1 month') and s.sold_on < t.m), 0),
         count(*)::int, coalesce(sum(s.ap), 0), max(s.sold_on)
    from save_policies s cross join t where s.team_id = p_team and (s.gone_on is null or not eterna_twice(s))
   group by s.person_id $$;
create or replace function public.eterna_people_json(p_team uuid) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare d door_teams; r jsonb; me uuid := auth.uid();
begin
  select * into d from door_teams where team_id = p_team and is_on;
  if d.team_id is null then return null; end if;
  with s as materialized (select * from eterna_subs(p_team)),
  q as (select p.*, s.last_on, greatest(s.last_on, case when p.eterna ->> 'status' is distinct from 'Invalid' and p.eterna ->> 'at' ~ '^\d{4}-\d{2}-\d{2}$' then (p.eterna ->> 'at')::date end,
                (select max((c ->> 'at')::date) from jsonb_array_elements(p.carriers) c where c ->> 'at' ~ '^\d{4}-\d{2}-\d{2}$')) moved_on
          from team_people p left join s on s.person = p.id where p.team_id = p_team and p.out = 'eterna')
  select jsonb_build_object('today', door_today(), 'list', coalesce((select is_on from save_teams where team_id = p_team), false), 'read', (select imports -> 'policies' ->> 'at' from team_tracker_settings where team_id = p_team),
    'sums', (select jsonb_build_object('month', jsonb_build_array(coalesce(sum(m_n), 0), coalesce(sum(m_ap), 0)), 'last', jsonb_build_array(coalesce(sum(l_n), 0), coalesce(sum(l_ap), 0)), 'all', jsonb_build_array(coalesce(sum(a_n), 0), coalesce(sum(a_ap), 0))) from s),
    'off', (select jsonb_build_object('month', coalesce(sum(m_n), 0), 'last', coalesce(sum(l_n), 0), 'all', coalesce(sum(a_n), 0)) from s join team_people p on p.id = s.person and p.out = 'left'),
    'subs', coalesce((select jsonb_object_agg(s.person, jsonb_build_array(m_n, m_ap, l_n, l_ap, a_n, a_ap)) from s), '{}'::jsonb),
    'gone', coalesce((select jsonb_object_agg(id, eterna_gone) from team_people where team_id = p_team and out is null and eterna_gone is not null), '{}'::jsonb),
    -- followed since yesterday, and nothing else ties them to the team yet: a leader can still undo it
    'fresh', coalesce((select jsonb_agg(p.id) from team_people p where p.team_id = p_team and p.out is null and p.eterna_new is not null and p.followed_at > now() - interval '1 day' and p.agent_id is null and p.application_id is null and not exists (select 1 from team_path w where w.person_id = p.id)), '[]'::jsonb),
    -- on the team's list because a leader follows them, and they haven't signed up: when somebody does under a name like theirs, the page asks
    'known', coalesce((select jsonb_agg(p.id) from team_people p where p.team_id = p_team and p.out is null and p.eterna_new is not null and p.agent_id is null and p.application_id is null), '[]'::jsonb),
    -- an account that hasn't confirmed its email yet: the question says so
    'open', coalesce((select jsonb_agg(p.id) from team_people p where p.team_id = p_team and p.out is null and p.agent_id is not null and p.email is not null and account_email(p.agent_id) is null), '[]'::jsonb),
    -- how many came in with the first read, once, until each leader closes it
    'came', case when d.came is not null and not coalesce(d.came -> 'seen' ? me::text, false) and (d.came ->> 'at')::timestamptz > now() - interval '30 days' then
        nullif((select count(*) from team_people where team_id = p_team and eterna_new between (d.came ->> 'at')::timestamptz - interval '1 minute' and (d.came ->> 'at')::timestamptz + interval '2 days'), 0) end,
    'people', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', q.id, 'name', q.name, 'npn', q.npn, 'email', q.email, 'step', q.step, 'program', q.program, 'states', cardinality(q.states), 'done', (select count(*) from jsonb_array_elements(q.carriers) c where c ->> 'status' = 'Completed'),
          'sent', (select count(*) from jsonb_array_elements(q.carriers) c where c ->> 'status' in ('Sent to Producer', 'Sent to Carrier')), 'part', (select jsonb_agg(c ->> 'name') from jsonb_array_elements(q.carriers) c where c ->> 'status' = 'Partial'), 'status', q.eterna ->> 'status', 'at', q.eterna ->> 'at', 'moved', q.moved_on, 'sold', q.last_on, 'gone', q.eterna_gone, 'only', case when not q.eterna_seen ? 'contracting' and q.last_on is null then true end,
          'not_same', case when cardinality(q.not_same) > 0 then to_jsonb(q.not_same) end, 'close', q.stats -> 'close', 'm3', q.stats -> 'm3')) order by q.name, q.id) from q), '[]'::jsonb)) into r;
  return r;
end $$;
-- One person's page: what Eterna has for them. For a leader of that team.
create or replace function public.eterna_person(p_id uuid) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare tid uuid := team_tracker_scope(); p team_people;
begin
  select * into p from team_people where id = p_id and team_id = tid;
  if p.id is null then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  return jsonb_build_object('id', p.id, 'quiet', p.out = 'eterna', 'carriers', p.carriers, 'states', to_jsonb(p.states), 'program', p.program, 'stats', p.stats, 'eterna', p.eterna, 'calls', door_calls_json(p.id), 'npn', p.npn, 'email', p.email, 'gone', p.eterna_gone, 'since', p.eterna_new,
    'policies', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', s.id, 'first', s.first, 'last1', s.last1, 'carrier', s.carrier, 'product', s.product, 'word', s.word, 'cls', s.cls, 'ap', s.ap, 'sold', s.sold_on, 'since', s.cls_on, 'draft', s.draft_on, 'gone', s.gone_on)) order by s.sold_on desc nulls last, s.id) from save_policies s where s.person_id = p.id and (s.gone_on is null or not eterna_twice(s))), '[]'::jsonb),
    'log', case when p.out = 'eterna' then coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'by', l.by_name, 'text', l.text) order by l.id desc) from (select * from team_people_log where person_id = p.id order by id desc limit 20) l), '[]'::jsonb) end);
end $$;
-- follow: they're on the team's list like everybody else from now on. off: they stay off. quiet: undo of either.
create or replace function public.eterna_set(p_id uuid, p_what text) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare tid uuid := team_tracker_scope(); me uuid := auth.uid(); who text; p team_people;
begin
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));
  select * into p from team_people where id = p_id and team_id = tid for update;
  if p.id is null then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  select full_name into who from profiles where id = me;
  if p_what = 'follow' then
    if p.out is null then return jsonb_build_object('ok', true, 'id', p.id); end if;   -- somebody else did it already, or they signed up
    if p.out <> 'eterna' then raise exception 'That person left the team' using errcode = 'P0001'; end if;
    update team_people set out = null, followed_at = now(), step_at = now(), confirmed_at = now(), confirmed_by = who, updated_at = now() where id = p.id;
    perform team_people_say(p.id, me, who, 'note', 'Follows them now');
  elsif p_what = 'off' then
    if p.out is distinct from 'eterna' then raise exception 'That person is on the team now' using errcode = 'P0001'; end if;
    update team_people set out = 'left', out_at = now(), updated_at = now() where id = p.id;
    perform team_people_say(p.id, me, who, 'note', 'Took them off the list');
  elsif p_what = 'quiet' then
    if p.eterna_new is null or p.agent_id is not null or p.application_id is not null or exists (select 1 from team_path where person_id = p.id) or p.out is null and p.followed_at < now() - interval '1 day' then raise exception 'That can’t be undone any more' using errcode = 'P0001'; end if;
    if p.out is distinct from 'eterna' then
      update team_people set out = 'eterna', out_at = null, followed_at = null, updated_at = now() where id = p.id;
      delete from team_ai_asks where person_id = p.id; delete from team_tracker_news where person_id = p.id;   -- nobody is asked or told about them any more
      perform team_people_say(p.id, me, who, 'note', 'Undone');
    end if;
  else raise exception 'Nothing to change' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true, 'id', p.id);
end $$;
create or replace function public.eterna_line_seen() returns void language plpgsql security definer set search_path to 'public' as $$
declare tid uuid := team_tracker_scope();
begin
  update door_teams set came = jsonb_set(came, '{seen}', coalesce(came -> 'seen', '[]'::jsonb) || to_jsonb(auth.uid()::text)) where team_id = tid and came is not null and not coalesce(came -> 'seen' ? auth.uid()::text, false);
end $$;

-- 5. The questions, on the Agents page --------------------------------------------------------------------------------------------------------------
create or replace function public.door_for(p_team uuid) returns jsonb language sql stable security definer set search_path to 'public' as $$
  -- P1283: an option is somebody on the Agents page, or a person on the team who isn't on it yet. P1289: or somebody who came in from Eterna, or left
  -- typed: it's asked because they only typed that license number, and the card says so
  with q as (select a.id ask, a.name nm, a.npn num, a.options, a.who, door_which(a) which, (select to_jsonb(array_agg(k order by k)) from jsonb_object_keys(a.rows) k) pages from door_asks a where a.team_id = p_team and a.status = 'open'
      and not (a.npn is null and exists (select 1 from door_asks z where z.team_id = a.team_id and z.key = a.key and z.status = 'open' and z.npn is not null))),   -- the same name with and without its license number is one question
  o as (select q.ask, q.nm, q.which, q.pages, x.* from q cross join lateral (
      select p.id, p.name, coalesce(p.out = 'left', false) gone, p.npn, coalesce(p.agent_id is not null and p.npn = q.num and not (select z.sure from eterna_proof(p) z), false) typed from team_people p where p.id = any (q.options)
      union all select f.id, f.full_name, false, nullif(btrim(f.npn), ''), coalesce(btrim(f.npn) = q.num and f.npn_status is distinct from 'verified', false) from profiles f where f.id = any (q.who) and coalesce(f.is_active, true) and exists (select 1 from agent_team_members m where m.agent_id = f.id and m.team_id = p_team)) x)
  select case when d.is_on then jsonb_build_object('stopped', d.stopped is not null, 'asks', coalesce((select jsonb_agg(z.j order by z.nm) from (select o.nm, jsonb_strip_nulls(jsonb_build_object('id', o.ask, 'name', o.nm, 'which', case when o.which then true end, 'pages', o.pages,
      'options', jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', o.id, 'name', o.name, 'left', case when o.gone then true end, 'typed', case when o.typed then true end, 'end', right(o.npn, 4))) order by o.gone, o.name, o.npn))) j
      from o group by o.ask, o.nm, o.which, o.pages) z), '[]'::jsonb)) end from door_teams d where d.team_id = p_team $$;
create or replace function public.door_ask_answer(p_ask uuid, p_person uuid) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare tid uuid := team_tracker_scope(); a door_asks; b door_asks; k text; v jsonb; who text; me uuid := p_person; ids uuid[]; two boolean; nobody boolean;
begin
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));   -- P1264
  select * into a from door_asks where id = p_ask and team_id = tid for update;
  if a.id is null or a.status <> 'open' then raise exception 'Someone already answered that' using errcode = 'P0001'; end if;
  if p_person is not null and p_person = any (a.who) then
    -- P1283: on the team in Ohvara but not on the Agents page. Their row starts now, so what Eterna says about them has a place.
    select id into me from team_people where team_id = tid and agent_id = p_person and out is null order by created_at limit 1;
    if me is null then
      insert into team_people (team_id, agent_id, name, phone, email, npn, step, step_at, step_dates, confirmed_at, confirmed_by)
      select tid, p.id, left(btrim(p.full_name), 120), p.phone, p.email, coalesce(nullif(btrim(p.npn), ''), a.npn), 'selling', m.joined_at, jsonb_build_object('selling', m.joined_at), now(), (select full_name from profiles where id = auth.uid())
        from profiles p join agent_team_members m on m.agent_id = p.id and m.team_id = tid where p.id = p_person and coalesce(p.is_active, true) returning id into me;
    end if;
    if me is null then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  elsif p_person is not null and not (p_person = any (a.options) and exists (select 1 from team_people where id = p_person and team_id = tid)) then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  select full_name into who from profiles where id = auth.uid();
  if p_person = any (a.who) then perform pay_said(tid, p_person, a.key, a.name, a.npn); end if;   -- P1284: an admin picked the account, so Pay knows it too
  -- P1283: one part of Eterna has the license number, another only the name. The same name is asked once and settled once.
  -- P1289: two license numbers under one name are two people. Then the name alone stays a question of its own: which of them.
  select count(distinct n) > 1 into two from (select npn n from door_asks where team_id = tid and key = a.key union all select npn from team_people where team_id = tid and a.key = any (eterna_as)) x where n is not null;
  nobody := p_person is null and door_which(a); ids := array[a.id];
  for b in select * from door_asks where team_id = tid and key = a.key and status = 'open' and id <> a.id and (npn is null or a.npn is null) and not two for update loop
    a.rows := b.rows || a.rows; a.npn := coalesce(a.npn, b.npn); ids := ids || b.id;
  end loop;
  if p_person is null then me := door_someone(a); end if;   -- P1289: nobody who's here, so it's somebody new
  update door_asks set status = 'answered', person_id = me, by_id = auth.uid(), answered_at = now(), rows = '{}', unsure = nobody where id = any (ids);
  if two and a.npn is not null and me is not null then update door_asks z set options = array_remove(z.options, me) || me, who = array_remove(z.who, p_person) where z.team_id = tid and z.key = a.key and z.npn is null and z.status = 'open'; end if;
  if me is null then
    insert into door_others (team_id, key, npn, name) select tid, z.key, coalesce(z.npn, ''), z.name from door_asks z where z.id = any (ids) on conflict do nothing;
  else
    delete from door_others o using door_asks z where z.id = any (ids) and o.team_id = tid and o.key = z.key and o.npn = coalesce(z.npn, '');
    if p_person is not null then perform team_people_say(me, auth.uid(), who, 'note', 'Is ' || a.name || ' in Eterna'); end if;
    -- what Eterna said about that name, saved now (only a kind that already saves by itself; the rest comes with the next OK)
    for k, v in select * from jsonb_each(a.rows) loop
      if k in ('contracting', 'onboarding', 'calls') and coalesce((select (oks ->> k)::int from door_teams where team_id = tid), 0) >= 3 then perform door_apply(tid, k, (v ->> 'day')::date, me, v -> 'row', case when p_person is not null then jsonb_build_array('From Eterna') end, null); end if;
    end loop;
    -- the name Eterna has for them: a page that has nothing else knows them from now on
    -- and their license number with it, at once: two people with one name are told apart by it
    update team_people q set npn = coalesce(nullif(btrim(q.npn), ''), a.npn), eterna_as = array(select distinct z from unnest(q.eterna_as || a.key) z), eterna_gone = null,
           eterna_seen = q.eterna_seen || coalesce((select jsonb_object_agg(z, a.at) from jsonb_object_keys(a.rows) z), '{}'::jsonb) || case when a.npn is not null and coalesce(nullif(btrim(q.npn), ''), a.npn) = a.npn then '{"npn":true}'::jsonb else '{}'::jsonb end where q.id = me;
  end if;
  return jsonb_build_object('ok', true, 'id', me, 'new', p_person is null and me is not null);
end $$;

-- 6. Small changes in what's there already ----------------------------------------------------------------------------------------------------------
do $do$
declare r record; d text; k int;
begin
  for r in select * from (values
    -- the door: who's here, with the names Eterna has for them, and which accounts have no row yet
    (1, 'public.door_ctx(uuid, text, text)', $a$'eterna', eterna, 'out', out)) from team_people$a$, $b$'eterna', eterna, 'as', to_jsonb(eterna_as), 'seen', eterna_seen, 'out', out)) from team_people$b$, 1),
    (2, 'public.door_ctx(uuid, text, text)', $a$jsonb_agg(jsonb_build_object('key', key, 'npn', npn, 'person_id', person_id)) from door_asks$a$, $b$jsonb_agg(jsonb_build_object('key', key, 'npn', npn, 'person_id', person_id) || jsonb_build_object('of', to_jsonb(options)) || case when unsure then '{"unsure":true}'::jsonb else '{}'::jsonb end) from door_asks$b$, 1),
    (3, 'public.door_ctx(uuid, text, text)', $a$jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name)) from agent_team_members$a$, $b$jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'npn', case when p.npn_status = 'verified' then nullif(btrim(p.npn), '') end, 'mail', account_email(p.id))) from agent_team_members$b$, 1),
    -- an email an account typed and hasn't confirmed says nothing about who they are yet, and a license number nobody checked is only a reason to ask (typed)
    (48, 'public.door_ctx(uuid, text, text)', $a$'phone', phone, 'email', email, 'program', program$a$, $b$'phone', phone, 'email', case when agent_id is null or exists (select 1 from profiles f where f.id = agent_id and lower(btrim(f.email)) is distinct from lower(btrim(team_people.email))) then email else account_email(agent_id) end, 'typed', (select not x.sure from eterna_proof(team_people) x), 'program', program$b$, 1),
    (44, 'public.door_ctx(uuid, text, text)', $a$    'leaders', coalesce((select$a$, $b$    'owner', door_owner(p_team), 'whole', (select w.whole from door_teams w where w.team_id = p_team),   -- P1289
    'open', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'npn', npn, 'of', to_jsonb(options), 'who', to_jsonb(who))) from door_asks where team_id = p_team and status = 'open'), '[]'::jsonb),
    'others', coalesce((select jsonb_agg(jsonb_build_object('key', o.key, 'npn', o.npn)) from door_others o where o.team_id = p_team and o.npn <> '' and exists (select 1 from team_people t where t.team_id = p_team and o.key = any (t.eterna_as) and t.npn <> o.npn)), '[]'::jsonb),
    'leaders', coalesce((select$b$, 1),
    -- somebody else has that very name in Eterna since a leader said who it is, so it's asked once more
    (47, 'public.door_take(uuid, text, text, date, jsonb)', $a$rows = a.rows || excluded.rows, at = now() where a.status = 'open';$a$, $b$rows = case when a.status = 'open' then a.rows else '{}'::jsonb end || excluded.rows, at = now(), status = 'open', person_id = null, by_id = null, answered_at = null, unsure = false
        where a.status = 'open' or coalesce((x ->> 'again')::boolean, false);$b$, 1),
    (4, 'public.door_take(uuid, text, text, date, jsonb)', $a$    update door_teams set last = last || jsonb_build_object(p_kind, now()), stopped = null$a$, $b$    perform eterna_tags(p_team, p_kind, p);   -- P1289
    update door_teams set last = last || jsonb_build_object(p_kind, now()), stopped = null$b$, 1),
    -- whoever comes in with a run has their row before anything is saved on it
    (5, 'public.door_save(uuid)', $a$bef jsonb := '[]';
begin$a$, $b$bef jsonb := '[]'; came jsonb;
begin$b$, 1),
    (6, 'public.door_save(uuid)', $a$  if r.kind = 'policies' then bef := save_run(r.id); r.items := '[]'; end if;$a$, $b$  came := door_new(r.id); select * into r from door_runs where id = p_run;   -- P1289
  if r.kind = 'policies' then bef := save_run(r.id); r.items := '[]';
    update team_people q set step = 'selling', step_at = now(), step_dates = q.step_dates || jsonb_build_object('selling', now()), updated_at = now() where q.team_id = r.team_id and q.out = 'eterna' and q.step <> 'selling' and exists (select 1 from save_policies s where s.person_id = q.id);
  end if;$b$, 1),
    (7, 'public.door_save(uuid)', $a$i -> 'row', i -> 'words', r.id);$a$, $b$i -> 'row', case when not i ? 'new' then i -> 'words' when not came @> jsonb_build_array(jsonb_build_object('p', i ->> 'p')) then (i -> 'words') - 'New from Eterna' end, r.id);$b$, 1),
    (8, 'public.door_save(uuid)', $a$  end loop;
  update door_runs set status = 'saved', before = bef,$a$, $b$  end loop;
  perform team_people_sync(r.team_id);   -- P1289: whoever signed up goes on the row Eterna has for them
  update door_runs set status = 'saved', before = bef || came,$b$, 1),
    (9, 'public.door_apply(uuid, text, date, uuid, jsonb, jsonb, uuid)', $a$where id = p_person and team_id = p_team and out is null for update;
  if p.id is null then return null; end if;$a$, $b$where id = p_person and team_id = p_team for update;
  if p.id is null then return null; end if;
  -- P1289: somebody who left stays as they were. Only their license number is kept, so two people with one name aren't mixed up
  if p.out = 'left' then p_row := jsonb_build_object('npn', p_row -> 'npn'); r := null; p_words := null; end if;$b$, 1),
    (56, 'public.door_apply(uuid, text, date, uuid, jsonb, jsonb, uuid)', $a$eterna = n.eterna, stats = n.stats,$a$, $b$eterna = n.eterna, stats = n.stats, eterna_seen = case when n.npn = p_row ->> 'npn' then eterna_seen || '{"npn":true}'::jsonb else eterna_seen end,$b$, 1),   -- P1289
    (10, 'public.door_apply(uuid, text, date, uuid, jsonb, jsonb, uuid)', $a$then p_row -> 'onb' ->> 'at' end, d), 'on', d);
    end if;$a$, $b$then p_row -> 'onb' ->> 'at' end, d), 'on', d);
    elsif p.eterna ->> 'at' is null and p_row -> 'onb' ->> 'at' ~ '^\d{4}-\d{2}-\d{2}$' then n.eterna := p.eterna || jsonb_build_object('at', p_row -> 'onb' ->> 'at');   -- P1289: they came in before that date did
    end if;$b$, 1),
    -- undo of a run: whoever came in with it goes too, unless somebody follows them or another page has them as well
    (11, 'public.door_run_undo(uuid)', $a$    if r.kind = 'policies' then kept := kept + save_undo(x, r.id)::int; continue; end if;$a$, $b$    if x ? 'new' then continue; end if;   -- P1289
    if r.kind = 'policies' then kept := kept + save_undo(x, r.id)::int; continue; end if;$b$, 1),
    (55, 'public.door_run_undo(uuid)', $a$stats = nullif(q.stats, 'null'::jsonb), updated_at = now()$a$, $b$stats = nullif(q.stats, 'null'::jsonb), eterna_seen = case when q.npn is null then t.eterna_seen - 'npn' else t.eterna_seen end, updated_at = now()$b$, 1),   -- P1289
    (12, 'public.door_run_undo(uuid)', $a$  ik := case r.kind when 'calls'$a$, $b$  if r.kind = 'policies' then   -- P1289: they were only selling because of what just went
    update team_people q set step = 'contracting', step_at = coalesce((q.step_dates ->> 'contracting')::timestamptz, q.eterna_new, q.step_at), step_dates = (q.step_dates - 'selling') || jsonb_build_object('contracting', coalesce(q.step_dates -> 'contracting', to_jsonb(coalesce(q.eterna_new, q.step_at))))
     where q.team_id = r.team_id and q.out = 'eterna' and q.step = 'selling' and not exists (select 1 from save_policies s where s.person_id = q.id);
  end if;
  with left_ as (delete from team_people q using jsonb_array_elements(coalesce(r.before, '[]'::jsonb)) z where z ? 'new' and q.id = (z ->> 'p')::uuid and q.out = 'eterna' and q.agent_id is null and q.application_id is null
     and not exists (select 1 from save_policies s where s.person_id = q.id) and not exists (select 1 from jsonb_object_keys(q.eterna_seen) e where e not in (r.kind, 'npn')) returning q.id, q.name, q.npn, q.eterna_as),
  -- back on the list of who's in Eterna and not here, which also remembers that there are two people with one name
  out_ as (insert into door_others (team_id, key, npn, name) select distinct on (u.v, coalesce(l.npn, '')) r.team_id, u.v, coalesce(l.npn, ''), left(l.name, 120) from left_ l cross join unnest(l.eterna_as) u(v) order by u.v, coalesce(l.npn, '') on conflict do nothing)
  -- one of two people with the same name went: the name alone doesn't say it's the other one, so that's asked until Eterna has both again
  update team_people o set eterna_as = array(select v from unnest(o.eterna_as) v where v <> all (array(select unnest(eterna_as) from left_))) where o.team_id = r.team_id and o.id <> all (array(select id from left_)) and exists (select 1 from left_ l where l.eterna_as && o.eterna_as);
  update team_people set eterna_gone = null where team_id = r.team_id and eterna_gone >= r.day; update door_teams set whole = whole - r.kind where team_id = r.team_id;
  ik := case r.kind when 'calls'$b$, 1),
    -- a policy's product, for that team's leaders
    (13, 'public.save_apply(uuid, date, uuid, jsonb, uuid)', $a$s.carrier := left(r ->> 'car', 60);$a$, $b$s.carrier := left(r ->> 'car', 60); s.product := coalesce(left(r ->> 'prod', 160), s.product);$b$, 1),
    (14, 'public.save_apply(uuid, date, uuid, jsonb, uuid)', $a$first, last1, carrier, st, ap,$a$, $b$first, last1, carrier, product, st, ap,$b$, 1),
    (15, 'public.save_apply(uuid, date, uuid, jsonb, uuid)', $a$s.last1, s.carrier, s.st, s.ap,$a$, $b$s.last1, s.carrier, s.product, s.st, s.ap,$b$, 1),
    (16, 'public.save_undo(jsonb, uuid)', $a$first, last1, carrier, st, ap,$a$, $b$first, last1, carrier, product, st, ap,$b$, 1),
    (17, 'public.save_undo(jsonb, uuid)', $a$w.last1, w.carrier, w.st, w.ap,$a$, $b$w.last1, w.carrier, w.product, w.st, w.ap,$b$, 1),
    (18, 'public.save_ctx(uuid)', $a$'st', st, 'gone',$a$, $b$'st', st, 'prod', product, 'gone',$b$, 1),
    -- nobody follows them yet, so what they wrote is on nobody's list and rings nobody
    (19, 'public.save_open(save_policies, save_teams)', $a$coalesce(save_kind(s.cls, s.word) = 'act', false))$a$, $b$coalesce(save_kind(s.cls, s.word) = 'act', false)) and not exists (select 1 from team_people q where q.id = s.person_id and q.out = 'eterna')$b$, 1),
    (20, 'public.save_json(save_policies, save_teams, boolean)', $a$'left', (select out is not null from team_people where id = s.person_id)$a$, $b$'left', (select coalesce(out = 'left', false) from team_people where id = s.person_id)$b$, 1),
    (21, 'public.retention_json(uuid, date, uuid)', $a$p.out is not null gone, p.step$a$, $b$coalesce(p.out = 'left', false) gone, coalesce(p.out = 'eterna', false) quiet, p.step$b$, 1),
    (22, 'public.retention_json(uuid, date, uuid)', $a$'agent', agent_id, 'gone', gone,$a$, $b$'agent', agent_id, 'gone', gone, 'quiet', quiet,$b$, 1),
    -- the team's own list, their portals, and "is somebody by that name here?": without them
    (23, 'public.team_people_json(uuid)', $a$left join team_applications a on a.id = p.application_id
   where p.team_id = p_team$a$, $b$left join team_applications a on a.id = p.application_id
   where p.team_id = p_team and p.out is distinct from 'eterna'$b$, 1),
    -- no deal in Ohvara or WhatsApp, and Eterna has one: that's their last deal. Only while Eterna is being read: a list from last week proves nothing about this week
    (45, 'public.team_people_json(uuid)', $a$'deals', s.mo_n), 'last', s.last_at) end,$a$, $b$'deals', s.mo_n), 'last', s.last_at)
                  when p.step = 'selling' and exists (select 1 from door_teams e join team_tracker_settings g on g.team_id = e.team_id where e.team_id = p_team and e.is_on and (g.imports -> 'policies' ->> 'at')::timestamptz > now() - interval '3 days') then
                    (select jsonb_build_object('week', '{"ap":0,"deals":0}'::jsonb, 'month', '{"ap":0,"deals":0}'::jsonb, 'last', (max(z.sold_on) + time '12:00') at time zone 'America/Chicago', 'from', 'eterna') from save_policies z where z.person_id = p.id having max(z.sold_on) is not null) end,$b$, 1),
    (24, 'public.team_paths_json(uuid)', $a$where p.team_id = p_team and (w.person_id is not null$a$, $b$where p.team_id = p_team and p.out is distinct from 'eterna' and (w.person_id is not null$b$, 1),
    (25, 'public.team_people_found(uuid, text, text)', $a$where x.team_id = p_team and (team_name_same$a$, $b$where x.team_id = p_team and x.out is distinct from 'eterna' and (team_name_same$b$, 1),
    -- signing up: by their email in Eterna or their license number. Never by a name alone: the page asks "Same person?"
    (26, 'public.team_people_sync(uuid)', $a$and team_people_match(p, nu) = 'sure' order by lower(p.email) = lower(r.email) desc nulls last, p.out is null desc, p.created_at limit 1;
    if pid is null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.application_id is null and team_name_same(p.name, r.nm);
      if n <> 1 or not exists (select 1 from team_people p where p.id = pid and team_people_match(p, nu) in ('sure', 'maybe') and licensed_may_join(p, nu, r.id)) then pid := null; end if;
    end if;$a$, $b$and team_people_match(p, nu) = 'sure' and eterna_may_be(p, nu) order by lower(p.email) = lower(r.email) desc nulls last, p.out is null desc, p.created_at limit 1;$b$, 1),
    (27, 'public.team_people_sync(uuid)', $a$or exists (select 1 from team_path w where w.person_id = p.id and w.email = lower(r.email)))
       and team_people_match(p, nu) = 'sure' order by lower(p.email) = lower(r.email) desc nulls last, p.out is null desc, p.created_at limit 1;
    if pid is null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.agent_id is null and team_name_same(p.name, r.nm) and not r.agent_id = any (p.not_same);
      if n <> 1 or not exists (select 1 from team_people p where p.id = pid and team_people_match(p, nu) in ('sure', 'maybe') and licensed_may_join(p, nu)) then pid := null; end if;
    end if;$a$, $b$or exists (select 1 from team_path w where w.person_id = p.id and w.email = lower(r.email)) or p.npn = r.npn)
       and (team_people_match(p, nu) = 'sure' or eterna_same(p, nu)) and eterna_may_be(p, nu) order by p.npn = r.npn desc nulls last, lower(p.email) = lower(r.email) desc nulls last, p.out is null desc, p.created_at limit 1;$b$, 1),
    -- a leader's own line with their phone, while what they sent in has another phone and was joined by the email: surely them too, and not by the name
    (57, 'public.team_people_sync(uuid)', $a$out_at = case when out_at >= r.joined_at then out_at end, updated_at = now() where id = pid;$a$, $b$out_at = case when out_at >= r.joined_at then out_at end, updated_at = now() where id = pid;
      for oth in select p.* from team_people p where p.team_id = p_team and p.id <> pid and p.agent_id is null and p.out is null and licensed_may_join(p, nu)   -- P1289
                    and (lower(p.email) = lower(r.email) or sms_e164(p.phone) = sms_e164(r.phone)) and team_people_match(p, nu) = 'sure' and eterna_may_be(p, nu) order by p.created_at loop
        select * into cur from team_people p where p.id = pid;
        if team_people_match(cur, oth) in ('sure', 'maybe') and eterna_may_be(cur, oth) and eterna_may_be(oth, cur) then perform team_people_merge(cur.id, oth.id); end if;
      end loop;$b$, 1),
    (28, 'public.team_people_sync(uuid)', $a$  -- c. WhatsApp numbers with a name or a deal$a$, $b$  -- P1289: they were on the team first and typed their license number later, and that number is on a row nobody signed up for (from Eterna, or added by a leader)
  update team_people p set npn = btrim(f.npn), updated_at = now() from profiles f where p.team_id = p_team and f.id = p.agent_id and p.npn is null and btrim(f.npn) <> ''
     and exists (select 1 from team_people q where q.team_id = p_team and q.id <> p.id and q.agent_id is null and q.out is distinct from 'left' and q.npn = btrim(f.npn));
  -- c. WhatsApp numbers with a name or a deal$b$, 1),
    (29, 'public.team_people_sync(uuid)', $a$where p.team_id = p_team and p.agent_id is null and team_name_same(p.name, r.real_name);$a$, $b$where p.team_id = p_team and p.agent_id is null and p.out is distinct from 'eterna' and team_name_same(p.name, r.real_name);$b$, 1),
    (30, 'public.team_people_sync(uuid)', $a$where p.team_id = p_team and p.id <> cur.id and team_name_same(p.name, r.real_name)$a$, $b$where p.team_id = p_team and p.id <> cur.id and p.out is distinct from 'eterna' and team_name_same(p.name, r.real_name)$b$, 1),
    (31, 'public.team_people_sync(uuid)', $a$row_number() over (order by p.agent_id is not null desc, p.application_id is not null desc, p.created_at,$a$, $b$row_number() over (order by p.agent_id is not null desc, p.application_id is not null desc, p.out is null desc, p.created_at,$b$, 1),
    (32, 'public.team_people_sync(uuid)', $a$from team_people p where p.team_id = p_team and p.out is null),$a$, $b$from team_people p where p.team_id = p_team and p.out is distinct from 'left'),$b$, 1),
    (33, 'public.team_people_sync(uuid)', $a$and team_people_match(cur, oth) = 'sure' then perform team_people_merge$a$, $b$and (team_people_match(cur, oth) = 'sure' or eterna_same(cur, oth) or eterna_same(oth, cur)) and eterna_may_be(cur, oth) and eterna_may_be(oth, cur) then perform team_people_merge$b$, 1),
    (46, 'public.team_people_sync(uuid)', $a$or (u <> '' and v <> '' and (starts_with(u, v) or starts_with(v, u)))) order by z.x, z.y loop$a$, $b$or (u <> '' and v <> '' and (starts_with(u, v) or starts_with(v, u))))
               or exists (select 1 from team_people q join team_people w on w.npn = q.npn where q.id = z.keep and w.id = z.drop_ and 'eterna' in (q.out, w.out)) order by z.x, z.y loop$b$, 1),
    -- two rows that are one: what Eterna has goes along. Followed when either was, and off when either was taken off
    (34, 'public.team_people_merge(uuid, uuid, boolean)', $a$  update save_policies set person_id = k.id where person_id = d.id;$a$, $b$  if k.out = 'eterna' and d.out is null then perform eterna_on(k.id); elsif d.out = 'eterna' and k.out is null then perform eterna_on(d.id); end if;   -- P1289
  update save_policies set person_id = k.id where person_id = d.id;$b$, 1),
    (35, 'public.team_people_merge(uuid, uuid, boolean)', $a$    out = case when k.out is not null and d.out is not null then k.out end, out_at$a$, $b$    eterna_as = array(select distinct v from unnest(k.eterna_as || d.eterna_as) v), eterna_new = case when k.out = 'eterna' and d.out = 'eterna' then least(k.eterna_new, d.eterna_new) end, eterna_gone = case when k.eterna_gone is not null and d.eterna_gone is not null then greatest(k.eterna_gone, d.eterna_gone) end,
    eterna_seen = coalesce((select jsonb_object_agg(z.key, z.at) from (select e.key, max((e.value #>> '{}')::timestamptz) at from (select * from jsonb_each(k.eterna_seen - 'npn') union all select * from jsonb_each(d.eterna_seen - 'npn')) e group by e.key) z), '{}'::jsonb)
                || case when k.eterna_seen ? 'npn' or d.eterna_seen ? 'npn' then '{"npn":true}'::jsonb else '{}'::jsonb end,
    out = case when k.out is null or d.out is null then null when 'left' in (k.out, d.out) then 'left' else k.out end, out_at$b$, 1),
    (49, 'public.team_tracker_import(text, jsonb)', $a$from team_people where team_id = tid and team_name_key(name) = team_name_key(nm)$a$, $b$from team_people where team_id = tid and (p_kind <> 'sheet' or out is distinct from 'eterna') and team_name_key(name) = team_name_key(nm)$b$, 1),
    (50, 'public.team_tracker_import(text, jsonb)', $a$    update team_people p set
      npn = coalesce(npn_, p.npn),$a$, $b$    update team_people p set
      out = case when p_kind = 'sheet' and p.out = 'eterna' then null else p.out end, npn = coalesce(npn_, p.npn),$b$, 1),
    -- the license number Eterna has for them, over one that was typed here
    (53, 'public.team_people_merge(uuid, uuid, boolean)', $a$npn = coalesce(k.npn, d.npn),$a$, $b$npn = case when d.eterna_seen ? 'npn' and not k.eterna_seen ? 'npn' then d.npn else coalesce(k.npn, d.npn) end,$b$, 1),
    (54, 'public.team_people_merge(uuid, uuid, boolean)', $a$case when d.npn <> k.npn then 'NPN ' || d.npn end,$a$, $b$case when d.npn <> k.npn then 'NPN ' || case when d.eterna_seen ? 'npn' and not k.eterna_seen ? 'npn' then k.npn else d.npn end end,$b$, 1),
    (36, 'public.leader_link_apply(text, text, text, text, text, text, boolean, text, text, text, date)', $a$   where x.team_id = l.team_id and licensed_may_join($a$, $b$   where x.team_id = l.team_id and eterna_may_be(x, team_people_as(l.team_id, nm, ph, em)) and licensed_may_join($b$, 1),
    (37, 'public.leader_link_apply(text, text, text, text, text, text, boolean, text, text, text, date)', $a$and x.phone is null and team_name_same(x.name, nm);$a$, $b$and x.phone is null and x.out is distinct from 'eterna' and x.eterna_as = '{}' and team_name_same(x.name, nm);$b$, 1),
    (38, 'public.licensed_place(uuid, uuid)', $a$     where x.team_id = t.id and x.agent_id is null and y.user_id is null$a$, $b$     where x.team_id = t.id and x.agent_id is null and y.user_id is null and eterna_may_be(x, team_people_as(t.id, nm, ph, em, null, u.id))$b$, 1),
    (39, 'public.licensed_place(uuid, uuid)', $a$and x.sender_keys = '{}' and x.out is null$a$, $b$and x.sender_keys = '{}' and x.eterna_as = '{}' and x.out is null$b$, 1),
    -- the page, Pay's own check for two people with one name, and an account that's deleted
    (51, 'public.licensed_place(uuid, uuid)', $a$from team_people x where x.team_id = t.id and team_name_same(x.name, nm);$a$, $b$from team_people x where x.team_id = t.id and x.out is distinct from 'eterna' and team_name_same(x.name, nm);$b$, 1),
    -- nobody in Ohvara wrote about somebody who only came in from Eterna, so a sentence with that name is about whoever deletes their account
    (52, 'public.account_name_alone(text, uuid, uuid[], uuid[])', $a$from team_people where id <> all(p_people) and name ~* w)$a$, $b$from team_people where id <> all(p_people) and out is distinct from 'eterna' and name ~* w)$b$, 1),
    (40, 'public.team_tracker()', $a$'door', door_for(tid)) ||$a$, $b$'door', door_for(tid), 'eterna', eterna_people_json(tid)) ||$b$, 1),
    (41, 'public.pay_door(uuid)', $a$jsonb_agg(jsonb_build_array(o.key, o.npn) order by o.key, o.npn) from door_others o where o.team_id = p_team and o.npn <> '')$a$, $b$jsonb_agg(jsonb_build_array(o.key, o.npn, o.a) order by o.key, o.npn) from (select key, npn, null::uuid a from door_others where team_id = p_team and npn <> '' union select v, q.npn, q.agent_id from team_people q, unnest(q.eterna_as) v where q.team_id = p_team and q.npn is not null and (q.eterna_gone is null or q.eterna_gone > door_today() - 30)) o)$b$, 1),
    (42, 'public.account_clear_person(uuid, profiles, boolean)', $a$carriers = '[]', stats = null, eterna = null,$a$, $b$carriers = '[]', stats = null, eterna = null, eterna_as = '{}', eterna_seen = '{}', eterna_new = null, eterna_gone = null, followed_at = null,$b$, 1),
    -- two people with one name in Eterna, and a leader said it's this one: then it isn't the other one, and whoever comes in under that name next is them again
    -- on the team's list, or off it again: no step anybody made, so the leaders' bell says nothing
    (59, 'public.team_people_news()', $a$  if coalesce(current_setting('ohvara.ask', true), '') <> '' or not tracker_notes_on(new.team_id) then return null; end if;$a$, $b$  if coalesce(current_setting('ohvara.ask', true), '') <> '' or old.out = 'eterna' or new.out = 'eterna' or not tracker_notes_on(new.team_id) then return null; end if;$b$, 1),
    -- what Eterna says is only ever on a row together with an account when that was proven, or a leader said so
    (60, 'public.account_people(profiles)', $a$when lower(p.email) = any(ems) or sms_e164(p.phone) = any(cells) or p.npn = checked or p.created_at >= coalesce($a$, $b$when p.eterna_seen <> '{}' or lower(p.email) = any(ems) or sms_e164(p.phone) = any(cells) or p.npn = checked or p.created_at >= coalesce($b$, 1),
    (58, 'public.account_clear_person(uuid, profiles, boolean)', $a$  delete from door_asks where person_id = p.id or (status = 'open' and p.id = any(options));$a$, $b$  update door_asks a set person_id = null, unsure = false, rows = '{}' where a.person_id = p.id and a.status = 'answered' and a.npn is null and a.key = any (p.eterna_as)   -- P1289
     and exists (select 1 from team_people q where q.team_id = p.team_id and q.id <> p.id and q.id = any (a.options) and a.key = any (q.eterna_as));
  delete from door_asks where person_id = p.id or (status = 'open' and p.id = any(options));$b$, 1),
    -- Activity: what one read of Eterna brought is one line. Somebody nobody follows yet is in it only the day they come in
    (43, 'public.activity_take(text, jsonb, jsonb)', $a$    if k = 'import' then
      select count(*) filter (where z.text like 'Updated%')$a$, $b$    if k = 'import' and n ->> 'by_name' = 'Eterna' then
      select count(distinct z.person_id) filter (where p.out is null and z.text <> 'Added from Eterna'), count(distinct z.person_id) filter (where z.text = 'Added from Eterna') into num, num2
        from team_people_log z join team_people p on p.id = z.person_id where p.team_id = per.team_id and z.kind = 'import' and z.by_name = 'Eterna' and z.at = at_;
      if num + num2 > 0 then perform activity_add('tracker_file', 'file:' || per.team_id || ':' || extract(epoch from at_), at_, 'Eterna', concat_ws(', ', case when num2 > 0 then num2 || ' came in' end, case when num > 0 then num || ' updated' end), p_team => per.team_id, p_meta => '{"link":"team:tracker"}'); end if;
      return;
    end if;
    if k = 'import' then
      select count(*) filter (where z.text like 'Updated%')$b$, 1)) v(i, fn, a, b, n) order by i loop
    d := replace(pg_get_functiondef(r.fn::regprocedure), chr(13), ''); continue when position(r.b in d) > 0; k := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
    if k <> r.n then raise exception '% moved (%: % times)', r.fn, r.i, k; end if; execute replace(d, r.a, r.b);
  end loop;
end $do$;

-- 7. The last read that's saved, brought in now --------------------------------------------------------------------------------------------------
do $do$
declare t record; o record; r record; pid uuid; n int; kd text;
begin
  for t in select d.team_id, d.came from door_teams d where d.is_on loop
    perform pg_advisory_xact_lock(hashtext('team_people:' || t.team_id));
    -- the names Eterna wrote for whoever is here already: what a leader answered, and what the runs saved on them
    update team_people q set eterna_as = array(select distinct v from unnest(q.eterna_as || x.keys) v where v <> '') from (
        select p, array_agg(distinct key) keys from (select person_id p, key from door_asks where team_id = t.team_id and status = 'answered' and person_id is not null
          union select (i ->> 'p')::uuid, btrim(regexp_replace(regexp_replace(normalize(lower(regexp_replace(i #>> '{row,name}', '\(.*?\)', ' ', 'g')), NFD), '[^a-z ]', '', 'g'), ' +', ' ', 'g')) from door_runs z, jsonb_array_elements(z.items) i
                 where z.team_id = t.team_id and z.status = 'saved' and z.kind <> 'policies' and i #>> '{row,name}' is not null) y where p is not null group by p) x where q.id = x.p and q.team_id = t.team_id;
    update team_people q set eterna_seen = q.eterna_seen || '{"npn":true}'::jsonb where q.team_id = t.team_id and q.npn is not null and exists (select 1 from door_runs z, jsonb_array_elements(z.items) i where z.team_id = t.team_id and z.status = 'saved' and i ->> 'p' = q.id::text and i #>> '{row,npn}' = q.npn);
    for r in select distinct on (z.kind) z.kind, z.at, z.found from door_runs z where z.team_id = t.team_id and z.status = 'saved' order by z.kind, z.at desc loop
      update team_people q set eterna_seen = jsonb_build_object(r.kind, r.at) || q.eterna_seen where q.team_id = t.team_id and q.id = any (r.found);
    end loop;
    -- everybody else on that read. Whoever is only on an older one, is Invalid, or is being asked about: not yet
    n := 0;
    for o in select x.*, z.kind from door_others x join lateral (select kind from door_runs where team_id = x.team_id and status = 'saved' and at = x.seen_at limit 1) z on true
              where x.team_id = t.team_id and x.status is distinct from 'Invalid' and z.kind in ('contracting', 'onboarding', 'policies') and x.seen_at > (select max(at) from door_runs where team_id = t.team_id and status = 'saved') - interval '12 hours'
                and not exists (select 1 from door_asks a where a.team_id = x.team_id and a.key = x.key and a.status = 'open') and not exists (select 1 from pay_who(x.team_id) w where w.owner and (w.number = nullif(x.npn, '') or x.key = any (w.names)))
                and not exists (select 1 from (select door_owner(x.team_id) b) w where w.b ->> 'npn' = nullif(x.npn, '') or team_name_same(w.b ->> 'name', x.name)) order by x.npn = '', x.key loop
      pid := eterna_add(t.team_id, jsonb_build_object('id', gen_random_uuid(), 'name', o.name, 'npn', nullif(o.npn, ''), 'as', jsonb_build_array(o.key)), o.kind, o.seen_at, case when o.kind = 'policies' then 'selling' else 'contracting' end);
      if pid is null then continue; end if;
      if o.status is not null then update team_people set eterna = jsonb_build_object('status', o.status, 'on', to_char(o.seen_at at time zone 'America/Chicago', 'YYYY-MM-DD')) where id = pid and out = 'eterna' and eterna is null; end if;
      update door_asks set person_id = pid where team_id = t.team_id and key = o.key and coalesce(npn, '') = o.npn and status = 'answered' and person_id is null;
      n := n + 1;
    end loop;
    if n > 0 and t.came is null then update door_teams set came = jsonb_build_object('at', now(), 'seen', '[]'::jsonb) where team_id = t.team_id; end if;
    delete from door_others x where x.team_id = t.team_id and exists (select 1 from team_people q where q.team_id = t.team_id and (x.npn <> '' and q.npn = x.npn or x.npn = '' and x.key = any (q.eterna_as)));
  end loop;
end $do$;

-- 8. Who may run what ------------------------------------------------------------------------------------------------------------------------------
do $do$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('door_owner', 'eterna_proof', 'eterna_may_be', 'eterna_same', 'eterna_on', 'eterna_turned', 'eterna_add', 'door_new', 'door_which', 'door_someone', 'eterna_twice', 'eterna_tags', 'eterna_subs', 'eterna_people_json', 'eterna_person', 'eterna_set', 'eterna_line_seen') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  grant execute on function public.eterna_person(uuid), public.eterna_set(uuid, text), public.eterna_line_seen() to authenticated;   -- each checks that it's a leader of that team
end $do$;

-- 9. An account that only looks (P1288) ---------------------------------------------------------------------------------------------------------------
-- It saves nothing here either, and the one line for leaders isn't for it. This is for when that change is in already; if it comes later, its own list has these.
do $do$
declare f text; s text;
begin
  if to_regprocedure('public.ghost_guard()') is null then return; end if;
  foreach f in array array['public.eterna_set(uuid,text)', 'public.eterna_line_seen()', 'public.door_ask_answer(uuid,uuid)'] loop
    select prosrc into s from pg_proc where oid = f::regprocedure; continue when position('public.ghost_guard()' in s) > 0;
    execute replace(pg_get_functiondef(f::regprocedure), s, regexp_replace(s, '^(\s*declare)\M', '\1 ghost_ boolean := public.ghost_guard();', 'i'));
  end loop;
  execute replace(pg_get_functiondef('public.eterna_people_json(uuid)'::regprocedure), $a$'came', case when d.came is not null$a$, $b$'came', case when not public.is_ghost(me) and d.came is not null$b$);
end $do$;
