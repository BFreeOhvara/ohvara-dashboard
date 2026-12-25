-- 395_p1264_one_phone.sql — P1264: people who share a phone stay two people, and joining two rows never loses anything.
-- Found Dec 25: the list joined anyone with the same phone and a first name that starts the same (a couple, brothers). It can't be undone, and one of
-- them lost their portal and check-ins. Even an ordinary join dropped check-ins, links, both kinds of question and a day of calls.
--   * BY ITSELF only when it's sure (team_people_match): the same license number or email and first names that agree, or the same phone when neither the
--     last names nor the emails say it's two people. Never when each has their own way in (a portal or an account), or when a leader said no. Anything
--     less stays two rows, and the page asks "Same person?" as it always did.
--   * THE SAME RULE everywhere the list goes by a phone: applicants, accounts, WhatsApp numbers and Add by hand. Those took whoever had the phone,
--     without looking at the name.
--   * A JOIN KEEPS EVERYTHING. Every table that points at a person moves; where both have the same one, the newer stays. supabase/tests/p1264_one_phone.sql
--     and src/p1264.test.js fail when a new table points at a person and team_people_merge doesn't handle it.
--   * TWO PORTALS become one only when a leader says it's one person. The one used last stays, with the answers and files of both. The other's old links
--     open it, and the other sign-in is told plainly what happened and who to ask.

-- ── 1. what two names say ───────────────────────────────────────────────────────────────────────────────────────────
-- [first name, Jr or II, the other names]. No accents or capitals. A hyphen holds a first name together (Jean-Luc) and splits a last one (Lopez-Garcia).
create or replace function public.team_name_parts(p text) returns text[] language sql immutable set search_path = public as $$
  select array[f, coalesce(t, '')] || case when t is null then o else o[:cardinality(o) - 1] end
    from (select f, o, case when o[cardinality(o)] in ('jr', 'sr', 'ii', 'iii', 'iv') then o[cardinality(o)] end t
            from (select split_part(k, ' ', 1) f, w[1 + (select min(m) from generate_subscripts(w, 1) m where array_to_string(w[:m], '') = split_part(k, ' ', 1)):] o
                    from (select team_name_key(n) k, string_to_array(team_name_key(replace(n, '-', ' ')), ' ') w from (select normalize(coalesce(p, ''), NFD) n) a) b) c) d
$$;
-- One last name: the same, one of them has a second one, an initial, or a letter off (Rodriguez, Rodrigues).
create or replace function public.team_last_same(x text[], y text[]) returns boolean language sql immutable set search_path = public as $$
  select array_to_string(x, '') = array_to_string(y, '') or a = any (y) or b = any (x)
      or (length(a) = 1 and exists (select 1 from unnest(y) w where starts_with(w, a))) or (length(b) = 1 and exists (select 1 from unnest(x) w where starts_with(w, b)))
      or (least(length(a), length(b)) >= 5 and exists (select 1 from generate_series(0, least(length(a), length(b))) i where left(a, i) = left(b, i)
           and (substr(a, i + 2) = substr(b, i + 2) or substr(a, i + 2) = substr(b, i + 1) or substr(a, i + 1) = substr(b, i + 2))))
    from (select x[cardinality(x)] a, y[cardinality(y)] b) z
$$;
-- The very same full name. One without Latin letters (or only an emoji) has nothing to compare, so it has to be typed the same.
create or replace function public.team_name_same(a text, b text) returns boolean language sql immutable set search_path = public as $$
  select case when team_name_key(a) = '' then lower(btrim(a)) = lower(btrim(b)) else team_name_key(a) = team_name_key(b) end
$$;
-- full: first and last agree. first: the first names agree and one of them has no last name. two: the last names differ (or one is a Jr). null: the first names differ.
create or replace function public.team_names_say(a text, b text) returns text language sql immutable set search_path = public as $$
  select case when least(length(x[1]), length(y[1])) < 2 then case when team_name_same(a, b) then 'full' end
              when not (starts_with(x[1], y[1]) or starts_with(y[1], x[1])) then null
              when cardinality(x) = 2 or cardinality(y) = 2 then 'first'
              when x[2] = y[2] and team_last_same(x[3:], y[3:]) then 'full' else 'two' end
    from (select team_name_parts(a) x, team_name_parts(b) y) n
