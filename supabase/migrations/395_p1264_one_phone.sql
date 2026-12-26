-- 395_p1264_one_phone.sql — P1264: people who share a phone stay two people, and joining two rows never loses anything.
-- Found Dec 25: the list joined anyone with the same phone and a first name that starts the same (a couple, brothers). It can't be undone, and one of
-- them lost their portal and check-ins. Even an ordinary join dropped check-ins, links, both kinds of question and a day of calls.
--   * BY ITSELF only when it's sure (team_people_match): the same license number, the same email with the same first name, or the same phone and the same
--     name when nothing says it's two people. Never when each has their own way in (a portal or an account), or when a leader said no. Anything less stays
--     two rows (brothers Chris and Christian, a couple, a father and a son), and the page asks "Same person?" as it always did.
--   * THE NAME SOMEBODY TYPES in their own portal never joins them to anybody. It only speaks against it. A phone more than a dozen people have says nothing.
--   * THE SAME RULE everywhere the list goes by a phone: applicants, accounts, WhatsApp numbers, Add by hand (a leader's and Athena's) and a leader's
--     sign-up link. Those took whoever had the phone, without looking at the name.
--   * A JOIN KEEPS EVERYTHING. Every table that points at a person moves; where both have the same one, the newer stays. supabase/tests/p1264_one_phone.sql
--     and src/p1264.test.js fail when a new table points at a person and team_people_merge doesn't handle it.
--   * TWO PORTALS become one only when a leader says it's one person. The one used last stays, with the answers and files of both. The other's old links
--     open it or say who to ask, and the other sign-in is told plainly what happened. What one of them hadn't shared yet stays covered.

-- ── 1. what two names say ───────────────────────────────────────────────────────────────────────────────────────────
-- Only the letters of a name, in any alphabet: no capitals, accents, emoji or (what's in brackets, unless it's Jr).
create or replace function public.team_name_letters(p text) returns text language sql immutable set search_path = public as $$
  select btrim(regexp_replace(regexp_replace(translate(normalize(lower(regexp_replace(regexp_replace(regexp_replace(coalesce(p, ''), '\(\s*(jr|sr|junior|senior|i{2,3}|iv|2nd|3rd|4th)\.?\s*\)', ' \1 ', 'gi'), '\(.*?\)', ' ', 'g'), '[\s\u00a0\u2000-\u200a\u202f\u3000]+', ' ', 'g')), NFD), 'đðøłı', 'ddoli'),
    '[^a-zß-ÿ\u0100-\u024f\u0370-\u1fff\u3040-\ud7ff\uf900-\ufdff\ufe70-\ufefc ]', '', 'g'), ' +', ' ', 'g'))
$$;
-- The very same full name. One without any letters (an emoji) has to be typed the same.
create or replace function public.team_name_same(a text, b text) returns boolean language sql immutable set search_path = public as $$
  select case when team_name_letters(a) = '' then lower(btrim(a)) = lower(btrim(b)) else team_name_letters(a) = team_name_letters(b) end
$$;
-- [first name, Jr or II, the other names]. A hyphen holds a first name together (Jean-Luc) and splits a last one (Lopez-Garcia). Mr. and Mrs. aren't names.
create or replace function public.team_name_parts(p text) returns text[] language plpgsql immutable set search_path = public as $$
declare n text := regexp_replace(coalesce(p, ''), '\(\s*(jr|sr|junior|senior|i{2,3}|iv|2nd|3rd|4th)\.?\s*\)', ' \1 ', 'gi'); w text[]; o text[]; f text; t text := ''; i int; titles constant text[] := '{mr,mrs,ms,miss,mx,dr}';
begin
  n := regexp_replace(regexp_replace(regexp_replace(regexp_replace(n, '\m2nd\M', 'ii', 'gi'), '\m3rd\M', 'iii', 'gi'), '\m4th\M', 'iv', 'gi'), '\(.*?\)', ' ', 'g');
  w := array(select v from unnest(regexp_split_to_array(n, '[\s\u00a0\u2000-\u200a\u202f\u3000,;/&+]+')) with ordinality u(v, j) where team_name_letters(v) <> '' order by j);
  if cardinality(w) = 0 then return array['', '']; end if;
  f := team_name_letters(w[1]);
  o := array(select x from (select team_name_letters(y) x, a, b from unnest(w[2:]) with ordinality u(v, a), unnest(regexp_split_to_array(v, '[-‐‑–]+')) with ordinality z(y, b)) q where x <> '' order by a, b);
  i := (select min(m) from generate_subscripts(o, 1) m where o[m] in ('jr', 'sr', 'ii', 'iii', 'iv') or (cardinality(o) > 1 and o[m] in ('junior', 'senior')));
  if i is not null then t := case o[i] when 'junior' then 'jr' when 'senior' then 'sr' else o[i] end; o := o[:i - 1] || o[i + 1:]; end if;
  while f = any (titles) and cardinality(o) > 1 loop f := o[1]; o := o[2:]; end loop;
  if f = any (titles) and cardinality(o) = 1 then f := f || '.'; end if;      -- "Mrs. Jones": no first name to compare
  return array[f, t] || o;
end; $$;
-- One last name: the same, one of them has a second one or a middle name, an initial, or a letter off (Rodriguez, Rodrigues).
create or replace function public.team_last_same(x text[], y text[]) returns boolean language sql immutable set search_path = public as $$
  select array_to_string(x, '') = array_to_string(y, '')
      or ((least(cardinality(x), cardinality(y)) = 1 or starts_with(x[1], y[1]) or starts_with(y[1], x[1]) or x @> y or y @> x)      -- Jose Luis Cruz isn't Jose Miguel Cruz
          and (a = any (y) or b = any (x)
               or (a ~ '^[a-z]$' and exists (select 1 from unnest(y) w where starts_with(w, a))) or (b ~ '^[a-z]$' and exists (select 1 from unnest(x) w where starts_with(w, b)))
               or (a ~ '^[a-z]{5,}$' and b ~ '^[a-z]{5,}$' and exists (select 1 from generate_series(0, least(length(a), length(b))) i where left(a, i) = left(b, i)
                    and (substr(a, i + 2) = substr(b, i + 2) or substr(a, i + 2) = substr(b, i + 1) or substr(a, i + 1) = substr(b, i + 2))))))
    from (select x[cardinality(x)] a, y[cardinality(y)] b) z
$$;
-- full:  first and last agree.            first: the first names agree and one of them has no last name.
-- near:  the first names only start the same (Rob and Robert, Chris and Christian).
-- two:   the last names differ, or one is a Jr.            null: the first names differ.
create or replace function public.team_parts_say(x text[], y text[], same boolean) returns text language sql immutable set search_path = public as $$
  select case when least(length(x[1]), length(y[1])) < 2 then case when same then 'full' end      -- an initial or an emoji: only when it's typed the same
              when x[1] <> y[1] and not (x[1] ~ '^[a-z]+$' and y[1] ~ '^[a-z]+$' and (starts_with(x[1], y[1]) or starts_with(y[1], x[1]))) then null
              when not ((cardinality(x) = 2 and x[2] in ('', y[2])) or (cardinality(y) = 2 and y[2] in ('', x[2]))
                        or (cardinality(x) > 2 and cardinality(y) > 2 and x[2] = y[2] and team_last_same(x[3:], y[3:]))) then 'two'
              when x[1] <> y[1] then 'near' when least(cardinality(x), cardinality(y)) = 2 then 'first' else 'full' end
$$;
create or replace function public.team_names_say(a text, b text) returns text language sql immutable set search_path = public as $$
  select team_parts_say(team_name_parts(a), team_name_parts(b), team_name_same(a, b))
$$;
-- Somebody's whole name: "King B" and "Annie" aren't.
create or replace function public.team_name_whole(p text) returns boolean language sql immutable set search_path = public as $$
  select length(x[1]) > 1 and exists (select 1 from unnest(x[3:]) w where length(w) > 1) from (select team_name_parts(p) x) z
$$;
-- Two people, each with every name they're known by: "Jordan (also Jordan Lopez)" isn't Jordan Quill, and "Ann Jones (also Ann Smith)" is Ann Smith.
-- same: one whole name, the very same. nick: only a nickname says so ("Robert Smith, also Bob" and Bob Jones). The rest as above.
create or replace function public.team_names_agree(a text[], b text[]) returns text language sql immutable set search_path = public as $$
  with x as materialized (select n, team_name_parts(n) p from unnest(a) n), y as materialized (select n, team_name_parts(n) p from unnest(b) n),
       z as (select cardinality(x.p) > 2 and cardinality(y.p) > 2 whole, coalesce(team_name_same(x.n, y.n), false) same, team_parts_say(x.p, y.p, team_name_same(x.n, y.n)) s from x, y)
  select case when bool_or(whole and same) then 'same'
              when bool_or(s = 'full') and not bool_or(whole and coalesce(s, 'two') = 'two') then 'full'
              when bool_or(s = 'two') then 'two'
              when bool_or(s = 'full') or (bool_or(s is not null) and not bool_or(whole and s = 'near') and exists (select 1 from x where cardinality(p) > 2) and exists (select 1 from y where cardinality(p) > 2)) then 'nick'
              when bool_or(s = 'first') then 'first' when bool_or(s = 'near') then 'near' end from z
$$;
-- Both have a whole name somewhere, and no last name in common.
create or replace function public.team_names_apart(a text[], b text[]) returns boolean language sql immutable set search_path = public as $$
  select count(*) > 0 and not coalesce(bool_or(team_last_same(x[3:], y[3:])), false)
    from (select team_name_parts(n) x from unnest(a) n where team_name_whole(n)) p, (select team_name_parts(n) y from unnest(b) n where team_name_whole(n)) q
$$;
-- The very same first name on both, and not one of them a Jr: with one email that's one person, whatever the last name (she married).
create or replace function public.team_names_first(a text[], b text[]) returns boolean language sql immutable set search_path = public as $$
  select coalesce(bool_or(x[1] = y[1] and x[2] = y[2]) and not bool_or(x[1] = y[1] and x[2] <> y[2] and cardinality(x) > 2 and cardinality(y) > 2), false)
    from (select team_name_parts(n) x from unnest(a) n) p, (select team_name_parts(n) y from unnest(b) n) q where length(x[1]) > 1 and length(y[1]) > 1
$$;
-- What two rows' names say (a, b), and what each typed as their own name in their portal (ta, tb). That one never speaks for it: people type a partner's
-- name, or somebody else's. It speaks against it when the list has only a first name for one of them.
create or replace function public.team_names_both(a text[], b text[], ta text[], tb text[]) returns text language plpgsql immutable set search_path = public as $$
declare s text := team_names_agree(a, b); t text[] := '{}';
begin
  if s is distinct from 'first' then return s; end if;
  if ta <> '{}' then t := t || coalesce(team_names_agree(ta, b || tb), 'nick'); end if;
  if tb <> '{}' then t := t || coalesce(team_names_agree(a || ta, tb), 'nick'); end if;
  return case when 'two' = any (t) then 'two' when 'nick' = any (t) then 'nick' when 'near' = any (t) then 'near' else s end;
end; $$;

-- ── 2. may two rows become one by themselves? ───────────────────────────────────────────────────────────────────────
-- Every name and every email we have for someone: on the list, their account, their application (and the email of their portal).
create or replace function public.team_people_names(p team_people) returns text[] language sql stable set search_path = public as $$
  select coalesce(array_agg(distinct btrim(n)) filter (where btrim(n) <> ''), '{}') from (
    select p.name n union all select unnest(p.aliases) union all select a.first_name || ' ' || a.last_name from team_applications a where a.id = p.application_id
    union all select f.full_name from profiles f where f.id = p.agent_id and f.deleted_at is null) x
