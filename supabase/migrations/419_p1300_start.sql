-- 419_p1300_start.sql — P1300 (Brayden and Raven, Dec 31): the start works by itself, from the link to the first call, licensed or not. Add-only.
--   * Every link starts the same: a leader's link on the website opens the portal right there, and the page comes by email too.
--   * Somebody who came with a license has their way to the first sale on their Overview (my_way). It's the recruit's own list of steps,
--     kept on team_path like a recruit's (team_path.way), and it's gone with the first sale.
--   * Contracts tick themselves from what Eterna says. "I signed it" is kept next to Eterna's word, never in its place.
--   * When it's the leader's turn, the leader knows: path_turns, worked out in the moment something changes. One alert, then only the daily message.
--   * The list moves by itself, only forward, and a leader's own step back stays.
--   * What every new person asks for is filled in once (rules.need).
--   * team_path.auto_at is the marker for the new emails and alerts: only somebody who signed up, or whose leader sent their page, after this went
--     live has it. Nobody who is on the list already hears anything because of this.
-- Undo: supabase/undo/419_undo.sql.

do $$
begin
  if to_regprocedure('public.recruit_change(uuid,jsonb,text,text)') is null or to_regprocedure('public.team_course_open(team_people)') is null then raise exception 'P1300: needs 400 first'; end if;
  if to_regprocedure('public.licensed_not_yet(uuid)') is null and to_regprocedure('public.licensed_portal(uuid,boolean,text,text)') is null then raise exception 'P1300: needs 403 first'; end if;
  if to_regprocedure('public.eterna_may_be(team_people,team_people)') is null then raise exception 'P1300: needs 416 first'; end if;
end $$;

-- 1. What's kept ------------------------------------------------------------------------------------------------------------------
alter table public.team_path
  add column if not exists way      text check (way in ('new', 'after')),   -- an agent's own way to the first sale: 'new' came licensed, 'after' was a recruit here first
  add column if not exists auto_at  timestamptz,                             -- in the flow since then: the new emails and alerts are for them
  add column if not exists answer   jsonb,                                   -- what their leader answered: { text, by, at, about }. Gone when they tap Got it
  add column if not exists page_due timestamptz,                             -- their page still has to go out by email, by itself. A leader's own Send and Copy never set it
  add column if not exists unproven boolean not null default false,          -- they typed this address themselves, and nobody has opened a link we sent there yet
  add column if not exists mail_ok  text,                                    -- the insurance email they confirmed with a link
  add column if not exists mail_ask jsonb;                                   -- the link for it: { email, due } until it's sent, then { email, hash, at, n, day }
create index if not exists team_path_due_idx on public.team_path (page_due) where page_due is not null;
-- 'screen' = the link that opens on the website right after signing up. It shows nothing about the email, and it's gone in two hours.
alter table public.recruit_links drop constraint if exists recruit_links_how_check;
alter table public.recruit_links add constraint recruit_links_how_check check (how in ('email', 'copy', 'again', 'mail', 'agent', 'screen'));
alter table public.app_settings  add column if not exists start_at timestamptz not null default now();   -- P1300 is live since. A default and no update: nobody changed a setting, so the admin log says nothing

-- What waits for a leader, one row a person and a thing. Worked out by path_turns_now(); this keeps since when, and who heard it.
create table if not exists public.path_turns (
  person_id uuid not null references public.team_people(id) on delete cascade,
  key       text not null check (length(key) between 2 and 120),
  team_id   uuid not null references public.agent_teams(id) on delete cascade,
  since     timestamptz not null default now(),
  note      text check (length(note) <= 400),
  told_at   timestamptz,          -- the leader's phone rang, or it was the leader's own doing
  asked_at  timestamptz,          -- the new person reminded them
  mailed_at timestamptz,          -- it was in the leader's email
  seen_at   timestamptz,          -- the leader tapped Got it
  primary key (person_id, key));
create index if not exists path_turns_team_idx on public.path_turns (team_id) where seen_at is null;
alter table public.path_turns enable row level security;
revoke all on public.path_turns from public, anon, authenticated;

alter table public.team_path_files drop constraint if exists team_path_files_kind_check;
alter table public.team_path_files add constraint team_path_files_kind_check
  check (kind in ('Certificate', 'Test confirmation', 'License receipt', 'NIPR receipt', 'E&O certificate', 'AML certificate', 'Academy certificate', 'Headshot', 'Other', 'Form confirmation'));

-- 'daily' = one email a day about all of them, not one each (path_turns_tick)
alter table public.notification_types drop constraint if exists notification_types_email_via_check;
alter table public.notification_types add constraint notification_types_email_via_check check (email_via in ('notify', 'pay-week', 'daily'));
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
values ('leader_turn', '{agent,admin}', 'It’s your turn with somebody new', true, 'daily', false, true, false, true, 163, true)
on conflict (type) do nothing;

-- 2. Contracts, the same answer as src/lib/contracts1300.js (contractState, anyReady) ----------------------------------------------
create or replace function public.contract_state(p_carriers jsonb, p_rules jsonb, p_today date) returns text language sql immutable set search_path = public as $$
  with r as (select case when jsonb_typeof(p_rules -> 'tier1') = 'array' then p_rules -> 'tier1' else '["Mutual of Omaha","TransAmerica","Americo"]'::jsonb end t1,
                    case when jsonb_typeof(p_rules -> 'tier2') = 'array' then p_rules -> 'tier2' else '["Corebridge","Ethos"]'::jsonb end t2,
                    case when jsonb_typeof(p_rules -> 'partial_counts') = 'array' then p_rules -> 'partial_counts' else '["Mutual of Omaha"]'::jsonb end part,
                    coalesce((p_rules ->> 'carriers_total')::int, 3) total),
  c as (select x ->> 'name' n, lower(btrim(coalesce(x ->> 'status', ''))) s, left(x ->> 'signed', 10) signed from jsonb_array_elements(coalesce(p_carriers, '[]'::jsonb)) x),
  d as (select c.*, c.s = 'completed' or (c.s = 'partial' and coalesce(r.part ? c.n, false)) ok, coalesce(r.t1 ? c.n, false) one, coalesce(r.t2 ? c.n, false) two from c, r)
  select case when not exists (select 1 from d where s not in ('n/a', 'discarded')) then 'hand'
              when coalesce((select bool_or(ok and one) and bool_or(ok and two) and count(*) filter (where ok) >= (select total from r) from d), false) then 'met'
              when exists (select 1 from d where s = 'sent to producer' and not (signed is not null and p_today - signed::date < 7)) then 'sign'
              when exists (select 1 from d where s in ('sent to producer', 'sent to carrier', 'partial', 'completed', 'rejected')) then 'signed'
              else 'soon' end $$;
-- A carrier said yes. Nothing from Eterna = nobody knows, so nothing waits for it.
create or replace function public.contract_ready(p_carriers jsonb, p_rules jsonb) returns boolean language sql immutable set search_path = public as $$
  select coalesce(bool_or(s = 'completed' or (s = 'partial' and coalesce(case when jsonb_typeof(p_rules -> 'partial_counts') = 'array' then p_rules -> 'partial_counts' else '["Mutual of Omaha"]'::jsonb end ? n, false))), false)
         or not coalesce(bool_or(s not in ('n/a', 'discarded')), false)
    from (select x ->> 'name' n, lower(btrim(coalesce(x ->> 'status', ''))) s from jsonb_array_elements(coalesce(p_carriers, '[]'::jsonb)) x) c $$;
create or replace function public.path_eterna(p_team uuid) returns boolean language sql stable security definer set search_path = public as $$
  -- From the first time its bot was on, or somebody brought one of Eterna's lists in. Pausing the bot takes nobody's steps away.
  select exists (select 1 from door_teams d where d.team_id = p_team and (d.is_on or d.last <> '{}'::jsonb or d.whole <> '{}'::jsonb))
      or exists (select 1 from team_tracker_settings s where s.team_id = p_team and coalesce(s.imports, '{}'::jsonb) ?| array['contracting', 'agent360']) $$;
-- Came with a license: said so, or has the number without ever starting the course here. P1300: or their leader put them at Contracting or later.
create or replace function public.path_licensed(p team_people) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_path w where w.person_id = p.id and w.licensed_at is not null)
      or coalesce((select a.path from team_applications a where a.id = p.application_id), case when not p.dates ? 'course_start' and (p.npn is not null or (team_step_no(p.step) >= 7 and not p.dates ? 'exam_result')) then 'licensed' end, '') = 'licensed' $$;
create or replace function public.path_npn(p team_people) returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(btrim(p.npn), ''), (select nullif(btrim(w.info ->> 'npn'), '') from team_path w where w.person_id = p.id)) $$;

-- 3. One list of what's still open (P1276's team_steps_open), now with whose step it is and what waits for somebody else ----------
-- With a portal of their own it's the portal's steps (src/lib/path1234.js, pathView); without one it's the leader's own list.
create or replace function public.team_steps_rows(p team_people) returns table (i int, k text, words text, leader boolean, waits boolean)
language sql stable security definer set search_path = public as $$
  with steps (i, k, words, who, portal, tracker, day) as (values
    (1, 'info', 'Your info', null, 99, null, null),
    (2, 'new_email', 'A new email just for insurance', null, 99, null, null),
    (3, 'course_start', 'Start the course', 'new', 3, 3, 'course_start'),
    (4, 'chapters', '12 chapters', 'new', 3, null, null),
    (5, 'course_exam', 'Course exam and certificate', 'new', 3, null, null),
    (6, 'exam_booked', 'Book the exam', 'new', 4, 3, 'exam_at'),
    (7, 'exam_passed', 'Pass the exam', 'new', 4, 4, null),
    (8, 'fingerprints_booked', 'Book fingerprints', null, null, 5, 'fingerprints_at'),
    (9, 'license', 'Buy the state license', 'new', 6, 5, 'license_at'),
    (10, 'npn_applied', 'Apply for the NPN', null, null, 5, 'npn_applied_at'),
    (11, 'fingerprints_done', 'Get fingerprints done', null, null, 6, null),
    (12, 'npn_issued', 'NPN issued', null, 99, 6, 'npn_at'),
    (13, 'eo', 'E&O insurance', null, 99, null, null),
    (14, 'aml', 'AML training', null, 99, null, null),
    (15, 'profile', 'Finish your profile', null, 99, null, null),
    (16, 'before', 'Your last agency', 'licensed', 7, null, null),
    (17, 'groups', 'Join Discord and WhatsApp', null, 99, null, null),
    (18, 'eterna', 'Onboard in Eterna', null, 7, 7, 'eterna_at'),
    (19, 'vtr', 'Fill out VTR’s form', null, 7, 7, null),
    (20, 'contracts', 'Sign your carrier contracts', null, 7, null, null),
    (21, 'old_contracts', 'End your old contracts', 'past', 7, null, null),
    (22, 'prework', 'Finish Academy pre-work', null, 9, 8, null),
    (23, 'expectations', 'Sign Expectations', null, 9, 8, null),
    (24, 'carrier_proof', 'Upload carrier proof', null, 9, 8, null),
    (25, 'academy_exam', 'Pass the Academy exam, 80%+', null, 9, 8, null),
    (26, 'roleplay', 'Roleplay: 3 to 5 short a day, 2 recordings reviewed', null, null, 8, null),
    (27, 'crm', 'Set up CRM + Dialpad', null, 9, 9, null),
    (28, 'upline', 'Send Eterna the upline form', null, 9, 9, null),
    (29, 'orientation', 'Register for orientation (by Mon 9 AM ET)', null, 9, 9, 'orientation_at'),
    (30, 'states', 'Get your states', null, 9, 9, null),
    (31, 'state_proof', 'Upload state proof', null, 9, 9, null),
    (32, 'mocks', 'Pass 8 mock calls (80+ on 1 to 7, 70+ on 8)', null, 9, 9, null),
    (33, 'recordings', '6 practice recordings', null, 9, null, null),
    (34, 'sign_off', 'New Agent Sign Off', null, 9, null, null),
    (35, 'signoff', 'Final sign-off', null, null, 9, 'signoff_at')),
  me as (select w.person_id is not null portal, coalesce(w.done, '{}'::jsonb) || p.done d, team_step_no(p.step) n, coalesce(recruit_old_contracts(w), false) past,
                w.person_id is not null and path_licensed(p) licensed,
                (select count(*) from jsonb_array_elements(case when jsonb_typeof(w.course -> 'list') = 'array' then w.course -> 'list' else '[]'::jsonb end) c where c ->> 'end' is not null) chapters,
                jsonb_array_length(coalesce(p.carriers, '[]'::jsonb)) > 0 carriers, coalesce(p.done ? 'signoff' or p.dates ->> 'signoff_at' is not null, false) signed,
                contract_state(p.carriers, t.rules, (now() at time zone coalesce(w.tz, 'America/Chicago'))::date) cs, contract_ready(p.carriers, t.rules) ready, path_eterna(p.team_id) eterna,
                (select count(distinct x) from unnest(p.states) x where case when jsonb_typeof(t.rules -> 'states') = 'array' then t.rules -> 'states' ? x else x = any ('{AL,AZ,CO,FL,GA,MD,MI,MS,NV,NM,NC,OH,PA,SC,TN,TX,VA}') end)
                  >= coalesce((t.rules ->> 'states_now')::int, 10) states
           from (select 1) one left join team_path w on w.person_id = p.id left join team_tracker_settings t on t.team_id = p.team_id),
  o as (select s.i, s.k, case when me.portal and s.k = 'npn_issued' then 'NPN on file' when s.k = 'eterna' and not me.eterna then 'Start their carrier contracts' else s.words end words, me.cs, me.ready
          from steps s, me
         where me.n <= case when me.portal then s.portal else s.tracker end
           and case s.who when 'new' then not me.licensed when 'licensed' then me.licensed when 'past' then me.past else true end
           -- only for a team that has Eterna
           and (me.eterna or s.k <> all ('{vtr,prework,expectations,carrier_proof,academy_exam,crm,upline,orientation,state_proof,recordings,sign_off}'::text[]))
           -- ticked or dated. With a portal "NPN issued" isn't enough: contracts and Make an agent need the number itself. What Eterna says about their contracts beats a tick.
           and not (not (me.portal and s.k = 'npn_issued') and s.k <> 'contracts' and (me.d ? s.k or p.dates ->> s.day is not null and not (me.portal and s.k = 'course_start')))
           and not case s.k when 'chapters' then me.chapters >= 12 when 'npn_issued' then p.npn is not null when 'eterna' then me.carriers when 'vtr' then me.carriers when 'states' then me.states
                            when 'contracts' then case me.cs when 'hand' then me.d ? 'contracts' else me.cs in ('signed', 'met') end
                            when 'prework' then me.d ?| array['expectations', 'carrier_proof', 'academy_exam'] when 'carrier_proof' then me.d ? 'academy_exam' when 'upline' then team_form_in(p) when 'sign_off' then me.signed
                            when 'recordings' then me.signed or me.d ? 'sign_off' or me.d ?& array['rec_script', 'rec_ssn', 'rec_bank', 'rec_think', 'rec_family', 'rec_paper'] else false end)
  select o.i, o.k, o.words, o.k in ('eterna', 'vtr', 'upline', 'mocks'),
         case o.k when 'contracts' then o.cs = 'soon' when 'carrier_proof' then not o.ready when 'academy_exam' then not o.ready and exists (select 1 from o x where x.k = 'carrier_proof')
                  when 'upline' then exists (select 1 from o x where x.k = 'academy_exam') when 'orientation' then exists (select 1 from o x where x.k = 'upline') else false end
    from o $$;
