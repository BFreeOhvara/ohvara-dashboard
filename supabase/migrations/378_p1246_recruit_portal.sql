-- P1246 — the recruit portal: a real sign-in for people who aren't licensed yet. Same account for life.
--   * THE WALL: a recruit signs in as the database role `recruit`, not `authenticated`. That role has no table, no view, no storage and
--     only the functions named at the bottom of this file. Anything added later is closed to it unless someone opens it by name.
--   * profiles.role is the one truth. auth.users.role (what the sign-in token says) follows it by trigger, so they can't disagree.
--   * My Path's engine stays (369): team_path, my_path_save. What a leader fills in is said so. A leader never signs, agrees or shares.
--   * Links work once, are kept only as a fingerprint (sha256), and belong to one person. An old one can only ask for a new email.
--   * NOT HERE: turning a recruit into an agent. The guard below refuses that change until the switch is built (Brayden's billing answer).
--   * Nobody is emailed, charged, added or removed by this file. On per team, same switch as My Path (paths_on).

-- ── 1. the database role ────────────────────────────────────────────────────────────────────────────────────────────
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'recruit') then create role recruit nologin noinherit; end if;
end $$;
grant recruit to authenticator;
grant usage on schema public to recruit;

-- ── 2. the account ──────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.team_path
  add column if not exists user_id  uuid unique references public.profiles(id) on delete set null,
  add column if not exists hello_at timestamptz,                                   -- they tapped "Let's start"
  add column if not exists pace     text check (pace in ('fast')),                 -- a leader picked the 7-day plan
  add column if not exists info_by  jsonb not null default '{}'::jsonb;            -- { field: "Casey" } when a leader typed it
alter table public.team_news add column if not exists recruits boolean not null default false;

create table public.recruit_checkins (
  person_id uuid not null references public.team_people(id) on delete cascade,
  on_day    date not null,                                                          -- their day, on their clock
  said      text not null check (said in ('finished', 'still', 'stuck')),
  by_name   text, at timestamptz not null default now(),
  primary key (person_id, on_day)
);
create table public.recruit_links (
  hash       text primary key check (hash ~ '^[0-9a-f]{64}$'),
  person_id  uuid not null references public.team_people(id) on delete cascade,
  how        text not null check (how in ('email', 'copy', 'again', 'mail')),
  made_by    uuid references public.profiles(id) on delete set null,
  made_at    timestamptz not null default now(), used_at timestamptz,
  expires_at timestamptz not null default now() + interval '14 days'
);
create index recruit_links_person on public.recruit_links (person_id, made_at desc);
alter table public.recruit_checkins enable row level security;
alter table public.recruit_links enable row level security;
revoke all on public.recruit_checkins, public.recruit_links from public, anon, authenticated;

create function public.recruit_guard_role() returns trigger language plpgsql set search_path = public as $$
begin
  if new.role is distinct from old.role and 'recruit' in (new.role::text, old.role::text) and coalesce(current_setting('p1246.switch', true), '') <> 'on' then
    raise exception 'A recruit becomes an agent from the Agents page' using errcode = '42501';
  end if;
  return new;
end; $$;
create trigger profiles_guard_recruit before update of role on public.profiles for each row execute function public.recruit_guard_role();

-- What the sign-in token says follows the profile, whatever anyone asks the auth server for.
create function public.recruit_auth_role() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from profiles where id = new.id and role::text = 'recruit') then new.role := 'recruit';
  elsif new.role = 'recruit' then new.role := 'authenticated'; end if;
  return new;
end; $$;
create trigger recruit_auth_role before insert or update of role on auth.users for each row execute function public.recruit_auth_role();

create function public.recruit_profile_role() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.role::text = 'recruit' then update auth.users set role = 'recruit' where id = new.id; end if;
  elsif new.role is distinct from old.role and 'recruit' in (new.role::text, old.role::text) then
    update auth.users set role = case when new.role::text = 'recruit' then 'recruit' else 'authenticated' end where id = new.id;
    if new.role::text = 'recruit' then delete from auth.sessions where user_id = new.id; end if;   -- no old full sign-in left over
  end if;
  return null;
end; $$;
create trigger profiles_recruit_auth after insert or update of role on public.profiles for each row execute function public.recruit_profile_role();

do $do$
declare d text := pg_get_functiondef('public.handle_new_user()'::regprocedure); was text := 'v_role not in (''agent'', ''fulfillment'', ''admin'')';
begin
  if position('''recruit''' in d) > 0 then return; end if;
  if position(was in d) = 0 then raise exception 'P1246: handle_new_user changed since this was written'; end if;
  execute replace(d, was, 'v_role not in (''agent'', ''fulfillment'', ''admin'', ''recruit'')');
end $do$;