$$;
-- The name they typed in their own portal: see team_names_both.
create or replace function public.team_people_typed(p team_people) returns text[] language sql stable set search_path = public as $$
  select coalesce(array_agg(n) filter (where n <> ''), '{}') from (select btrim(concat_ws(' ', w.info ->> 'first', w.info ->> 'last')) n from team_path w where w.person_id = p.id) x
$$;
create or replace function public.team_people_emails(p team_people) returns text[] language sql stable set search_path = public as $$
  select coalesce(array_agg(distinct lower(btrim(e))) filter (where btrim(e) <> ''), '{}') from (
    select p.email e union all select w.email from team_path w where w.person_id = p.id
    union all select f.email from profiles f where f.id = p.agent_id and f.deleted_at is null
    union all select a.email from team_applications a where a.id = p.application_id) x
$$;
-- Is this row only a WhatsApp number? nick = with the name WhatsApp shows, named = somebody typed its real name, null = there's more to them than that.
create or replace function public.team_people_number(p team_people) returns text language sql stable set search_path = public as $$
  select case when p.application_id is null and p.agent_id is null and p.npn is null and p.email is null and cardinality(p.sender_keys) > 0 and coalesce(sms_e164(p.phone) = any (p.sender_keys), true)
               and not exists (select 1 from team_path w where w.person_id = p.id) and not exists (select 1 from team_people_log g where g.person_id = p.id and g.text like 'Added %')
              then case when exists (select 1 from team_wa_senders s where s.team_id = p.team_id and s.sender_key = any (p.sender_keys) and btrim(s.real_name) <> '') then 'named' else 'nick' end end
$$;
-- Somebody who has no row yet (an applicant, an account, a number), in the shape of one, so there is one rule for everybody.
create or replace function public.team_people_as(p_team uuid, p_name text, p_phone text default null, p_email text default null, p_npn text default null, p_agent uuid default null, p_keys text[] default '{}')
returns team_people language sql stable set search_path = public as $$
  select jsonb_populate_record(null::team_people, jsonb_build_object('team_id', p_team, 'name', p_name, 'phone', p_phone, 'email', p_email, 'npn', p_npn, 'agent_id', p_agent, 'sender_keys', p_keys, 'aliases', '{}'::text[], 'not_same', '{}'::uuid[]))
$$;
-- A phone more than a dozen people on the list have is an office's: it says nothing about who's who.
create or replace function public.team_phone_office(p_team uuid, p_phone text) returns boolean language sql stable set search_path = public as $$
  select count(*) > 12 from team_people p where p.team_id = p_team and p.out is null and sms_e164(p.phone) = p_phone