$$;

-- ── 2. may two rows become one by themselves? ───────────────────────────────────────────────────────────────────────
-- Every email we have for someone: on the list, their portal, their account, their application.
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
  select jsonb_populate_record(null::team_people, jsonb_build_object('team_id', p_team, 'name', p_name, 'phone', p_phone, 'email', p_email, 'npn', p_npn, 'agent_id', p_agent, 'sender_keys', p_keys, 'not_same', '{}'::uuid[]))
$$;
-- The same for two rows, with every name each is known by: "Jordan (also Jordan Lopez)" isn't Jordan Quill, and "Ann Jones (also Ann Smith)" is Ann Smith.
create or replace function public.team_rows_say(a team_people, b team_people) returns text language sql immutable set search_path = public as $$
  select case when bool_or(s = 'full') then 'full' when bool_or(s = 'two') then 'two' when bool_or(s = 'first') then 'first' end
    from (select team_names_say(x, y) s from unnest(a.name || a.aliases) x, unnest(b.name || b.aliases) y) z
$$;
-- no:    a leader said it isn't, or each has their own account, application or way in. Only a leader can join those.
-- sure:  one person. The list joins them by itself.
-- two:   one phone, and their last names or emails differ: a couple, brothers, a father and son.
-- maybe: nothing says so either way. Only the very same full name still joins (the list's own rule since P1223).
create or replace function public.team_people_match(a team_people, b team_people) returns text language plpgsql stable cost 10000 set search_path = public as $$
declare x team_path; y team_path; ea text[]; eb text[]; pa text := sms_e164(a.phone); pb text := sms_e164(b.phone); ph text; says text := team_rows_say(a, b); nick boolean;
begin
  if b.id = any (a.not_same) or a.id = any (b.not_same) or b.agent_id = any (a.not_same) or a.agent_id = any (b.not_same)
     or (a.agent_id is not null and b.agent_id is not null) or (a.application_id is not null and b.application_id is not null) then return 'no'; end if;
  select * into x from team_path where person_id = a.id; select * into y from team_path where person_id = b.id;
  if (x.person_id is not null and y.person_id is not null) or (x.person_id is not null and b.agent_id is not null and x.user_id is distinct from b.agent_id)
     or (y.person_id is not null and a.agent_id is not null and y.user_id is distinct from a.agent_id) then return 'no'; end if;
  ea := team_people_emails(a); eb := team_people_emails(b);
  if says is not null and (a.npn = b.npn or ea && eb) then return 'sure'; end if;
  ph := case when pa = pb or pa = any (b.sender_keys) then pa when pb = any (a.sender_keys) then pb end;
  if ph is null then return 'maybe'; end if;
  if says = 'two' or (cardinality(ea) > 0 and cardinality(eb) > 0 and not ea && eb) then return 'two'; end if;
  if says = 'full' then return 'sure'; end if;
  -- a number with only the name WhatsApp shows goes to whoever arrives with that phone. Two rows already on the list are asked about.
  nick := (a.id is null or b.id is null) and (team_people_number(a) = 'nick' or team_people_number(b) = 'nick');
  if says is null and nick is not true then return 'maybe'; end if;
  -- one name alone, or only the name WhatsApp shows: sure unless somebody else on that phone could be them just as well
  if exists (select 1 from team_people c where c.team_id = coalesce(a.team_id, b.team_id) and c.out is null and c.id is distinct from a.id and c.id is distinct from b.id and sms_e164(c.phone) = ph
              and case when says is null then coalesce(case when team_people_number(a) = 'nick' then team_rows_say(c, b) else team_rows_say(c, a) end, 'two') = 'two'
                       else team_rows_say(c, a) is not null and team_rows_say(c, b) is not null and 'two' in (team_rows_say(c, a), team_rows_say(c, b)) end) then return 'maybe'; end if;
  return 'sure';
end; $$;

-- ── 3. two portals of one person ────────────────────────────────────────────────────────────────────────────────────
alter table public.team_path add column if not exists was jsonb not null default '[]'::jsonb;
comment on column public.team_path.was is 'P1264: what was on the other portal when a leader joined two. Only the server reads it.';

-- w = the one that stays (used last), l = the other. w's answers win and l fills the blanks; everything l had is kept in was too.
create or replace function public.team_path_join(w team_path, l team_path) returns team_path language plpgsql stable set search_path = public as $$
declare mine jsonb := coalesce((select jsonb_object_agg(e.k, e.v) from jsonb_each(w.info) e(k, v) where btrim(e.v #>> '{}') <> ''), '{}'::jsonb);
        nw int := (select count(*) from jsonb_array_elements(w.course -> 'list') c where c ->> 'end' is not null); nl int := (select count(*) from jsonb_array_elements(l.course -> 'list') c where c ->> 'end' is not null);
begin
  w.was := w.was || l.was || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('at', now(), 'email', l.email, 'user_id', l.user_id, 'stop', l.stop_code, 'first_pass', l.first_pass, 'info', l.info,
    'agreed_at', l.agreed_at, 'agreed_words', l.agreed_words, 'before', l.before - 'by', 'course', l.course, 'said', l.said)));
  w.info_by := coalesce((select jsonb_object_agg(e.k, e.v) from jsonb_each(l.info_by) e(k, v) where not mine ? e.k), '{}'::jsonb) || w.info_by;
  if w.info is not null or l.info is not null then w.info := coalesce(l.info, '{}'::jsonb) || mine; end if;
  if w.agreed_at is null then w.agreed_at := l.agreed_at; w.agreed_words := l.agreed_words; end if;      -- they said yes once, to the same people
  w.done := l.done || w.done;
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
-- p_said = a leader said it's one person. Without that, two portals (or anything else match() calls "no") are left alone.
drop function if exists public.team_people_merge(uuid, uuid);
create or replace function public.team_people_merge(p_keep uuid, p_drop uuid, p_said boolean default false) returns void language plpgsql security definer set search_path = public as $$
declare k team_people; d team_people; w team_path; l team_path; z team_path; ahead boolean; shut boolean; app uuid; ki text; di text; had text; there text;
begin
  if p_keep = p_drop then return; end if;
  select * into k from team_people where id = p_keep for update;
  select * into d from team_people where id = p_drop for update;
  if k.id is null or d.id is null or k.team_id <> d.team_id or (k.agent_id is not null and d.agent_id is not null) then return; end if;
  if not p_said and team_people_match(k, d) = 'no' then return; end if;
  app := coalesce(k.application_id, d.application_id);
  if k.application_id is not null and d.application_id is not null then      -- the open application stays. Two open ones: a leader closes one first
    if not exists (select 1 from team_applications where id = d.application_id and stage = 'not_fit') then
      if not exists (select 1 from team_applications where id = k.application_id and stage = 'not_fit') then return; end if;
      app := d.application_id;
    end if;
  end if;
  ahead := team_step_no(d.step) > team_step_no(k.step); ki := k.id::text; di := d.id::text;

  -- the portal
  select * into w from team_path where person_id = k.id for update;
  select * into l from team_path where person_id = d.id for update;
  if w.person_id is not null and l.person_id is not null then
    -- the one used last stays. An agent's own goes with their account.
    if (coalesce(l.user_id = coalesce(k.agent_id, d.agent_id), false), coalesce(case when l.opened_at is not null then greatest(l.opened_at, l.expires_at - interval '180 days') end, l.days[cardinality(l.days)]::timestamptz, '-infinity'), l.made_at)
     > (coalesce(w.user_id = coalesce(k.agent_id, d.agent_id), false), coalesce(case when w.opened_at is not null then greatest(w.opened_at, w.expires_at - interval '180 days') end, w.days[cardinality(w.days)]::timestamptz, '-infinity'), w.made_at)
    then z := w; w := l; l := z; end if;
    delete from team_path where person_id in (k.id, d.id);
    w := team_path_join(w, l); w.person_id := k.id;
    insert into team_path select w.*;
    -- Never opened, and under another email: that one may be a stranger's, so what was emailed there stops, as when a leader changes the email. The link
    -- says it has run out and offers a new one, which goes to the email that stays. A link a leader copied and sent by hand still opens it.
    shut := l.opened_at is null and l.email <> w.email;
    if shut then update recruit_links set used_at = coalesce(used_at, now()) where person_id = l.person_id and how <> 'copy'; end if;
    -- the page link in their first emails was the portal's own: it opens the one that stays
    insert into recruit_links (hash, person_id, how, made_by, made_at, used_at, expires_at) values (recruit_hash(l.token), k.id, 'mail', l.made_by, l.made_at, case when shut or l.user_id is not null then now() end, l.expires_at) on conflict do nothing;
    there := ' The other portal was under ' || l.email || coalesce(' and had ' || (select string_agg(case e.k when 'zip' then 'ZIP' when 'npn' then 'NPN' when 'first' then 'first name' when 'last' then 'last name' when 'start' then 'start date' when 'past' then 'past carriers' else e.k end || ' ' || e.v, ', ' order by e.k)
      from jsonb_each_text(l.info) e(k, v) where btrim(e.v) <> '' and (l.agreed_at is not null or l.info_by ? e.k) and w.info ->> e.k is distinct from e.v), '') || '.';      -- only what a leader could see already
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
  -- her cards in a leader's chat go by that name too (an open question's card would turn blank), and so does a call that's going on
  update team_ai_messages m set cards = replace(m.cards::text, di, ki)::jsonb where m.team_id = k.team_id and position(di in m.cards::text) > 0;
  update athena_messages m set cards = replace(m.cards::text, di, ki)::jsonb where m.agent_id in (select team_leaders(k.team_id)) and position(di in m.cards::text) > 0;
  update team_ai_calls c set asks = array(select replace(v, di, ki) from unnest(c.asks) with ordinality o(v, i) order by i), mem = replace(c.mem::text, di, ki)::jsonb, pending = replace(c.pending::text, di, ki)::jsonb, cards = replace(c.cards::text, di, ki)::jsonb
   where c.team_id = k.team_id and c.status = 'live' and position(di in concat_ws(' ', c.asks, c.mem, c.pending, c.cards)) > 0;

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

  had := concat_ws(', ', case when coalesce(sms_e164(d.phone), d.phone) <> coalesce(sms_e164(k.phone), k.phone) then 'phone ' || d.phone end, case when lower(btrim(d.email)) <> lower(btrim(k.email)) then 'email ' || d.email end, case when d.npn <> k.npn then 'NPN ' || d.npn end);
  delete from team_people where id = d.id;
  update team_people set
    application_id = app, agent_id = coalesce(k.agent_id, d.agent_id),
    sender_keys = (select coalesce(array_agg(distinct x), '{}') from unnest(k.sender_keys || d.sender_keys) x),
    aliases = (select coalesce(array_agg(distinct x), '{}') from unnest(k.aliases || d.aliases || d.name) x where team_name_key(x) <> team_name_key(k.name)),
    phone = coalesce(k.phone, d.phone), email = coalesce(k.email, d.email), npn = coalesce(k.npn, d.npn), program = coalesce(k.program, d.program),
    step = case when ahead then d.step else k.step end, step_at = case when ahead then d.step_at else k.step_at end,
    step_dates = d.step_dates || k.step_dates, dates = d.dates || k.dates, done = d.done || k.done,
    -- every carrier and state either of them had; the same carrier twice = what was said last
    carriers = (select coalesce(jsonb_agg(v order by o, i), '[]'::jsonb) from (select distinct on (v ->> 'name') v, o, i from (select v, 0 o, i from jsonb_array_elements(k.carriers) with ordinality a(v, i)
                 union all select v, 1, i from jsonb_array_elements(d.carriers) with ordinality b(v, i)) c order by v ->> 'name', coalesce(v ->> 'on', v ->> 'at', '') desc, o) c),
    states = case when k.states is null then d.states when d.states is null then k.states else array(select distinct s from unnest(k.states || d.states) s order by s) end,
    stats = coalesce(k.stats, d.stats), eterna = coalesce(k.eterna, d.eterna),
    training = (select coalesce(array_agg(distinct x order by x), '{}') from unnest(k.training || d.training) x),
    course_pct = greatest(k.course_pct, d.course_pct),
    blocker = case when k.blocker is null or (d.blocker ->> 'at')::timestamptz > (k.blocker ->> 'at')::timestamptz then coalesce(d.blocker, k.blocker) else k.blocker end,
    handler = coalesce(k.handler, d.handler), check_at = coalesce(k.check_at, d.check_at), imported_at = greatest(k.imported_at, d.imported_at),
    confirmed_at = greatest(k.confirmed_at, d.confirmed_at), confirmed_by = case when d.confirmed_at > coalesce(k.confirmed_at, '-infinity') then d.confirmed_by else k.confirmed_by end,
    not_same = (select coalesce(array_agg(distinct x), '{}') from unnest(k.not_same || d.not_same) x where x not in (k.id, d.id)),
    out = case when k.out is not null and d.out is not null then k.out end, updated_at = now()
   where id = k.id;
  -- what the other one had that's different is written down, not saved over. In their own name, so it goes when they delete their account.
  if had <> '' or there is not null then perform team_people_say(k.id, null, k.name, 'note', 'Two rows became one.' || coalesce(' The other had ' || nullif(had, '') || '.', '') || coalesce(there, '')); end if;
  -- the application's stage is the step: bring it along
  if ahead and app is not null then perform team_people_app_stage(app, d.step, 'Same person, already further on'); end if;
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

-- ── 5. keep the list in step with Recruiting, the team and WhatsApp (as in 373), by the one rule ─────────────────────
create or replace function public.team_people_sync(p_team uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record; nu team_people; cur team_people; oth team_people; pid uuid; n int; say text; tz text := 'America/Chicago';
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
       and (lower(p.email) = lower(r.email) or sms_e164(p.phone) = sms_e164(r.phone) or exists (select 1 from team_path w where w.person_id = p.id and w.email = lower(r.email)))
       and team_people_match(p, nu) = 'sure' order by lower(p.email) = lower(r.email) desc nulls last, p.created_at limit 1;
    if pid is null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.application_id is null and team_name_same(p.name, r.nm);
      if n <> 1 or not exists (select 1 from team_people p where p.id = pid and team_people_match(p, nu) in ('sure', 'maybe')) then pid := null; end if;
    end if;
    if pid is not null then
      update team_people set application_id = r.id, phone = coalesce(phone, r.phone), email = coalesce(email, r.email), updated_at = now() where id = pid;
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
       and (lower(p.email) = lower(r.email) or sms_e164(p.phone) = sms_e164(r.phone) or sms_e164(r.phone) = any (p.sender_keys))
       and team_people_match(p, nu) = 'sure' order by lower(p.email) = lower(r.email) desc nulls last, p.created_at limit 1;
    if pid is null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.agent_id is null and team_name_same(p.name, r.nm) and not r.agent_id = any (p.not_same);
      if n <> 1 or not exists (select 1 from team_people p where p.id = pid and team_people_match(p, nu) in ('sure', 'maybe')) then pid := null; end if;
    end if;
    if pid is not null then
      update team_people set agent_id = r.agent_id, phone = coalesce(phone, r.phone), email = coalesce(email, r.email), npn = coalesce(npn, r.npn), updated_at = now() where id = pid;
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
        if say = 'sure' or (say <> 'no' and team_people_number(cur) is not null and (r.linked is not null or r.real_name is null or team_names_say(oth.name, r.real_name) in ('first', 'full'))) then
          if oth.id is not null then perform team_people_merge(oth.id, cur.id);
          else update team_people set agent_id = r.agent, updated_at = now() where id = cur.id; end if;
        elsif team_people_number(cur) is null then update team_people set sender_keys = array_remove(sender_keys, r.sender_key), updated_at = now() where id = cur.id; end if;
      end if;
      continue;
    end if;
    if cur.id is null and r.sender_key like '+%' then
      select * into cur from team_people p where p.team_id = p_team and sms_e164(p.phone) = r.sender_key and team_people_match(p, team_people_as(p_team, r.nm, r.sender_key, p_keys => array[r.sender_key])) = 'sure'
       order by team_names_say(p.name, r.nm) is not null desc, p.created_at limit 1;
    end if;
    if cur.id is null and r.real_name is not null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.agent_id is null and team_name_same(p.name, r.real_name);
      if n = 1 then select * into cur from team_people p where p.id = pid; end if;
      -- a leader's own second number isn't a new person
      if cur.id is null and exists (select 1 from profiles f where f.id in (select team_leaders(p_team)) and team_name_same(f.full_name, r.real_name)) then continue; end if;
    end if;
    -- the number was given the exact name of someone else here (their second number): a row that is only that number is them too.
    -- Somebody with more to them than a number shares the phone: they stay, and only the number is the other's.
    if cur.id is not null and r.real_name is not null and cur.application_id is null and cur.agent_id is null and not team_name_same(cur.name, r.real_name) then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.id <> cur.id and team_name_same(p.name, r.real_name) and not cur.id = any (p.not_same);
      if n = 1 then
        select * into oth from team_people p where p.id = pid;
        if (team_people_number(cur) is not null or team_names_say(cur.name, r.real_name) in ('first', 'full')) and team_people_match(oth, cur) in ('sure', 'maybe') then perform team_people_merge(oth.id, cur.id);
        else
          update team_people set sender_keys = array_remove(sender_keys, r.sender_key), updated_at = now() where id = cur.id;
          update team_people set sender_keys = array_append(sender_keys, r.sender_key), updated_at = now() where id = oth.id and not r.sender_key = any (sender_keys);
        end if;
        continue;
      end if;
    end if;
    if cur.id is not null then
      update team_people set sender_keys = array_append(sender_keys, r.sender_key), updated_at = now() where id = cur.id and not r.sender_key = any (sender_keys);
      -- named since: only for someone we know from WhatsApp alone
      update team_people set name = r.real_name, updated_at = now() where id = cur.id and application_id is null and agent_id is null and npn is null
         and sender_keys = array[r.sender_key] and r.real_name is not null and confirmed_at is null and name <> r.real_name;
    else
      insert into team_people (team_id, sender_keys, name, phone, step, step_at, step_dates)
      values (p_team, array[r.sender_key], left(coalesce(r.nm, 'WhatsApp number'), 120), case when r.sender_key like '+%' then r.sender_key end,
              'studying', r.first_at, jsonb_build_object('studying', r.first_at));   -- a deal moves them to Selling just below
    end if;
  end loop;
  -- P1244: the same license number, email or phone on two rows. The one with the account stays, then the one who applied, then the older one.
  -- P1264: only when team_people_match is sure, asked again right before each join: the join before it may have changed one of them.
  for r in with t as materialized (select p.id, p.npn, lower(p.email) em, sms_e164(p.phone) ph, row_number() over (order by p.agent_id is not null desc, p.application_id is not null desc, p.created_at, p.id::text desc) i
                                     from team_people p where p.team_id = p_team and p.out is null)
           select k.id keep, d.id drop_ from (select a.i a, b.i b from t a join t b on b.npn = a.npn and b.i > a.i union select a.i, b.i from t a join t b on b.em = a.em and b.i > a.i
                                              union select a.i, b.i from t a join t b on b.ph = a.ph and b.i > a.i) z join t k on k.i = z.a join t d on d.i = z.b order by z.a, z.b loop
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

-- ── 6. Add by hand ──────────────────────────────────────────────────────────────────────────────────────────────────
-- A leader adds a brother who has the same phone: that's a new person, not "already on the list". (A leader's sign-up link stays as P1225 made it: the
-- same phone is the same person, the name they typed is written down, and the leader is told.)
do $do$
declare d text := replace(pg_get_functiondef('public.team_tracker_add(text, text, text)'::regprocedure), E'\r', ''); a text := 'or sms_e164(x.phone) = sms_e164(p_phone))';
begin
  if position('team_people_match' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'P1264: team_tracker_add changed since this was written'; end if;
  execute replace(d, a, 'or (sms_e164(x.phone) = sms_e164(p_phone) and team_people_match(x, team_people_as(tid, nm, p_phone)) = ''sure''))');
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
do $do$
declare d text; a text;
begin
  -- a recruit's old link, once they're an agent with another email: "You're an agent now, sign in", not "a new one is on its way" that never comes
  d := replace(pg_get_functiondef('public.recruit_link_look(text)'::regprocedure), E'\r', ''); a := 'and u.id = p.agent_id and u.role::text = ''agent'' and u.is_active and u.deleted_at is null) then return jsonb_build_object(''state'', ''bad''); end if;';
  if position('P1264' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1264: recruit_link_look changed since this was written'; end if;
    execute replace(d, a, replace(a, '''state'', ''bad''', '''state'', case when exists (select 1 from profiles u where u.id = p.agent_id and u.role::text = ''agent'' and u.is_active and u.deleted_at is null) then ''signin'' else ''bad'' end') || '   -- P1264');
  end if;
  -- a leader moves the portal to the email of the other sign-in: that one is used again. It can't be made twice.
  d := replace(pg_get_functiondef('public.recruit_link(uuid, text, text, boolean)'::regprocedure), E'\r', ''); a := '  update team_path set made_by = auth.uid() where person_id = p_id;';
  if position('P1264' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1264: recruit_link changed since this was written'; end if;
    execute replace(d, a, '  if moved and w.user_id is not null then   -- P1264
    update team_path t set user_id = u.id, first_pass = (select e ->> ''first_pass'' from jsonb_array_elements(t.was) e where e ->> ''user_id'' = u.id::text limit 1),
           was = t.was || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(''at'', now(), ''email'', was.email, ''user_id'', t.user_id, ''first_pass'', t.first_pass))) from profiles u
     where t.person_id = p_id and lower(u.email) = w.email and u.id <> w.user_id and u.role::text = ''recruit'' and u.is_active and u.deleted_at is null and not exists (select 1 from team_path x where x.user_id = u.id);
    select * into w from team_path where person_id = p_id;
  end if;' || E'\n' || a);
  end if;
  -- deleting their account takes the other sign-in along (also = whose sign-in the server removes), and what a join wrote down in their name
  d := replace(pg_get_functiondef('public.recruit_delete(uuid)'::regprocedure), E'\r', '');
  if position('P1264' in d) = 0 then
    foreach a in array array['f text; l uuid;', 'or text like ''Typed a different NPN%'')', '  return jsonb_build_object(''ok'', true);' || E'\n' || 'end'] loop
      if position(a in d) = 0 then raise exception 'P1264: recruit_delete changed since this was written'; end if;
    end loop;
    d := replace(d, 'f text; l uuid;', 'f text; l uuid; also uuid[] := ''{}'';   -- P1264');
    d := replace(d, 'or text like ''Typed a different NPN%'')', 'or text like ''Typed a different NPN%'' or (by_id is null and by_name = p.name))');
    execute replace(d, '  return jsonb_build_object(''ok'', true);' || E'\n' || 'end', '  for l in select o.id from profiles o where o.id::text in (select e ->> ''user_id'' from jsonb_array_elements(w.was) e) and o.role::text = ''recruit'' and o.deleted_at is null and not exists (select 1 from team_path x where x.user_id = o.id) loop
    perform account_delete(l); delete from auth.sessions where user_id = l; also := also || l;
  end loop;
  return jsonb_build_object(''ok'', true, ''also'', to_jsonb(also));' || E'\n' || 'end');
  end if;
end $do$;

-- ── who may call these: nobody from outside. The pages reach them only through what already checks who's asking. ─────
do $do$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and proname in ('team_name_parts', 'team_last_same', 'team_names_say', 'team_rows_say', 'team_name_same', 'team_people_emails', 'team_people_number', 'team_people_as',
      'team_people_match', 'team_path_join', 'team_people_merge', 'recruit_no_portal') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $do$;