-- Runs before every request. New: a recruit gets only their own five calls, and a full sign-in left over from before someone became a recruit is refused too.
do $do$
declare d text := pg_get_functiondef('public.session_guard()'::regprocedure); was text := '  if hit then';
begin
  if position('recruit' in d) > 0 then return; end if;
  if position(was in d) = 0 then raise exception 'P1246: session_guard changed since this was written'; end if;
  execute replace(d, was, '  -- the second wall: a recruit''s request may only be one of these five, whatever else a later file opens by mistake
  if current_setting(''role'', true) = ''recruit'' and coalesce(current_setting(''request.path'', true), '''') !~ ''/rpc/recruit_(home|save|file_new|file_done|file)$'' then
    raise exception ''Not yours to open'' using errcode = ''42501'';
  end if;
  if current_setting(''role'', true) = ''authenticated''
     and exists (select 1 from public.profiles where id = auth.uid() and role::text = ''recruit'') then
    raise exception ''sign_in_again'' using errcode = ''PT401'', hint = ''sign_in_again'';
  end if;
' || was);
end $do$;

-- ── 3. who is asking ────────────────────────────────────────────────────────────────────────────────────────────────
-- The signed-in recruit's own row, never anyone else's. The sign-in has to still exist, so taking it away works at once.
create function public.recruit_row() returns team_path language plpgsql stable security definer set search_path = public as $$
declare w team_path; sid uuid := nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id', '')::uuid;
begin
  select x.* into w from team_path x join profiles u on u.id = x.user_id and u.role::text = 'recruit' and u.is_active and u.deleted_at is null
    join team_tracker_settings s on s.team_id = x.team_id and s.paths_on
   where x.user_id = auth.uid() and exists (select 1 from auth.sessions a where a.id = sid and a.user_id = x.user_id);
  if w.person_id is null then raise exception 'Sign in again' using errcode = '42501', hint = 'sign_in_again'; end if;
  return w;
end; $$;

-- A few questions at a time: any of the same 11 answers, blank allowed. Any other key is refused, like the one form before it.
create function public.recruit_info(p jsonb) returns jsonb language plpgsql stable set search_path = public as $$
declare k text; v text; r jsonb := '{}';
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'Fill in your info' using errcode = 'P0001'; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('first', 'last', 'email', 'phone', 'street', 'city', 'state', 'zip', 'npn', 'past', 'start') then raise exception 'We don''t keep that here' using errcode = 'P0001'; end if;
    v := btrim(regexp_replace(coalesce(p ->> k, ''), '\s+', ' ', 'g'));
    if char_length(v) > 160 then raise exception 'That''s too long' using errcode = 'P0001'; end if;
    if v ~ '(^|[^0-9])[0-9]{3}[- ][0-9]{2}[- ][0-9]{4}([^0-9]|$)' then raise exception 'Don''t put your Social Security number here' using errcode = 'P0001'; end if;
    if v <> '' then
      if k = 'email' and v not like '%_@_%.__%' then raise exception 'Check your email' using errcode = 'P0001'; end if;
      if k = 'phone' and sms_e164(v) is null then raise exception 'That phone number needs 10 digits' using errcode = 'P0001'; end if;
      if k = 'zip' and v !~ '^[0-9]{5}(-[0-9]{4})?$' then raise exception 'A ZIP code is 5 digits' using errcode = 'P0001'; end if;
      if k = 'npn' and v !~ '^[0-9]{5,10}$' then raise exception 'An NPN is 5 to 10 digits' using errcode = 'P0001'; end if;
    end if;
    r := r || jsonb_build_object(k, v);
  end loop;
  return r;
end; $$;

-- ── 4. what the portal shows ────────────────────────────────────────────────────────────────────────────────────────
-- p_leader: a leader has it open. The same page, except that what he typed himself stays covered until he agrees to share it.
create function public.recruit_view(p_person uuid, p_leader boolean) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare w team_path; p team_people; me jsonb; s team_tracker_settings; l profiles; inf jsonb; mine text[];
begin
  select * into w from team_path where person_id = p_person;
  select * into p from team_people where id = p_person;
  me := my_path_me(p_person);
  if me ? 'out' then return jsonb_build_object('me', me); end if;
  select * into s from team_tracker_settings where team_id = w.team_id;
  select x.* into l from profiles x where x.id = coalesce(p.handler, w.made_by, (select leader_id from agent_teams where id = w.team_id));
  inf := jsonb_build_object('first', split_part(btrim(p.name), ' ', 1), 'last', btrim(substr(btrim(p.name), length(split_part(btrim(p.name), ' ', 1)) + 1)), 'phone', coalesce(p.phone, '')) || coalesce(w.info, '{}'::jsonb);
  if p_leader and w.agreed_at is null then
    mine := array(select k from jsonb_each_text(coalesce(w.info, '{}'::jsonb)) e(k, v) where v <> '' and not w.info_by ? k and k not in ('first', 'last'));
    inf := inf - mine;
  end if;
  return jsonb_build_object(
    'me', me || jsonb_build_object('leader', coalesce(l.full_name, 'Your leader'), 'leader_phone', l.phone, 'info', inf, 'info_by', w.info_by, 'covered', to_jsonb(coalesce(mine, '{}')),
      'hello', w.hello_at is null, 'pace', w.pace,
      'done', (select coalesce(jsonb_object_agg(k, jsonb_build_object('at', v ->> 'at', 'by', case when coalesce(v ->> 'by', '') not like '%(their page)' then v ->> 'by' end)), '{}'::jsonb)
                 from (select k, v from jsonb_each(w.done) a(k, v) union all select k, v from jsonb_each(p.done) b(k, v) where not w.done ? k) d),
      'checkins', coalesce((select jsonb_agg(jsonb_build_object('on', c.on_day, 'said', c.said, 'by', c.by_name) order by c.on_day) from recruit_checkins c where c.person_id = p.id), '[]'::jsonb)),
    'rules', jsonb_build_object('path', coalesce(s.rules -> 'path', '{}'::jsonb), 'plan', coalesce(s.rules -> 'plan', '{}'::jsonb), 'states', coalesce(s.rules -> 'states_now', '10'::jsonb)),
    -- first name, last initial, chapters. Nothing says who is slow or stuck.
    'group', coalesce((select jsonb_agg(jsonb_build_object('id', 'r' || n, 'name', nm, 'done', dn)) from (
        select row_number() over (order by q.id) n, split_part(btrim(q.name), ' ', 1) || case when btrim(q.name) like '% %' then ' ' || left(regexp_replace(btrim(q.name), '^.* ', ''), 1) || '.' else '' end nm,
               (select count(*) from jsonb_array_elements(x.course -> 'list') c where c ->> 'end' is not null) dn
          from team_path x join team_people q on q.id = x.person_id
         where x.team_id = w.team_id and x.person_id <> w.person_id and x.course is not null and q.step = 'studying' and q.dates ->> 'exam_result' is null and not team_path_shut(q) limit 100) g), '[]'::jsonb),
    'news', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'title', n.title, 'body', n.body, 'by', n.by_name, 'at', n.at) order by n.at desc)
                        from (select * from team_news where team_id = w.team_id and recruits and deleted_at is null and ended_at is null order by at desc limit 5) n), '[]'::jsonb));
end; $$;

-- ── 5. what can be changed ──────────────────────────────────────────────────────────────────────────────────────────
-- my_path_save says who did it: the recruit's page, or the leader filling it in with them.
do $do$
declare d text := pg_get_functiondef('public.my_path_save(text, jsonb, text)'::regprocedure); was text := 'page := who || '' (their page)'';';
begin
  if position('p1246.by' in d) > 0 then return; end if;
  if position(was in d) = 0 then raise exception 'P1246: my_path_save changed since this was written'; end if;
  execute replace(d, was, 'page := coalesce(nullif(current_setting(''p1246.by'', true), ''''), who || '' (their page)'');');
end $do$;

create function public.recruit_change(p_person uuid, c jsonb, p_tz text, p_by text) returns void language plpgsql security definer set search_path = public as $$
declare w team_path; p team_people; page text; stamp jsonb; today text; k text; add_ jsonb; f text;
begin
  if jsonb_typeof(c) is distinct from 'object' or c = '{}'::jsonb then raise exception 'Nothing to change' using errcode = 'P0001'; end if;
  perform set_config('p1246.by', coalesce(p_by, ''), true);
  select * into p from team_people where id = p_person for update;
  select * into w from team_path where person_id = p_person for update;
  if team_path_shut(p) then raise exception 'This page is closed' using errcode = 'P0001', hint = 'out'; end if;
  w.tz := coalesce(my_path_zone(p_tz), w.tz); today := to_char(now() at time zone w.tz, 'YYYY-MM-DD');
  page := coalesce(p_by, split_part(btrim(p.name), ' ', 1) || ' (their page)'); stamp := jsonb_build_object('at', now(), 'by', page);
  if c ? 'done' then c := c || jsonb_build_object('done', case c ->> 'done' when 'academy' then 'academy_exam' when 'dialpad' then 'crm' else c ->> 'done' end); end if;

  if p_by is not null and (c ? 'agree' or c ? 'reminders' or c ? 'hello' or c ->> 'done' in ('expectations', 'contracts', 'old_contracts')) then
    raise exception 'Only % can do that', split_part(btrim(p.name), ' ', 1) using errcode = '42501';
  end if;

  if c ->> 'hello' = 'true' then update team_path set hello_at = coalesce(hello_at, now()) where person_id = p.id; end if;

  if c ? 'info' then
    add_ := recruit_info(c -> 'info');
    w.info := coalesce(w.info, '{}'::jsonb) || add_;
    for f in select jsonb_object_keys(add_) loop
      w.info_by := case when p_by is null or add_ ->> f = '' then w.info_by - f else w.info_by || jsonb_build_object(f, split_part(btrim(p_by), ' ', 1)) end;
    end loop;
    if coalesce(add_ ->> 'npn', '') <> '' and p.npn is distinct from add_ ->> 'npn' then
      if p.npn is null then
        update team_people set npn = add_ ->> 'npn', done = done || jsonb_build_object('npn_issued', stamp), dates = dates || jsonb_build_object('npn_at', today), confirmed_at = now(), confirmed_by = page, updated_at = now() where id = p.id;
        perform team_people_say(p.id, null, page, 'done', 'NPN issued');
      else perform team_people_say(p.id, null, page, 'note', 'Typed a different NPN: ' || (add_ ->> 'npn')); end if;
    end if;
  end if;
  if c ? 'agree' then
    -- the name a leader already typed counts, unless he changed it
    w.info := jsonb_build_object('first', split_part(btrim(p.name), ' ', 1), 'last', btrim(substr(btrim(p.name), length(split_part(btrim(p.name), ' ', 1)) + 1)), 'phone', coalesce(p.phone, '')) || coalesce(w.info, '{}'::jsonb);
    if c ->> 'agree' is distinct from 'true' then raise exception 'Tick the box to share your info' using errcode = 'P0001'; end if;
    foreach k in array array['first', 'last', 'phone', 'email', 'state'] loop
      if coalesce(w.info ->> k, '') = '' then raise exception 'Add your % first', case k when 'first' then 'first name' when 'last' then 'last name' else k end using errcode = 'P0001', hint = k; end if;
    end loop;
    if w.agreed_at is null then perform team_people_say(p.id, null, page, 'note', 'Filled in their info and agreed to share it'); end if;
    w.agreed_at := coalesce(w.agreed_at, now()); w.agreed_words := coalesce(w.agreed_words, left(c ->> 'words', 600));
  end if;
  if c ? 'info' or c ? 'agree' then
    if w.agreed_at is not null and '' not in (coalesce(w.info ->> 'first', ''), coalesce(w.info ->> 'last', ''), coalesce(w.info ->> 'phone', ''), coalesce(w.info ->> 'email', ''), coalesce(w.info ->> 'state', '')) then
      w.done := jsonb_build_object('info', jsonb_build_object('at', now()), 'new_email', jsonb_build_object('at', now())) || w.done;
      update team_people set phone = coalesce(phone, sms_e164(w.info ->> 'phone')), email = coalesce(email, lower(w.info ->> 'email')) where id = p.id;
    end if;
    if '' not in (coalesce(w.info ->> 'street', ''), coalesce(w.info ->> 'city', ''), coalesce(w.info ->> 'zip', '')) then w.done := jsonb_build_object('profile', jsonb_build_object('at', now(), 'by', p_by)) || w.done; end if;
    update team_path set info = w.info, info_by = w.info_by, agreed_at = w.agreed_at, agreed_words = w.agreed_words, done = w.done where person_id = p.id;
  end if;

  if c ? 'said' then
    if c ->> 'said' is null or c ->> 'said' not in ('finished', 'still', 'stuck') then raise exception 'Pick one' using errcode = 'P0001'; end if;
    insert into recruit_checkins (person_id, on_day, said, by_name) values (p.id, today::date, c ->> 'said', p_by)
      on conflict (person_id, on_day) do update set said = excluded.said, by_name = excluded.by_name, at = now();
    update team_path set days = (case when today::date = any(days) then days else days || today::date end)[greatest(1, cardinality(days) - 58):] where person_id = p.id;
  end if;

  -- the rest is My Path's own engine, one thing at a time
  foreach k in array array['reminders', 'chapters', 'recording', 'done', 'result', 'stuck'] loop
    if c ? k and not (k = 'done' and c ->> 'done' = 'npn_issued') then
      perform my_path_save(w.token, jsonb_strip_nulls(jsonb_build_object(k, c -> k, 'on', case when k = 'recording' then c -> 'on' end, 'date', case when k = 'done' then c -> 'date' end)), case when p_by is null then p_tz end);
    end if;
  end loop;
  if p_by is not null then update team_path set opened_at = w.opened_at where person_id = p.id; end if;   -- a leader looking isn't him opening it
end; $$;

-- ── 6. the recruit's own calls ──────────────────────────────────────────────────────────────────────────────────────
create function public.recruit_home(p_tz text default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare w team_path := recruit_row(); z text := my_path_zone(p_tz);
begin
  update team_path set opened_at = coalesce(opened_at, now()), expires_at = now() + interval '180 days', tz = coalesce(z, tz), tz_known = tz_known or z is not null where person_id = w.person_id;
  return recruit_view(w.person_id, false);
end; $$;
create function public.recruit_save(p_change jsonb, p_tz text default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare w team_path := recruit_row();
begin
  update team_path set expires_at = greatest(expires_at, now() + interval '1 day') where person_id = w.person_id;
  perform recruit_change(w.person_id, p_change, p_tz, null);
  return recruit_view(w.person_id, false);
end; $$;
create function public.recruit_file_new(p_kind text, p_name text, p_ext text) returns jsonb language sql security definer set search_path = public as $$
  select my_path_file_new((recruit_row()).token, p_kind, p_name, p_ext) $$;
create function public.recruit_file_done(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare w team_path := recruit_row();
begin perform set_config('p1246.by', '', true); perform my_path_file_done(w.token, p_id); return recruit_view(w.person_id, false); end; $$;
create function public.recruit_file(p_id uuid) returns text language sql stable security definer set search_path = public as $$ select my_path_file((recruit_row()).token, p_id) $$;

-- ── 7. a Team Leader's calls ────────────────────────────────────────────────────────────────────────────────────────
create function public.recruit_lead_row(p_id uuid) returns team_path language plpgsql stable security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); w team_path;
begin
  select x.* into w from team_path x join team_people p on p.id = x.person_id and p.team_id = tid join team_tracker_settings s on s.team_id = tid and s.paths_on where x.person_id = p_id;
  if w.person_id is null then raise exception 'They don''t have a portal yet' using errcode = 'P0001'; end if;
  return w;
end; $$;
create function public.recruit_open(p_id uuid) returns jsonb language sql stable security definer set search_path = public as $$ select recruit_view((recruit_lead_row(p_id)).person_id, true) $$;
create function public.recruit_fill(p_id uuid, p_change jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare w team_path := recruit_lead_row(p_id); who text := (select coalesce(nullif(btrim(full_name), ''), 'Their leader') from profiles where id = auth.uid());
begin
  update team_path set expires_at = greatest(expires_at, now() + interval '1 day') where person_id = w.person_id;
  perform recruit_change(w.person_id, p_change, null, who);
  return recruit_view(w.person_id, true);
end; $$;
create function public.recruit_pace(p_id uuid, p_fast boolean) returns void language plpgsql security definer set search_path = public as $$
declare w team_path := recruit_lead_row(p_id);
begin
  if (w.pace is not null) = coalesce(p_fast, false) then return; end if;
  update team_path set pace = case when p_fast then 'fast' end where person_id = w.person_id;
  perform team_people_say(w.person_id, auth.uid(), (select full_name from profiles where id = auth.uid()), 'note', case when p_fast then 'Picked the 7-day plan' else 'Picked the 14-day plan' end);
end; $$;
create function public.recruit_news(p_id uuid, p_on boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  update team_news set recruits = coalesce(p_on, false) where id = p_id and deleted_at is null and team_news_leads(team_id);
  if not found then raise exception 'That post is gone' using errcode = 'P0001'; end if;
end; $$;

-- ── 8. links ────────────────────────────────────────────────────────────────────────────────────────────────────────
create function public.recruit_hash(p text) returns text language sql immutable set search_path = public as $$ select encode(extensions.digest(convert_to(coalesce(p, ''), 'UTF8'), 'sha256'), 'hex') $$;
create function public.recruit_link_new(p_person uuid, p_how text, p_by uuid) returns text language plpgsql security definer set search_path = public as $$
declare raw text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if (select count(*) from recruit_links where person_id = p_person and made_at > now() - interval '1 day') >= 12 then raise exception 'That''s a lot of links for one day. Try again tomorrow.' using errcode = 'P0001', hint = 'limit'; end if;
  delete from recruit_links where person_id = p_person and made_at < now() - interval '200 days';
  insert into recruit_links (hash, person_id, how, made_by) values (recruit_hash(raw), p_person, p_how, p_by);
  return raw;
end; $$;

-- My Path: the History line now comes only after the email really went (team_path_sent) or didn't (recruit_mail_failed).
do $do$
declare d text := pg_get_functiondef('public.team_path_make(uuid, text, boolean)'::regprocedure);
        was text := '  perform team_people_say(p.id, auth.uid(), who, ''step'', case when p_replace then ''Replaced their page link'' else ''Sent their page'' end);';
begin
  if position('Sent their page' in d) = 0 then return; end if;
  if position(was in d) = 0 then raise exception 'P1246: team_path_make changed since this was written'; end if;
  execute replace(d, was, '  if p_replace then perform team_people_say(p.id, auth.uid(), who, ''step'', ''Replaced their link''); end if;');
end $do$;
create or replace function public.team_path_sent(p_person uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update team_path set sent_at = now(), mail_at = now(), mails = mails || jsonb_build_object('page', now()) where person_id = p_person;
  perform team_people_say(p_person, (select made_by from team_path where person_id = p_person), coalesce((select u.full_name from team_path w join profiles u on u.id = w.made_by where w.person_id = p_person), 'Ohvara'), 'step', 'Sent their page');
end; $$;
create function public.recruit_mail_failed(p_person uuid) returns void language sql security definer set search_path = public as $$
  select team_people_say(p_person, null, 'Ohvara', 'note', 'Email didn''t go out') $$;

-- A leader sends or copies it. One person, one account, one email: an address that's someone else's account is refused.
create function public.recruit_link(p_id uuid, p_email text default null, p_how text default 'email', p_replace boolean default false) returns jsonb language plpgsql security definer set search_path = public as $$
declare m jsonb; w team_path; was team_path; raw text; moved boolean; taken uuid;
begin
  if p_how is null or p_how not in ('email', 'copy') then raise exception 'Email or copy' using errcode = 'P0001'; end if;
  select x.* into was from team_path x where x.person_id = p_id and x.team_id = team_tracker_scope();
  if exists (select 1 from team_people p join profiles u on u.id = p.agent_id where p.id = p_id and p.team_id = team_tracker_scope() and u.deleted_at is null) then
    raise exception 'They already sign in to Ohvara as an agent' using errcode = 'P0001', hint = 'agent'; end if;
  m := team_path_make(p_id, p_email, coalesce(p_replace, false));
  select * into w from team_path where person_id = p_id;
  select u.id into taken from profiles u where lower(u.email) = w.email and u.id is distinct from w.user_id and u.deleted_at is null
     and not (u.role::text = 'recruit' and not exists (select 1 from team_path x where x.user_id = u.id)) limit 1;   -- a half-made one of theirs is picked up again
  if taken is not null then raise exception 'Someone already has an account with that email' using errcode = 'P0001', hint = 'email'; end if;
  moved := was.person_id is not null and was.email <> w.email;
  if moved or p_replace then
    -- the old address may be a stranger's: its links stop, and whoever used them is signed out now
    delete from recruit_links where person_id = p_id;
    if w.user_id is not null then delete from auth.sessions where user_id = w.user_id; end if;
  end if;
  update team_path set made_by = auth.uid() where person_id = p_id;
  raw := recruit_link_new(p_id, p_how, auth.uid());
  if p_how = 'copy' then perform team_people_say(p_id, auth.uid(), (select full_name from profiles where id = auth.uid()), 'note', 'Copied their link'); end if;
  return (m - 'token') || jsonb_build_object('link', raw, 'user_id', w.user_id, 'moved', moved, 'leader', (select split_part(btrim(full_name), ' ', 1) from profiles where id = auth.uid()));
end; $$;

-- The server function only. Looking never uses a link up. The first emails' own links (My Path) count as links too: they work once.
create function public.recruit_link_look(p_raw text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare pid uuid; good boolean; p team_people; t text;
begin
  select l.person_id, l.used_at is null and l.expires_at > now() into pid, good from recruit_links l where l.hash = recruit_hash(p_raw);
  if pid is null then select x.person_id, x.user_id is null and x.expires_at > now() into pid, good from team_path x where x.token = p_raw; end if;
  if pid is null then return jsonb_build_object('state', 'bad'); end if;
  select * into p from team_people where id = pid; select name into t from agent_teams where id = p.team_id;
  if team_path_shut(p) or not exists (select 1 from team_tracker_settings where team_id = p.team_id and paths_on) then return jsonb_build_object('state', 'bad'); end if;
  if not good then return jsonb_build_object('state', 'old'); end if;
  return jsonb_build_object('state', 'good', 'first', split_part(btrim(p.name), ' ', 1), 'team', t, 'leader', my_path_me(pid) ->> 'leader', 'hello', (select hello_at is null from team_path where person_id = pid));
end; $$;
create function public.recruit_link_use(p_raw text) returns jsonb language plpgsql security definer set search_path = public as $$
declare pid uuid; w team_path; n int;
begin
  if recruit_link_look(p_raw) ->> 'state' <> 'good' then return null; end if;
  update recruit_links set used_at = now() where hash = recruit_hash(p_raw) and used_at is null and expires_at > now() returning person_id into pid;
  if pid is null then
    update team_path set token = encode(extensions.gen_random_bytes(32), 'hex') where token = p_raw and user_id is null and expires_at > now() returning person_id into pid;
    -- remembered as used, so the same old email can still ask for a new one
    if pid is not null then insert into recruit_links (hash, person_id, how, used_at) values (recruit_hash(p_raw), pid, 'mail', now()) on conflict do nothing; end if;
  end if;
  if pid is null then return null; end if;   -- someone was a moment faster
  select * into w from team_path where person_id = pid;
  return jsonb_build_object('person_id', pid, 'user_id', w.user_id, 'email', w.email, 'name', (select name from team_people where id = pid));
end; $$;
-- Something went wrong after the link was taken: it works again.
create function public.recruit_link_back(p_raw text) returns void language sql security definer set search_path = public as $$ update recruit_links set used_at = null where hash = recruit_hash(p_raw) and used_at > now() - interval '5 minutes' $$;
-- "Send me a new link": only ever to the address on file, and the page never learns whether there was one.
create function public.recruit_link_again(p_raw text) returns jsonb language plpgsql security definer set search_path = public as $$
declare pid uuid; w team_path; p team_people;
begin
  select person_id into pid from recruit_links where hash = recruit_hash(p_raw);
  if pid is null then select person_id into pid from team_path where token = p_raw; end if;
  if pid is null then return null; end if;
  select * into w from team_path where person_id = pid; select * into p from team_people where id = pid;
  if team_path_shut(p) or not exists (select 1 from team_tracker_settings where team_id = p.team_id and paths_on) then return null; end if;
  if (select count(*) from recruit_links where person_id = pid and how = 'again' and made_at > now() - interval '1 hour') >= 3 then return null; end if;
  return jsonb_build_object('person_id', pid, 'link', recruit_link_new(pid, 'again', null), 'email', w.email, 'stop', w.stop_code, 'me', my_path_me(pid));
end; $$;
-- The account behind a person. Only a recruit's own, only once, and only if the email matches.
create function public.recruit_account(p_person uuid, p_user uuid) returns void language plpgsql security definer set search_path = public as $$
declare w team_path;
begin
  select * into w from team_path where person_id = p_person for update;
  if w.user_id = p_user then return; end if;
  if w.user_id is not null or not exists (select 1 from profiles where id = p_user and role::text = 'recruit' and lower(email) = w.email) then raise exception 'That account isn''t theirs' using errcode = '42501'; end if;
  update team_path set user_id = p_user where person_id = p_person;
  update profiles set full_name = (select name from team_people where id = p_person), is_test = (w.team_id is not distinct from test_team_id()) where id = p_user;
end; $$;

-- An account made for them a moment ago that never got tied to them (the server stopped halfway).
create function public.recruit_unclaimed(p_person uuid) returns uuid language sql stable security definer set search_path = public as $$
  select u.id from team_path w join profiles u on lower(u.email) = w.email and u.role::text = 'recruit' and u.deleted_at is null
   where w.person_id = p_person and not exists (select 1 from team_path x where x.user_id = u.id) limit 1 $$;
-- A leader taps Nudge: one email a day at most.
create function public.recruit_nudge(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare w team_path := recruit_lead_row(p_id); who text := (select full_name from profiles where id = auth.uid());
begin
  if not w.reminders then raise exception 'They turned emails off. Call or text instead.' using errcode = 'P0001'; end if;
  if (w.mails ->> 'nudge')::timestamptz > now() - interval '20 hours' then raise exception 'You already nudged them today' using errcode = 'P0001'; end if;
  update team_path set mails = mails || jsonb_build_object('nudge', now()) where person_id = w.person_id;
  perform team_people_say(w.person_id, auth.uid(), who, 'note', 'Sent a nudge');
  return jsonb_build_object('person_id', w.person_id, 'email', w.email, 'stop', w.stop_code, 'leader', split_part(btrim(who), ' ', 1), 'me', my_path_me(w.person_id));
end; $$;

-- Where a reply goes (Brayden, Dec 23): the own email of the leader the message is from. Server only; a recruit's page never gets it.
create function public.recruit_reply(p_person uuid, p_by uuid default null) returns text language sql stable security definer set search_path = public as $$
  select nullif(btrim(u.email), '') from team_people p join agent_teams t on t.id = p.team_id left join team_path w on w.person_id = p.id
    join profiles u on u.id = coalesce(p_by, p.handler, w.made_by, t.leader_id) and u.deleted_at is null and u.is_active
   where p.id = p_person $$;

-- The reminders know about check-ins: who checked in today, their plan, and no key in the list (each email gets its own link).
do $do$
declare d text := pg_get_functiondef('public.my_path_mail_list(timestamptz)'::regprocedure);
        a text := '''token'', w.token, '; b text := '''me'', my_path_me(w.person_id)';
begin
  if position('checkins' in d) > 0 then return; end if;
  if position(a in d) = 0 or position(b in d) = 0 then raise exception 'P1246: my_path_mail_list changed since this was written'; end if;
  execute replace(replace(d, a, ''), b, '''me'', my_path_me(w.person_id) || jsonb_build_object(''pace'', w.pace, ''checkins'', coalesce((select jsonb_agg(jsonb_build_object(''on'', c.on_day, ''said'', c.said) order by c.on_day) from recruit_checkins c where c.person_id = w.person_id), ''[]''::jsonb))');
  d := pg_get_functiondef('public.my_path_quiet(timestamptz)'::regprocedure); a := 'coalesce((w.course ->> ''at'')::timestamptz, w.opened_at) last_';
  if position(a in d) = 0 then raise exception 'P1246: my_path_quiet changed since this was written'; end if;
  execute replace(d, a, 'greatest(coalesce((w.course ->> ''at'')::timestamptz, w.opened_at), (select max(c.at) from recruit_checkins c where c.person_id = w.person_id)) last_');
end $do$;

-- The leader's list: the same pieces the portal draws from, so both count the same steps. No key in it any more.
create or replace function public.team_paths_json(p_team uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(p.id, jsonb_build_object(
      'st', a.state, 'path', coalesce(a.path, case when p.npn is not null and not p.dates ? 'course_start' then 'licensed' end), 'past_carriers', coalesce(w.info ->> 'past', '') <> '',
      'course', w.course, 'said', team_path_said(w.said, p), 'agreed_at', w.agreed_at, 'info', case when w.agreed_at is not null then w.info end,
      'path_link', case when w.person_id is not null then jsonb_build_object('sent_at', coalesce(w.sent_at, w.made_at), 'mailed', w.sent_at is not null, 'opened_at', w.opened_at, 'email', w.email, 'reminders', w.reminders) end,
      'pace', w.pace, 'own_done', w.done, 'checkins', coalesce((select jsonb_agg(jsonb_build_object('on', c.on_day, 'said', c.said, 'by', c.by_name) order by c.on_day) from recruit_checkins c where c.person_id = w.person_id), '[]'::jsonb),
      'files', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'at', f.at) order by f.at desc) from team_path_files f where f.person_id = w.person_id and f.ready), '[]'::jsonb))), '{}'::jsonb)
    from team_people p left join team_path w on w.person_id = p.id left join team_applications a on a.id = p.application_id where p.team_id = p_team and (w.person_id is not null or p.agent_id is null)
$$;
-- A hired applicant on the Recruiting tab: the person behind the application, moved to Studying if they're not that far yet.
create function public.recruit_of_app(p_app uuid) returns uuid language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); a team_applications; p team_people;
begin
  select * into a from team_applications where id = p_app and team_id = tid;
  if a.id is null or a.stage = 'not_fit' then raise exception 'That application is gone' using errcode = 'P0001'; end if;
  if team_step_no(a.stage) is null or team_step_no(a.stage) < team_step_no('studying') then perform team_recruit_update(p_app, 'studying', null, null, false); end if;
  perform team_people_sync(tid);
  select * into p from team_people where application_id = p_app and team_id = tid;
  if p.id is null then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  return p.id;
end; $$;
-- Team news: a leader sees which posts recruits get too.
do $do$
declare d text := pg_get_functiondef('public.team_news_mine()'::regprocedure); a text := '''discord'', n.discord, ''reads'''; b text := '''alerts_left'', team_news_alerts_left(tid),';
begin
  if position('recruits_on' in d) > 0 then return; end if;
  if position(a in d) = 0 or position(b in d) = 0 then raise exception 'P1246: team_news_mine changed since this was written'; end if;
  execute replace(replace(d, a, '''discord'', n.discord, ''recruits'', n.recruits, ''reads'''), b, b || ' ''recruits_on'', coalesce((select paths_on from team_tracker_settings where team_id = tid), false),');
end $do$;

-- ── 9. who may call what ────────────────────────────────────────────────────────────────────────────────────────────
do $do$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'recruit\_%' or p.proname in ('team_path_sent'))
             and p.proname not like 'recruit\_call\_%' and p.proname in ('recruit_guard_role', 'recruit_auth_role', 'recruit_profile_role', 'recruit_row', 'recruit_info', 'recruit_view', 'recruit_change', 'recruit_home', 'recruit_save',
               'recruit_file_new', 'recruit_file_done', 'recruit_file', 'recruit_lead_row', 'recruit_open', 'recruit_fill', 'recruit_pace', 'recruit_news', 'recruit_hash', 'recruit_link_new', 'recruit_mail_failed', 'recruit_link',
               'recruit_link_look', 'recruit_link_use', 'recruit_link_back', 'recruit_link_again', 'recruit_account', 'recruit_unclaimed', 'recruit_nudge', 'recruit_reply', 'recruit_of_app', 'team_path_sent') loop
    execute format('revoke all on function %s from public, anon, authenticated, recruit', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $do$;
grant execute on function public.recruit_open(uuid), public.recruit_fill(uuid, jsonb), public.recruit_pace(uuid, boolean), public.recruit_news(uuid, boolean), public.recruit_link(uuid, text, text, boolean), public.recruit_nudge(uuid), public.recruit_of_app(uuid) to authenticated;
-- Two old helpers are open to everyone (live, Dec 23). Same people as before, minus recruits.
do $do$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
             and (p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'))
             and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    execute format('grant execute on function %s to anon, authenticated, service_role', f);
    execute format('revoke execute on function %s from public', f);
  end loop;
end $do$;
-- THE WHOLE LIST of what a recruit can reach. session_guard runs before every request.
grant execute on function public.session_guard(), public.recruit_home(text), public.recruit_save(jsonb, text), public.recruit_file_new(text, text, text), public.recruit_file_done(uuid), public.recruit_file(uuid) to recruit;