create or replace function public.team_steps_open(p team_people) returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(r.words order by r.i), '{}') from team_steps_rows(p) r $$;

-- 4. When it's the leader's turn ---------------------------------------------------------------------------------------------------
-- Who has somebody: the leader who took them, who sent their page, the team's own leader, then any other. Only somebody who still leads that team, or an
-- admin who took them or sent it. Nobody left = the owner.
create or replace function public.path_leader(p_person uuid) returns uuid language sql stable security definer set search_path = public as $$
  with p as (select q.team_id, q.handler, w.made_by, t.leader_id from team_people q join agent_teams t on t.id = q.team_id left join team_path w on w.person_id = q.id where q.id = p_person),
  l as (select u.id from p join profiles u on u.deleted_at is null and coalesce(u.is_active, true) and (u.id in (select team_leaders(p.team_id)) or (u.role::text = 'admin' and u.id in (p.handler, p.made_by))))
  select coalesce((select l.id from l, p order by l.id = p.handler desc nulls last, l.id = p.made_by desc nulls last, l.id = p.leader_id desc nulls last, l.id limit 1),
                  (select u.id from profiles u where exists (select 1 from p) and u.role::text = 'admin' and u.deleted_at is null and coalesce(u.is_active, true) order by u.created_at limit 1)) $$;
create or replace function public.path_list(p text[]) returns text language sql immutable set search_path = public as $$
  select case when coalesce(cardinality(p), 0) < 2 then coalesce(p[1], '') else array_to_string(p[1:cardinality(p) - 1], ', ') || ' and ' || p[cardinality(p)] end $$;
-- "What new people need" (src/lib/need1300.js, NEEDS): the kind of each box, and what somebody asks for when it's empty. The course link stays in the course settings.
create or replace function public.path_need_kinds() returns jsonb language sql immutable set search_path = public as $$
  select '{"course_login":["text","the course login"],"discord":["link","the Discord link"],"whatsapp":["link","the WhatsApp link"],"vtr_name":["text","something"],"vtr_link":["link","the VTR group link"],
    "training_time":["text","the training time"],"training_link":["link","the training link"],"practice":["text","how to book practice calls"],"practice_link":["link","something"],
    "signoff_link":["link","the link for the sign off"],"headshot":["text","something"]}'::jsonb $$;
create or replace function public.path_need(p_team uuid, p_key text) returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(btrim(s.rules -> 'need' ->> p_key), ''), '') from (select 1) one left join team_tracker_settings s on s.team_id = p_team $$;
-- They got past the step it was for (need1300.js says which), so nobody has to answer it anymore.
create or replace function public.path_need_over(p team_people, p_done jsonb, p_key text) returns boolean language sql stable set search_path = public as $$
  select coalesce(p.step = 'selling' or case when p_key = 'course_login' then p_done ? 'course_start' or team_step_no(p.step) > team_step_no('studying') when p_key in ('discord', 'whatsapp') then p_done ? 'groups'
                       when p_key = 'practice' then p_done ? 'mocks' when p_key = 'signoff_link' then p_done ?| array['sign_off', 'signoff'] else p_done ? 'cleared' end, false) $$;
-- The words of one line, the same as src/lib/turns1300.js (turnOf, turnDetail).
create or replace function public.path_turn_words(p_key text, p_note text, p_name text) returns text language sql immutable set search_path = public as $$
  select case when p_key = 'stuck' then n || ' is stuck: ' || coalesce(p_note, 'something’s in the way')
              when p_key like 'need:%' then n || ' asks for ' || coalesce(path_need_kinds() -> substr(p_key, 6) ->> 1, 'something')
              when p_key like 'no:%' then substr(p_key, 4) || ' said no to ' || n || coalesce(': ' || p_note, '')
              when p_key = 'who' then 'Is this ' || n || '? They signed up with ' || coalesce(p_note, 'another email')
              when p_key = 'sign' then n || ' still hasn’t signed ' || coalesce(p_note, 'a carrier contract')
              when p_key = 'eterna' then 'Start ' || n || '’s carrier contracts' when p_key = 'vtr' then 'Fill out VTR’s form for ' || n when p_key = 'upline' then 'Send Eterna your form for ' || n
              when p_key = 'mocks' then n || ' is ready for the 8 practice calls' when p_key = 'cleared' then n || ' is ready to be cleared for calls' when p_key = 'agent' then 'Make ' || n || ' an agent' end
    from (select coalesce(nullif(split_part(btrim(coalesce(p_name, '')), ' ', 1), ''), 'They') n) x $$;
create or replace function public.path_turn_rank(p_key text) returns int language sql immutable set search_path = public as $$
  select case when p_key = 'stuck' then 0 when p_key like 'need:%' or p_key = 'who' then 1 when p_key like 'no:%' then 2 when p_key = 'sign' then 4 else 3 end $$;