$$;
-- no:    a leader said it isn't, or each has their own account, application or way in. Only a leader can join those.
-- sure:  one person. The list joins them by itself.
-- two:   one phone, and their last names, emails or license numbers differ: a couple, brothers, a father and son.
-- maybe: nothing says so either way. Only the very same full name still joins (the list's own rule since P1223).
create or replace function public.team_people_match(a team_people, b team_people) returns text language plpgsql stable cost 10000 set search_path = public as $$
declare x team_path; y team_path; na text[]; nb text[]; ta text[]; tb text[]; ea text[]; eb text[]; pa text := sms_e164(a.phone); pb text := sms_e164(b.phone); ph text; says text; num text; may constant text[] := '{same,full,first,near}';
begin
  if b.id = any (a.not_same) or a.id = any (b.not_same) or b.agent_id = any (a.not_same) or a.agent_id = any (b.not_same)
     or (a.agent_id is not null and b.agent_id is not null) or (a.application_id is not null and b.application_id is not null) then return 'no'; end if;
  select * into x from team_path where person_id = a.id; select * into y from team_path where person_id = b.id;
  if (x.person_id is not null and y.person_id is not null) or x.user_id <> b.agent_id or y.user_id <> a.agent_id then return 'no'; end if;      -- a portal with a sign-in of its own, and somebody's account
  na := team_people_names(a); nb := team_people_names(b); ta := team_people_typed(a); tb := team_people_typed(b); says := team_names_both(na, nb, ta, tb); ea := team_people_emails(a); eb := team_people_emails(b);
  if says is not null and a.npn = b.npn then return 'sure'; end if;
  -- a couple can have one email too (Chris and Christina), and so can a father and his son: only with the same first name
  if ea && eb and (says in ('same', 'full', 'first') or (says = 'two' and team_names_first(na, nb)) or (says = 'nick' and not team_names_apart(na, nb) and not team_names_apart(na || ta, nb || tb))) then return 'sure'; end if;
  ph := case when pa = pb or pa = any (b.sender_keys) then pa when pb = any (a.sender_keys) then pb else (select k from unnest(a.sender_keys) k where k = any (b.sender_keys) limit 1) end;
  if ph is null then return 'maybe'; end if;
  if says = 'two' or a.npn <> b.npn or (cardinality(ea) > 0 and cardinality(eb) > 0 and not ea && eb) then return 'two'; end if;
  if team_phone_office(coalesce(a.team_id, b.team_id), ph) then return 'maybe'; end if;
  -- two Anns with one phone, each with an email of their own: one more "Ann" could be either
  if exists (select 1 from team_people c, team_people_emails(c) ec, team_people_names(c) nc where c.team_id = coalesce(a.team_id, b.team_id) and c.id is distinct from a.id and c.id is distinct from b.id and (sms_e164(c.phone) = ph or ph = any (c.sender_keys)) and cardinality(ec) > 0
              and (cardinality(ea) > 0 and not ec && ea and team_names_agree(nc, nb) = any ('{same,full,first}') or cardinality(eb) > 0 and not ec && eb and team_names_agree(nc, na) = any ('{same,full,first}'))) then return 'maybe'; end if;
  if says = 'same' then return 'sure'; end if;
  num := case when team_people_number(a) = 'nick' then 'a' when team_people_number(b) = 'nick' then 'b' end;      -- the one that's only a number, under the name WhatsApp shows
  if says is null or says = 'nick' or (says = 'near' and num is null) then
    -- a number goes to whoever has that phone, and to whoever arrives with it. Not when WhatsApp shows another last name, or somebody else has that phone too.
    -- Two rows already on the list are asked about.
    if num is null or (a.id is not null and b.id is not null) then return 'maybe'; end if;
    if team_names_apart(na, nb) or team_names_apart(na || ta, nb || tb) then return 'two'; end if;
    if exists (select 1 from team_people c where c.team_id = coalesce(a.team_id, b.team_id) and c.id is distinct from a.id and c.id is distinct from b.id and (sms_e164(c.phone) = ph or ph = any (c.sender_keys))
                and not coalesce(team_names_agree(team_people_names(c), case num when 'a' then nb else na end) = any (may), false)) then return 'maybe'; end if;
    return 'sure';
  end if;
  -- a first name alone, or a last name written another way: sure, unless somebody else on that phone could be one of the two and not the other
  if exists (select 1 from team_people c where c.team_id = coalesce(a.team_id, b.team_id) and c.id is distinct from a.id and c.id is distinct from b.id and (sms_e164(c.phone) = ph or ph = any (c.sender_keys))
              and coalesce(team_names_agree(team_people_names(c), na) = any (may), false) <> coalesce(team_names_agree(team_people_names(c), nb) = any (may), false)) then return 'maybe'; end if;
  return 'sure';
end; $$;
-- Who a leader means when they add somebody by hand: the same full name, or surely the same person by their phone. Add and Athena's Undo ask the same.
create or replace function public.team_people_found(p_team uuid, p_name text, p_phone text) returns setof team_people language sql stable set search_path = public as $$
  select x.* from team_people x where x.team_id = p_team and (team_name_same(x.name, p_name) or (sms_e164(x.phone) = sms_e164(p_phone) and team_people_match(x, team_people_as(p_team, p_name, p_phone)) = 'sure'))
   order by x.out is null desc, team_name_same(x.name, p_name) desc, x.out_at desc nulls last, x.created_at, x.id limit 1
$$;

-- ── 3. two portals of one person ────────────────────────────────────────────────────────────────────────────────────
alter table public.team_path add column if not exists was jsonb not null default '[]'::jsonb;
comment on column public.team_path.was is 'P1264: the portals this one was made of, each with what was its own. Only the server reads it.';
alter table public.recruit_links add column if not exists for_email text;
comment on column public.recruit_links.for_email is 'P1264: this link was sent for a portal under another email, before two became one.';

-- Something on this portal they filled in themselves and haven't shared yet: what recruit_view covers for a leader.
create or replace function public.team_path_covered(w team_path) returns boolean language sql stable set search_path = public as $$
  select w.agreed_at is null and (coalesce(w.before is not null and not w.before ? 'by', false)
      or exists (select 1 from jsonb_each_text(w.info) e(k, v) where e.v <> '' and not coalesce(w.info_by ? e.k, false) and e.k not in ('first', 'last')))
$$;
-- was = the portals this one was made of (here = the one that's still used). own = everything that was on it, gave = what the one that's used got from it
-- and didn't have itself. So nothing of either is lost, "Delete my account" on the other sign-in takes exactly what came from it, and what somebody
-- corrects afterwards is theirs, even when it's the same words. A leader's name isn't kept in here.
create or replace function public.team_was_by(v jsonb) returns jsonb language sql immutable set search_path = public as $$
  select case when v ->> 'by' is null or v ->> 'by' like '%(their page)' or v ->> 'by' in ('Eterna', 'Ohvara', 'Athena') then v else v || '{"by":"Your leader"}' end
$$;
-- Everything "Delete my account" clears, as it is right now.
create or replace function public.team_path_state(w team_path) returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_object_agg(e.k, e.v) filter (where e.v not in ('null'::jsonb, '{}'::jsonb, '[]'::jsonb)), '{}'::jsonb) from team_people p, lateral jsonb_each(jsonb_build_object(
    'phone', p.phone, 'email', p.email, 'npn', p.npn, 'states', p.states, 'course_pct', p.course_pct, 'check_at', p.check_at, 'dates', p.dates, 'blocker', team_was_by(p.blocker),
    'marks', (select jsonb_object_agg(k, team_was_by(v)) from jsonb_each(p.done) z(k, v)),
    'agreed_at', w.agreed_at at time zone 'utc', 'agreed_words', w.agreed_words, 'before', team_was_by(w.before), 'said', w.said, 'course', w.course, 'days', w.days,
    'info', (select jsonb_object_agg(k, jsonb_build_object('v', v) || case when w.info_by ? k then '{"by":"Your leader"}'::jsonb else '{}'::jsonb end) from jsonb_each(w.info) z(k, v) where btrim(v #>> '{}') <> ''),
    'done', (select jsonb_object_agg(k, team_was_by(v)) from jsonb_each(w.done) z(k, v)),
    'files', (select jsonb_agg(f.id) from team_path_files f where f.person_id = p.id),
    'checks', (select jsonb_object_agg(c.on_day, c.at at time zone 'utc') from recruit_checkins c where c.person_id = p.id),
    'asks', (select jsonb_object_agg(q.ask_key, coalesce(q.said_at, q.made_at) at time zone 'utc') from team_own_asks q where q.person_id = p.id),
    'log', (select jsonb_agg(l.id) from team_people_log l where l.person_id = p.id and (l.by_name like '%(their page)' or l.text like 'Typed a different NPN%')),
    'news', (select jsonb_agg(n.id) from team_tracker_news n where n.person_id = p.id))) e(k, v) where p.id = w.person_id
$$;
-- Two of those side by side. A form, ticks, dates and lists go one by one, the rest as a whole.
-- cut: what of a is (same) or isn't the same in b.        over: b laid over a.
create or replace function public.team_was_cut(a jsonb, b jsonb, same boolean) returns jsonb language sql immutable set search_path = public as $$
  select coalesce(jsonb_object_agg(k, z) filter (where z is not null), '{}'::jsonb) from (
    select y.k, case when y.k = any ('{info,done,dates,marks,checks,asks}') then (select jsonb_object_agg(x.k, x.v) from jsonb_each(y.v) x(k, v) where coalesce(b -> y.k -> x.k = x.v, false) = same)
                     when jsonb_typeof(y.v) = 'array' then (select jsonb_agg(x) from jsonb_array_elements(y.v) x where coalesce(b -> y.k @> x, false) = same)
                     when coalesce(b -> y.k = y.v, false) = same then y.v end z from jsonb_each(a) y(k, v)) q
$$;
create or replace function public.team_was_over(a jsonb, b jsonb) returns jsonb language sql immutable set search_path = public as $$
  select coalesce(jsonb_object_agg(k, case when k = any ('{info,done,dates,marks,checks,asks}') or jsonb_typeof(b -> k) = 'array' then coalesce((a -> k) || (b -> k), a -> k, b -> k) else coalesce(b -> k, a -> k) end), '{}'::jsonb)
    from (select jsonb_object_keys(a) k union select jsonb_object_keys(b)) z
$$;
-- The list, with "here" up to date: everything there now that didn't come from one of the others.
create or replace function public.team_path_own(w team_path) returns jsonb language plpgsql stable set search_path = public as $$
declare s jsonb := team_path_state(w); o jsonb := coalesce((select e -> 'own' from jsonb_array_elements(w.was) e where e ? 'here' limit 1), '{}'::jsonb); g jsonb := '{}'; x jsonb;
begin
  for x in select e -> 'gave' from jsonb_array_elements(w.was) e where not e ? 'here' loop g := team_was_over(g, team_was_cut(x, s, true)); end loop;
  -- where one of the others' is shown, what this one had itself is remembered
  o := (select coalesce(jsonb_object_agg(k, case when k = any ('{info,done,dates,marks,checks,asks}') then (select coalesce(jsonb_object_agg(y.k, y.v), '{}'::jsonb) from jsonb_each(z.v) y(k, v) where g -> z.k ? y.k) else v end), '{}'::jsonb)
          from jsonb_each(o) z(k, v) where g ? k and jsonb_typeof(v) <> 'array');
  return coalesce((select jsonb_agg(e order by i) from jsonb_array_elements(w.was) with ordinality z(e, i) where not e ? 'here'), '[]'::jsonb)
      || jsonb_build_array(jsonb_build_object('at', now(), 'user_id', w.user_id, 'email', w.email, 'stop', w.stop_code, 'first_pass', w.first_pass, 'here', true, 'own', team_was_over(o, team_was_cut(s, g, false))));
end; $$;
-- After a join, or when another of them is used again: what each of the others gave. p_now = what's there now.
create or replace function public.team_was_settle(p_was jsonb, p_now jsonb) returns jsonb language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(case when e ? 'here' then e - 'gave' else e || jsonb_build_object('gave', team_was_cut(team_was_cut(coalesce(e -> 'gave', e -> 'own'), p_now, true), h.own, false)) end order by i), '[]'::jsonb)
    from jsonb_array_elements(p_was) with ordinality z(e, i), (select (select x -> 'own' from jsonb_array_elements(p_was) x where x ? 'here' limit 1) own) h
$$;
-- w = the one that stays (used last), l = the other. w's answers win and l fills the blanks; the whole of both is kept in was too (team_was_settle, once all has moved).
create or replace function public.team_path_join(w team_path, l team_path) returns team_path language plpgsql stable set search_path = public as $$
declare mine jsonb := coalesce((select jsonb_object_agg(e.k, e.v) from jsonb_each(w.info) e(k, v) where btrim(e.v #>> '{}') <> ''), '{}'::jsonb); covered boolean := team_path_covered(w) or team_path_covered(l);
        nw int := (select count(*) from jsonb_array_elements(w.course -> 'list') c where c ->> 'end' is not null); nl int := (select count(*) from jsonb_array_elements(l.course -> 'list') c where c ->> 'end' is not null);
begin
  w.was := team_path_own(w) || coalesce((select jsonb_agg(e - 'here' order by i) from jsonb_array_elements(team_path_own(l)) with ordinality z(e, i)), '[]'::jsonb);
  -- One of them said yes to sharing, or neither, and the other filled in something they hadn't shared: nobody sees it before they say yes again
  if covered then w.agreed_at := null; w.agreed_words := null; w.done := w.done - 'info'; l.done := l.done - 'info';
  elsif w.agreed_at is null then w.agreed_at := l.agreed_at; w.agreed_words := l.agreed_words; end if;
  w.info_by := coalesce((select jsonb_object_agg(e.k, e.v) from jsonb_each(l.info_by) e(k, v) where not mine ? e.k), '{}'::jsonb) || coalesce((select jsonb_object_agg(e.k, e.v) from jsonb_each(w.info_by) e(k, v) where mine ? e.k), '{}'::jsonb);
  if w.info is not null or l.info is not null then w.info := coalesce(l.info, '{}'::jsonb) || mine; end if;
  w.done := l.done || w.done; w.pace := coalesce(w.pace, l.pace);
  if w.before is null or (l.before ->> 'at')::timestamptz > (w.before ->> 'at')::timestamptz then w.before := coalesce(l.before, w.before); end if;
  if w.said is null or (l.said ->> 'at')::timestamptz > (w.said ->> 'at')::timestamptz then w.said := coalesce(l.said, w.said); end if;
  if w.course is null or nl > nw or (nl = nw and (l.course ->> 'at')::timestamptz > (w.course ->> 'at')::timestamptz) then w.course := coalesce(l.course, w.course); end if;      -- the further one
  w.days := (select coalesce(array_agg(x order by x), '{}') from (select distinct unnest(w.days || l.days) x) z); w.days := w.days[greatest(1, cardinality(w.days) - 58):];
  w.mails := l.mails || w.mails; w.mail_at := greatest(w.mail_at, l.mail_at);                             -- a reminder they had isn't sent twice, and still one a day
  w.reminders := w.reminders and (l.reminders or l.email <> w.email);
  w.sent_at := coalesce(w.sent_at, l.sent_at); w.hello_at := coalesce(w.hello_at, l.hello_at); w.expires_at := greatest(w.expires_at, l.expires_at);
  if l.tz_known and not w.tz_known then w.tz := l.tz; w.tz_known := true; end if;
  return w;
end; $$;

-- ── 4. two rows become one: keep p_keep, fill its blanks from p_drop, move everything over ──────────────────────────
-- Whose deals pay a leader an override is kept under the person's id (pay_people.over, 394). It only moves that id and gives nothing back: pay stays private.
create or replace function public.pay_person_joined(p_keep uuid, p_drop uuid) returns void language sql security definer set search_path = public as $$
  update pay_people set over = (over - p_drop::text) || case when over ? p_keep::text then '{}'::jsonb else jsonb_build_object(p_keep::text, over -> p_drop::text) end where over ? p_drop::text
$$;
revoke all on function public.pay_person_joined(uuid, uuid) from public, anon, authenticated, service_role;
-- One carrier on both rows. Two files: what was said last. A leader's own word is kept the way it is when an Eterna update comes in (P1224): an older one
-- changes nothing, a newer one waits as a question, and only what Eterna changed after they said it takes over.
create or replace function public.team_carrier_join(a jsonb, b jsonb) returns jsonb language plpgsql immutable set search_path = public as $$
declare l jsonb; f jsonb; st text;
begin
  if a is null or b is null then return coalesce(a, b); end if;
  if coalesce(a ->> 'src', '') <> 'leader' and coalesce(b ->> 'src', '') <> 'leader' then return case when coalesce(b ->> 'on', b ->> 'at', '') > coalesce(a ->> 'on', a ->> 'at', '') then b else a end; end if;
  if a ->> 'src' = 'leader' and b ->> 'src' = 'leader' then
    if coalesce(b ->> 'on', '') > coalesce(a ->> 'on', '') then l := b; f := a; else l := a; f := b; end if;      -- two leaders' words: the later, and the file that waits on the other
    if f ->> 'status' = l ->> 'status' and f ? 'file_no' and not l ? 'file_no' then l := l || jsonb_build_object('file_no', f -> 'file_no'); end if;
    f := case when f ? 'file' then f -> 'file' end; if f is null then return l; end if;
  elsif a ->> 'src' = 'leader' then l := a; f := b; else l := b; f := a; end if;
  st := f ->> 'status';
  if st = l ->> 'status' then return (l - 'file') || case when f ->> 'at' is null then '{}'::jsonb else jsonb_build_object('at', f -> 'at') end; end if;
  if f ->> 'at' > l ->> 'on' then return jsonb_build_object('name', l ->> 'name', 'status', st, 'at', f ->> 'at', 'src', 'eterna', 'on', f ->> 'on'); end if;
  if coalesce(f ->> 'on', f ->> 'at', '') < coalesce(l ->> 'on', '') or l ->> 'file_no' = st or l -> 'file' ->> 'status' = st or coalesce(l -> 'file' ->> 'on', '') > coalesce(f ->> 'on', '') then return l; end if;
  return l || jsonb_build_object('file', jsonb_build_object('status', st, 'at', f ->> 'at', 'on', f ->> 'on'));
end; $$;
-- p_said = a leader said it's one person. Without that, two portals (or anything else match() calls "no") are left alone.
drop function if exists public.team_people_merge(uuid, uuid);
create or replace function public.team_people_merge(p_keep uuid, p_drop uuid, p_said boolean default false) returns void language plpgsql security definer set search_path = public as $$
declare k team_people; d team_people; w team_path; l team_path; before_ team_path; ahead boolean; shut boolean; app uuid; st text; ki text; di text; had text; there text; more text := ''; b jsonb;
        quiet text := current_setting('ohvara.ask', true); ek jsonb; ed jsonb; dts jsonb; dn jsonb; exams constant text[] := '{exam_at,exam_result,exam_result_at,retake_at,said_result}';
        words constant jsonb := '{"course_start":"course start","fingerprints_at":"fingerprints","license_at":"license","npn_applied_at":"NPN applied","npn_at":"NPN in","eterna_at":"onboarded in Eterna","orientation_at":"orientation","signoff_at":"signed off","live_at":"first day"}';
begin
  if p_keep = p_drop then return; end if;
  -- the portal first, then the row: the order their own page takes them in
  perform 1 from team_path where person_id in (p_keep, p_drop) order by person_id for update;
  perform 1 from team_people where id in (p_keep, p_drop) order by id for update;
  select * into k from team_people where id = p_keep; select * into d from team_people where id = p_drop;
  if k.id is null or d.id is null or k.team_id <> d.team_id or (k.agent_id is not null and d.agent_id is not null) then return; end if;
  if not p_said and team_people_match(k, d) = 'no' then return; end if;
  app := coalesce(k.application_id, d.application_id);
  if k.application_id is not null and d.application_id is not null then      -- the open application stays. Two open ones: a leader closes one first
    if not exists (select 1 from team_applications where id = d.application_id and stage = 'not_fit') then
      if not exists (select 1 from team_applications where id = k.application_id and stage = 'not_fit') then return; end if;
      app := d.application_id;
    end if;
  elsif app is not null and (case when k.application_id is null then k.out else d.out end) is null and exists (select 1 from team_applications where id = app and stage = 'not_fit') then
    -- somebody who's working here now applied once and was closed: that stays in Recruiting. On their row it would close their portal
    app := null; more := ' They applied before, and that was closed. It’s still in Recruiting.';
  end if;
  ahead := team_step_no(d.step) > team_step_no(k.step); st := case when ahead then d.step else k.step end; ki := k.id::text; di := d.id::text;

  -- their exam moves as one: passed first, then the later one
  ek := (select coalesce(jsonb_object_agg(e.k, e.v), '{}'::jsonb) from jsonb_each(k.dates) e(k, v) where e.k = any (exams)); ed := (select coalesce(jsonb_object_agg(e.k, e.v), '{}'::jsonb) from jsonb_each(d.dates) e(k, v) where e.k = any (exams));
  dts := (d.dates - exams) || (k.dates - exams); dn := d.done || k.done;
  if ek <> ed then
    if (coalesce(ed ->> 'exam_result' = 'passed', false) or team_step_no(d.step) > team_step_no('exam'), coalesce(greatest(ed ->> 'exam_at', ed ->> 'retake_at', ed ->> 'exam_result_at'), ''))
     > (coalesce(ek ->> 'exam_result' = 'passed', false) or team_step_no(k.step) > team_step_no('exam'), coalesce(greatest(ek ->> 'exam_at', ek ->> 'retake_at', ek ->> 'exam_result_at'), ''))
    then dts := dts || ed; b := ek; dn := (dn - 'exam_booked') || case when d.done ? 'exam_booked' then jsonb_build_object('exam_booked', d.done -> 'exam_booked') else '{}'::jsonb end;
    else dts := dts || ek; b := ed; dn := (dn - 'exam_booked') || case when k.done ? 'exam_booked' then jsonb_build_object('exam_booked', k.done -> 'exam_booked') else '{}'::jsonb end; end if;
    more := more || coalesce(' One of them had an exam ' || to_char(left(coalesce(b ->> 'retake_at', b ->> 'exam_at', b ->> 'exam_result_at'), 10)::date, 'Mon FMDD') || coalesce(', ' || case b ->> 'exam_result' when 'passed' then 'passed' when 'failed' then 'failed' when 'no_show' then 'missed' end, '') || '.', '');
  else dts := dts || ek; end if;

  -- the portal
  select * into w from team_path where person_id = k.id; select * into l from team_path where person_id = d.id;
  if w.person_id is not null and l.person_id is not null then
    -- the one used last stays. An agent's own goes with their account.
    if (coalesce(l.user_id = coalesce(k.agent_id, d.agent_id), false), coalesce(case when l.opened_at is not null then greatest(l.opened_at, l.expires_at - interval '180 days') end, l.days[cardinality(l.days)]::timestamptz, '-infinity'), l.made_at)
     > (coalesce(w.user_id = coalesce(k.agent_id, d.agent_id), false), coalesce(case when w.opened_at is not null then greatest(w.opened_at, w.expires_at - interval '180 days') end, w.days[cardinality(w.days)]::timestamptz, '-infinity'), w.made_at)
    then before_ := l; l := w; w := before_; end if;
    before_ := w; w := team_path_join(w, l);
    if w.agreed_at is null and (before_.agreed_at is not null or l.agreed_at is not null) then more := more || ' One of them hadn’t shared their info yet, so it’s covered until they say yes again.'; end if;
    delete from team_path where person_id = l.person_id;
    update team_path t set person_id = k.id, info = w.info, info_by = w.info_by, agreed_at = w.agreed_at, agreed_words = w.agreed_words, done = w.done, course = w.course, days = w.days, said = w.said, before = w.before, pace = w.pace, was = w.was,
      mails = w.mails, mail_at = w.mail_at, reminders = w.reminders, sent_at = w.sent_at, hello_at = w.hello_at, expires_at = w.expires_at, tz = w.tz, tz_known = w.tz_known where t.token = w.token;
    -- a link that has run out says who to ask, not "a new one is on its way" to an email that isn't theirs
    if l.email <> w.email then update recruit_links set for_email = coalesce(for_email, l.email) where person_id = l.person_id; end if;
    -- Never opened, and under another email: that one may be a stranger's, so what was emailed there stops, as when a leader changes the email.
    -- A link a leader copied and sent by hand still opens it.
    shut := l.opened_at is null and l.email <> w.email;
    if shut then update recruit_links set used_at = coalesce(used_at, now()) where person_id = l.person_id and how <> 'copy'; end if;
    -- the page link in their first emails was the portal's own: it opens the one that stays
    insert into recruit_links (hash, person_id, how, made_by, made_at, used_at, expires_at, for_email)
    values (recruit_hash(l.token), k.id, 'mail', l.made_by, l.made_at, case when shut or l.user_id is not null then now() end, l.expires_at, case when l.email <> w.email then l.email end) on conflict do nothing;
    -- only what a leader could see already
    there := ' The other portal was under ' || l.email || coalesce(' and had ' || (select string_agg(case e.k when 'zip' then 'ZIP' when 'npn' then 'NPN' when 'first' then 'first name' when 'last' then 'last name' when 'start' then 'start date' when 'past' then 'past carriers' else e.k end || ' ' || e.v, ', ' order by e.k)
      from jsonb_each_text(l.info) e(k, v) where btrim(e.v) <> '' and (l.agreed_at is not null or l.info_by ? e.k) and w.info ->> e.k is distinct from e.v and lower(e.v) <> l.email), '') || '.';
    if w.before is not distinct from before_.before then before_ := l; end if; b := before_.before;      -- the one that isn't shown now
    if b ->> 'agency' <> '' and b - 'at' - 'by' <> w.before - 'at' - 'by' and (before_.agreed_at is not null or b ? 'by') then
      there := there || ' One of them wrote about their last agency: ' || (b ->> 'agency') || coalesce(' (' || (select string_agg(concat_ws(' ', c ->> 'name', nullif(c ->> 'number', '')), ', ') from jsonb_array_elements(b -> 'carriers') c) || ')', '') || '.';
    end if;
  elsif l.person_id is not null then update team_path set person_id = k.id where person_id = d.id;
  end if;
  update recruit_links set person_id = k.id where person_id = d.id;
  update team_path_files set person_id = k.id where person_id = d.id;

  -- one check-in a day, one of each question, one row of calls a day: the newer stays
  delete from recruit_checkins a using recruit_checkins b where a.person_id = k.id and b.person_id = d.id and b.on_day = a.on_day and b.at > a.at;
  update recruit_checkins c set person_id = k.id where c.person_id = d.id and not exists (select 1 from recruit_checkins o where o.person_id = k.id and o.on_day = c.on_day);
  delete from team_own_asks a using team_own_asks b where a.person_id = k.id and b.person_id = d.id and b.ask_key = a.ask_key and greatest(b.said_at, b.told[cardinality(b.told)], b.made_at) > greatest(a.said_at, a.told[cardinality(a.told)], a.made_at);
  update team_own_asks q set person_id = k.id, ask = replace(q.ask::text, di, ki)::jsonb where q.person_id = d.id and not exists (select 1 from team_own_asks o where o.person_id = k.id and o.ask_key = q.ask_key);
  delete from team_call_days a using team_call_days b where a.person_id = k.id and b.person_id = d.id and b.day = a.day
     and (coalesce((select r.at from door_runs r where r.id = b.run_id), '-infinity'), coalesce(b.mtd_calls, -1)) > (coalesce((select r.at from door_runs r where r.id = a.run_id), '-infinity'), coalesce(a.mtd_calls, -1));
  update team_call_days c set person_id = k.id where c.person_id = d.id and not exists (select 1 from team_call_days o where o.person_id = k.id and o.day = c.day);
  -- Athena's questions carry the person in their name (<person>|<question>), and what a leader did about one is tied to that name
  delete from team_ai_asks a using team_ai_asks b where a.team_id = k.team_id and b.team_id = k.team_id and b.person_id = d.id and b.ask_key <> a.ask_key and a.ask_key = replace(b.ask_key, di, ki)
     and greatest(b.said_at, b.asked_on::timestamptz) > greatest(a.said_at, a.asked_on::timestamptz);
  update team_ai_actions t set ask_key = replace(t.ask_key, di, ki) where t.team_id = k.team_id and position(di in t.ask_key) > 0 and not exists (select 1 from team_ai_asks o where o.team_id = t.team_id and o.ask_key = replace(t.ask_key, di, ki));
  update team_ai_asks q set person_id = k.id, ask_key = replace(q.ask_key, di, ki), ask = replace(q.ask::text, di, ki)::jsonb where q.person_id = d.id and (position(di in q.ask_key) = 0 or not exists (select 1 from team_ai_asks o where o.team_id = q.team_id and o.ask_key = replace(q.ask_key, di, ki)));
  -- a question about the whole team lists them once
  update team_ai_asks q set ask = case when position(ki in q.ask::text) = 0 then replace(q.ask::text, di, ki)::jsonb
     else jsonb_set(q.ask, '{answers}', (select coalesce(jsonb_agg(v order by i), '[]'::jsonb) from jsonb_array_elements(q.ask -> 'answers') with ordinality o(v, i) where v ->> 'id' is distinct from di)) end
   where q.team_id = k.team_id and q.person_id is null and position(di in q.ask::text) > 0 and jsonb_typeof(q.ask -> 'answers') = 'array';
  -- her cards in a leader's chat go by that name too (an open question's card would turn blank), and so does a call that's going on (never waited for: it may be waiting for us)
  update team_ai_messages m set cards = replace(m.cards::text, di, ki)::jsonb where m.team_id = k.team_id and position(di in m.cards::text) > 0;
  update athena_messages m set cards = replace(m.cards::text, di, ki)::jsonb where m.agent_id in (select team_leaders(k.team_id)) and position(di in m.cards::text) > 0;
  update team_ai_calls c set asks = array(select replace(v, di, ki) from unnest(c.asks) with ordinality o(v, i) order by i), mem = replace(c.mem::text, di, ki)::jsonb, pending = replace(c.pending::text, di, ki)::jsonb, cards = replace(c.cards::text, di, ki)::jsonb
   where c.id in (select o.id from team_ai_calls o where o.team_id = k.team_id and o.status = 'live' and position(di in concat_ws(' ', o.asks, o.mem, o.pending, o.cards)) > 0 for update skip locked);

  update team_people_log set person_id = k.id where person_id = d.id;
  update activity_log set person_id = k.id where person_id = d.id;
  update team_tracker_news set person_id = k.id where person_id = d.id;
  update team_ai_actions set person_id = k.id where person_id = d.id;
  update team_ai_todos set person_id = k.id where person_id = d.id;
  update door_asks set person_id = k.id where person_id = d.id;
  update door_asks a set options = (select coalesce(array_agg(v order by i), '{}') from (select v, min(i) i from unnest(array_replace(a.options, d.id, k.id)) with ordinality o(v, i) group by v) x) where d.id = any (a.options);
  update save_policies set person_id = k.id where person_id = d.id;
  update save_policies s set also = (select coalesce(array_agg(v order by i), '{}') from (select v, min(i) i from unnest(array_replace(s.also, d.id, k.id)) with ordinality o(v, i) where v <> s.person_id group by v) x) where s.team_id = k.team_id and (d.id = any (s.also) or s.person_id = any (s.also));
  -- what only names them: who a leader said isn't them, a bell that opens their page, an Eterna update that's waiting or can still be undone
  update team_people set not_same = array_replace(not_same, d.id, k.id) where team_id = k.team_id and d.id = any (not_same);
  update notifications n set link = replace(n.link, di, ki), data = replace(n.data::text, di, ki)::jsonb where n.profile_id in (select team_leaders(k.team_id) union select k.agent_id union select d.agent_id)
     and (position(di in coalesce(n.link, '')) > 0 or position(di in coalesce(n.data::text, '')) > 0);
  update door_runs r set items = replace(r.items::text, di, ki)::jsonb, before = replace(r.before::text, di, ki)::jsonb, found = array_replace(r.found, d.id, k.id)
   where r.team_id = k.team_id and (r.status in ('waiting', 'odd') or r.id in (select distinct on (y.kind) y.id from door_runs y where y.team_id = k.team_id and y.status = 'saved' order by y.kind, y.at desc))
     and (d.id = any (r.found) or position(di in concat_ws(' ', r.items, r.before)) > 0);
  if to_regprocedure('public.pay_person_joined(uuid, uuid)') is not null then perform pay_person_joined(k.id, d.id); end if;      -- 394's undo takes every pay_ function with it

  -- what the other one had that's different is written down, not saved over (the phone first: P1260 reads it)
  had := concat_ws(', ', case when coalesce(sms_e164(d.phone), d.phone) <> coalesce(sms_e164(k.phone), k.phone) then 'phone ' || d.phone end, case when lower(btrim(d.email)) <> lower(btrim(k.email)) then 'email ' || d.email end, case when d.npn <> k.npn then 'NPN ' || d.npn end,
    (select string_agg((words ->> e.k) || ' ' || to_char(left(e.v, 10)::date, 'Mon FMDD'), ', ' order by e.v) from jsonb_each_text(d.dates) e(k, v) where words ? e.k and e.v ~ '^\d{4}-\d\d-\d\d' and left(k.dates ->> e.k, 10) <> left(e.v, 10)));
  delete from team_people where id = d.id;
  perform set_config('ohvara.ask', 'joined', true);      -- a join isn't news: what each of them did already was
  update team_people set
    application_id = app, agent_id = coalesce(k.agent_id, d.agent_id),
    sender_keys = (select coalesce(array_agg(distinct v), '{}') from unnest(k.sender_keys || d.sender_keys) v),
    aliases = (select coalesce(array_agg(distinct v), '{}') from unnest(k.aliases || d.aliases || d.name) v where not team_name_same(v, k.name)),
    phone = coalesce(k.phone, d.phone), email = coalesce(k.email, d.email), npn = coalesce(k.npn, d.npn),
    step = st, step_at = case when ahead then d.step_at else k.step_at end, step_dates = d.step_dates || k.step_dates, dates = dts, done = dn,
    -- every carrier and state either of them had, and the later of two Eterna updates
    carriers = (select coalesce(jsonb_agg(c.v order by c.o, c.i), '[]'::jsonb) from (select team_carrier_join(a.v, z.v) v, (a.v is null)::int o, coalesce(a.i, z.i) i
      from (select distinct on (v ->> 'name') v, i from jsonb_array_elements(k.carriers) with ordinality e(v, i) order by v ->> 'name', i) a
      full join (select distinct on (v ->> 'name') v, i from jsonb_array_elements(d.carriers) with ordinality e(v, i) order by v ->> 'name', i) z on z.v ->> 'name' = a.v ->> 'name') c),
    states = case when k.states is null then d.states when d.states is null then k.states else array(select distinct s from unnest(k.states || d.states) s order by s) end,
    program = case when d.imported_at > coalesce(k.imported_at, '-infinity') then coalesce(d.program, k.program) else coalesce(k.program, d.program) end,
    stats = case when d.imported_at > coalesce(k.imported_at, '-infinity') then coalesce(d.stats, k.stats) else coalesce(k.stats, d.stats) end,
    eterna = case when d.eterna ->> 'on' > coalesce(k.eterna ->> 'on', '') then d.eterna else coalesce(k.eterna, d.eterna) end,
    training = (select coalesce(array_agg(distinct v order by v), '{}') from unnest(k.training || d.training) v),
    course_pct = greatest(k.course_pct, d.course_pct),
    blocker = case when k.blocker is null or (d.blocker ->> 'at')::timestamptz > (k.blocker ->> 'at')::timestamptz then coalesce(d.blocker, k.blocker) else k.blocker end,
    handler = coalesce(k.handler, d.handler), check_at = coalesce(k.check_at, d.check_at), imported_at = greatest(k.imported_at, d.imported_at),
    confirmed_at = greatest(k.confirmed_at, d.confirmed_at), confirmed_by = case when d.confirmed_at > coalesce(k.confirmed_at, '-infinity') then d.confirmed_by else k.confirmed_by end,
    not_same = (select coalesce(array_agg(distinct v), '{}') from unnest(k.not_same || d.not_same) v where v not in (k.id, d.id)),
    out = case when k.out is not null and d.out is not null then k.out end, out_at = case when k.out is not null and d.out is not null then greatest(k.out_at, d.out_at) end, updated_at = now()
   where id = k.id;
  perform set_config('ohvara.ask', coalesce(quiet, ''), true);
  if w.person_id is not null and l.person_id is not null then update team_path t set was = team_was_settle(t.was, team_path_state(t)) where t.person_id = k.id; end if;
  -- in their own name, so it goes when they delete their account
  if had <> '' or there is not null or more <> '' then perform team_people_say(k.id, null, k.name, 'note', 'Two rows became one.' || coalesce(' The other had ' || nullif(had, '') || '.', '') || coalesce(there, '') || more); end if;
  -- the application's stage is the step: it comes along, whichever of the two was further
  if exists (select 1 from team_applications a where a.id = app and a.stage not in ('not_fit', 'joined') and team_step_no(team_step_of(a.stage, a.path)) < team_step_no(st)) then perform team_people_app_stage(app, st, 'Same person, already further on'); end if;
end; $$;

-- A leader's answer joins two portals too, and an application that's closed doesn't stand in the way.
do $do$
declare d text := replace(pg_get_functiondef('public.team_people_same(uuid, uuid, boolean)'::regprocedure), E'\r', ''); x text[];
begin
  if position('P1264' in d) > 0 then return; end if;
  foreach x slice 1 in array array[
    ['a team_people; b team_people; acct uuid;', 'a team_people; b team_people; acct uuid; two boolean := false;'],
    ['if a.application_id is not null and b.application_id is not null then raise', 'if a.application_id is not null and b.application_id is not null and not exists (select 1 from team_applications c where c.id in (a.application_id, b.application_id) and c.stage = ''not_fit'') then raise'],
    ['    perform team_people_merge(b.id, a.id);', '    two := (select count(*) = 2 from team_path where person_id in (a.id, b.id));   -- P1264' || E'\n' || '    perform team_people_merge(b.id, a.id, true);'],
    ['''Same person as '' || a.name);', '''Same person as '' || a.name || case when two then ''. Their two portals are one now'' else '''' end);']] loop
    if position(x[1] in d) = 0 then raise exception 'P1264: team_people_same changed since this was written (%)', x[1]; end if;
    d := replace(d, x[1], x[2]);
  end loop;
  execute d;
end $do$;

-- ── 5. the list keeps itself up to date ─────────────────────────────────────────────────────────────────────────────
create or replace function public.team_people_sync(p_team uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record; nu team_people; cur team_people; oth team_people; pid uuid; n int; say text; plain boolean; only_ boolean; tz text := 'America/Chicago';
begin
  perform pg_advisory_xact_lock(hashtext('team_people:' || p_team));
  -- a. applicants (not the closed ones)
  for r in select a.*, btrim(a.first_name || ' ' || a.last_name) nm, team_step_of(a.stage, a.path) st from team_applications a
            where a.team_id = p_team and a.stage <> 'not_fit' and not exists (select 1 from team_people p where p.application_id = a.id)
            order by a.created_at loop
    nu := team_people_as(p_team, r.nm, r.phone, r.email);
    -- applied again, or on the list already: the same record follows the newer application
    select p.id into pid from team_people p left join team_applications o on o.id = p.application_id
     where p.team_id = p_team and (o.id is null or o.stage = 'not_fit')
       and (lower(p.email) = lower(r.email) or sms_e164(p.phone) = sms_e164(r.phone) or sms_e164(r.phone) = any (p.sender_keys) or exists (select 1 from team_path w where w.person_id = p.id and w.email = lower(r.email)))
       and team_people_match(p, nu) = 'sure' order by lower(p.email) = lower(r.email) desc nulls last, p.out is null desc, p.created_at limit 1;
    if pid is null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.application_id is null and team_name_same(p.name, r.nm);
      if n <> 1 or not exists (select 1 from team_people p where p.id = pid and team_people_match(p, nu) in ('sure', 'maybe')) then pid := null; end if;
    end if;
    if pid is not null then
      -- somebody who left and applied since is back
      update team_people set application_id = r.id, phone = coalesce(phone, r.phone), email = coalesce(email, r.email),
             out = case when out_at >= r.created_at then out end, out_at = case when out_at >= r.created_at then out_at end, updated_at = now() where id = pid;
      select p.step into r.st from team_people p where p.id = pid and team_step_no(p.step) > team_step_no(r.st);
      if r.st is not null and r.st is distinct from team_step_of(r.stage, r.path) then perform team_people_app_stage(r.id, r.st, 'Same person, already further on'); end if;
    else
      insert into team_people (team_id, application_id, name, phone, email, step, step_at, step_dates, handler)
      values (p_team, r.id, r.nm, r.phone, r.email, r.st, coalesce(r.stage_at, r.created_at), jsonb_build_object(r.st, coalesce(r.stage_at, r.created_at)), r.assigned_to);
    end if;
  end loop;
  -- b. people on the team in Ohvara (members)
  for r in select m.agent_id, m.joined_at, m.role, p.full_name nm, p.phone, p.email, nullif(btrim(p.npn), '') npn from agent_team_members m join profiles p on p.id = m.agent_id
            where m.team_id = p_team and coalesce(btrim(p.full_name), '') <> ''
              and not exists (select 1 from team_people x where x.team_id = p_team and x.agent_id = m.agent_id) order by m.joined_at loop
    nu := team_people_as(p_team, btrim(r.nm), r.phone, r.email, r.npn, r.agent_id);
    select p.id into pid from team_people p where p.team_id = p_team and p.agent_id is null
       and (lower(p.email) = lower(r.email) or sms_e164(p.phone) = sms_e164(r.phone) or sms_e164(r.phone) = any (p.sender_keys) or exists (select 1 from team_path w where w.person_id = p.id and w.email = lower(r.email)))
       and team_people_match(p, nu) = 'sure' order by lower(p.email) = lower(r.email) desc nulls last, p.out is null desc, p.created_at limit 1;
    if pid is null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.agent_id is null and team_name_same(p.name, r.nm) and not r.agent_id = any (p.not_same);
      if n <> 1 or not exists (select 1 from team_people p where p.id = pid and team_people_match(p, nu) in ('sure', 'maybe')) then pid := null; end if;
    end if;
    if pid is not null then
      update team_people set agent_id = r.agent_id, phone = coalesce(phone, r.phone), email = coalesce(email, r.email), npn = coalesce(npn, r.npn),
             out = case when out_at >= r.joined_at then out end, out_at = case when out_at >= r.joined_at then out_at end, updated_at = now() where id = pid;
    elsif r.role <> 'leader' then
      -- P1244: licensed as far as we know = Contracting, else Studying. Either is a guess until a leader says so ("Check this").
      insert into team_people (team_id, agent_id, name, phone, email, npn, step, step_at, step_dates)
      select p_team, r.agent_id, btrim(r.nm), r.phone, r.email, r.npn, x.st, r.joined_at, jsonb_build_object(x.st, r.joined_at)
        from (select case when r.npn is not null then 'contracting' else 'studying' end st) x;
    end if;
  end loop;
  -- c. WhatsApp numbers with a name or a deal
  for r in select s.sender_key, s.first_at, nullif(btrim(s.real_name), '') real_name, coalesce(nullif(btrim(s.real_name), ''), nullif(btrim(s.wa_name), '')) nm, s.agent_id linked,
                  team_sender_agent(p_team, s.sender_key) agent
             from team_wa_senders s where s.team_id = p_team
              and (nullif(btrim(s.real_name), '') is not null or exists (select 1 from team_wins w where w.team_id = p_team and w.sender_key = s.sender_key and w.deleted_at is null))
            order by s.first_at loop
    select * into cur from team_people p where p.team_id = p_team and r.sender_key = any (p.sender_keys) limit 1;   -- who has this number
    if r.agent is not null then
      -- it's someone with an account: their sales already count under it. A row that is only this number, or surely them, goes with it.
      -- Anyone else just shares the phone: they stay, and the number comes off them. (A number a leader gave another name keeps its row, and the page asks.)
      if cur.id is not null and cur.agent_id is distinct from r.agent then
        select * into oth from team_people p where p.team_id = p_team and p.agent_id = r.agent;
        if oth.id is null then select y.* into oth from profiles f, team_people_as(p_team, f.full_name, f.phone, f.email, nullif(btrim(f.npn), ''), f.id) y where f.id = r.agent; end if;
        oth.sender_keys := oth.sender_keys || r.sender_key;
        say := team_people_match(oth, cur);
        if say = 'sure' or (say <> 'no' and team_people_number(cur) is not null and (r.linked is not null or (r.real_name is null and not team_names_apart(team_people_names(oth), team_people_names(cur)))
             or coalesce(team_names_agree(team_people_names(oth), array[r.real_name]) in ('same', 'full', 'first'), false))) then
          if oth.id is not null then perform team_people_merge(oth.id, cur.id);
          else update team_people set agent_id = r.agent, updated_at = now() where id = cur.id; end if;
        elsif team_people_number(cur) is null then update team_people set sender_keys = array_remove(sender_keys, r.sender_key), updated_at = now() where id = cur.id; end if;
      end if;
      continue;
    end if;
    if cur.id is null and r.sender_key like '+%' then
      select * into cur from team_people p where p.team_id = p_team and sms_e164(p.phone) = r.sender_key and team_people_match(p, team_people_as(p_team, r.nm, r.sender_key, p_keys => array[r.sender_key])) = 'sure'
       order by p.out is null desc, team_names_say(p.name, r.nm) is not null desc, p.created_at limit 1;
    end if;
    if cur.id is null and r.real_name is not null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.agent_id is null and team_name_same(p.name, r.real_name);
      if n = 1 then select * into cur from team_people p where p.id = pid; end if;
    end if;
    -- A leader gave the number another name than the row has that holds it.
    if cur.id is not null and r.real_name is not null and not team_name_same(cur.name, r.real_name) then
      say := team_names_agree(team_people_names(cur), array[r.real_name]); only_ := team_people_number(cur) is not null; plain := cur.application_id is null and cur.agent_id is null;
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.id <> cur.id and team_name_same(p.name, r.real_name) and not cur.id = any (p.not_same);
      if n = 1 and (plain or not coalesce(say = any ('{same,full,first,near}'), false)) then
        -- somebody here has exactly that name, and it's their second number: a row that's only that number is them too. Else only the number is theirs.
        select * into oth from team_people p where p.id = pid;
        if plain and (only_ or coalesce(say = any ('{same,full,first}'), false)) and team_people_match(oth, cur) in ('sure', 'maybe') then perform team_people_merge(oth.id, cur.id);
        else
          update team_people set sender_keys = array_remove(sender_keys, r.sender_key), updated_at = now() where id = cur.id;
          update team_people set sender_keys = array_append(sender_keys, r.sender_key), updated_at = now() where id = oth.id and not r.sender_key = any (sender_keys);
        end if;
        continue;
      end if;
      if not only_ and not coalesce(say = any ('{same,full,first,near}'), false)
         -- after a leader joined somebody with another name to them, one of the names they go by is enough to keep it, or all of them with that first name
         and not exists (select 1 from unnest(team_people_names(cur)) v where team_names_agree(array[v], array[r.real_name]) in ('same', 'full'))
         and not coalesce(team_names_agree(array(select v from unnest(team_people_names(cur)) v, lateral (select (team_name_parts(v))[1] a, (team_name_parts(r.real_name))[1] b) f
                                                  where f.a = f.b or (f.a <> '' and f.b <> '' and (starts_with(f.a, f.b) or starts_with(f.b, f.a)))), array[r.real_name]) = any ('{same,full,first,near}'), false) then
        -- two people share the phone: whoever had the number keeps their name and everything else, and the one it's named after gets a row
        update team_people set sender_keys = array_remove(sender_keys, r.sender_key), updated_at = now() where id = cur.id;
        cur := null;
      end if;
    end if;
    -- a leader's own second number isn't a new person
    if cur.id is null and exists (select 1 from profiles f where f.id in (select team_leaders(p_team)) and team_name_same(f.full_name, r.real_name)) then continue; end if;
    if cur.id is not null then
      update team_people set sender_keys = array_append(sender_keys, r.sender_key), updated_at = now() where id = cur.id and not r.sender_key = any (sender_keys);
      -- named since: only for someone we know from WhatsApp alone
      if r.real_name is not null and cur.name <> r.real_name and team_people_number(cur) is not null then
        update team_people set name = r.real_name, updated_at = now() where id = cur.id and sender_keys = array[r.sender_key] and confirmed_at is null;
      end if;
    else
      insert into team_people (team_id, sender_keys, name, phone, step, step_at, step_dates)
      values (p_team, array[r.sender_key], left(coalesce(r.nm, 'WhatsApp number'), 120), case when r.sender_key like '+%' then r.sender_key end,
              'studying', r.first_at, jsonb_build_object('studying', r.first_at));   -- a deal moves them to Selling just below
    end if;
  end loop;
  -- P1244: the same license number, email or phone on two rows. The one with the account stays, then the one who applied, then the older one.
  -- P1264: only when team_people_match is sure, asked right before each join: the join before it may have changed one of them. The first names are looked at
  -- first, once per person, so it stays quick. A phone more than a dozen people have is an office's: it says nothing about who's who.
  for r in with t as materialized (select p.id, p.npn, lower(p.email) em, sms_e164(p.phone) ph, p.agent_id is not null ag, p.application_id is not null ap, exists (select 1 from team_path w where w.person_id = p.id) po, p.not_same ns, count(*) over (partition by sms_e164(p.phone)) np,
                                          row_number() over (order by p.agent_id is not null desc, p.application_id is not null desc, p.created_at, p.id::text desc) i
                                     from team_people p where p.team_id = p_team and p.out is null),
                z as materialized (select a.id keep, b.id drop_, s.a x, s.b y from (select a.i a, b.i b from t a join t b on b.npn = a.npn and b.i > a.i union select a.i, b.i from t a join t b on b.em = a.em and b.i > a.i
                                                                                     union select a.i, b.i from t a join t b on b.ph = a.ph and b.i > a.i where a.np <= 12) s join t a on a.i = s.a join t b on b.i = s.b
                                    where not (a.ag and b.ag) and not (a.ap and b.ap) and not (a.po and b.po) and not b.id = any (a.ns) and not a.id = any (b.ns)),
                f as materialized (select p.id, array(select distinct (team_name_parts(v))[1] from unnest(team_people_names(p)) v) n from team_people p where p.id in (select keep from z union select drop_ from z))
           select z.keep, z.drop_ from z join f a on a.id = z.keep join f b on b.id = z.drop_
            where exists (select 1 from unnest(a.n) u, unnest(b.n) v where u = v or (u <> '' and v <> '' and (starts_with(u, v) or starts_with(v, u)))) order by z.x, z.y loop
    select * into cur from team_people p where p.id = r.keep; select * into oth from team_people p where p.id = r.drop_;
    if cur.id is not null and oth.id is not null and team_people_match(cur, oth) = 'sure' then perform team_people_merge(cur.id, oth.id); end if;
  end loop;
  -- d. Recruiting is the truth for an applicant's step and who has them. "Joined" never moves anyone back.
  update team_people p set step = x.st, step_at = x.at, step_dates = p.step_dates || jsonb_build_object(x.st, x.at), updated_at = now()
    from (select a.id, team_step_of(a.stage, a.path) st, coalesce(a.stage_at, a.created_at) at, a.stage from team_applications a where a.team_id = p_team and a.stage <> 'not_fit') x
   where p.application_id = x.id and p.step <> x.st and not (x.stage = 'joined' and team_step_no(p.step) >= team_step_no('studying'));
  update team_people p set handler = a.assigned_to, updated_at = now() from team_applications a
   where a.id = p.application_id and a.stage <> 'not_fit' and p.team_id = p_team and p.handler is distinct from a.assigned_to;
  -- e. An approved deal since they reached this step (or on someone nobody has touched yet): they're selling.
  for r in select p.id, p.application_id, p.step, s.first_at, s.last_at from team_people p join team_people_sales(p_team) s on s.person = p.id
            where p.team_id = p_team and p.step <> 'selling' and (s.last_at > p.step_at or p.confirmed_at is null) loop
    update team_people set step = 'selling', step_at = case when application_id is null and confirmed_at is null then r.first_at else r.last_at end,
           step_dates = step_dates || jsonb_build_object('selling', r.first_at),
           dates = jsonb_build_object('live_at', (r.first_at at time zone tz)::date) || dates, updated_at = now() where id = r.id;
    if r.application_id is not null then perform team_people_app_stage(r.application_id, 'selling', 'Deal posted');
    else perform team_people_say(r.id, null, 'Deal posted', 'step', 'Moved to Selling'); end if;
  end loop;
end; $$;

-- ── 6. Add by hand, and a leader's sign-up link ─────────────────────────────────────────────────────────────────────
-- A brother with the same phone is a new person, not "already on the list". Athena's Undo asks the same question as her Add, so it puts back the right one.
-- The sign-up link went by the phone or the email alone. Now somebody else with that phone or that email gets a row of their own. What a person who's here
-- already typed is written down as before.
do $do$
declare d text; x text[];
begin
  foreach x slice 1 in array array[
    ['public.team_tracker_add(text, text, text)', '  select * into p from team_people x where x.team_id = tid and (team_name_key(x.name) = team_name_key(nm) or sms_e164(x.phone) = sms_e164(p_phone)) order by (x.out is null) desc limit 1;',
     '  select * into p from team_people_found(tid, nm, p_phone);   -- P1264'],
    ['public.team_ai_add(uuid, text, text, text, text)', 'from team_people x where x.team_id = tid and x.out is not null and (team_name_key(x.name) = team_name_key(p_name) or sms_e164(x.phone) = sms_e164(p_phone)) limit 1;',
     'from team_people_found(tid, p_name, p_phone) x where x.out is not null;   -- P1264']] loop
    d := replace(pg_get_functiondef(x[1]::regprocedure), E'\r', '');
    if position('P1264' in d) > 0 then continue; end if;
    if position(x[2] in d) = 0 then raise exception 'P1264: % changed since this was written', x[1]; end if;
    d := replace(d, x[2], x[3]);
    execute d;
  end loop;
end $do$;
do $do$
declare d text := replace(pg_get_functiondef('public.leader_link_apply(text, text, text, text, text, text, boolean, text, text, text, date)'::regprocedure), E'\r', ''); x text[];
begin
  if position('P1264' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, 'team_name_key(', ''))) / 14 <> 6 then raise exception 'P1264: leader_link_apply changed since this was written (the names)'; end if;
  foreach x slice 1 in array array[
    -- who is it? Surely them, or the same name and phone on somebody with an account or an open application: one person never gets two of those
    [$q$  select x.* into p from team_people x left join profiles f on f.id = x.agent_id
   where x.team_id = l.team_id and (lower(x.email) = em or lower(f.email) = em or sms_e164(x.phone) = ph or sms_e164(f.phone) = ph or ph = any(x.sender_keys))
   order by (lower(x.email) = em or lower(f.email) = em) desc nulls last,$q$, $q$  select x.* into p from team_people x left join profiles f on f.id = x.agent_id left join team_applications o on o.id = x.application_id and o.stage <> 'not_fit'
   where x.team_id = l.team_id and (lower(x.email) = em or lower(f.email) = em or lower(o.email) = em or exists (select 1 from team_path w where w.person_id = x.id and w.email = em) or sms_e164(x.phone) = ph or sms_e164(f.phone) = ph or ph = any(x.sender_keys))
     and (team_people_match(x, team_people_as(l.team_id, nm, ph, em)) = 'sure'
          or ((x.agent_id is not null or o.id is not null) and (sms_e164(x.phone) = ph or sms_e164(f.phone) = ph or ph = any(x.sender_keys)) and team_names_both(team_people_names(x), array[nm], team_people_typed(x), '{}') in ('same', 'full', 'first') and not team_phone_office(l.team_id, ph)))
   order by (lower(x.email) = em or lower(f.email) = em or lower(o.email) = em) desc nulls last,$q$],
    [$q$known boolean := false; other text;$q$, $q$known boolean := false; other text; alone boolean := false; used text;   -- P1264$q$],
    -- One email can have one open application. When somebody else has it (a couple, or another team), they're on the list all the same, without one, and the leader hears it
    [$q$    select * into a from team_applications where team_id = l.team_id and lower(email) = em and status = 'pending' for update;$q$, $q$    select * into a from team_applications o where o.team_id = l.team_id and lower(o.email) = em and o.status = 'pending' and not exists (select 1 from team_people y where y.application_id = o.id) for update;$q$],
    [$q$coalesce(p.handler, l.leader_id), now())
      returning * into a;
    end if;$q$, $q$coalesce(p.handler, l.leader_id), now()) on conflict do nothing
      returning * into a;
    end if;
    alone := a.id is null;
    if alone then select y.name into used from team_people y join team_applications o on o.id = y.application_id where y.team_id = l.team_id and lower(o.email) = em and o.status = 'pending' limit 1; end if;$q$],
    [$q$    if known then update team_people set application_id = a.id where id = p.id and application_id is distinct from a.id;$q$, $q$    if known then update team_people set application_id = a.id where id = p.id and a.id is not null and application_id is distinct from a.id;$q$],
    [$q$values (l.team_id, a.id, a.first_name || ' ' || a.last_name, ph, em,$q$, $q$values (l.team_id, a.id, coalesce(a.first_name || ' ' || a.last_name, nm), ph, em,$q$],
    [$q$then '. Typed the phone ' || ph else '' end;$q$, $q$then '. Typed the phone ' || ph else '' end
          || case when alone then '. ' || coalesce(used || ' has an open application with the same email', 'There’s already an open application with that email') || ', so this one isn’t in Recruiting. They said: ' || upper(btrim(p_state)) || ', ' || team_recruit_path_word(pth)
               || coalesce(', ' || case p_years when 'lt1' then 'under 1 year' when '1-2' then '1–2 years' when '3-5' then '3–5 years' when '6-10' then '6–10 years' when '10+' then '10+ years' end, '') || coalesce('. ' || nullif(btrim(p_note), ''), '') else '' end;$q$],
    [$q$|| '. Now at ' || team_step_word(st) || '.' end$q$, $q$|| '. Now at ' || team_step_word(st) || '.' end
    || case when alone then ' ' || coalesce('They used the same email as ' || used, 'There’s already an open application with their email') || ', so they’re on your list but not in Recruiting.' else '' end$q$],
    [$q$team_name_key(x.name) = team_name_key(nm)$q$, $q$team_name_same(x.name, nm)$q$],
    [$q$team_name_key(p.name) <> team_name_key(nm)$q$, $q$not team_name_same(p.name, nm)$q$]] loop
    if position(x[1] in d) = 0 then raise exception 'P1264: leader_link_apply changed since this was written (%)', x[1]; end if;
    d := replace(d, x[1], x[2]);
  end loop;
  execute d;
end $do$;

-- ── 7. the recruit whose portal isn't there anymore ─────────────────────────────────────────────────────────────────
-- Signed in all right, but with no portal: the other of two that became one, or an account that never got one. They're told plainly, instead of
-- "Sign in again" over and over. leader = who to ask, when we know.
create or replace function public.recruit_no_portal() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('none', true, 'leader', (select my_path_me(w.person_id) ->> 'leader' from team_path w where w.was @> jsonb_build_array(jsonb_build_object('user_id', u.id)) limit 1))
    from profiles u where u.id = auth.uid() and u.role::text = 'recruit' and u.is_active and u.deleted_at is null and not exists (select 1 from team_path w where w.user_id = u.id)
     and exists (select 1 from auth.sessions s where s.user_id = u.id and s.id = nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id', '')::uuid)
$$;
create or replace function public.recruit_home(p_tz text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare w team_path; z text := my_path_zone(p_tz); no jsonb := recruit_no_portal();
begin
  if no is not null then return jsonb_build_object('me', no); end if;
  w := recruit_row();
  update team_path set opened_at = coalesce(opened_at, now()), expires_at = now() + interval '180 days', tz = coalesce(z, tz), tz_known = tz_known or z is not null where person_id = w.person_id;
  return recruit_view(w.person_id, false);
end; $$;
-- "Stop reminders" in an email from the other portal still means stop.
create or replace function public.my_path_stop(p_code uuid) returns boolean
language sql security definer set search_path = public as $$
  with x as (update team_path set reminders = false where stop_code = p_code or was @> jsonb_build_array(jsonb_build_object('stop', p_code)) returning 1) select exists (select 1 from x)
$$;
-- "Delete my account" on the other sign-in of two that became one: what came from it goes, and where the one that stays had its own, that comes back.
-- The portal is the other's and stays. When it was one person after all, nothing they typed in the portal they still use is touched.
create or replace function public.recruit_delete_other(p_uid uuid) returns void language plpgsql security definer set search_path = public as $$
declare w team_path; pid uuid; x jsonb; s jsonb; g jsonb; alt jsonb; mine jsonb; ks text[]; quiet text := current_setting('ohvara.ask', true);
begin
  for pid in select person_id from team_path where was @> jsonb_build_array(jsonb_build_object('user_id', p_uid)) and user_id is distinct from p_uid order by person_id loop
    select * into w from team_path where person_id = pid for update; perform 1 from team_people where id = pid for update;
    w.was := team_path_own(w); s := team_path_state(w); mine := (select e -> 'own' from jsonb_array_elements(w.was) e where e ? 'here');
    -- g = what they brought that's still the way they brought it. alt = what the others have themselves, the one that's still used first
    g := '{}'; for x in select e from jsonb_array_elements(w.was) e where e ->> 'user_id' = p_uid::text and not e ? 'here' loop g := team_was_over(g, team_was_cut(x -> 'gave', s, true)); end loop;
    alt := '{}'; for x in select e from jsonb_array_elements(w.was) with ordinality z(e, i) where e ->> 'user_id' is distinct from p_uid::text order by e ? 'here', i desc loop alt := team_was_over(alt, x -> 'own'); end loop;
    ks := array(select jsonb_object_keys(g -> 'info'));
    w.info := (w.info - ks) || coalesce((select jsonb_object_agg(k, v -> 'v') from jsonb_each(alt -> 'info') z(k, v) where k = any (ks)), '{}'::jsonb);
    w.info_by := (w.info_by - ks) || coalesce((select jsonb_object_agg(k, v -> 'by') from jsonb_each(alt -> 'info') z(k, v) where k = any (ks) and v ? 'by'), '{}'::jsonb);
    ks := array(select jsonb_object_keys(g -> 'done')); w.done := (w.done - ks) || coalesce((select jsonb_object_agg(k, v) from jsonb_each(alt -> 'done') z(k, v) where k = any (ks)), '{}'::jsonb);
    if g ? 'before' then w.before := alt -> 'before'; end if; if g ? 'course' then w.course := alt -> 'course'; end if; if g ? 'said' then w.said := alt -> 'said'; end if;
    if g ? 'agreed_at' then      -- their yes was for what they typed
      w.agreed_at := (mine ->> 'agreed_at')::timestamp at time zone 'utc'; w.agreed_words := mine ->> 'agreed_words'; if w.agreed_at is null then w.done := w.done - 'info'; end if;
    end if;
    if g ? 'days' then w.days := array(select v from unnest(w.days) v where not g -> 'days' ? v::text or coalesce(alt -> 'days' ? v::text, false) order by v); end if;
    delete from team_path_files where person_id = pid and g -> 'files' ? id::text;
    delete from recruit_checkins where person_id = pid and g -> 'checks' ? on_day::text;
    delete from team_own_asks where person_id = pid and g -> 'asks' ? ask_key;
    delete from recruit_links where person_id = pid and for_email in (select e ->> 'email' from jsonb_array_elements(w.was) e where e ->> 'user_id' = p_uid::text and not e ? 'here');
    delete from team_people_log where person_id = pid and (g -> 'log' @> to_jsonb(id) or text like 'Two rows became one.%');
    delete from team_tracker_news where person_id = pid and g -> 'news' @> to_jsonb(id);
    perform set_config('ohvara.ask', 'deleted', true);      -- nor is this news
    update team_people set
      phone = case when g ? 'phone' then alt ->> 'phone' else phone end, email = case when g ? 'email' then alt ->> 'email' else email end, npn = case when g ? 'npn' then alt ->> 'npn' else npn end,
      dates = (dates - array(select jsonb_object_keys(g -> 'dates'))) || coalesce((select jsonb_object_agg(k, v) from jsonb_each(alt -> 'dates') z(k, v) where g -> 'dates' ? k), '{}'::jsonb),
      done = (done - array(select jsonb_object_keys(g -> 'marks'))) || coalesce((select jsonb_object_agg(k, v) from jsonb_each(alt -> 'marks') z(k, v) where g -> 'marks' ? k), '{}'::jsonb),
      states = case when g ? 'states' then nullif(array(select v from unnest(states) v where not g -> 'states' ? v or coalesce(alt -> 'states' ? v, false)), '{}') else states end,
      course_pct = case when g ? 'course_pct' then (alt ->> 'course_pct')::numeric else course_pct end, blocker = case when g ? 'blocker' then alt -> 'blocker' else blocker end,
      check_at = case when g ? 'check_at' then (alt ->> 'check_at')::date else check_at end, updated_at = now() where id = pid;
    perform set_config('ohvara.ask', coalesce(quiet, ''), true);
    update team_path set info = w.info, info_by = w.info_by, done = w.done, before = w.before, course = w.course, said = w.said, agreed_at = w.agreed_at, agreed_words = w.agreed_words, days = w.days where person_id = pid returning * into w;
    -- the rest of the list. Where a third one's is back in its place, that one gave it now
    w.was := (select coalesce(jsonb_agg(e order by i), '[]'::jsonb) from jsonb_array_elements(team_path_own(w)) with ordinality z(e, i) where e ->> 'user_id' is distinct from p_uid::text or e ? 'here');
    update team_path t set was = case when exists (select 1 from jsonb_array_elements(w.was) e where not e ? 'here') then (select jsonb_agg(case when e ? 'here' then e || jsonb_build_object('own', mine) else e || jsonb_build_object('gave',
      team_was_over(e -> 'gave', team_was_cut(team_was_cut(team_was_cut(e -> 'own', team_path_state(t), true), s, false), mine, false))) end order by i) from jsonb_array_elements(w.was) with ordinality z(e, i)) else '[]'::jsonb end where t.person_id = pid;
    perform team_people_say(pid, null, 'Ohvara', 'note', 'Deleted their other sign-in, and what was only in its portal');
  end loop;
end; $$;
-- The files to take out of storage: all of theirs, or on the other sign-in only what came from it.
create or replace function public.recruit_delete_files(p_uid uuid) returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(f.path), '{}') from team_path w join team_path_files f on f.person_id = w.person_id
   where exists (select 1 from profiles where id = p_uid and role::text = 'recruit')
     and (w.user_id = p_uid or exists (select 1 from jsonb_array_elements(w.was) e where e ->> 'user_id' = p_uid::text and w.user_id is distinct from p_uid and e -> 'gave' -> 'files' ? f.id::text))
$$;
do $do$
declare d text; a text;
begin
  d := replace(pg_get_functiondef('public.recruit_link_look(text)'::regprocedure), E'\r', '');
  if position('P1264' in d) = 0 then
    foreach a in array array['and u.id = p.agent_id and u.role::text = ''agent'' and u.is_active and u.deleted_at is null) then return jsonb_build_object(''state'', ''bad''); end if;', 'declare pid uuid; good boolean; h text;', 'l.how into pid, good, h from recruit_links l',
        'return jsonb_build_object(''state'', case when recruit_has_pass(pid) then ''signin'' else ''old'' end); end if;', '  if not good or h = ''agent'' then return jsonb_build_object(''state'', ''old''); end if;'] loop
      if position(a in d) = 0 then raise exception 'P1264: recruit_link_look changed since this was written (%)', a; end if;
    end loop;
    -- a recruit's old link, once they're an agent with another email: "You're an agent now, sign in", not "a new one is on its way" that never comes
    a := 'and u.id = p.agent_id and u.role::text = ''agent'' and u.is_active and u.deleted_at is null) then return jsonb_build_object(''state'', ''bad''); end if;';
    d := replace(d, a, replace(a, '''state'', ''bad''', '''state'', case when exists (select 1 from profiles u where u.id = p.agent_id and u.role::text = ''agent'' and u.is_active and u.deleted_at is null) then ''signin'' else ''bad'' end'));
    -- moved: it was for the other of two portals that became one. "A new one is on its way" would go to the other email, so they're told who to ask instead.
    d := replace(d, 'declare pid uuid; good boolean; h text;', 'declare pid uuid; good boolean; h text; moved jsonb;   -- P1264' || E'\n       ');
    d := replace(d, 'l.how into pid, good, h from recruit_links l', 'l.how, case when l.for_email <> (select w.email from team_path w where w.person_id = l.person_id) then jsonb_build_object(''state'', ''moved'', ''leader'', my_path_me(l.person_id) ->> ''leader'') end into pid, good, h, moved from recruit_links l');
    d := replace(d, 'return jsonb_build_object(''state'', case when recruit_has_pass(pid) then ''signin'' else ''old'' end); end if;', 'return case when recruit_has_pass(pid) then jsonb_build_object(''state'', ''signin'') else coalesce(moved, jsonb_build_object(''state'', ''old'')) end; end if;');
    execute replace(d, '  if not good or h = ''agent'' then return jsonb_build_object(''state'', ''old''); end if;', '  if not good or h = ''agent'' then return coalesce(moved, jsonb_build_object(''state'', ''old'')); end if;');
  end if;
  -- a leader moves the portal to the email of the other sign-in: that one is used again. It can't be made twice.
  d := replace(pg_get_functiondef('public.recruit_link(uuid, text, text, boolean)'::regprocedure), E'\r', '');
  if position('P1264' in d) = 0 then
    foreach a in array array['moved boolean; taken uuid;', '  select x.* into was from team_path x where x.person_id = p_id and x.team_id = team_tracker_scope();', '  m := team_path_make(p_id, p_email, coalesce(p_replace, false));', '  update team_path set made_by = auth.uid() where person_id = p_id;'] loop
      if position(a in d) = 0 then raise exception 'P1264: recruit_link changed since this was written (%)', a; end if;
    end loop;
    d := replace(d, 'moved boolean; taken uuid;', 'moved boolean; taken uuid; own jsonb; other uuid;   -- P1264');
    -- a join may be going on: the team's turn first, then the portal, then the row
    d := replace(d, '  select x.* into was from team_path x where x.person_id = p_id and x.team_id = team_tracker_scope();', '  perform pg_advisory_xact_lock(hashtext(''team_people:'' || team_tracker_scope()));' || E'\n' || '  select x.* into was from team_path x where x.person_id = p_id and x.team_id = team_tracker_scope() for update;');
    d := replace(d, '  m := team_path_make(p_id, p_email, coalesce(p_replace, false));', '  if was.person_id is not null then own := team_path_own(was); end if;' || E'\n' || '  m := team_path_make(p_id, p_email, coalesce(p_replace, false));');
    execute replace(d, '  update team_path set made_by = auth.uid() where person_id = p_id;', '  if moved and w.user_id is not null then
    select u.id into other from profiles u where lower(u.email) = w.email and u.id <> w.user_id and u.role::text = ''recruit'' and u.is_active and u.deleted_at is null and not exists (select 1 from team_path x where x.user_id = u.id);
    if other is not null then
      own := (select jsonb_agg(case when i = n then e || ''{"here":true}'' else e - ''here'' end order by i) from (select e, i, max(i) filter (where e ->> ''user_id'' = other::text) over () n from jsonb_array_elements(own) with ordinality z(e, i)) z);
      update team_path t set user_id = other, first_pass = (select e ->> ''first_pass'' from jsonb_array_elements(own) e where e ? ''here''), was = team_was_settle(own, team_path_state(t)) where t.person_id = p_id returning * into w;
    end if;
  end if;' || E'\n' || '  update team_path set made_by = auth.uid() where person_id = p_id;');
  end if;
  -- deleting their account takes the other sign-in along (also = whose sign-in the server removes), and what a join wrote down. The other sign-in's own
  -- "Delete my account" takes what came from it.
  d := replace(pg_get_functiondef('public.recruit_delete(uuid)'::regprocedure), E'\r', '');
  if position('P1264' in d) = 0 then
    foreach a in array array['f text; l uuid;', '  select * into w from team_path where user_id = p_uid for update;', 'or text like ''Typed a different NPN%'')', E'\n  perform account_delete(p_uid);', '  return jsonb_build_object(''ok'', true);' || E'\n' || 'end'] loop
      if position(a in d) = 0 then raise exception 'P1264: recruit_delete changed since this was written (%)', a; end if;
    end loop;
    d := replace(d, 'f text; l uuid;', 'f text; l uuid; also uuid[] := ''{}'';   -- P1264');
    d := replace(d, '  select * into w from team_path where user_id = p_uid for update;', '  perform pg_advisory_xact_lock(hashtext(''team_people:'' || z.t)) from (select distinct team_id t from team_path where user_id = p_uid or was @> jsonb_build_array(jsonb_build_object(''user_id'', p_uid)) order by 1) z;' || E'\n' || '  select * into w from team_path where user_id = p_uid for update;');
    d := replace(d, 'or text like ''Typed a different NPN%'')', 'or text like ''Typed a different NPN%'' or text like ''Two rows became one.%'')');
    d := replace(d, E'\n  perform account_delete(p_uid);', E'\n  perform recruit_delete_other(p_uid);\n  perform account_delete(p_uid);');
    execute replace(d, '  return jsonb_build_object(''ok'', true);' || E'\n' || 'end', '  for l in select o.id from profiles o where o.id::text in (select e ->> ''user_id'' from jsonb_array_elements(w.was) e) and o.role::text = ''recruit'' and o.deleted_at is null and not exists (select 1 from team_path x where x.user_id = o.id) loop
    perform recruit_delete_other(l); perform account_delete(l); delete from auth.sessions where user_id = l; also := also || l;
  end loop;
  return jsonb_build_object(''ok'', true, ''also'', to_jsonb(also));' || E'\n' || 'end');
  end if;
end $do$;

-- ── 8. an Eterna update and a join at the same moment ───────────────────────────────────────────────────────────────
-- A join now corrects the Eterna updates and questions that name somebody. So whoever saves, undoes, answers or takes one in waits their turn at the team's
-- list first, as a join does.
do $do$
declare d text; x text[];
begin
  foreach x slice 1 in array array[
    ['public.door_save(uuid)', '  select * into r from door_runs where id = p_run for update;', '(select team_id from door_runs where id = p_run)'],
    ['public.door_run_undo(uuid)', '  select * into r from door_runs where id = p_run for update;', '(select team_id from door_runs where id = p_run)'],
    ['public.door_run_answer(uuid, boolean)', '  perform 1 from door_teams where team_id = (select team_id from door_runs where id = p_run) for update;', '(select team_id from door_runs where id = p_run)'],
    ['public.door_take(uuid, text, text, date, jsonb)', '  select * into t from door_teams where team_id = p_team for update;', 'p_team'],
    ['public.door_ask_answer(uuid, uuid)', '  select * into a from door_asks where id = p_ask and team_id = tid for update;', 'tid']] loop
    d := replace(pg_get_functiondef(x[1]::regprocedure), E'\r', '');
    if position('P1264' in d) > 0 then continue; end if;
    if position(x[2] in d) = 0 then raise exception 'P1264: % changed since this was written', x[1]; end if;
    execute replace(d, x[2], '  perform pg_advisory_xact_lock(hashtext(''team_people:'' || ' || x[3] || '));   -- P1264' || E'\n' || x[2]);
  end loop;
end $do$;

-- ── who may call these: nobody from outside. The pages reach them only through what already checks who's asking. ─────
do $do$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and proname in ('team_name_letters', 'team_name_same', 'team_name_parts', 'team_last_same', 'team_parts_say', 'team_names_say', 'team_name_whole', 'team_names_agree', 'team_names_apart', 'team_names_first', 'team_names_both',
      'team_people_names', 'team_people_typed', 'team_people_emails', 'team_people_number', 'team_people_as', 'team_phone_office', 'team_people_match', 'team_people_found',
      'team_path_covered', 'team_was_by', 'team_path_state', 'team_was_cut', 'team_was_over', 'team_path_own', 'team_was_settle', 'team_path_join', 'team_carrier_join', 'team_people_merge', 'recruit_no_portal', 'recruit_delete_other') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $do$;