-- What waits for a leader right now, for one person. The steps are src/lib/path1234.js's own (forLeader): the first open step that doesn't wait for somebody else,
-- when it's a leader's; VTR's form as soon as it can be filled in; and clearing them only when nothing else is open.
create or replace function public.path_turns_now(p team_people) returns table (key text, note text, since timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare w team_path; s team_tracker_settings; c jsonb; d jsonb; live date := (select (start_at at time zone 'America/Chicago')::date from app_settings where id = 1); z text; today date;
        go_ text[]; all_ text[]; vtr_ boolean; info_ boolean; prints boolean; again boolean; names text[]; since_ date; mails int; last_ timestamptz;
begin
  if p.id is null or p.out is not null then return; end if;
  select * into s from team_tracker_settings t where t.team_id = p.team_id;
  if not coalesce(s.paths_on, false) or team_path_shut(p) or (p.agent_id is not null and exists (select 1 from team_leaders(p.team_id) l where l = p.agent_id)) then return; end if;
  select * into w from team_path t where t.person_id = p.id;
  z := coalesce(my_path_zone(w.tz), 'America/Chicago'); today := (now() at time zone z)::date;
  -- "I'm stuck", in their own words, wherever they said it
  if nullif(btrim(p.blocker ->> 'note'), '') is not null and p.blocker ->> 'by' like '%(their page)' then
    key := 'stuck'; note := p.blocker ->> 'note'; since := (p.blocker ->> 'at')::timestamptz; return next;
  end if;
  -- a carrier said no. For somebody who was on the list before this went live: only what comes in from now on
  for c in select x from jsonb_array_elements(coalesce(p.carriers, '[]'::jsonb)) x where lower(btrim(x ->> 'status')) = 'rejected' and btrim(coalesce(x ->> 'name', '')) <> '' loop
    since_ := left(coalesce(c ->> 'at', c ->> 'on'), 10)::date;
    if w.auto_at is null and (since_ is null or since_ < live) then continue; end if;
    key := 'no:' || left(btrim(c ->> 'name'), 100); note := nullif(left(btrim(coalesce(c ->> 'note', '')), 300), ''); since := (since_ + time '12:00') at time zone z; return next;
  end loop;
  note := null; since := null;
  -- an account on a line that knows more than they typed, and their email is confirmed: only their leader can say it's them. Nobody who was here before this.
  if p.agent_id is not null and w.way is null and p.step <> 'selling' and not way_mail(p.agent_id) and not way_shown(p, p.agent_id) and way_can(p, p.agent_id) and not path_sold(p.id)
     and exists (select 1 from agent_team_members m where m.agent_id = p.agent_id and m.team_id = p.team_id and m.joined_at > (select start_at from app_settings where id = 1)) then
    key := 'who'; note := (select lower(btrim(u.email)) from profiles u where u.id = p.agent_id); return next; return;
  end if;
  if w.person_id is null then return; end if;
  d := coalesce(w.done, '{}'::jsonb) || p.done;
  -- everything's done: they get their own account
  if p.agent_id is null and w.user_id is not null and (d ? 'cleared' or p.step = 'selling') then key := 'agent'; return next; end if;
  if p.step = 'selling' or (p.agent_id is not null and w.way is null) then return; end if;
  select array_agg(r.k order by r.i) filter (where not r.waits and r.k not in ('vtr', 'groups')), array_agg(r.k order by r.i) filter (where r.k <> 'vtr'), coalesce(bool_or(r.k = 'vtr'), false), coalesce(bool_or(r.k = 'info'), false)
    into go_, all_, vtr_, info_ from team_steps_rows(p) r;
  again := p.step = 'studying' and not path_licensed(p) and coalesce(p.dates ->> 'exam_result', '') in ('failed', 'no_show');
  -- fingerprints aren't in the list above (it depends on the state): somebody who isn't at Contracting yet has them in front of everything a leader does
  prints := team_step_no(p.step) < team_step_no('contracting') and not d ? 'no_fingerprints' and not path_licensed(p) and not d ? 'fingerprints_done';
  if not again and not prints and go_[1] in ('eterna', 'upline', 'mocks') then key := go_[1]; return next; end if;
  -- practice calls their leader has already stay theirs when a carrier's first yes opens the Academy exam in front of them
  if not again and not prints and go_[1] <> 'mocks' and go_[1:coalesce(array_position(go_, 'mocks'), 0) - 1] <@ '{carrier_proof,academy_exam,upline,orientation}'::text[] and 'mocks' = any (go_)
     and exists (select 1 from path_turns t where t.person_id = p.id and t.key = 'mocks') then key := 'mocks'; return next; end if;
  if vtr_ and ((path_npn(p) is not null and not info_) or (all_ is null and not again and not prints)) then key := 'vtr'; return next; end if;
  if all_ is null and not vtr_ and not again and not prints and not d ? 'cleared' then key := 'cleared'; return next; end if;
  -- a contract waits for their signature, and two emails or nine days didn't help
  if w.auto_at is not null and contract_state(p.carriers, s.rules, today) = 'sign' then
    select array_agg(x ->> 'name' order by i), min(greatest(left(coalesce(x ->> 'at', x ->> 'on'), 10)::date, (w.auto_at at time zone z)::date)) into names, since_
      from jsonb_array_elements(p.carriers) with ordinality q(x, i) where lower(btrim(x ->> 'status')) = 'sent to producer' and not (x ->> 'signed' is not null and today - left(x ->> 'signed', 10)::date < 7);
    select count(*), max((v #>> '{}')::timestamptz) into mails, last_ from jsonb_each(w.mails) m(k, v) where m.k like 'sign:%';
    if (mails >= 2 and last_ < now() - interval '2 days') or today - since_ >= 9 then key := 'sign'; note := left(path_list(names), 300); since := null; return next; end if;
  end if;
end $$;

-- Keeps path_turns the same as what's open, and rings once for what's new. p_quiet = nobody hears it (the day this went live).
create or replace function public.path_turns_sync(p_person uuid, p_quiet boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare p team_people; w team_path; r record; lead uuid; first_ text; n int; top path_turns;
begin
  select * into p from team_people where id = p_person;
  if p.id is null then return; end if;
  select * into w from team_path where person_id = p.id;
  delete from path_turns t where t.person_id = p.id
     and case when t.key like 'need:%' then p.out is not null or team_path_shut(p) or path_need(p.team_id, substr(t.key, 6)) <> '' or path_need_over(p, coalesce(w.done, '{}'::jsonb) || p.done, substr(t.key, 6)) else not exists (select 1 from path_turns_now(p) x where x.key = t.key) end;
  for r in select * from path_turns_now(p) loop
    insert into path_turns as t (person_id, key, team_id, since, note) values (p.id, r.key, p.team_id, coalesce(r.since, now()), r.note)
    on conflict (person_id, key) do update set note = excluded.note, team_id = excluded.team_id,
       -- the same word again, but it happened again: it counts as new
       since = case when r.since is not null then r.since else t.since end, told_at = case when r.since is distinct from t.since and r.since is not null then null else t.told_at end,
       seen_at = case when r.since is distinct from t.since and r.since is not null then null else t.seen_at end, asked_at = case when r.since is distinct from t.since and r.since is not null then null else t.asked_at end,
       mailed_at = case when r.since is distinct from t.since and r.since is not null then null else t.mailed_at end
     where t.note is distinct from excluded.note or t.team_id <> excluded.team_id or (r.since is not null and r.since <> t.since);
  end loop;
  if p_quiet then return; end if;
  -- One alert for one person in one moment, about the most urgent thing. Somebody from before this went live only rings for what they tap themselves, and for a carrier's new no.
  select count(*) into n from path_turns t where t.person_id = p.id and t.told_at is null and t.seen_at is null and (w.auto_at is not null or path_turn_rank(t.key) < 3);
  if n = 0 then return; end if;
  lead := path_leader(p.id);
  select * into top from path_turns t where t.person_id = p.id and t.told_at is null and t.seen_at is null and (w.auto_at is not null or path_turn_rank(t.key) < 3) order by path_turn_rank(t.key), t.since, t.key limit 1;
  first_ := split_part(btrim(p.name), ' ', 1);
  if lead is not null and lead is distinct from auth.uid() then      -- their own tap doesn't ring at them
    perform notify(lead, 'leader_turn', path_turn_words(top.key, top.note, p.name),
      case when n > 1 then 'And ' || case when n = 2 then 'one more thing' else (n - 1) || ' more things' end || ' for ' || first_ || '.' when top.key = 'stuck' then 'They’re waiting on your answer.'
           when top.key like 'no:%' then 'Decide what’s next for them.' when top.key = 'who' then 'They’re on your list, with another email or none. Their steps open once you say it’s them.' when top.key = 'vtr' then 'It’s your turn. VTR needs it 7 days before training.' when path_turn_rank(top.key) = 3 then 'It’s your turn. They can’t go on without it.' else '' end,
      path_turn_link(lead, p.id), true,
      'turn:' || p.id || ':' || top.key || ':' || extract(epoch from top.since)::bigint, jsonb_build_object('person_id', p.id, 'team_id', p.team_id, 'key', top.key));
  end if;
  update path_turns t set told_at = now() where t.person_id = p.id and t.told_at is null and (w.auto_at is not null or path_turn_rank(t.key) < 3);
end $$;

-- 5. The list moves by itself ------------------------------------------------------------------------------------------------------
-- Only forward, one step after the other, and only on something that came true since they got to that step (or in the moment they moved up):
-- a leader who puts somebody back on purpose isn't overruled by what was true before. Most of it only has a day: on their first time at a step the whole
-- day counts, and for somebody who was put back (they've been at the next step before) only a later day does.
create or replace function public.path_move(p_person uuid, p_up boolean) returns void language plpgsql security definer set search_path = public as $$
declare p team_people; w team_path; s team_tracker_settings; d jsonb; to_ text; why text; at_ timestamptz; up boolean := coalesce(p_up, false); i int; z text; snap jsonb; eod interval;
begin
  for i in 1 .. 4 loop
    select * into p from team_people where id = p_person;
    if p.id is null or p.out is not null or team_path_shut(p) or p.step not in ('passed', 'npn', 'contracting', 'academy') then return; end if;
    select * into s from team_tracker_settings where team_id = p.team_id;
    if not coalesce(s.paths_on, false) then return; end if;
    select * into w from team_path where person_id = p.id;
    d := coalesce(w.done, '{}'::jsonb) || p.done; to_ := null; at_ := null; z := coalesce(my_path_zone(w.tz), 'America/Chicago');
    if p.step in ('passed', 'npn') and nullif(btrim(p.npn), '') is not null then
      to_ := 'contracting'; why := 'their license number is in'; eod := case when p.step_dates ? to_ then '0' else '23:59' end;
      at_ := greatest((d -> 'npn_issued' ->> 'at')::timestamptz, (left(p.dates ->> 'npn_at', 10)::date + eod) at time zone z);
    elsif p.step = 'passed' and d ? 'license' then
      to_ := 'npn'; why := 'they bought their license'; at_ := (d -> 'license' ->> 'at')::timestamptz;
    elsif p.step = 'contracting' and (d ? 'eterna' or p.dates ->> 'eterna_at' is not null or jsonb_array_length(coalesce(p.carriers, '[]'::jsonb)) > 0) and not (coalesce(recruit_old_contracts(w), false) and not d ? 'old_contracts') and path_eterna(p.team_id)
          and (case contract_state(p.carriers, s.rules, (now() at time zone z)::date) when 'hand' then d ? 'contracts' when 'signed' then true when 'met' then true else false end) then
      to_ := 'academy'; why := 'nothing is left for them to sign'; eod := case when p.step_dates ? to_ then '0' else '23:59' end;
      at_ := greatest((d -> 'contracts' ->> 'at')::timestamptz, (d -> 'old_contracts' ->> 'at')::timestamptz, (d -> 'eterna' ->> 'at')::timestamptz,
                      (select max((left(greatest(x ->> 'at', x ->> 'on', x ->> 'signed'), 10)::date + eod) at time zone z) from jsonb_array_elements(coalesce(p.carriers, '[]'::jsonb)) x));
    elsif p.step = 'academy' and d ? 'academy_exam' then
      to_ := 'signoff'; why := 'they passed the Academy exam'; at_ := (d -> 'academy_exam' ->> 'at')::timestamptz;
    end if;
    if to_ is null or not (up or coalesce(at_ >= p.step_at, false)) then return; end if;
    -- with an application, Recruiting's own line says the step (licensed_step)
    if p.application_id is not null then perform team_people_say(p.id, null, 'Ohvara', 'note', 'Moved by itself: ' || why);
    else perform team_people_say(p.id, null, 'Ohvara', 'step', team_step_word(p.step) || ' → ' || team_step_word(to_) || '. Moved by itself: ' || why); end if;
    snap := team_own_snap(p.id) - 'c';
    perform licensed_step(p.id, to_, 'Ohvara');
    -- their own answer brought this on: taking the answer back takes the step back too (team_own_undo compares with what it left behind)
    update team_own_asks set back = jsonb_set(back, '{after}', team_own_snap(p.id)) where person_id = p.id and back is not null and (back -> 'after') - 'c' = snap;
    up := true;
  end loop;
end $$;

-- An admin takes back what Eterna sent (door_run_undo): the step up it brought by itself goes back too. Not when somebody moved them since, or when it's still true.
create or replace function public.path_unmove(p_person uuid, p_since timestamptz) returns void language plpgsql security definer set search_path = public as $$
declare p team_people; d jsonb; was timestamptz;
begin
  select * into p from team_people where id = p_person;
  if p.step is distinct from 'academy' or p.step_at < p_since or not exists (select 1 from team_people_log l where l.person_id = p.id and l.text like '%Moved by itself: nothing is left for them to sign' and l.at between p.step_at - interval '2 seconds' and p.step_at + interval '2 seconds') then return; end if;
  d := coalesce((select w.done from team_path w where w.person_id = p.id), '{}'::jsonb) || p.done;
  if (case contract_state(p.carriers, (select s.rules from team_tracker_settings s where s.team_id = p.team_id), (now() at time zone 'America/Chicago')::date) when 'hand' then d ? 'contracts' when 'signed' then true when 'met' then true else false end) then return; end if;
  was := coalesce((p.step_dates ->> 'contracting')::timestamptz, p.step_at);
  perform licensed_step(p.id, 'contracting', 'Ohvara');
  update team_people set step_at = was, step_dates = (step_dates - 'academy') || jsonb_build_object('contracting', coalesce(p.step_dates -> 'contracting', to_jsonb(was))) where id = p.id;
end $$;

-- Both run when the change is saved for good (at commit), with everything it changed, and can never stop somebody's save.
-- an account goes: nothing of theirs waits on anybody anymore
create or replace function public.path_forget(p_person uuid) returns void language sql security definer set search_path = public as $$ delete from path_turns where person_id = p_person $$;
create or replace function public.path_follow() returns trigger language plpgsql security definer set search_path = public as $$
declare id_ uuid; up boolean := false;
begin
  begin
    if tg_table_name = 'team_people' then
      id_ := new.id;
      if tg_op = 'UPDATE' then up := coalesce(team_step_no(new.step) > team_step_no(old.step), false); end if;
    else id_ := new.person_id; end if;
    perform path_move(id_, up); perform path_turns_sync(id_);
  exception when others then raise warning 'path_follow %: %', id_, sqlerrm; end;
  return null;
end $$;
drop trigger if exists path_follow_person on public.team_people;
create constraint trigger path_follow_person after insert or update on public.team_people deferrable initially deferred for each row execute function public.path_follow();
drop trigger if exists path_follow_path on public.team_path;
create constraint trigger path_follow_path after insert or update on public.team_path deferrable initially deferred for each row execute function public.path_follow();
-- A box in "What new people need" is filled in, or the team's rules changed: what was asked for is answered.
create or replace function public.path_follow_rules() returns trigger language plpgsql security definer set search_path = public as $$
declare x uuid;
begin
  begin for x in select distinct person_id from path_turns where team_id = new.team_id and key like 'need:%' loop perform path_turns_sync(x); end loop; exception when others then raise warning 'path_follow_rules: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists path_follow_rules on public.team_tracker_settings;
create constraint trigger path_follow_rules after update on public.team_tracker_settings deferrable initially deferred for each row when (old.rules is distinct from new.rules) execute function public.path_follow_rules();

-- 6. What the pages get -----------------------------------------------------------------------------------------------------------
-- A carrier row for the person it's about: nothing about who typed it or when a file said so.
create or replace function public.path_carriers(p jsonb) returns jsonb language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name', x ->> 'name', 'status', x ->> 'status', 'at', x ->> 'at', 'on', x ->> 'on', 'signed', x ->> 'signed', 'undo', case when x ? 'was' then true end, 'note', left(x ->> 'note', 300))) order by i), '[]'::jsonb)
    from jsonb_array_elements(coalesce(p, '[]'::jsonb)) with ordinality z(x, i) where btrim(coalesce(x ->> 'name', '')) <> '' $$;
-- "I signed it." Where Eterna brings the word, theirs is kept next to it until Eterna shows it. Where nobody else would ever say it, it's the word.
create or replace function public.contract_sign(p_carriers jsonb, p_name text, p_on boolean, p_today text, p_page text, p_eterna boolean) returns jsonb language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(case when x ->> 'name' is distinct from p_name then x
           when p_eterna and coalesce(x ->> 'src', '') <> 'leader' then case when p_on then x || jsonb_build_object('signed', p_today) else x - 'signed' end
           when p_on and not x ? 'was' then jsonb_build_object('name', x ->> 'name', 'status', 'Sent to Carrier', 'at', p_today, 'src', 'self', 'by', p_page, 'on', p_today, 'was', x)
           when not p_on and x ? 'was' then x -> 'was' else x end order by i), '[]'::jsonb) from jsonb_array_elements(coalesce(p_carriers, '[]'::jsonb)) with ordinality z(x, i) $$;
-- Group links, other people's names, the team's posts and the leader's phone wait until the email somebody typed is shown to be theirs.
create or replace function public.path_held(w team_path) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(w.unproven, false) or coalesce((select u.email_confirm_pending from profiles u where u.id = w.user_id), false) $$;
-- What somebody without an account only typed themselves, so it can't say who they are in Eterna or on another line of the list (P1289 has the same rule for an account):
-- 'all' = nobody opened a link we sent to their email yet, 'npn' = their license number, until their leader, or Eterna with the email they confirmed, says it's theirs. null = nothing.
create or replace function public.path_typed(p team_people) returns text language sql stable security definer set search_path = public as $$
  select case when p.agent_id is not null then null when exists (select 1 from team_path w where w.person_id = p.id and path_held(w)) then 'all'
              when p.done -> 'npn_issued' ->> 'by' like '%(their page)' and not coalesce(p.eterna_seen, '{}'::jsonb) ? 'npn' then 'npn' end $$;
-- The team's rules as a page needs them. A team without Eterna says so here, and every step that only exists with Eterna is gone (path1234.js).
create or replace function public.path_team_rules(p_team uuid, r jsonb) returns jsonb language sql stable security definer set search_path = public as $$
  select (coalesce(r, '{}'::jsonb) - 'eterna') || case when path_eterna(p_team) then '{}'::jsonb else '{"eterna":false}'::jsonb end $$;
create or replace function public.path_rules(w team_path, r jsonb, p_all boolean) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object('tier1', r -> 'tier1', 'tier2', r -> 'tier2', 'carriers_total', r -> 'carriers_total', 'partial_counts', r -> 'partial_counts', 'eterna', case when not path_eterna(w.team_id) then false end,
      'need', case when x.h then coalesce(r -> 'need', '{}'::jsonb) - k.l else r -> 'need' end,
      'held', case when x.h then (select jsonb_agg(e.key) from jsonb_each_text(coalesce(r -> 'need', '{}'::jsonb)) e where e.key = any (k.l) and btrim(e.value) <> '') end))
    from (select not p_all and path_held(w) h) x, (select '{discord,whatsapp,vtr_link,training_link}'::text[] l) k $$;
-- What they wait for, for their own page: since when, and when they last reminded somebody.
create or replace function public.path_turns_json(p_person uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(t.key, jsonb_strip_nulls(jsonb_build_object('since', t.since, 'asked_at', t.asked_at, 'note', case when t.key = 'stuck' then t.note end))), '{}'::jsonb) from path_turns t
   where t.person_id = p_person and t.seen_at is null and t.key <> 'sign' and t.key not like 'no:%' $$;
create or replace function public.path_turns_open(p_team uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('person_id', p.id, 'leader_id', x.lead, 'name', p.name, 'phone', p.phone, 'who', (select split_part(btrim(u.full_name), ' ', 1) from profiles u where u.id = x.lead), 'turns', x.turns) order by x.since, p.id), '[]'::jsonb)
    from (select t.person_id, path_leader(t.person_id) lead, min(t.since) since,
                 jsonb_agg(jsonb_strip_nulls(jsonb_build_object('key', t.key, 'since', t.since, 'note', t.note, 'asked_at', t.asked_at)) order by path_turn_rank(t.key), t.since, t.key) turns
            from path_turns t where t.team_id = p_team and t.seen_at is null group by t.person_id) x join team_people p on p.id = x.person_id and p.out is null $$;
-- The day they first called somebody, or took a call: ours, or what Eterna counts.
create or replace function public.path_first_call(p_person uuid) returns timestamptz language sql stable security definer set search_path = public as $$
  select min(x.at) from team_people p cross join lateral (
      select min(d.created_at) at from dialer_calls d where d.agent_id = p.agent_id
      union all select min(c.created_at) from calls c where c.rep_id = p.agent_id
      union all select min(l.transferred_at) from leads l where l.transfer_agent_id = p.agent_id and l.transfer_status in ('answered', 'completed')
      union all select (min(t.day) + time '12:00') at time zone 'America/Chicago' from team_call_days t where t.person_id = p.id and greatest(t.calls, t.mtd_calls) > 0) x where p.id = p_person $$;
-- Did they sell yet? A deal here, a sale in the WhatsApp group, or a policy in Eterna.
create or replace function public.path_sold(p_person uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_people p where p.id = p_person and (
       exists (select 1 from save_policies s where s.person_id = p.id and s.sold_on is not null)
    or exists (select 1 from team_wins w where w.team_id = p.team_id and w.deleted_at is null and (w.agent_id = p.agent_id or w.sender_key = any (p.sender_keys)))
    or exists (select 1 from deals d where d.agent_id = p.agent_id and d.status <> 'taken_back')
    or exists (select 1 from policies c where c.agent_id = p.agent_id and c.sale_ap is not null and c.archived_at is null and c.status::text not in ('Follow-up', 'Not Interested', 'Not Approved'))
    or exists (select 1 from leads l where l.assigned_rep_id = p.agent_id and l.outcome = 'sold' and l.lead_type is distinct from 'cancellation'))) $$;

-- After any save on their page: the list moves, and whoever's turn it is hears it, before the page gets its answer.
create or replace function public.path_after(p_person uuid, p_was text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform path_move(p_person, coalesce((select team_step_no(step) from team_people where id = p_person) > team_step_no(p_was), false));
  perform path_turns_sync(p_person);
exception when others then raise warning 'path_after %: %', p_person, sqlerrm; end $$;

-- What's new on their page since P1300: one thing at a time, from recruit_change.
--   signed { name, on } · ask <box> ("Ask Marcus") · remind <key> · answer 'seen' · states [..] · mail_again
create or replace function public.path_say(p_person uuid, c jsonb, p_page text, p_today text) returns void language plpgsql security definer set search_path = public as $$
declare p team_people; w team_path; t path_turns; k text; on_ boolean; sts text[]; lead uuid; first_ text; today_ date := p_today::date; n int;
begin
  select * into p from team_people where id = p_person for update;
  select * into w from team_path where person_id = p_person for update;
  first_ := split_part(btrim(p.name), ' ', 1);
  if c ? 'signed' then
    k := c -> 'signed' ->> 'name'; on_ := coalesce((c -> 'signed' ->> 'on')::boolean, true);
    if not exists (select 1 from jsonb_array_elements(coalesce(p.carriers, '[]'::jsonb)) x where x ->> 'name' = k and case when on_ then x ->> 'status' = 'Sent to Producer' else x ? 'signed' or x ? 'was' end) then
      raise exception 'That contract isn''t waiting for you' using errcode = 'P0001', hint = 'again'; end if;
    update team_people set carriers = contract_sign(p.carriers, k, on_, p_today, p_page, path_eterna(p.team_id)), updated_at = now() where id = p.id;
    perform team_people_say(p.id, null, p_page, 'note', case when on_ then 'Signed the ' || k || ' contract' else 'Didn’t sign the ' || k || ' contract yet' end);
  end if;
  if c ? 'ask' then
    -- one thing, or the two a step needs at once (one alert)
    for k in select distinct x #>> '{}' from jsonb_array_elements(case jsonb_typeof(c -> 'ask') when 'array' then c -> 'ask' else jsonb_build_array(c -> 'ask') end) x loop
      if k is null or not path_need_kinds() ? k then raise exception 'That isn''t on the list' using errcode = 'P0001'; end if;
      if path_need(p.team_id, k) <> '' then
        if path_held(w) then raise exception 'It''s here already. Confirm your email and it shows.' using errcode = 'P0001', hint = 'confirm'; end if;
        raise exception 'It''s here now. Open this page again.' using errcode = 'P0001', hint = 'again'; end if;
      insert into path_turns (person_id, key, team_id) values (p.id, 'need:' || k, p.team_id) on conflict do nothing;
      if found then perform team_people_say(p.id, null, p_page, 'note', 'Asked for ' || (path_need_kinds() -> k ->> 1)); end if;
    end loop;
  end if;
  if c ? 'remind' then
    k := c ->> 'remind';
    select * into t from path_turns x where x.person_id = p.id and x.key = k and x.seen_at is null for update;
    if t.person_id is null then raise exception 'That one is done already' using errcode = 'P0001', hint = 'again'; end if;
    if today_ - (t.since at time zone w.tz)::date < 2 or today_ - (t.asked_at at time zone w.tz)::date < 2 then raise exception 'Give them two days first' using errcode = 'P0001'; end if;
    update path_turns set asked_at = now() where person_id = p.id and key = k;
    lead := path_leader(p.id);
    perform notify(lead, 'leader_turn', path_turn_words(k, t.note, p.name), first_ || ' reminded you. It’s been waiting since ' || to_char(t.since at time zone w.tz, 'Dy, Mon FMDD') || '.', path_turn_link(lead, p.id), true,
      'turn:' || p.id || ':' || k || ':again:' || p_today, jsonb_build_object('person_id', p.id, 'team_id', p.team_id, 'key', k));
    perform team_people_say(p.id, null, p_page, 'note', 'Reminded their leader: ' || path_turn_words(k, t.note, p.name));
  end if;
  if c ? 'answer' then update team_path set answer = null where person_id = p.id; end if;
  -- they got it solved themselves
  if c ? 'unstuck' and p.blocker ->> 'by' like '%(their page)' then
    update team_people set blocker = null, updated_at = now() where id = p.id;
    perform team_people_say(p.id, null, p_page, 'note', 'Not stuck anymore');
  end if;
  if c ? 'states' then
    if jsonb_typeof(c -> 'states') is distinct from 'array' then raise exception 'Pick your states' using errcode = 'P0001'; end if;
    if jsonb_array_length(c -> 'states') > 60 or exists (select 1 from jsonb_array_elements(c -> 'states') x where jsonb_typeof(x) <> 'string' or x #>> '{}' !~ '^[A-Z]{2}$') then raise exception 'Pick your states' using errcode = 'P0001'; end if;
    -- Eterna's own list isn't taken away from: it comes back with the next reading anyway
    sts := array(select distinct x from (select jsonb_array_elements_text(c -> 'states') x union all select unnest(p.states) where p.eterna is not null or p.carriers @> '[{"src":"eterna"}]') s order by 1);
    if sts is distinct from coalesce(p.states, '{}') then
      update team_people set states = nullif(sts, '{}'), updated_at = now() where id = p.id;
      perform team_people_say(p.id, null, p_page, 'note', case when sts = '{}' then 'Took their states off' else 'Their states: ' || array_to_string(sts, ', ') end);
    end if;
    if p.agent_id is not null then insert into agent_licenses (profile_id, state) select p.agent_id, x from unnest(sts) x where not exists (select 1 from agent_licenses l where l.profile_id = p.agent_id and l.state = x); end if;
  end if;
  -- an agent has one license number: here and on their account
  if p.agent_id is not null and c -> 'info' ->> 'npn' <> '' then update profiles set npn = btrim(c -> 'info' ->> 'npn') where id = p.agent_id and nullif(btrim(npn), '') is null; end if;
  if c ? 'mail_again' then
    n := case when w.mail_ask ->> 'day' = p_today then coalesce((w.mail_ask ->> 'n')::int, 0) else 0 end;
    if w.mail_ask is null or w.mail_ask ? 'ok' then raise exception 'That email is confirmed already' using errcode = 'P0001', hint = 'again'; end if;
    if n >= 5 then raise exception 'That’s a lot of emails for one day. Try again tomorrow.' using errcode = 'P0001'; end if;
    if (w.mail_ask ->> 'at')::timestamptz > now() - interval '2 minutes' then raise exception 'It just went out. Give it two minutes, and look in your spam folder.' using errcode = 'P0001'; end if;
    update team_path set mail_ask = mail_ask || jsonb_build_object('due', now()) where person_id = p.id;
    perform path_post();
  end if;
end $$;

-- 7. Somebody licensed: their way to the first sale --------------------------------------------------------------------------------
-- An agent on a team with pages, who doesn't lead it and hasn't sold.
create or replace function public.way_person(p_user uuid) returns team_people language sql stable security definer set search_path = public as $$
  select p.* from team_people p join profiles u on u.id = p.agent_id and u.role::text = 'agent' and u.deleted_at is null and coalesce(u.is_active, true)
    join team_tracker_settings s on s.team_id = p.team_id and s.paths_on
   where p.agent_id = p_user and p.out is null and not team_path_shut(p) and not exists (select 1 from team_leaders(p.team_id) l where l = p.agent_id) and not path_sold(p.id) order by p.created_at limit 1 $$;
-- Can it be made for them? Came with a license (they said so, or there's a number), was a recruit here, or a leader put them past the license steps.
create or replace function public.way_can(p team_people, p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select p.step <> 'selling' and not exists (select 1 from team_path x where (x.user_id = p_user and x.person_id <> p.id) or (x.person_id = p.id and x.user_id is not null and x.user_id <> p_user))
     and (path_npn(p) is not null or team_step_no(p.step) >= team_step_no('npn') or exists (select 1 from profiles u where u.id = p_user and nullif(btrim(u.npn), '') is not null)
       or exists (select 1 from licensed_answers l where l.user_id = p_user and l.licensed) or exists (select 1 from team_path x where x.person_id = p.id and x.user_id = p_user)) $$;
-- Is this line theirs for sure? It says no more than they typed themselves, or the email they confirmed was on it before they came (P1278). Somebody a leader
-- brought here himself: yes. Anybody else who has a listed person's name and phone sees nothing of that line before the leader says it's them (turn_who).
create or replace function public.way_shown(p team_people, p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from licensed_answers l where l.user_id = p_user and l.own) or not licensed_private(p, p_user) or licensed_shown(p, p_user) $$;
-- Still waiting for them to tap "Confirm your email". Tapped on another phone it's confirmed too, but it doesn't show that whoever has the inbox made the account
-- (licensed_confirm), so a line that knows more still waits for the leader's word.
create or replace function public.way_mail(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select licensed_unproven(p_user) and coalesce((select u.email_confirm_pending from profiles u where u.id = p_user), false) $$;
create or replace function public.way_start(p_person uuid, p_user uuid) returns void language plpgsql security definer set search_path = public as $$
declare p team_people; w team_path; new_ boolean := (select m.joined_at > (select start_at from app_settings where id = 1) from agent_team_members m where m.agent_id = p_user);
begin
  select * into w from team_path where person_id = p_person for update;
  select * into p from team_people where id = p_person for update;
  if w.user_id = p_user then
    if w.way is null then update team_path set way = 'after', auto_at = coalesce(auto_at, case when new_ then now() end) where person_id = p.id; end if;
    return;
  end if;
  -- who has them: whoever invited them, when that's somebody who leads this team
  perform licensed_path(p.id, p_user, coalesce((select l.invited_by from licensed_answers l where l.user_id = p_user and l.invited_by in (select team_leaders(p.team_id))), path_leader(p.id)));
  update team_path set way = 'new', licensed_at = coalesce(licensed_at, now()), hello_at = coalesce(hello_at, now()), auto_at = coalesce(auto_at, case when new_ then now() end) where person_id = p.id;
  if p.npn is null then update team_people set npn = (select nullif(btrim(u.npn), '') from profiles u where u.id = p_user and btrim(u.npn) ~ '^[0-9]{5,10}$') where id = p.id; end if;      -- typed in Settings already
  if team_step_no(p.step) < team_step_no('contracting') then perform licensed_step(p.id, 'contracting', split_part(btrim(p.name), ' ', 1) || ' (their page)'); end if;
end $$;
-- Right when they join: somebody who said they're licensed. True = they have it.
create or replace function public.way_make(p_user uuid) returns boolean language plpgsql security definer set search_path = public as $$
declare p team_people := way_person(p_user);
begin
  if p.id is null or not way_can(p, p_user) or not way_shown(p, p_user) then return false; end if;
  perform way_start(p.id, p_user); perform page_want(p.id);
  return true;
exception when others then raise warning 'way_make %: %', p_user, sqlerrm; return false; end $$;
-- "Not licensed yet?" in Settings, for somebody whose way was made: the same line, now with the course.
create or replace function public.way_back(p_user uuid, p_person uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare w team_path; p team_people; page text;
begin
  select * into w from team_path where user_id = p_user for update;
  select * into p from team_people where id = w.person_id for update;
  page := split_part(btrim(p.name), ' ', 1) || ' (their page)';
  update team_path set way = null, licensed_at = null, page_due = null where person_id = p.id;
  if p.npn is null then update team_applications set licensed = false, path = 'getting_licensed' where id = p.application_id; end if;
  perform licensed_step(p.id, licensed_start(p), page);
  update licensed_answers set placed_at = now(), told_at = now(), wait = false, person_id = null where user_id = p_user;
  perform team_people_say(p.id, null, page, 'step', 'Said they aren’t licensed yet, from their settings.');
  perform licensed_tell(p_user, p.team_id, p.name || ' isn’t licensed yet', 'Not licensed yet. They have their page, at ' || team_step_word(licensed_start(p)) || '. Nothing for you to do yet.', '/agent/team?tab=agents&person=' || p.id, 'licensed_new:' || p_user || ':settings');
  return jsonb_build_object('at', 'placed', 'person_id', p.id);
end $$;
-- Their Overview. It only reads: the page calls my_way_save({start}) once when it says make or start.
create or replace function public.my_way() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p team_people; w team_path; v jsonb;
begin
  if auth.uid() is null or is_ghost(auth.uid()) then return '{"on":false}'::jsonb; end if;
  p := way_person(auth.uid());
  if p.id is null then return '{"on":false}'::jsonb; end if;
  select * into w from team_path where person_id = p.id;
  if w.way is null or w.user_id is distinct from p.agent_id then
    if not way_can(p, p.agent_id) then return '{"on":false}'::jsonb; end if;
    if not way_shown(p, p.agent_id) then      -- first the email they typed, then their leader's word
      return jsonb_build_object('on', true, 'confirm', case when way_mail(p.agent_id) then 'mail' else 'leader' end, 'email', (select lower(btrim(u.email)) from profiles u where u.id = p.agent_id),
        'who', (select split_part(btrim(u.full_name), ' ', 1) from profiles u where u.id = path_leader(p.id)));
    end if;
    return jsonb_build_object('on', true, 'make', true);
  end if;
  v := recruit_view(p.id, false);
  if v -> 'me' ? 'out' then return '{"on":false}'::jsonb; end if;
  return (v - 'group' - 'news') || jsonb_build_object('on', true) || case when w.opened_at is null or not w.tz_known then '{"start":true}'::jsonb else '{}'::jsonb end;
end $$;
create or replace function public.my_way_save(p_change jsonb, p_tz text default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare ghost_ boolean := public.ghost_guard(); p team_people := way_person(auth.uid()); w team_path; z text := my_path_zone(p_tz);
begin
  if p.id is null then raise exception 'This is closed now. Open the page again.' using errcode = 'P0001', hint = 'out'; end if;
  if jsonb_typeof(p_change) is distinct from 'object' or p_change = '{}'::jsonb then raise exception 'Nothing to change' using errcode = 'P0001'; end if;
  if p_change ? 'start' then
    perform pg_advisory_xact_lock(hashtext('team_people:' || p.team_id));
    if my_way() ? 'make' then perform way_start(p.id, p.agent_id); end if;
    update team_path set opened_at = coalesce(opened_at, now()), expires_at = now() + interval '180 days', tz = coalesce(z, tz), tz_known = tz_known or z is not null where person_id = p.id and user_id = p.agent_id and way is not null;
    perform path_after(p.id, p.step);
    return my_way();
  end if;
  select * into w from team_path where person_id = p.id and user_id = p.agent_id and way is not null;
  if w.person_id is null then raise exception 'Open this page again' using errcode = 'P0001', hint = 'again'; end if;
  if p_change ? 'licensed' then raise exception 'Change that in Settings, or ask your leader' using errcode = 'P0001'; end if;
  update team_path set expires_at = greatest(expires_at, now() + interval '1 day') where person_id = p.id;
  if p_change ? 'own' then perform team_own_answer(p.id, p_change -> 'own' ->> 'key', p_change -> 'own' -> 'pick');
  elsif p_change ? 'own_undo' then perform team_own_undo(p.id, p_change ->> 'own_undo');
  else perform recruit_change(p.id, p_change, p_tz, null); end if;
  perform path_after(p.id, p.step);
  return my_way();
end $$;

-- 8. The leader's side -------------------------------------------------------------------------------------------------------------
-- Signed up for orientation by the forms bot: the day and the time on top of their page, and in an agent's bell. A leader's answer they haven't read stays.
create or replace function public.path_oriented(p_person uuid, p_when text) returns void language plpgsql security definer set search_path = public as $$
declare p team_people; txt text;
begin
  select * into p from team_people where id = p_person;
  if p.id is null or coalesce(p_when, '') !~ '^\d{4}-\d\d-\d\dT\d\d:\d\d$' then return; end if;
  txt := 'It starts ' || to_char(p_when::timestamp, 'FMDay, Mon FMDD "at" FMHH12:MI AM') || ', your time. Come all four days, Monday to Thursday.';
  update team_path set answer = jsonb_build_object('text', txt, 'by', 'Ohvara', 'at', now(), 'about', 'orientation') where person_id = p.id and answer is null;
  if p.agent_id is not null then perform notify(p.agent_id, 'my_step', 'You’re signed up for orientation', txt, '/agent/overview', false, 'orient:' || p.id || ':' || p_when, jsonb_build_object('person_id', p.id)); end if;
end $$;
create or replace function public.path_turn_link(p_lead uuid, p_person uuid) returns text language sql stable security definer set search_path = public as $$
  select case when (select role::text from profiles where id = p_lead) = 'admin' then '/admin/agents?tab=tracker&person=' else '/agent/team?tab=agents&person=' end || p_person $$;
-- Everything that waits for somebody on the team I lead. mine = it's me they wait for.
create or replace function public.my_turns() returns jsonb language sql stable security definer set search_path = public as $$
  select case when t.id is null or not coalesce((select s.paths_on from team_tracker_settings s where s.team_id = t.id), false) then '{"on":false}'::jsonb
              else jsonb_build_object('on', true, 'eterna', path_eterna(t.id), 'rows', coalesce((select jsonb_agg((r - 'leader_id') || jsonb_build_object('mine', coalesce((r ->> 'leader_id')::uuid = real_me(), false)) order by i) from jsonb_array_elements(path_turns_open(t.id)) with ordinality z(r, i)), '[]'::jsonb)) end
    from (select coalesce(team_recruit_team(), case when is_admin() then agent_team_ours() end) id) t $$;
-- "Got it", for what needs no step: a carrier's no, and a contract somebody still hasn't signed.
create or replace function public.turn_seen(p_person uuid, p_key text) returns jsonb language plpgsql security definer set search_path = public as $$
declare ghost_ boolean := public.ghost_guard(); tid uuid := team_tracker_scope();
begin
  update path_turns set seen_at = now() where person_id = p_person and team_id = tid and key = p_key and seen_at is null and (key like 'no:%' or key = 'sign');
  return my_turns();
end $$;
-- The answer to "I'm stuck" and to "Ask Marcus". It shows on their page until they tap Got it. No words = it's sorted out.
create or replace function public.turn_answer(p_person uuid, p_key text, p_text text default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare ghost_ boolean := public.ghost_guard(); tid uuid := team_tracker_scope(); p team_people; t path_turns; txt text := nullif(btrim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')), ''); who text := (select full_name from profiles where id = auth.uid());
begin
  select * into p from team_people where id = p_person and team_id = tid for update;
  if p.id is null then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  select * into t from path_turns x where x.person_id = p.id and x.key = p_key and (x.key = 'stuck' or x.key like 'need:%') for update;
  if t.person_id is null then raise exception 'That one is answered already' using errcode = 'P0001', hint = 'done'; end if;
  if char_length(txt) > 300 then raise exception 'Keep it under 300 letters' using errcode = 'P0001'; end if;
  if txt ~* 'pass\s*word|passcode|\mpw\M|\mpin\M\s*[:=]' then raise exception 'Don’t put a password here. Call or text it to them.' using errcode = 'P0001'; end if;
  if txt is not null then
    update team_path set answer = jsonb_build_object('text', txt, 'by', split_part(btrim(who), ' ', 1), 'at', now(), 'about', t.key, 'note', t.note) where person_id = p.id;
    if p.agent_id is not null then perform notify(p.agent_id, 'my_step', split_part(btrim(who), ' ', 1) || ' answered you', txt, '/agent/overview', false, 'answer:' || p.id || ':' || extract(epoch from now())::bigint, jsonb_build_object('person_id', p.id)); end if;
  end if;
  perform team_people_say(p.id, auth.uid(), who, 'note', case when txt is null then 'Sorted it out: ' else 'Answered: ' || txt || '. It was: ' end || path_turn_words(t.key, t.note, p.name));
  if t.key = 'stuck' then update team_people set blocker = null, updated_at = now() where id = p.id; else delete from path_turns where person_id = p.id and key = t.key; end if;
  perform path_turns_sync(p.id);
  return my_turns();
end $$;
-- "Is this Lee?" An account came in on a line that knows more than they typed. Yes = it's theirs, and their steps open. No = they get a line of their own.
create or replace function public.turn_who(p_person uuid, p_yes boolean) returns jsonb language plpgsql security definer set search_path = public as $$
declare ghost_ boolean := public.ghost_guard(); tid uuid := team_tracker_scope(); p team_people; u profiles; who text := (select full_name from profiles where id = auth.uid());
begin
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));
  select * into p from team_people where id = p_person and team_id = tid for update;
  if p.agent_id is null or not exists (select 1 from path_turns t where t.person_id = p.id and t.key = 'who') then raise exception 'That one is answered already' using errcode = 'P0001', hint = 'done'; end if;
  select * into u from profiles where id = p.agent_id;
  if coalesce(p_yes, true) then
    perform team_people_say(p.id, auth.uid(), who, 'note', 'Said it’s them, with ' || lower(btrim(u.email)));
    update team_people set brought = '{}', updated_at = now() where id = p.id;
    perform way_start(p.id, u.id);
    perform notify(u.id, 'my_step', 'Your steps are open', split_part(btrim(who), ' ', 1) || ' said it’s you. See what’s next.', '/agent/overview', false, 'way_who:' || p.id, jsonb_build_object('person_id', p.id));
  else
    perform team_people_say(p.id, auth.uid(), who, 'note', 'Said ' || lower(btrim(u.email)) || ' is somebody else');
    update team_people set agent_id = null, not_same = array_append(not_same, u.id), updated_at = now() where id = p.id;
    perform licensed_let_go(p.id, u.id);
    perform team_people_sync(tid);
  end if;
  perform path_turns_sync(p.id);
  return my_turns();
end $$;
-- "What new people need" (src/lib/need1300.js, needBad says the same).
create or replace function public.team_need_rules(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare ghost_ boolean := public.ghost_guard(); tid uuid := team_tracker_scope(); k text; v text; r jsonb; kind text;
begin
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'Nothing to save' using errcode = 'P0001'; end if;
  insert into team_tracker_settings (team_id) values (tid) on conflict do nothing;
  select coalesce(rules -> 'need', '{}'::jsonb) into r from team_tracker_settings where team_id = tid for update;
  for k, v in select key, btrim(coalesce(value, '')) from jsonb_each_text(p) loop
    kind := path_need_kinds() -> k ->> 0;
    if kind is null then continue; end if;
    if v <> '' and kind = 'link' and (v !~ '^https://[^\s"<>]{4,}$' or char_length(v) > 308) then raise exception 'A link starts with https://' using errcode = 'P0001', hint = k; end if;
    if v <> '' and kind = 'text' and char_length(v) > 160 then raise exception 'That’s too long' using errcode = 'P0001', hint = k; end if;
    if v ~* 'pass\s*word|passcode|\mpw\M|\mpin\M\s*[:=]' and kind = 'text' then raise exception 'Only who gives them the login. Never the login itself.' using errcode = 'P0001', hint = k; end if;
    r := case when v = '' then r - k else r || jsonb_build_object(k, v) end;
  end loop;
  update team_tracker_settings set rules = rules || jsonb_build_object('need', r), updated_at = now(), updated_by = auth.uid() where team_id = tid;
  return jsonb_build_object('ok', true);
end $$;
-- Every ten minutes, from my_path_kick(). A contract nobody signs gets old without anything happening, so it's looked at here.
-- And one email a day to a leader: what's new for them and still open after three hours. What was in it isn't in the next one.
create or replace function public.path_turns_tick(p_now timestamptz default now()) returns int language plpgsql security definer set search_path = public as $$
declare x record; l uuid; z text; k text; lines text[]; who int; one text; n int := 0;
begin
  for x in select p.id from team_people p join team_path w on w.person_id = p.id and w.auto_at is not null where p.out is null and p.carriers @> '[{"status":"Sent to Producer"}]' loop
    begin perform path_turns_sync(x.id); exception when others then raise warning 'path_turns_tick %: %', x.id, sqlerrm; end;
  end loop;
  for l in select distinct q.lead from (select path_leader(t.person_id) lead from path_turns t where t.seen_at is null and t.mailed_at is null and t.told_at < p_now - interval '3 hours') q where q.lead is not null loop
    begin
      z := notify_tz(l); k := 'turn_mail:' || l || ':' || (p_now at time zone z)::date;
      if extract(hour from p_now at time zone z) not between 9 and 18 or not coalesce(notify_email_on(l, 'leader_turn'), false) or notify_muted(l, 'leader_turn') or exists (select 1 from notification_emails where dedupe_key = k)
         or exists (select 1 from profiles u where u.id = l and (u.is_demo or nullif(btrim(u.email), '') is null or u.deleted_at is not null or not coalesce(u.is_active, true))) then continue; end if;
      select array_agg(y.words || '.' order by y.rank, y.since, y.key), count(distinct y.person_id), min(split_part(btrim(y.name), ' ', 1)) into lines, who, one
        from (select t.person_id, t.key, t.since, path_turn_rank(t.key) rank, path_turn_words(t.key, t.note, p.name) words, p.name from path_turns t join team_people p on p.id = t.person_id and p.out is null
               where t.seen_at is null and t.mailed_at is null and t.told_at < p_now - interval '3 hours' and path_leader(t.person_id) = l) y;
      if who is null or who = 0 then continue; end if;
      insert into notification_emails (profile_id, type, dedupe_key, subject, body, link, send_after)
      values (l, 'leader_turn', k, case when who = 1 then one || ' is waiting for you' else who || ' people are waiting for you' end,
              array_to_string(lines[1:12], E'\n') || case when cardinality(lines) > 12 then E'\nAnd ' || (cardinality(lines) - 12) || ' more.' else '' end || E'\nFrom Ohvara, because they’re on your team.',
              case when (select role::text from profiles where id = l) = 'admin' then '/admin/agents?tab=tracker' else '/agent/team?tab=agents' end, p_now) on conflict (dedupe_key) do nothing;
      update path_turns t set mailed_at = p_now where t.seen_at is null and t.mailed_at is null and t.told_at < p_now - interval '3 hours' and path_leader(t.person_id) = l;
      n := n + 1;
    exception when others then raise warning 'path_turns_tick mail %: %', l, sqlerrm; end;
  end loop;
  return n;
end $$;

-- 9. Their page goes out by itself -------------------------------------------------------------------------------------------------
-- Tells the server function there's something to send. It looks by itself every ten minutes too, so a lost call only means a few minutes.
create or replace function public.path_post() returns void language plpgsql security definer set search_path = public as $$
begin perform fulfillment_cron_post('recruit-path', jsonb_build_object('action', 'pages')); exception when others then raise warning 'path_post: %', sqlerrm; end $$;
-- Only to an address that's theirs: an emailed invite, Google or Apple. The others get "Confirm your email", and that one says where their page is.
create or replace function public.page_want(p_person uuid) returns void language plpgsql security definer set search_path = public as $$
declare w team_path;
begin
  select * into w from team_path where person_id = p_person for update;
  if w.person_id is null or w.sent_at is not null or w.page_due is not null or not w.reminders then return; end if;
  update team_path set auto_at = coalesce(auto_at, now()) where person_id = p_person;
  if w.user_id is not null and (licensed_unproven(w.user_id) or exists (select 1 from profiles u where u.id = w.user_id and u.email_confirm_pending)) then return; end if;
  update team_path set page_due = now() where person_id = p_person;
  perform path_post();
end $$;
create or replace function public.path_due_list() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('person_id', z.person_id, 'kind', z.kind) order by z.due), '[]'::jsonb) from (
    select w.person_id, 'page' kind, w.page_due due from team_path w where w.page_due <= now()
    union all select w.person_id, 'mail', (w.mail_ask ->> 'due')::timestamptz from team_path w where w.mail_ask ? 'due' and (w.mail_ask ->> 'due')::timestamptz <= now() order by 3 limit 20) z $$;
-- One to send, with its link. Null = somebody else has it, or it isn't wanted anymore.
create or replace function public.path_due_take(p_person uuid, p_kind text) returns jsonb language plpgsql security definer set search_path = public as $$
declare w team_path; p team_people; raw text := encode(extensions.gen_random_bytes(32), 'hex'); base jsonb; n int; today text;
begin
  select * into w from team_path where person_id = p_person for update;
  select * into p from team_people where id = p_person;
  if w.person_id is null then return null; end if;
  base := jsonb_build_object('person_id', p.id, 'stop', w.stop_code, 'name', p.name);
  if p_kind = 'page' then
    if w.page_due is null or w.page_due > now() then return null; end if;
    update team_path set page_due = null where person_id = p.id;
    if team_path_shut(p) or not w.reminders or not exists (select 1 from team_tracker_settings s where s.team_id = w.team_id and s.paths_on) then return null; end if;
    if w.way = 'new' then      -- somebody licensed: it opens their own account
      if p.agent_id is distinct from w.user_id and p.agent_id is not null then return null; end if;
      insert into recruit_links (hash, person_id, how, expires_at) values (recruit_hash(raw), p.id, 'agent', now() + interval '7 days');
      return base || jsonb_build_object('mail', 'agent', 'link', raw, 'email', coalesce((select lower(btrim(u.email)) from auth.users u where u.id = w.user_id), w.email),
        'me', my_path_me(p.id) || jsonb_build_object('auto', true, 'pass', recruit_has_pass(p.id) and not licensed_unproven(w.user_id), 'sign_in', coalesce((select lower(btrim(u.email)) from auth.users u where u.id = w.user_id), w.email)));
    end if;
    if p.agent_id is not null then return null; end if;
    return base || jsonb_build_object('mail', case when w.sent_at is null then 'page' else 'again' end, 'link', recruit_link_new(p.id, 'mail', null), 'email', w.email, 'me', my_path_me(p.id) || jsonb_build_object('auto', true, 'sign_in', w.email));
  elsif p_kind = 'mail' then
    if not coalesce(w.mail_ask ? 'due', false) or (w.mail_ask ->> 'due')::timestamptz > now() then return null; end if;
    today := to_char(now() at time zone w.tz, 'YYYY-MM-DD'); n := case when w.mail_ask ->> 'day' = today then coalesce((w.mail_ask ->> 'n')::int, 0) else 0 end;
    if team_path_shut(p) then update team_path set mail_ask = null where person_id = p.id; return null; end if;
    update team_path set mail_ask = jsonb_build_object('email', w.mail_ask ->> 'email', 'hash', recruit_hash(raw), 'at', now(), 'day', today, 'n', n + 1) where person_id = p.id;
    return base || jsonb_build_object('mail', 'confirm', 'link', raw, 'email', w.mail_ask ->> 'email',
      'me', my_path_me(p.id) || jsonb_build_object('sign_in', coalesce((select lower(btrim(u.email)) from auth.users u where u.id = w.user_id), w.email), 'eterna', path_eterna(w.team_id)));
  end if;
  return null;
end $$;
create or replace function public.path_due_done(p_person uuid, p_kind text, p_ok boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_kind = 'page' then
    if p_ok then
      update team_path set sent_at = now(), mail_at = now(), mails = mails || jsonb_build_object('page', now()) where person_id = p_person;
      perform team_people_say(p_person, null, 'Ohvara', 'step', 'Their page went out by email');
    else update team_path set page_due = case when auto_at > now() - interval '1 day' then now() + interval '15 minutes' end where person_id = p_person; end if;      -- a day of trying, then their leader sees it wasn't sent
  elsif not p_ok then update team_path set mail_ask = case when coalesce((mail_ask ->> 'n')::int, 0) < 5 then (mail_ask - 'hash') || jsonb_build_object('due', now() + interval '15 minutes') else mail_ask - 'hash' end where person_id = p_person and not mail_ask ? 'ok';
  end if;
end $$;
-- The insurance email isn't the one they sign in with: a link there shows it's theirs. Then Eterna and Ohvara know it's the same person. It never signs anybody in.
create or replace function public.path_mail_want(p_person uuid) returns void language plpgsql security definer set search_path = public as $$
declare w team_path; em text; today text;
begin
  select * into w from team_path where person_id = p_person for update;
  em := lower(btrim(coalesce(w.info ->> 'email', ''))); today := to_char(now() at time zone w.tz, 'YYYY-MM-DD');
  if em = '' or em = lower(w.email) or em = w.mail_ok or w.info_by ? 'email' then update team_path set mail_ask = null where person_id = p_person and mail_ask is not null and not mail_ask ? 'ok'; return; end if;
  if w.mail_ask ->> 'email' = em or (w.mail_ask ->> 'day' = today and coalesce((w.mail_ask ->> 'n')::int, 0) >= 5) then return; end if;
  update team_path set mail_ask = jsonb_strip_nulls(jsonb_build_object('email', em, 'due', now(), 'day', w.mail_ask ->> 'day', 'n', w.mail_ask -> 'n')) where person_id = p_person;
  perform path_post();
end $$;
create or replace function public.path_mail_ok(p_raw text) returns jsonb language plpgsql security definer set search_path = public as $$
declare w team_path;
begin
  select * into w from team_path where mail_ask ->> 'hash' = recruit_hash(p_raw) for update;
  if w.person_id is null or (w.mail_ask ->> 'at')::timestamptz < now() - interval '14 days' then return jsonb_build_object('ok', false); end if;
  if not w.mail_ask ? 'ok' then
    update team_path set mail_ok = w.mail_ask ->> 'email', mail_ask = w.mail_ask || jsonb_build_object('ok', now()) where person_id = w.person_id;
    perform team_people_say(w.person_id, null, split_part(btrim((select name from team_people where id = w.person_id)), ' ', 1) || ' (their page)', 'note', 'Confirmed their insurance email');
  end if;
  return jsonb_build_object('ok', true, 'email', w.mail_ask ->> 'email');
end $$;
-- "Confirm your email" goes to an address somebody typed. If there's a page behind it, that one email says so too, so they don't get two (_shared/confirmEmail.ts).
create or replace function public.path_confirm_words(p_user uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('page', true, 'team', t.name, 'licensed', path_licensed(p)) from team_path w join team_people p on p.id = w.person_id join agent_teams t on t.id = w.team_id
                     join team_tracker_settings s on s.team_id = w.team_id and s.paths_on where w.user_id = p_user and not team_path_shut(p)),
                  (select jsonb_build_object('wait', true, 'team', t.name) from licensed_answers l join agent_teams t on t.id = l.team_id join team_tracker_settings s on s.team_id = l.team_id and s.paths_on where l.user_id = p_user and l.wait)) $$;
-- Is this link the signed-in person's own? prove = yes, and opening it shows the email is theirs. in = yes, and there's nothing left to do with it. null = somebody else's.
create or replace function public.link_own(p_raw text, p_user uuid) returns text language sql stable security definer set search_path = public as $$
  select case when l.used_at is null and l.expires_at > now() and l.how in ('email', 'again', 'mail', 'agent') and (w.unproven or licensed_unproven(p_user) or exists (select 1 from profiles u where u.id = p_user and u.email_confirm_pending)) then 'prove' else 'in' end
    from recruit_links l join team_path w on w.person_id = l.person_id where l.hash = recruit_hash(p_raw) and w.user_id = p_user $$;
-- The address is shown to be theirs, whichever link did it.
create or replace function public.path_proven() returns trigger language plpgsql security definer set search_path = public as $$
begin update team_path set unproven = false where user_id = new.id and unproven; return null; end $$;
drop trigger if exists path_proven on public.profiles;
create trigger path_proven after update of email_confirm_pending on public.profiles for each row when (old.email_confirm_pending and not new.email_confirm_pending) execute function public.path_proven();
-- Somebody on a line that knows more than they typed: now it's their leader's turn to say it's them.
create or replace function public.path_proven_who() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin perform path_turns_sync(p.id) from team_people p where p.agent_id = new.user_id; exception when others then raise warning 'path_proven_who %: %', new.user_id, sqlerrm; end;
  return null;
end $$;
drop trigger if exists path_proven_who on public.licensed_answers;
create constraint trigger path_proven_who after update on public.licensed_answers deferrable initially deferred for each row when (new.proven and not old.proven) execute function public.path_proven_who();

-- 10. A leader's link on the website -----------------------------------------------------------------------------------------------
-- licensed_private(), for somebody who only typed an email and a phone: does this line know more than that?
create or replace function public.link_private(p team_people, p_em text, p_ph text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p.npn is not null or (p.phone is not null and sms_e164(p.phone) is distinct from p_ph) or exists (select 1 from unnest(p.sender_keys) k where k is distinct from p_ph) or exists (select 1 from unnest(team_people_emails(p)) e where e <> p_em)
       or cardinality(coalesce(p.states, '{}')) > 0 or cardinality(coalesce(p.training, '{}')) > 0 or p.program is not null or p.course_pct is not null or p.blocker is not null or p.check_at is not null or p.eterna is not null or p.stats is not null
       or coalesce(p.carriers, '[]') <> '[]'::jsonb or coalesce(p.done, '{}') <> '{}'::jsonb or coalesce(p.dates, '{}') - 'live_at' <> '{}'::jsonb or p.application_id is not null or p.agent_id is not null
       or exists (select 1 from team_path_files f where f.person_id = p.id) or exists (select 1 from recruit_checkins c where c.person_id = p.id) or exists (select 1 from team_own_asks q where q.person_id = p.id and q.said_at is not null)
       or exists (select 1 from team_path w where w.person_id = p.id), true) $$;
-- After the form. was = their line before this (or the new one). screen = it opens right there · mail = it comes by email · account = they have a sign-in ·
-- check = somebody we know, with an email we don't: the leader looks first. Only 'screen' and 'mail' made a page.
create or replace function public.link_page(p_was team_people, p_person uuid, p_known boolean, p_em text, p_ph text, p_path text, p_lead uuid, p_alone boolean) returns jsonb language plpgsql security definer set search_path = public as $$
declare p team_people; w team_path; raw text; priv boolean;
begin
  if coalesce(current_setting('p1300.page', true), '') = '' or p_path not in ('licensed', 'getting_licensed') or p_alone then return '{}'::jsonb; end if;
  select * into w from team_path where person_id = p_person for update;
  select * into p from team_people where id = p_person for update;
  if not exists (select 1 from team_tracker_settings s where s.team_id = p.team_id and s.paths_on) then return '{}'::jsonb; end if;
  if p.agent_id is not null or p.step = 'selling' then return jsonb_build_object('page', 'account'); end if;
  if exists (select 1 from profiles u where lower(btrim(u.email)) = p_em and u.deleted_at is null and u.id is distinct from w.user_id and not (u.role::text = 'recruit' and not exists (select 1 from team_path x where x.user_id = u.id))) then return jsonb_build_object('page', 'account'); end if;
  priv := p_known and link_private(p_was, p_em, p_ph);
  if priv and not licensed_known(p_was, p_em) then return jsonb_build_object('page', 'check'); end if;
  if w.person_id is not null and (w.email <> p_em or w.user_id is not null or w.opened_at is not null or w.sent_at is not null) then
    if w.email <> p_em then return jsonb_build_object('page', 'check'); end if;
    -- they had it already: a new link, once a day at most
    if coalesce(w.mail_at, '-infinity') < now() - interval '20 hours' then update team_path set page_due = now(), auto_at = coalesce(auto_at, now()), expires_at = greatest(expires_at, now() + interval '180 days') where person_id = p.id; perform path_post(); end if;
    return jsonb_build_object('page', 'mail');
  end if;
  if w.person_id is null then
    insert into team_path (person_id, team_id, token, email, made_by, way, licensed_at, hello_at, auto_at, page_due, unproven)
    values (p.id, p.team_id, encode(extensions.gen_random_bytes(32), 'hex'), p_em, p_lead, case when p_path = 'licensed' then 'new' end, case when p_path = 'licensed' then now() end, case when p_path = 'licensed' then now() end, now(), now(), true);
  else update team_path set way = case when p_path = 'licensed' then 'new' end, licensed_at = case when p_path = 'licensed' then coalesce(licensed_at, now()) end, auto_at = now(), page_due = now(), unproven = true where person_id = p.id;
  end if;
  perform path_post();
  -- only a brand-new address opens right there. One that has a sign-in already, with us or anywhere on here, has to show it's theirs first
  if priv or current_setting('p1300.page', true) = 'mail' or exists (select 1 from auth.users a where lower(a.email) = p_em) then return jsonb_build_object('page', 'mail'); end if;
  raw := encode(extensions.gen_random_bytes(32), 'hex');
  insert into recruit_links (hash, person_id, how, expires_at) values (recruit_hash(raw), p.id, 'screen', now() + interval '2 hours');
  return jsonb_build_object('page', 'screen', 'raw', raw);
exception when others then raise warning 'link_page %: %', p_person, sqlerrm; return '{}'::jsonb; end $$;
-- What team-apply calls. p_screen false = many from one place (a room full of people, or somebody filling in form after form): their page only comes by email.
create or replace function public.leader_link_start(p jsonb, p_screen boolean default true) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  perform set_config('p1300.page', case when p_screen then 'screen' else 'mail' end, true);
  r := leader_link_apply(p ->> 'slug', p ->> 'first', p ->> 'last', p ->> 'email', p ->> 'phone', p ->> 'state', (p ->> 'licensed')::boolean, p ->> 'years', p ->> 'note', p ->> 'path', (p ->> 'course_start')::date);
  perform set_config('p1300.page', '', true);
  return r;
end $$;
-- Somebody licensed opened it: they're an agent on that team from here on, the same as with the team's own sign-up link.
create or replace function public.way_open(p_person uuid, p_user uuid, p_terms text default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare w team_path; p team_people; u profiles; ok boolean := coalesce(length(p_terms), 0) between 6 and 20;
begin
  select * into w from team_path where person_id = p_person for update;
  select * into p from team_people where id = p_person for update;
  select * into u from profiles where id = p_user for update;
  if w.way is distinct from 'new' or w.user_id is distinct from p_user or p.agent_id is not null then return '{}'::jsonb; end if;
  if u.role::text <> 'recruit' or not u.is_active or u.deleted_at is not null or team_path_shut(p) then raise exception 'Ask your leader for a new link' using errcode = 'P0001'; end if;
  perform licensed_role(p_user, 'agent');
  update profiles set full_name = case when btrim(coalesce(full_name, '')) in ('', 'New user') then p.name else full_name end, phone = coalesce(phone, p.phone), npn = coalesce(nullif(btrim(npn), ''), path_npn(p)),
         terms_version = case when terms_accepted_at is null and ok then p_terms else terms_version end, terms_accepted_at = case when terms_accepted_at is null and ok then now() else terms_accepted_at end where id = p_user;
  update team_people set agent_id = p_user, updated_at = now() where id = p.id;
  perform agent_team_put(p_user, p.team_id, 'link', coalesce(w.made_by, path_leader(p.id)));
  perform team_people_say(p.id, null, split_part(btrim(p.name), ' ', 1) || ' (their page)', 'step', 'Opened their page. Said they’re licensed');
  return jsonb_build_object('agent', true);
end $$;
-- Once a link opened an account (recruit-path, enter). From the screen right after the form, nobody has shown the email is theirs yet.
create or replace function public.link_opened(p_person uuid, p_user uuid, p_raw text, p_terms text default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare w team_path; k recruit_links; app uuid;
begin
  select * into k from recruit_links where hash = recruit_hash(p_raw) and person_id = p_person;
  select * into w from team_path where person_id = p_person for update;
  if k.hash is null or w.user_id is distinct from p_user or not (k.how = 'screen' or w.way = 'new') then return '{}'::jsonb; end if;
  if not exists (select 1 from licensed_answers where user_id = p_user) then
    select application_id into app from team_people where id = p_person;
    perform licensed_set(p_user, coalesce(w.way = 'new', false), 'link', k.how = 'screen');
    update licensed_answers set team_id = w.team_id, invited_by = w.made_by, application_id = app, proven = k.how <> 'screen', placed_at = now(), told_at = now() where user_id = p_user;
    if k.how = 'screen' then update profiles set email_confirm_pending = true where id = p_user; end if;
  end if;
  perform way_open(p_person, p_user, p_terms);
  return case when w.way = 'new' then jsonb_build_object('agent', true, 'ask', not recruit_has_pass(p_person)) else '{}'::jsonb end;      -- ask = they still have to pick a password
end $$;

-- 11. Small changes to what's there. Each one is looked for first: if it reads another way by now, nothing is saved at all ---------------
create temp table p1300 on commit drop as select fn, replace(was, E'\r', '') was, replace(now, E'\r', '') now, times, k from (values
    ('public.my_path_me(uuid)', 'id = coalesce(p.handler, w.made_by, t.leader_id);',
      'id = path_leader(p.id);', 1, 1),
    ('public.my_path_me(uuid)', '''has_carriers'', jsonb_array_length(coalesce(p.carriers, ''[]''::jsonb)) > 0,',
      '''has_carriers'', jsonb_array_length(coalesce(p.carriers, ''[]''::jsonb)) > 0, ''carriers'', path_carriers(p.carriers), ''read_at'', coalesce((p.eterna_seen ->> ''contracting'')::timestamptz, p.imported_at), ''flow'', w.auto_at is not null, ''turns'', path_turns_json(p.id), ''turn_who'', coalesce(lead, ''Your leader''),', 1, 2),
    ('public.recruit_view(uuid,boolean)', 'x.id = coalesce(p.handler, w.made_by, (select leader_id from agent_teams where id = w.team_id));',
      'x.id = path_leader(p.id);', 1, 3),
    ('public.recruit_view(uuid,boolean)', '''leader_phone'', l.phone,',
      '''leader_phone'', case when (p_leader or not path_held(w)) and (l.id in (p.handler, w.made_by) or l.id in (select team_leaders(p.team_id))) then l.phone end,', 1, 4),
    ('public.recruit_view(uuid,boolean)', '''hello'', w.hello_at is null,',
      '''hello'', w.hello_at is null, ''answer'', w.answer, ''first_call'', path_first_call(p.id), ''way'', w.way, ''sign_in'', coalesce((select lower(btrim(x.email)) from profiles x where x.id = w.user_id), w.email), ''held'', path_held(w), ''mail_ok'', w.mail_ok, ''mail_wait'', case when w.mail_ask is not null and not w.mail_ask ? ''ok'' then w.mail_ask ->> ''email'' end, ''agreed'', w.agreed_at is not null,', 1, 5),
    ('public.recruit_view(uuid,boolean)', '''lead_states'', s.rules -> ''states'')),',
      '''lead_states'', s.rules -> ''states'')) || path_rules(w, s.rules, p_leader),', 1, 6),
    ('public.recruit_view(uuid,boolean)', 'where x.team_id = w.team_id and x.person_id <> w.person_id and x.course is not null',
      'where (p_leader or not path_held(w)) and x.team_id = w.team_id and x.person_id <> w.person_id and x.course is not null', 1, 7),
    ('public.recruit_view(uuid,boolean)', 'from (select * from team_news where team_id = w.team_id and recruits',
      'from (select * from team_news where (p_leader or not path_held(w)) and team_id = w.team_id and recruits', 1, 8),
    ('public.my_path_view(text,text)', '  me := my_path_me(w.person_id);',
      '  me := my_path_me(w.person_id) - ''{carriers,read_at,flow,turns,turn_who,held}''::text[];      -- P1300: this one opens without signing in', 1, 9),
    ('public.recruit_change(uuid,jsonb,text,text)', 'when ''dialpad'' then ''crm'' else c ->> ''done'' end',
      'when ''dialpad'' then ''crm'' when ''lessons'' then ''prework'' else c ->> ''done'' end', 1, 10),
    ('public.recruit_change(uuid,jsonb,text,text)', 'if p_by is not null and (c ? ''agree'' or',
      'if p_by is not null and (c ?| ''{signed,ask,remind,answer,mail_again,unstuck}''::text[] or c ? ''agree'' or', 1, 11),
    ('public.recruit_change(uuid,jsonb,text,text)', '    update team_path set info = w.info, info_by = w.info_by, agreed_at = w.agreed_at, agreed_words = w.agreed_words, done = w.done where person_id = p.id;',
      '    update team_path set info = w.info, info_by = w.info_by, agreed_at = w.agreed_at, agreed_words = w.agreed_words, done = w.done where person_id = p.id;
    if p_by is null and c ? ''info'' and add_ ? ''email'' then perform path_mail_want(p.id); end if;   -- P1300', 1, 12),
    ('public.recruit_change(uuid,jsonb,text,text)', '  if c ? ''forms'' then perform forms_say(p.id, c -> ''forms'', c ->> ''words''); end if;   -- P1239',
      '  if c ? ''forms'' then perform forms_say(p.id, c -> ''forms'', c ->> ''words''); end if;   -- P1239
  if c ?| ''{signed,ask,remind,answer,states,mail_again,unstuck}''::text[] or c -> ''info'' ? ''npn'' then perform path_say(p.id, c, page, today); end if;   -- P1300', 1, 13),
    ('public.my_path_save(text,jsonb,text)', '"academy_exam":["Pass the Academy exam, 80%+"],"expectations"',
      '"academy_exam":["Pass the Academy exam, 80%+"],"prework":["Finish Academy pre-work"],"expectations"', 1, 14),
    ('public.recruit_save(jsonb,text)', 'declare w team_path := recruit_row();',
      'declare w team_path := recruit_row(); st text := (select step from team_people where id = w.person_id);', 1, 15),
    ('public.recruit_save(jsonb,text)', 'return recruit_view(w.person_id, false);',
      'perform path_after(w.person_id, st); return recruit_view(w.person_id, false);', 3, 16),
    ('public.my_path_save(text,jsonb,text)', 'p.blocker := stamp || jsonb_build_object(''note'', left(v, 120));',
      'p.blocker := stamp || jsonb_build_object(''note'', left(v, 120)) || case when p.blocker ->> ''by'' like ''%(their page)'' and (p.blocker ->> ''at'')::timestamptz > now() - interval ''1 hour'' then jsonb_build_object(''at'', p.blocker -> ''at'') else ''{}''::jsonb end;', 1, 17),
    ('public.team_own_apply(uuid,jsonb,text)', 'p.blocker := case when v is not null then stamp || jsonb_build_object(''note'', v) end;',
      'p.blocker := case when v is not null then stamp || jsonb_build_object(''note'', v) || case when p.blocker ->> ''by'' like ''%(their page)'' and (p.blocker ->> ''at'')::timestamptz > now() - interval ''1 hour'' then jsonb_build_object(''at'', p.blocker -> ''at'') else ''{}''::jsonb end end;', 1, 18),
    ('public.team_own_apply(uuid,jsonb,text)', '"mocks":["Pass 8 mock calls"]}''',
      '"mocks":["Pass 8 mock calls"],"prework":["Finish Academy pre-work"]}''', 1, 19),
    ('public.team_own_apply(uuid,jsonb,text)', 'p.carriers := (select jsonb_agg(case when x ->> ''name'' = c -> ''carrier'' ->> ''name'' then jsonb_build_object(''name'', x ->> ''name'', ''status'', ''Sent to Carrier'', ''at'', today, ''src'', ''self'', ''by'', page, ''on'', today) else x end order by i) from jsonb_array_elements(p.carriers) with ordinality z(x, i));',
      'p.carriers := contract_sign(p.carriers, c -> ''carrier'' ->> ''name'', true, today, page, path_eterna(p.team_id));', 1, 20),
    ('public.team_own_facts(jsonb,team_people)', 'and c ->> ''status'' = f -> ''carrier'' ->> ''status''))',
      'and c ->> ''status'' = f -> ''carrier'' ->> ''status'' and not coalesce(left(c ->> ''signed'', 10)::date > current_date - 7, false)))', 1, 21),
    ('public.team_own_answer(uuid,text,jsonb)', '"mocks":"All 8"}',
      '"mocks":"All 8","prework":"I finished them"}', 1, 22),
    ('public.team_own_data(uuid)', '''done'', coalesce((select jsonb_object_agg(w.person_id, w.done) from team_path w where w.team_id = p_team), ''{}''::jsonb),',
      '''done'', coalesce((select jsonb_object_agg(w.person_id, w.done) from team_path w where w.team_id = p_team), ''{}''::jsonb),
      ''turns'', path_turns_open(p_team),
      ''extra'', coalesce((select jsonb_object_agg(w.person_id, jsonb_build_object(''flow'', true, ''way'', w.way, ''past_carriers'', recruit_old_contracts(w), ''path'', case when w.licensed_at is not null then ''licensed'' else coalesce(a.path, case when not p.dates ? ''course_start'' and (p.npn is not null or (team_step_no(p.step) >= 7 and not p.dates ? ''exam_result'')) then ''licensed'' end) end)) from team_path w join team_people p on p.id = w.person_id left join team_applications a on a.id = p.application_id where w.team_id = p_team and w.auto_at is not null), ''{}''::jsonb),', 1, 23),
    ('public.team_paths_json(uuid)', 'case when p.npn is not null and not p.dates ? ''course_start'' then ''licensed'' end',
      'case when not p.dates ? ''course_start'' and (p.npn is not null or (team_step_no(p.step) >= 7 and not p.dates ? ''exam_result'')) then ''licensed'' end', 1, 24),
    ('public.my_path_me(uuid)', 'case when p.npn is not null and not p.dates ? ''course_start'' then ''licensed'' end',
      'case when not p.dates ? ''course_start'' and (p.npn is not null or (team_step_no(p.step) >= 7 and not p.dates ? ''exam_result'')) then ''licensed'' end', 1, 25),
    ('public.team_paths_json(uuid)', 'jsonb_build_object(''agent_now'', true, ''agent_pass'', recruit_has_pass(p.id))',
      'jsonb_build_object(''agent_now'', true, ''agent_pass'', recruit_has_pass(p.id), ''way'', w.way, ''first_call'', case when w.way is not null and p.step <> ''selling'' then path_first_call(p.id) end)', 1, 26),
    ('public.team_paths_json(uuid)', 'else ''{}''::jsonb end || jsonb_build_object(',
      'else ''{}''::jsonb end || case when w.mail_ok is not null then jsonb_build_object(''mail_ok'', w.mail_ok) else ''{}''::jsonb end || jsonb_build_object(', 1, 27),
    ('public.team_tracker()', '''rules'', coalesce(s.rules, ''{}''::jsonb),',
      '''rules'', path_team_rules(tid, s.rules),', 1, 28),
    ('public.team_ai_tick_data()', '''rules'', coalesce((select rules from team_tracker_settings where team_id = t.team_id), ''{}''::jsonb),',
      '''rules'', path_team_rules(t.team_id, (select rules from team_tracker_settings where team_id = t.team_id)),', 1, 29),
    ('public.my_next_step()', '''rules'', coalesce((select s.rules from team_tracker_settings s where s.team_id = p.team_id), ''{}''::jsonb))',
      '''rules'', path_team_rules(p.team_id, (select s.rules from team_tracker_settings s where s.team_id = p.team_id)))', 1, 30),
    ('public.my_path_mail_list(timestamptz)', 'and p.agent_id is null and not team_path_shut(p)',
      'and (p.agent_id is null or (p.agent_id = w.user_id and w.way is not null and w.auto_at is not null and not path_sold(p.id))) and not path_held(w) and w.page_due is null and not team_path_shut(p)', 1, 31),
    ('public.my_path_mail_list(timestamptz)', '''me'', my_path_me(w.person_id) || jsonb_build_object(''pace'', w.pace,',
      '''me'', my_path_me(w.person_id) || jsonb_build_object(''pace'', w.pace, ''agent'', p.agent_id is not null,', 1, 32),
    ('public.my_path_mail_list(timestamptz)', '''rules'', s.rules,',
      '''rules'', path_team_rules(w.team_id, s.rules),', 1, 33),
    ('public.my_path_kick()', '  perform my_path_quiet();',
      '  perform my_path_quiet();
  begin perform path_turns_tick(); exception when others then raise warning ''path_turns_tick: %'', sqlerrm; end;   -- P1300', 1, 34),
    ('public.my_path_kick()', 'if my_path_mail_list() <> ''[]''::jsonb then',
      'if my_path_mail_list() <> ''[]''::jsonb or path_due_list() <> ''[]''::jsonb then', 1, 35),
    ('public.team_path_make(uuid,text,boolean)', 'insert into team_path (person_id, team_id, token, email, made_by) values (p.id, tid, encode(extensions.gen_random_bytes(32), ''hex''), em, auth.uid())',
      'insert into team_path (person_id, team_id, token, email, made_by, auto_at) values (p.id, tid, encode(extensions.gen_random_bytes(32), ''hex''), em, auth.uid(), now())', 1, 36),
    ('public.team_path_make(uuid,text,boolean)', 'made_at = now(), sent_at = null, opened_at = null,',
      'made_at = now(), sent_at = null, opened_at = null, page_due = null, unproven = unproven and email = em,', 1, 37),
    ('public.team_path_sent(uuid)', 'update team_path set sent_at = now(),',
      'update team_path set auto_at = coalesce(auto_at, now()), page_due = null, sent_at = now(),', 1, 38),
    ('public.team_people_json(uuid)', '''guess'', p.confirmed_at is null and p.imported_at is null and p.application_id is null and p.step in (''studying'', ''contracting'') and p.done = ''{}''::jsonb',
      '''guess'', p.confirmed_at is null and p.imported_at is null and p.application_id is null and p.step in (''studying'', ''contracting'') and p.done = ''{}''::jsonb and not exists (select 1 from team_path g where g.person_id = p.id and g.auto_at is not null)', 1, 39),
    ('public.team_own_reach(team_people)', '''opened_at'', w.opened_at)',
      '''opened_at'', w.opened_at, ''sent_at'', case when p.agent_id is null or w.way is not null then w.sent_at end)', 1, 40),
    ('public.forms_done(uuid, text, text)', '  perform team_people_say(p.id, j.ok_by, coalesce(who, ''Ohvara''), ''done'',',
      '  if j.form = ''orientation'' and not j.practice then perform path_oriented(p.id, p_when); end if;
  perform team_people_say(p.id, j.ok_by, coalesce(who, ''Ohvara''), ''done'',', 1, 41),
    ('public.recruit_to_agent(uuid,uuid,integer)', 'update team_path set token = encode(extensions.gen_random_bytes(32), ''hex'') where person_id = p.id;',
      'update team_path set token = encode(extensions.gen_random_bytes(32), ''hex''), page_due = null, unproven = false, way = case when path_sold(p.id) then null else ''after'' end where person_id = p.id;   -- P1300: their steps come along until the first sale', 1, 42),
    ('public.recruit_from_agent(uuid,uuid)', '  if p.agent_id is distinct from w.user_id or p.agent_id in (select team_leaders(p.team_id))',
      '  if w.way = ''new'' and w.user_id = p.agent_id then joined := true; end if;      -- P1300: came licensed, so it was never a recruit''s page
  if p.agent_id is distinct from w.user_id or p.agent_id in (select team_leaders(p.team_id))', 1, 43),
    ('public.recruit_from_agent(uuid,uuid)', '  update team_people set agent_id = null, updated_at = now() where id = p.id;',
      '  update team_people set agent_id = null, updated_at = now() where id = p.id;
  update team_path set licensed_at = case when way = ''new'' then null else licensed_at end, way = null, page_due = null, auto_at = coalesce(auto_at, now()) where person_id = p.id;      -- P1300', 1, 44),
    ('public.recruit_agent_link(uuid,uuid)', 'coalesce(p_by, p.handler, w.made_by, t.leader_id)',
      'coalesce(p_by, path_leader(p.id))', 1, 45),
    ('public.recruit_reply(uuid,uuid)', 'coalesce(p_by, p.handler, w.made_by, t.leader_id)',
      'coalesce(p_by, path_leader(p.id))', 1, 46),
    ('public.licensed_can(uuid)', 'if exists (select 1 from team_path where user_id = u.id) then return ''portal''; end if;',
      'if exists (select 1 from team_path where user_id = u.id and way is distinct from ''new'') then return ''portal''; end if;', 1, 47),
    ('public.licensed_not_yet(uuid)', '  return licensed_place(u.id, pid);',
      '  if exists (select 1 from team_path where user_id = u.id and way = ''new'') then return way_back(u.id, pid); end if;      -- P1300: they had their way to the first sale
  return licensed_place(u.id, pid);', 1, 48),
    ('public.recruit_back()', 'and p.agent_id = w.user_id where w.user_id = auth.uid()',
      'and p.agent_id = w.user_id where w.user_id = auth.uid() and w.way is distinct from ''new''', 1, 49),
    ('public.recruit_link_look(text)', '  if not good or h = ''agent'' then return coalesce(moved, jsonb_build_object(''state'', ''old'')); end if;',
      '  -- P1300: somebody licensed, before their account is there. It opens the agent portal, so they pick a password and see the terms first
  if good and exists (select 1 from team_path w where w.person_id = pid and w.way = ''new'') then return jsonb_build_object(''state'', ''good'', ''agent'', true, ''ask'', not recruit_has_pass(pid), ''terms'', true, ''first'', split_part(btrim(p.name), '' '', 1), ''team'', t); end if;
  if not good or h = ''agent'' then return coalesce(moved, jsonb_build_object(''state'', ''old'')); end if;', 1, 50),
    ('public.recruit_link_look(text)', '''agent'', true, ''ask'', not recruit_has_pass(pid), ''first'', split_part(btrim(p.name), '' '', 1), ''team'', t);
  end if;',
      '''agent'', true, ''ask'', not recruit_has_pass(pid) or licensed_unproven(p.agent_id), ''first'', split_part(btrim(p.name), '' '', 1), ''team'', t);
  end if;', 1, 51),
    ('public.licensed_confirm(uuid,uuid,boolean)', '  if u.role::text <> ''recruit'' or (pid is null and l.licensed is distinct from false)',
      '  if u.role::text = ''agent'' then perform path_turns_sync(x.id) from team_people x where x.agent_id = u.id; end if;      -- P1300: is this them?
  if u.role::text <> ''recruit'' or (pid is null and l.licensed is distinct from false)', 1, 52),
    ('public.recruit_link_use(text)', '  select * into w from team_path where person_id = pid;',
      '  select * into w from team_path where person_id = pid;
  -- P1300: a link we emailed to that address was opened, so it''s theirs
  if w.unproven and exists (select 1 from recruit_links k where k.hash = recruit_hash(p_raw) and k.how in (''email'', ''again'', ''mail'', ''agent'') and coalesce(k.for_email, w.email) = w.email) then update team_path set unproven = false where person_id = pid; end if;', 1, 53),
    ('public.licensed_account(uuid,uuid,text,uuid)', 'k.how <> ''copy''',
      'k.how not in (''copy'', ''screen'')', 1, 54),
    ('public.licensed_me(uuid)', 'k.how <> ''copy''',
      'k.how not in (''copy'', ''screen'')', 1, 55),
    ('public.licensed_joined(uuid)', ''' Said they’re licensed.'');',
      ''' Said they’re licensed.'');
      perform way_make(p_user);      -- P1300', 1, 56),
    ('public.licensed_joined(uuid)', '''They said they’re licensed.'', case when p.id is not null',
      '''They said they’re licensed.'' || case when exists (select 1 from team_path w where w.user_id = p_user and w.way = ''new'') then '' They have their page. Nothing for you to do yet.'' else '''' end, case when p.id is not null', 1, 57),
    ('public.team_link_joined(uuid,uuid)', 'then '' They said they’re licensed.'' else '''' end',
      'then '' They said they’re licensed.'' || case when t.kind = ''house'' and exists (select 1 from team_tracker_settings s where s.team_id = t.id and s.paths_on) then '' They have their page. Nothing for you to do yet.'' else '''' end else '''' end', 1, 58),
    ('public.licensed_place(uuid,uuid)', '  perform licensed_path(p.id, u.id, lead);',
      '  perform licensed_path(p.id, u.id, lead);
  update team_path set auto_at = coalesce(auto_at, now()) where person_id = p.id;      -- P1300
  if l.how is distinct from ''settings'' then perform page_want(p.id); end if;', 1, 59),
    ('public.licensed_place(uuid,uuid)', 'else ''Not licensed yet. They have their recruit portal, at '' || team_step_word(p.step) || ''.'' end,',
      'else ''Not licensed yet. They have their page, at '' || team_step_word(p.step) || ''. Nothing for you to do yet.'' end,', 1, 60),
    ('public.team_application_add(text,text,text,text,text,boolean,text,text,text,text,jsonb)', 'detail text; l uuid; u jsonb := ''{}''::jsonb; k text;',
      'detail text; l uuid; u jsonb := ''{}''::jsonb; k text; lk leader_links; ld text;', 1, 61),
    ('public.team_application_add(text,text,text,text,text,boolean,text,text,text,text,jsonb)', '  insert into team_applications (team_id, first_name, last_name, email, phone, state, licensed, years, note, source, path, utm, stage_at)
',
      '  lk := leader_link_live(substring(p_source from ''^/join/([a-z0-9-]{2,60})''));      -- P1300: talk first, from a leader''s own link: still theirs
  if lk.leader_id is not null and lk.team_id = t.id then
    select split_part(btrim(full_name), '' '', 1) into ld from profiles where id = lk.leader_id; u := u || jsonb_build_object(''source'', ld || ''''''s link'', ''medium'', ''leader_link'');
  end if;
  insert into team_applications (team_id, first_name, last_name, email, phone, state, licensed, years, note, source, path, utm, stage_at, assigned_to)
', 1, 62),
    ('public.team_application_add(text,text,text,text,text,boolean,text,text,text,text,jsonb)', '          p_source, pth, u, now())
',
      '          p_source, pth, u, now(), case when ld is not null then lk.leader_id end)
', 1, 63),
    ('public.team_application_add(text,text,text,text,text,boolean,text,text,text,text,jsonb)', '|| coalesce('' from '' || nullif(u ->> ''source'', ''''), '''') || ''.'';',
      '|| case when ld is not null then '' with '' || ld || ''''''s link. They want to talk first'' else coalesce('' from '' || nullif(u ->> ''source'', ''''), '''') end || ''.'';', 1, 64),
    ('public.leader_link_apply(text,text,text,text,text,text,boolean,text,text,text,date)', 'alone boolean := false; used text;   -- P1264',
      'alone boolean := false; used text; pg jsonb := ''{}''::jsonb;   -- P1264 P1300', 1, 65),
    ('public.leader_link_apply(text,text,text,text,text,text,boolean,text,text,text,date)', '  -- One ping, to this leader only (once a day per person, however often they press the button).',
      '  pg := link_page(p, p.id, known, em, ph, pth, l.leader_id, alone);      -- P1300: their page

  -- One ping, to this leader only (once a day per person, however often they press the button).', 1, 66),
    ('public.leader_link_apply(text,text,text,text,text,text,boolean,text,text,text,date)', 'recruit_when(c.starts_at) || ''. Cancel it?'' else '''' end,
    ''/agent/team?tab=agents'', true, ''leader_link:'' || p.id || '':'' || today,',
      'recruit_when(c.starts_at) || ''. Cancel it?'' else '''' end
    || case pg ->> ''page'' when ''screen'' then '' They have their page. Nothing for you to do yet.'' when ''mail'' then '' Their page is on its way to their email. Nothing for you to do yet.''
         when ''check'' then '' They typed an email we don’t have for them. Check that it’s them, then send their page.'' else '''' end,
    ''/agent/team?tab=agents'' || case when pg ? ''page'' then ''&person='' || p.id else '''' end, c.id is not null or coalesce(pg ->> ''page'', '''') not in (''screen'', ''mail''), ''leader_link:'' || p.id || '':'' || today,', 1, 67),
    ('public.leader_link_apply(text,text,text,text,text,text,boolean,text,text,text,date)', 'return jsonb_build_object(''ok'', true, ''link'', true, ''first'', ld);',
      'return jsonb_build_object(''ok'', true, ''link'', true, ''first'', ld) || pg;', 1, 68),
    ('public.team_people_match(team_people,team_people)', '  if (x.person_id is not null and y.person_id is not null) or x.user_id <> b.agent_id',
      '  if x.person_id is not null and y.person_id is not null then if x.way = ''new'' and x.user_id = a.agent_id then x := null; elsif y.way = ''new'' and y.user_id = b.agent_id then y := null; end if; end if;      -- P1300: made for somebody who came licensed
  if (x.person_id is not null and y.person_id is not null) or x.user_id <> b.agent_id', 1, 69),
    ('public.team_people_sync(uuid)', 'exists (select 1 from team_path w where w.person_id = p.id) po,',
      'exists (select 1 from team_path w where w.person_id = p.id and (w.way is distinct from ''new'' or w.user_id is distinct from p.agent_id or p.agent_id is null)) po,', 1, 70),
    ('public.team_people_merge(uuid,uuid,boolean)', '  delete from team_people where id = d.id;',
      '  update path_turns t set person_id = k.id where t.person_id = d.id and not exists (select 1 from path_turns o where o.person_id = k.id and o.key = t.key);      -- P1300: what rang already doesn''t ring again
  delete from team_people where id = d.id;', 1, 71),
    ('public.team_people_merge(uuid,uuid,boolean)', 'tz = w.tz, tz_known = w.tz_known where t.token = w.token;',
      'tz = w.tz, tz_known = w.tz_known, auto_at = w.auto_at, mail_ok = w.mail_ok, page_due = w.page_due where t.token = w.token;', 1, 72),
    ('public.team_path_join(team_path,team_path)', '  if l.tz_known and not w.tz_known then w.tz := l.tz; w.tz_known := true; end if;',
      '  if l.tz_known and not w.tz_known then w.tz := l.tz; w.tz_known := true; end if;
  w.auto_at := coalesce(w.auto_at, l.auto_at); w.mail_ok := coalesce(w.mail_ok, l.mail_ok); if w.sent_at is not null then w.page_due := null; end if;      -- P1300', 1, 73),
    ('public.account_clear_person(uuid,profiles,boolean)', '  delete from recruit_links where person_id = p.id;',
      '  delete from recruit_links where person_id = p.id;
  perform path_forget(p.id);      -- P1300', 1, 74),
    ('public.notify_email_on(uuid,text)', '           when ''notify'' then',
      '           when ''daily'' then coalesce((p.notification_prefs -> ''email'' ->> p_type)::boolean, t.email_default)      -- P1300: one a day, path_turns_tick() sends it
           when ''notify'' then', 1, 75),
    ('public.my_notification_list()', '     and (t.type <> ''tracker_day'' or exists (select 1 from lead where team_own_on(id)))',
      '     and (t.type <> ''tracker_day'' or exists (select 1 from lead where team_own_on(id)))
     and (t.type <> ''leader_turn'' or exists (select 1 from lead d join team_tracker_settings s on s.team_id = d.id and s.paths_on))', 1, 76),
    ('public.door_run_undo(uuid)', 'perform team_people_say(p.id, auth.uid(), (select full_name from profiles where id = auth.uid()), ''import'', ''Eterna’s update was undone''); end if;',
      'perform team_people_say(p.id, auth.uid(), (select full_name from profiles where id = auth.uid()), ''import'', ''Eterna’s update was undone''); end if;
      if r.kind = ''contracting'' then perform path_unmove(p.id, r.at); end if;      -- P1300: the step up it brought goes back too', 1, 77),
    ('public.eterna_may_be(team_people,team_people)', 'select case when coalesce(p.out, '''') <> ''eterna'' and (coalesce(p.eterna_as, ''{}'') = ''{}'' or q.agent_id is null) then true',
      'select case when p.id is not null and q.id is not null and (path_typed(p) = ''all'' or path_typed(q) = ''all'') then false      -- P1300: typed on a public page, and nobody opened a link we sent: not one with any other line yet
    when coalesce(p.out, '''') <> ''eterna'' and (coalesce(p.eterna_as, ''{}'') = ''{}'' or q.agent_id is null and path_typed(q) is null) then true', 1, 78),
    ('public.team_people_match(team_people,team_people)', 'if says is not null and a.npn = b.npn then return ''sure''; end if;',
      'if says is not null and a.npn = b.npn and path_typed(a) is null and path_typed(b) is null then return ''sure''; end if;      -- P1300: anybody can type a number on their page', 1, 79),
    ('public.door_for(uuid)', 'coalesce(p.agent_id is not null and p.npn = q.num and not (select z.sure from eterna_proof(p) z), false) typed',
      'coalesce(p.npn = q.num and not (select z.sure from eterna_proof(p) z), false) typed', 1, 80),
    ('public.door_ctx(uuid,text,text)', '''phone'', phone, ''email'', case when agent_id is null or',
      '''phone'', case when path_typed(team_people) is distinct from ''all'' then phone end, ''email'', case when path_typed(team_people) = ''all'' then null when agent_id is null or', 1, 81),
    ('public.door_ctx(uuid,text,text)', 'then email else account_email(agent_id) end,',
      'then email else account_email(agent_id) end, ''mails'', (select jsonb_build_array(w.mail_ok) from team_path w where w.person_id = team_people.id and w.mail_ok is not null),', 1, 82),
    ('public.team_people_emails(team_people)', '    select p.email e union all select w.email from team_path w where w.person_id = p.id',
      '    select p.email e union all select w.email from team_path w where w.person_id = p.id
    union all select w.mail_ok from team_path w where w.person_id = p.id', 1, 83),
    ('public.eterna_proof(team_people)', 'q.agent_id is null or (q.eterna_seen',
      'q.agent_id is null and path_typed(q) is null or (q.eterna_seen', 1, 84),
    ('public.eterna_proof(team_people)', 'case when q.agent_id is null then team_people_emails(q)',
      'case when path_typed(q) = ''all'' then ''{}'' when q.agent_id is null then team_people_emails(q)', 1, 85),
    ('public.eterna_proof(team_people)', 'case when q.agent_id is null then array_remove(coalesce(q.sender_keys, ''{}'')',
      'case when path_typed(q) = ''all'' then coalesce(q.sender_keys, ''{}'') when q.agent_id is null then array_remove(coalesce(q.sender_keys, ''{}'')', 1, 86),
    ('public.eterna_proof(team_people)', 'array_remove(array[account_email(q.agent_id)], null)',
      'array_remove(array[account_email(q.agent_id), (select w.mail_ok from team_path w where w.person_id = q.id)], null)', 1, 87),
    ('public.team_course_open(team_people)', 'where w.person_id = p.id and not w.done ? ''course_exam'')',
      'where w.person_id = p.id and not w.done ? ''course_exam'' and w.licensed_at is null)', 1, 88)
  ) v(fn, was, now, times, k);
do $do$
declare f record; r record; d text; n int;
begin
  for f in select fn from p1300 group by fn order by min(k) loop
    d := pg_get_functiondef(to_regprocedure(f.fn));
    if d is null then raise exception 'P1300: % isn''t there', f.fn; end if;
    d := replace(d, E'\r', '');
    for r in select * from p1300 where fn = f.fn order by k loop
      if position(r.now in d) > 0 then continue; end if;      -- done already
      n := (length(d) - length(replace(d, r.was, ''))) / length(r.was);
      if n <> r.times then raise exception 'P1300: % says something else now (% found, % wanted): %', f.fn, n, r.times, left(r.was, 90); end if;
      d := replace(d, r.was, r.now);
    end loop;
    execute d;
  end loop;
end $do$;
drop table p1300;
-- 12. Rights: the page asks for its own things only. The rest is for the functions above, and for the server ------------------------
do $$
declare f text;
begin
  foreach f in array array['contract_state(jsonb,jsonb,date)', 'contract_ready(jsonb,jsonb)', 'path_eterna(uuid)', 'path_licensed(team_people)', 'path_npn(team_people)', 'team_steps_rows(team_people)', 'team_steps_open(team_people)',
    'path_leader(uuid)', 'path_list(text[])', 'path_need_kinds()', 'path_need(uuid,text)', 'path_need_over(team_people,jsonb,text)', 'path_turn_words(text,text,text)', 'path_turn_rank(text)', 'path_turns_now(team_people)', 'path_turns_sync(uuid,boolean)', 'path_move(uuid,boolean)', 'path_unmove(uuid,timestamptz)', 'path_follow()', 'path_follow_rules()',
    'path_carriers(jsonb)', 'contract_sign(jsonb,text,boolean,text,text,boolean)', 'path_held(team_path)', 'path_typed(team_people)', 'path_team_rules(uuid,jsonb)', 'path_rules(team_path,jsonb,boolean)', 'path_turns_json(uuid)', 'path_turns_open(uuid)', 'path_first_call(uuid)', 'path_sold(uuid)', 'path_after(uuid,text)',
    'path_say(uuid,jsonb,text,text)', 'way_person(uuid)', 'way_can(team_people,uuid)', 'way_shown(team_people,uuid)', 'way_mail(uuid)', 'way_start(uuid,uuid)', 'way_make(uuid)', 'way_back(uuid,uuid)', 'my_way()', 'my_way_save(jsonb,text)', 'path_forget(uuid)', 'path_oriented(uuid, text)', 'path_turn_link(uuid,uuid)', 'my_turns()', 'turn_seen(uuid,text)', 'turn_answer(uuid,text,text)', 'turn_who(uuid,boolean)',
    'team_need_rules(jsonb)', 'path_turns_tick(timestamptz)', 'path_post()', 'page_want(uuid)', 'path_due_list()', 'path_due_take(uuid,text)', 'path_due_done(uuid,text,boolean)', 'path_mail_want(uuid)', 'path_mail_ok(text)', 'path_confirm_words(uuid)', 'link_own(text,uuid)', 'path_proven()', 'path_proven_who()', 'link_private(team_people,text,text)',
    'link_page(team_people,uuid,boolean,text,text,text,uuid,boolean)', 'leader_link_start(jsonb,boolean)', 'way_open(uuid,uuid,text)', 'link_opened(uuid,uuid,text,text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  grant execute on function public.my_way(), public.my_way_save(jsonb, text), public.my_turns(), public.turn_seen(uuid, text), public.turn_answer(uuid, text, text), public.turn_who(uuid, boolean), public.team_need_rules(jsonb) to authenticated;
end $$;

-- 13. The day this goes live: what waits for a leader today is on their page, and nobody hears a thing about it -----------------------
do $$
declare x record;
begin
  for x in select p.id, p.step_at from team_people p join team_tracker_settings s on s.team_id = p.team_id and s.paths_on where p.out is null loop
    begin
      perform path_turns_sync(x.id, true);
      update path_turns t set since = least(t.since, coalesce(x.step_at, t.since)), told_at = now(), mailed_at = now() where t.person_id = x.id and t.told_at is null;
    exception when others then raise warning 'P1300 first look %: %', x.id, sqlerrm; end;
  end loop;
end $$;
