-- 420_p1301_packet.sql — P1301 (Brayden and Raven, Jan 1): the onboarding packet tracks itself. Add-only.
--   * Steps answer themselves from Eterna. packet_json is what it shows about somebody; packet_says, packet_no and packet_done are the rules, the same ones as
--     in src/lib/tracker1223.js (scripts/p1300-fuzz.mjs compares them). Only an update that was kept counts (team_people.eterna_kept).
--   * Two steps in the middle: Eterna's form and Eterna's agreement. "End your old contracts" follows Eterna's own count.
--   * What Eterna wants fixed (team_people.eterna -> fix) is for the person and their leaders. team_people_json never has it, so no bot, no digest and no
--     daily message gets it. It goes out in my_path_me (their page), team_tracker and my_turns (their leaders) and eterna_person (the same), nowhere else.
--   * Who invited them in Eterna is their leader when it's clear who that is. Not clear: a question on Agents (upline_asks). Nobody: the team's owner.
--   * Somebody whose invite is open and moved in the last 30 days is put on the list, quietly (packet_put). Undo takes it back.
--   * Three new lines for a leader: fix, relink, late.
--   * app_settings.packet_at = live since. Only what Eterna asks for after that is in somebody's daily email, and only for people in the flow (auto_at).
-- Undo: supabase/undo/420_undo.sql.

do $$
begin
  if to_regprocedure('public.path_turns_now(team_people)') is null or to_regprocedure('public.path_unmove(uuid,timestamptz)') is null then raise exception 'P1301: needs 419 first'; end if;
end $$;
-- made again at the very end: what this file writes down itself moves nobody and tells nobody
drop trigger if exists path_follow_person on public.team_people;

-- 1. What's kept ------------------------------------------------------------------------------------------------------------------
-- team_people.eterna was { status, at, on }. New in it: fix (Eterna's own words, without names and numbers), asked (when it asked) and signed (the first day).
alter table public.team_people
  add column if not exists fixed_at    timestamptz,                   -- they tapped "I fixed it"
  add column if not exists eterna_kept jsonb not null default '{}',   -- { onboarding, contracting }: the last update of each that was kept and had them
  add column if not exists eterna_more jsonb not null default '{}';   -- { upline: who invited them, outside: carriers somewhere else, out_at: since when that many, had: there was one, stay: a leader took them back off the list }
alter table public.door_teams   add column if not exists uplines jsonb not null default '{}';        -- who a name in Upline is, as a leader said: { name: { id, by, at } }. id null = nobody here
alter table public.app_settings add column if not exists packet_at timestamptz not null default now();   -- P1301 is live since

-- 2. What Eterna shows, the same as src/lib/tracker1223.js ------------------------------------------------------------------------
-- form = they still have to fill it in · sign = Eterna waits for their signature · look = signed, Eterna looks at it · ok = in. null = it says nothing (Invalid, Deferred Agents, a new word)
create or replace function public.packet_stage(p_st text) returns text language sql immutable set search_path = public as $$
  select case when p_st = any ('{Pending Agent Action,Awaiting Common Questions,Awaiting Appointments,Awaiting Carrier Questions,Awaiting Financial Info}'::text[]) then 'form'
              when p_st = any ('{DocuSign Generating,DocuSign Sent to Agent,DocuSign Failed}'::text[]) then 'sign'
              when p_st = any ('{DocuSign Signed,Apps Submitted to Carriers,Pending Admin Review,Agent Creation Failed,Needs Agent Correction}'::text[]) then 'look'
              when p_st = any ('{Approved,Onboarding Complete}'::text[]) then 'ok' end $$;
-- a carrier has moved: everything before the contracts is behind them
create or replace function public.contract_moved(p_carriers jsonb) returns boolean language sql immutable set search_path = public as $$
  select exists (select 1 from jsonb_array_elements(coalesce(p_carriers, '[]'::jsonb)) x where lower(btrim(coalesce(x ->> 'status', ''))) in ('sent to producer', 'sent to carrier', 'partial', 'completed', 'rejected')) $$;
-- null for a team without Eterna. p_has: the caller knows already whether the team has it.
create or replace function public.packet_json(p team_people, p_has boolean default null) returns jsonb language sql stable security definer set search_path = public as $$
  select case when coalesce(p_has, path_eterna(p.team_id)) then jsonb_strip_nulls(jsonb_build_object(
    'st', p.eterna ->> 'status', 'at', p.eterna ->> 'at', 'kept', p.eterna_kept ->> 'onboarding', 'read', p.eterna_kept ->> 'contracting',
    'signed', coalesce(p.eterna ->> 'signed', case when packet_stage(p.eterna ->> 'status') in ('look', 'ok') then p.eterna ->> 'at' end),
    'fix', case when p.eterna ->> 'status' = 'Needs Agent Correction' then p.eterna ->> 'fix' end,
    'asked', case when p.eterna ->> 'status' = 'Needs Agent Correction' then p.eterna ->> 'asked' end,
    'fixed', case when p.eterna ->> 'status' = 'Needs Agent Correction' then p.fixed_at end,
    'outside', (p.eterna_more ->> 'outside')::int,
    'call', (select min(c.day) from team_call_days c where c.person_id = p.id and greatest(c.calls, c.mtd_calls) > 0),
    'mail', case when p.eterna ->> 'status' <> 'Invalid' then true end,
    'npn', case when p.eterna_seen ? 'npn' then true end)) end $$;
-- eternaSays: true = done, false = not yet, null = it says nothing
create or replace function public.packet_says(k jsonb, p_carriers jsonb, p_key text) returns boolean language sql immutable set search_path = public as $$
  select case when p_key = 'old_contracts' then (k ->> 'outside')::int = 0
              when p_key not in ('eterna_form', 'eterna_sign') then null
              when contract_moved(p_carriers) or packet_stage(k ->> 'st') in ('look', 'ok') then true
              when packet_stage(k ->> 'st') = 'sign' then p_key = 'eterna_form'
              when packet_stage(k ->> 'st') = 'form' then false end $$;
-- eternaSaysNo: a tick by hand is believed until an update that was kept, 12 hours later or more (7 days for the old carriers), still says no
create or replace function public.packet_no(k jsonb, p_carriers jsonb, d jsonb, p_key text) returns boolean language sql immutable set search_path = public as $$
  select coalesce(not packet_says(k, p_carriers, p_key) and (d -> p_key is null or coalesce(
    (case when p_key = 'old_contracts' then k ->> 'read' else k ->> 'kept' end)::timestamptz - (d -> p_key ->> 'at')::timestamptz >= case when p_key = 'old_contracts' then interval '168 hours' else interval '12 hours' end, false)), false) $$;
create or replace function public.packet_done(k jsonb, p_carriers jsonb, d jsonb, p_key text) returns boolean language sql immutable set search_path = public as $$
  select coalesce(packet_says(k, p_carriers, p_key), false) or (coalesce(d ? p_key, false) and not packet_no(k, p_carriers, d, p_key))
      or (p_key <> 'old_contracts' and packet_says(k, p_carriers, p_key) is null and (jsonb_array_length(coalesce(p_carriers, '[]'::jsonb)) > 0 or coalesce(d ? 'contracts', false))) $$;

-- 3. One list of what's still open, with the two new steps. Everything else as in 419 ---------------------------------------------
create or replace function public.team_steps_rows(p team_people) returns table(i int, k text, words text, leader boolean, waits boolean) language sql stable security definer set search_path = public as $$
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
    (19, 'eterna_form', 'Fill in Eterna’s form', null, 7, 7, null),
    (20, 'eterna_sign', 'Sign Eterna’s agreement', null, 7, 7, null),
    (21, 'vtr', 'Fill out VTR’s form', null, 7, 7, null),
    (22, 'contracts', 'Sign your carrier contracts', null, 7, null, null),
    (23, 'old_contracts', 'End your old contracts', 'past', 7, null, null),
    (24, 'prework', 'Finish Academy pre-work', null, 9, 8, null),
    (25, 'expectations', 'Sign Expectations', null, 9, 8, null),
    (26, 'carrier_proof', 'Upload carrier proof', null, 9, 8, null),
    (27, 'academy_exam', 'Pass the Academy exam, 80%+', null, 9, 8, null),
    (28, 'roleplay', 'Roleplay: 3 to 5 short a day, 2 recordings reviewed', null, null, 8, null),
    (29, 'crm', 'Set up CRM + Dialpad', null, 9, 9, null),
    (30, 'upline', 'Send Eterna the upline form', null, 9, 9, null),
    (31, 'orientation', 'Register for orientation (by Mon 9 AM ET)', null, 9, 9, 'orientation_at'),
    (32, 'states', 'Get your states', null, 9, 9, null),
    (33, 'state_proof', 'Upload state proof', null, 9, 9, null),
    (34, 'mocks', 'Pass 8 mock calls (80+ on 1 to 7, 70+ on 8)', null, 9, 9, null),
    (35, 'recordings', '6 practice recordings', null, 9, null, null),
    (36, 'sign_off', 'New Agent Sign Off', null, 9, null, null),
    (37, 'signoff', 'Final sign-off', null, null, 9, 'signoff_at')),
  me as (select w.person_id is not null portal, coalesce(w.done, '{}'::jsonb) || p.done d, team_step_no(p.step) n, coalesce(recruit_old_contracts(w), false) or coalesce((e.pk ->> 'outside')::int, 0) > 0 past,
                w.person_id is not null and path_licensed(p) licensed,
                (select count(*) from jsonb_array_elements(case when jsonb_typeof(w.course -> 'list') = 'array' then w.course -> 'list' else '[]'::jsonb end) c where c ->> 'end' is not null) chapters,
                jsonb_array_length(coalesce(p.carriers, '[]'::jsonb)) > 0 carriers, coalesce(p.done ? 'signoff' or p.dates ->> 'signoff_at' is not null, false) signed,
                contract_state(p.carriers, t.rules, (now() at time zone coalesce(w.tz, 'America/Chicago'))::date) cs, contract_ready(p.carriers, t.rules) ready, one.has eterna, e.pk, packet_stage(e.pk ->> 'st') stage,
                (select count(distinct x) from unnest(p.states) x where case when jsonb_typeof(t.rules -> 'states') = 'array' then t.rules -> 'states' ? x else x = any ('{AL,AZ,CO,FL,GA,MD,MI,MS,NV,NM,NC,OH,PA,SC,TN,TX,VA}') end)
                  >= coalesce((t.rules ->> 'states_now')::int, 10) states
           from (select path_eterna(p.team_id) has) one cross join lateral (select packet_json(p, one.has) pk) e left join team_path w on w.person_id = p.id left join team_tracker_settings t on t.team_id = p.team_id),
  o as (select s.i, s.k, case when me.portal and s.k = 'npn_issued' then 'NPN on file' when s.k = 'eterna' and not me.eterna then 'Start their carrier contracts' else s.words end words, me.cs,
               -- P1301: nothing to upload while Eterna hasn't let them in yet
               me.ready and not (me.cs = 'hand' and coalesce(me.stage in ('form', 'sign', 'look'), false) and not me.d ? 'contracts') ready,
               me.cs = 'hand' and coalesce(me.stage = 'look', false) and not me.d ? 'contracts' looking
          from steps s, me
         where (me.n <= case when me.portal then s.portal else s.tracker end
                -- P1301: behind them already, and a newer update that was kept says it isn't done: open again, whatever step they're on
                or (case when me.portal then s.portal else s.tracker end is not null and s.k = any ('{eterna_form,eterna_sign,old_contracts}'::text[]) and packet_no(me.pk, p.carriers, me.d, s.k)))
           and case s.who when 'new' then not me.licensed when 'licensed' then me.licensed when 'past' then me.past else true end
           -- only for a team that has Eterna
           and (me.eterna or s.k <> all ('{eterna_form,eterna_sign,vtr,prework,expectations,carrier_proof,academy_exam,crm,upline,orientation,state_proof,recordings,sign_off}'::text[]))
           -- ticked or dated. With a portal "NPN issued" isn't enough: contracts and Make an agent need the number itself. What Eterna says about their contracts beats a tick.
           and not (not (me.portal and s.k = 'npn_issued') and s.k <> all ('{contracts,eterna_form,eterna_sign,old_contracts}'::text[]) and (me.d ? s.k or p.dates ->> s.day is not null and not (me.portal and s.k = 'course_start')))
           and not case s.k when 'chapters' then me.chapters >= 12 when 'npn_issued' then p.npn is not null when 'eterna' then me.carriers or coalesce(me.pk ? 'mail', false) when 'vtr' then me.carriers when 'states' then me.states
                            when 'eterna_form' then packet_done(me.pk, p.carriers, me.d, s.k) when 'eterna_sign' then packet_done(me.pk, p.carriers, me.d, s.k) when 'old_contracts' then packet_done(me.pk, p.carriers, me.d, s.k)
                            -- P1301: their email is on My Requests, Eterna has their license number, Agent 360 has their first call
                            when 'new_email' then coalesce(me.pk ? 'mail', false) when 'crm' then coalesce(me.pk ? 'call', false)
                            when 'license' then coalesce(me.pk ? 'npn', false) and coalesce(cardinality(p.states), 0) > 0 when 'fingerprints_done' then coalesce(me.pk ? 'npn' and me.stage = 'ok', false)
                            when 'contracts' then case me.cs when 'hand' then me.d ? 'contracts' else me.cs in ('signed', 'met') end
                            when 'prework' then me.d ?| array['expectations', 'carrier_proof', 'academy_exam'] when 'carrier_proof' then me.d ? 'academy_exam' when 'upline' then team_form_in(p) when 'sign_off' then me.signed
                            when 'recordings' then me.signed or me.d ? 'sign_off' or me.d ?& array['rec_script', 'rec_ssn', 'rec_bank', 'rec_think', 'rec_family', 'rec_paper'] else false end)
  select o.i, o.k, o.words, o.k in ('eterna', 'vtr', 'upline', 'mocks'),
         case o.k when 'contracts' then o.cs = 'soon' or o.looking when 'carrier_proof' then not o.ready when 'academy_exam' then not o.ready and exists (select 1 from o x where x.k = 'carrier_proof')
                  when 'upline' then exists (select 1 from o x where x.k = 'academy_exam') when 'orientation' then exists (select 1 from o x where x.k = 'upline') else false end
    from o $$;

-- 4. When it's the leader's turn: three more lines --------------------------------------------------------------------------------
-- fix    = Eterna sent their form back. The note itself is never in here or in an alert: my_turns adds it for the leader's own page
-- relink = on Eterna's form for 10 days, so the link may have run out. Again after every 10 days more
-- late   = signed 48 hours ago and no carrier has moved. note = the day they signed
create or replace function public.path_turn_words(p_key text, p_note text, p_name text) returns text language sql immutable set search_path = public as $$
  select case when p_key = 'stuck' then n || ' is stuck: ' || coalesce(p_note, 'something’s in the way')
              when p_key like 'need:%' then n || ' asks for ' || coalesce(path_need_kinds() -> substr(p_key, 6) ->> 1, 'something')
              when p_key like 'no:%' then substr(p_key, 4) || ' said no to ' || n || coalesce(': ' || p_note, '')
              when p_key = 'who' then 'Is this ' || n || '? They signed up with ' || coalesce(p_note, 'another email')
              when p_key = 'fix' then 'Eterna needs something from ' || n
              when p_key = 'relink' then n || '’s link may have run out. Resend it in Eterna'
              when p_key = 'late' then n || ' signed' || coalesce(' on ' || to_char(p_note::date, 'Mon FMDD'), '') || ' and no carrier has moved'
              when p_key = 'sign' then n || ' still hasn’t signed ' || coalesce(p_note, 'a carrier contract')
              when p_key = 'eterna' then 'Start ' || n || '’s carrier contracts' when p_key = 'vtr' then 'Fill out VTR’s form for ' || n when p_key = 'upline' then 'Send Eterna your form for ' || n
              when p_key = 'mocks' then n || ' is ready for the 8 practice calls' when p_key = 'cleared' then n || ' is ready to be cleared for calls' when p_key = 'agent' then 'Make ' || n || ' an agent' end
    from (select coalesce(nullif(split_part(btrim(coalesce(p_name, '')), ' ', 1), ''), 'They') n) x $$;
create or replace function public.path_turn_rank(p_key text) returns int language sql immutable set search_path = public as $$
  select case when p_key = 'stuck' then 0 when p_key like 'need:%' or p_key = 'who' then 1 when p_key like 'no:%' or p_key = 'fix' then 2 when p_key = 'sign' then 4 else 3 end $$;
-- The three of them, from what Eterna showed last. Every day count ends at an update that was kept, so nothing is said while the bot is out.
-- Days are Eterna's, never the person's own clock: a line that's told already doesn't ring again because they opened their page somewhere else.
create or replace function public.packet_turn(p team_people, k jsonb, d jsonb, p_read timestamptz) returns table(key text, note text, since timestamptz) language plpgsql stable set search_path = public as $$
declare st text := packet_stage(k ->> 'st'); z constant text := 'America/Chicago'; ask_ timestamptz; ok_ timestamptz; day_ date; n int;
begin
  if k ->> 'st' = 'Needs Agent Correction' then
    ask_ := (k ->> 'asked')::timestamptz; ok_ := (k ->> 'fixed')::timestamptz;
    if ask_ > ok_ then ok_ := null; end if;                                                                     -- asked again after they fixed it
    if ok_ is not null and not coalesce((k ->> 'kept')::timestamptz - ok_ >= interval '3 days', false) then return; end if;   -- they said they fixed it: Eterna looks at it now
    since := coalesce(ok_ + interval '3 days', ask_, (left(k ->> 'at', 10)::date + time '12:00') at time zone z);
    -- somebody who sells already: only what's new, not what has been open since long before they started
    if p.step = 'selling' and not coalesce(since > now() - interval '30 days', false) then return; end if;
    key := 'fix'; return next;
  elsif p.step = 'selling' or contract_moved(p.carriers) or d ? 'contracts' then return;
  elsif st = 'form' then
    day_ := left(k ->> 'at', 10)::date; n := ((k ->> 'kept')::timestamptz at time zone z)::date - day_;
    if n >= 10 and packet_no(k, p.carriers, d, 'eterna_form') then key := 'relink'; since := (day_ + 10 * (n / 10) + time '12:00') at time zone z; return next; end if;
  elsif st in ('look', 'ok') then
    day_ := left(k ->> 'signed', 10)::date;
    if p_read is not null and least((now() at time zone z)::date, (p_read at time zone z)::date) - day_ >= 2 then key := 'late'; note := to_char(day_, 'YYYY-MM-DD'); since := (day_ + 2 + time '12:00') at time zone z; return next; end if;
  end if;
end $$;
create or replace function public.path_turns_json(p_person uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(t.key, jsonb_strip_nulls(jsonb_build_object('since', t.since, 'asked_at', t.asked_at, 'note', case when t.key = 'stuck' then t.note end))), '{}'::jsonb) from path_turns t
   where t.person_id = p_person and t.seen_at is null and t.key <> all ('{sign,fix,relink,late}'::text[]) and t.key not like 'no:%' $$;
create or replace function public.turn_seen(p_person uuid, p_key text) returns jsonb language plpgsql security definer set search_path = public as $$
declare ghost_ boolean := public.ghost_guard(); tid uuid := team_tracker_scope();
begin
  update path_turns set seen_at = now() where person_id = p_person and team_id = tid and key = p_key and seen_at is null and (key like 'no:%' or key in ('sign', 'fix', 'relink', 'late'));
  return my_turns();
end $$;
-- The leader's own page: with Eterna's words on the line, from where they're kept
create or replace function public.my_turns() returns jsonb language sql stable security definer set search_path = public as $$
  select case when t.id is null or not coalesce((select s.paths_on from team_tracker_settings s where s.team_id = t.id), false) then '{"on":false}'::jsonb
              else jsonb_build_object('on', true, 'eterna', path_eterna(t.id), 'rows', coalesce((select jsonb_agg((r - 'leader_id') || jsonb_build_object('mine', coalesce((r ->> 'leader_id')::uuid = real_me(), false))
                     || case when r -> 'turns' @> '[{"key":"fix"}]' then jsonb_strip_nulls(jsonb_build_object('fix', (select p.eterna ->> 'fix' from team_people p where p.id = (r ->> 'person_id')::uuid and p.eterna ->> 'status' = 'Needs Agent Correction'))) else '{}'::jsonb end order by i)
                   from jsonb_array_elements(path_turns_open(t.id)) with ordinality z(r, i)), '[]'::jsonb)) end
    from (select coalesce(team_recruit_team(), case when is_admin() then agent_team_ours() end) id) t $$;
-- Somebody who sells already has no list on their Overview. What Eterna wants fixed is on top of it all the same: { fix: { me, rules } }, or null. Only once the row is shown to be theirs.
create or replace function public.fix_mine(p_user uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('fix', jsonb_build_object('me', jsonb_build_object('id', p.id, 'name', p.name, 'leader', coalesce((select u.full_name from profiles u where u.id = path_leader(p.id)), 'Your leader'), 'packet', packet_json(p)), 'rules', '{"eterna":true}'::jsonb))
    from team_people p join profiles u on u.id = p.agent_id and u.deleted_at is null and coalesce(u.is_active, true)
   where p.agent_id = p_user and p.out is null and p.eterna ->> 'status' = 'Needs Agent Correction' and path_eterna(p.team_id) and way_shown(p, p_user) order by p.created_at limit 1 $$;

-- 5. The list moves by itself -----------------------------------------------------------------------------------------------------
-- Nothing left for them to sign, and nothing of their last agency's left to end. One rule for the step up (path_move) and for taking it back (path_unmove).
create or replace function public.packet_signed(p team_people, w team_path, k jsonb, p_rules jsonb, p_day date) returns boolean language sql stable set search_path = public as $$
  select not ((coalesce(recruit_old_contracts(w), false) or coalesce((k ->> 'outside')::int, 0) > 0) and not packet_done(k, p.carriers, x.d, 'old_contracts'))
     and not packet_no(k, p.carriers, x.d, 'eterna_form') and not packet_no(k, p.carriers, x.d, 'eterna_sign')
     and case contract_state(p.carriers, p_rules, p_day) when 'hand' then x.d ? 'contracts' when 'signed' then true when 'met' then true else false end
    from (select coalesce(w.done, '{}'::jsonb) || p.done d) x $$;
create or replace function public.path_move(p_person uuid, p_up boolean) returns void language plpgsql security definer set search_path = public as $$
declare p team_people; w team_path; s team_tracker_settings; d jsonb; k jsonb; old_ boolean; to_ text; why text; at_ timestamptz; up boolean := coalesce(p_up, false); i int; z text; snap jsonb; eod interval;
begin
  for i in 1 .. 4 loop
    select * into p from team_people where id = p_person;
    if p.id is null or p.out is not null or team_path_shut(p) or p.step not in ('passed', 'npn', 'contracting', 'academy') then return; end if;
    select * into s from team_tracker_settings where team_id = p.team_id;
    if not coalesce(s.paths_on, false) then return; end if;
    select * into w from team_path where person_id = p.id;
    d := coalesce(w.done, '{}'::jsonb) || p.done; to_ := null; at_ := null; z := coalesce(my_path_zone(w.tz), 'America/Chicago');
    k := case when p.step = 'contracting' then packet_json(p) end; old_ := coalesce(recruit_old_contracts(w), false) or coalesce((k ->> 'outside')::int, 0) > 0;
    if p.step in ('passed', 'npn') and nullif(btrim(p.npn), '') is not null then
      to_ := 'contracting'; why := 'their license number is in'; eod := case when p.step_dates ? to_ then '0' else '23:59' end;
      at_ := greatest((d -> 'npn_issued' ->> 'at')::timestamptz, (left(p.dates ->> 'npn_at', 10)::date + eod) at time zone z);
    elsif p.step = 'passed' and d ? 'license' then
      to_ := 'npn'; why := 'they bought their license'; at_ := (d -> 'license' ->> 'at')::timestamptz;
    elsif p.step = 'contracting' and (d ? 'eterna' or p.dates ->> 'eterna_at' is not null or jsonb_array_length(coalesce(p.carriers, '[]'::jsonb)) > 0 or coalesce(k ? 'mail', false)) and k is not null
          -- P1301: their last agency's carriers are ended, and Eterna doesn't still wait for its form or their signature
          and packet_signed(p, w, k, s.rules, (now() at time zone z)::date) then
      to_ := 'academy'; why := 'nothing is left for them to sign'; eod := case when p.step_dates ? to_ then '0' else '23:59' end;
      at_ := greatest((d -> 'contracts' ->> 'at')::timestamptz, (d -> 'old_contracts' ->> 'at')::timestamptz, (d -> 'eterna' ->> 'at')::timestamptz, case when (old_ or p.eterna_more ? 'had') and (k ->> 'outside')::int = 0 then (p.eterna_more ->> 'out_at')::timestamptz end,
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
-- An update was undone, and a step up that only it had brought goes back: to Contracting, or (P1301) to before the license number came in.
create or replace function public.path_unmove(p_person uuid, p_since timestamptz) returns void language plpgsql security definer set search_path = public as $$
declare p team_people; w team_path; was timestamptz; to_ text; why text;
begin
  select * into p from team_people where id = p_person;
  why := case when p.step = 'academy' then 'nothing is left for them to sign' when p.step = 'contracting' and nullif(btrim(p.npn), '') is null then 'their license number is in' end;
  if why is null or p.step_at < p_since or not exists (select 1 from team_people_log l where l.person_id = p.id and l.text like '%Moved by itself: ' || why and l.at between p.step_at - interval '2 seconds' and p.step_at + interval '2 seconds') then return; end if;
  if p.step = 'academy' then
    select * into w from team_path where person_id = p.id;
    if packet_signed(p, w, packet_json(p), (select s.rules from team_tracker_settings s where s.team_id = p.team_id), (now() at time zone 'America/Chicago')::date) then return; end if;
    to_ := 'contracting';
  else to_ := case when p.step_dates ? 'npn' then 'npn' else 'passed' end; end if;
  was := coalesce((p.step_dates ->> to_)::timestamptz, p.step_at);
  perform licensed_step(p.id, to_, 'Ohvara');
  update team_people set step_at = was, step_dates = (step_dates - p.step) || jsonb_build_object(to_, coalesce(p.step_dates -> to_, to_jsonb(was))) where id = p.id;
end $$;
create or replace function public.path_follow() returns trigger language plpgsql security definer set search_path = public as $$
declare id_ uuid; up boolean := false;
begin
  begin
    if tg_table_name = 'team_people' then
      id_ := new.id;
      -- a step up, or (P1301) Eterna has their license number now and nobody here had it
      if tg_op = 'UPDATE' then up := coalesce(team_step_no(new.step) > team_step_no(old.step), false) or (nullif(btrim(old.npn), '') is null and nullif(btrim(new.npn), '') is not null and new.eterna_seen ? 'npn'); end if;
    else id_ := new.person_id; end if;
    perform path_move(id_, up); perform path_turns_sync(id_);
  exception when others then raise warning 'path_follow %: %', id_, sqlerrm; end;
  return null;
end $$;

-- 6. Who invited them, and a place on the list ------------------------------------------------------------------------------------
create or replace function public.upline_key(p_name text) returns text language sql immutable set search_path = public as $$ select left(nullif(array_to_string(array_remove(team_name_parts(p_name), ''), ' '), ''), 120) $$;
-- The team's leaders a name in Eterna can be. sure = that's their name: as Eterna writes it for them, or theirs in Ohvara.
-- ending, or else mail: what tells two with one name apart. Comparing names is slow, so it's in steps: the team's leaders first, then each of them
-- once. Without the steps it was done for every account there is, and a run with a whole team in it never got saved.
create or replace function public.upline_who(p_team uuid, p_name text) returns table(id uuid, name text, sure boolean, ending text, mail text) language sql stable security definer set search_path = public as $$
  with l as materialized (select f.id, f.full_name, coalesce(nullif(btrim(p.npn), ''), nullif(btrim(f.npn), '')) npn, p.eterna_as, array(select distinct n from unnest(array[f.full_name] || coalesce(team_people_names(p), '{}')) n) names
         from team_leaders(p_team) t(id) join profiles f on f.id = t.id and f.deleted_at is null and coalesce(f.is_active, true) left join team_people p on p.team_id = p_team and p.agent_id = f.id
        where coalesce(btrim(p_name), '') <> ''),
       q as materialized (select l.id, l.full_name, l.npn, team_names_agree(l.names, array[p_name]) s, exists (select 1 from unnest(l.eterna_as) v where team_name_same(v, p_name)) known from l)
  select q.id, q.full_name, coalesce(q.s in ('same', 'full') or q.known, false), right(q.npn, 4), regexp_replace(lower(btrim(account_email(q.id))), '^(.{1,3})[^@]*@', '\1…@') from q where q.s is not null or q.known $$;
-- Their leader, or null when it isn't clear (upline_asks asks) or it's nobody here. What a leader said about that name counts first.
create or replace function public.upline_one(p_team uuid, p_name text) returns uuid language sql stable security definer set search_path = public as $$
  select case when t.said ? upline_key(p_name) then (select l from team_leaders(p_team) l where l = (t.said -> upline_key(p_name) ->> 'id')::uuid)
              else (select (array_agg(w.id))[1] from upline_who(p_team, p_name) w where w.sure having count(*) = 1) end
    from (select coalesce((select d.uplines from door_teams d where d.team_id = p_team), '{}'::jsonb) said) t $$;
-- The same, for a whole run: many people share the one who invited them, so each name is only looked up once in it.
create or replace function public.upline_run(p_run uuid, p_team uuid, p_name text) returns uuid language plpgsql security definer set search_path = public as $$
declare k text := upline_key(p_name); m jsonb := coalesce(nullif(current_setting('ohvara.uplines', true), ''), '{}')::jsonb;
begin
  if k is null or p_run is null then return upline_one(p_team, p_name); end if;
  if m ->> 'run' is distinct from p_run::text then m := jsonb_build_object('run', p_run, 'ids', '{}'::jsonb); end if;
  if not m -> 'ids' ? k then m := jsonb_set(m, array['ids', k], coalesce(to_jsonb(upline_one(p_team, p_name)), 'null'::jsonb)); perform set_config('ohvara.uplines', m::text, true); end if;
  return (m -> 'ids' ->> k)::uuid;
end $$;
-- New, and nobody has them yet: no leader picked, nobody sent them a page, not from Recruiting (that has its own), no account, not selling.
create or replace function public.upline_free(p team_people) returns boolean language sql stable security definer set search_path = public as $$
  select p.handler is null and p.agent_id is null and p.application_id is null and p.step <> 'selling' and p.out is distinct from 'left' and not exists (select 1 from team_path w where w.person_id = p.id and w.made_by is not null) $$;
-- The questions on Agents, one a name: who is that? Worked out when the page opens, so it's gone the moment it's clear.
create or replace function public.upline_asks(p_team uuid) returns jsonb language sql stable security definer set search_path = public as $$
  with n as materialized (select upline_key(p.eterna_more ->> 'upline') key, min(p.eterna_more ->> 'upline') name, array_agg(p.name order by p.out is not null, p.eterna ->> 'at' desc nulls last, p.name) who
               from team_people p where p.team_id = p_team and p.eterna_more ? 'upline' and upline_free(p) and (p.out is null or packet_stage(p.eterna ->> 'status') in ('form', 'sign', 'look')) group by 1),
  o as (select n.key, w.id, w.name, w.sure, w.ending, w.mail, count(*) filter (where w.sure) over (partition by n.key) sures from n cross join lateral upline_who(p_team, n.name) w
         where n.key is not null and not exists (select 1 from door_teams d where d.team_id = p_team and d.uplines ? n.key))
  select coalesce(jsonb_agg(jsonb_build_object('upline', n.key, 'name', n.name, 'n', cardinality(n.who), 'who', to_jsonb(n.who[1:3]), 'options', x.options) order by n.name), '[]'::jsonb)
    from n join (select o.key, jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', o.id, 'name', o.name, 'end', o.ending, 'mail', case when o.ending is null then o.mail end)) order by o.name, o.id) options from o where o.sures > 1 and o.sure or o.sures = 0 group by o.key) x on x.key = n.key $$;
-- The answer. p_leader null = nobody here, or not sure: the team's owner keeps them, and it isn't asked again.
create or replace function public.upline_answer(p_key text, p_leader uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare ghost_ boolean := public.ghost_guard(); tid uuid := team_tracker_scope(); who text; nm text; x record; n int := 0;
begin
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));
  if coalesce(p_key, '') = '' or not exists (select 1 from jsonb_array_elements(upline_asks(tid)) a where a ->> 'upline' = p_key) then raise exception 'Someone already answered that' using errcode = 'P0001'; end if;
  if p_leader is not null and p_leader not in (select team_leaders(tid)) then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  select full_name into who from profiles where id = auth.uid(); select full_name into nm from profiles where id = p_leader;
  update door_teams set uplines = uplines || jsonb_build_object(p_key, jsonb_build_object('id', p_leader, 'by', auth.uid(), 'at', now())) where team_id = tid;
  if p_leader is not null then
    for x in select p.id, p.eterna_more ->> 'upline' up from team_people p where p.team_id = tid and p.eterna_more ? 'upline' and upline_key(p.eterna_more ->> 'upline') = p_key and upline_free(p) for update loop
      update team_people set handler = p_leader, updated_at = now() where id = x.id; n := n + 1;
      perform team_people_say(x.id, auth.uid(), who, 'note', nm || ' has them: ' || x.up || ' invited them in Eterna');
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'n', n);
end $$;
-- Open in Eterna and moved in the last 30 days: on the list, where they are, with a leader. Nobody hears it: no email, no alert, and no page goes out (a leader presses Send).
create or replace function public.packet_put(p_team uuid, p_ids uuid[]) returns jsonb language plpgsql security definer set search_path = public as $$
declare x team_people; came jsonb := '[]'; today_ date := door_today(); k text; who jsonb := '{}';
begin
  if not path_eterna(p_team) then return came; end if;
  for x in select p.* from team_people p where p.team_id = p_team and p.id = any (p_ids) and p.out = 'eterna' and p.agent_id is null and p.application_id is null and p.step <> 'selling' and p.eterna_gone is null and not p.eterna_more ? 'stay'
      and packet_stage(p.eterna ->> 'status') in ('form', 'sign', 'look') and p.eterna ->> 'at' ~ '^\d{4}-\d{2}-\d{2}$' and (p.eterna ->> 'at')::date >= today_ - 30
      and not exists (select 1 from save_policies s where s.person_id = p.id) order by p.created_at, p.id for update loop
    k := case when x.handler is null then upline_key(x.eterna_more ->> 'upline') end;
    if k is not null and not who ? k then who := who || jsonb_build_object(k, upline_one(p_team, x.eterna_more ->> 'upline')); end if;      -- once a name
    update team_people set out = null, followed_at = now(), step_at = now(), confirmed_at = now(), confirmed_by = 'Eterna', handler = coalesce(handler, (who ->> k)::uuid), updated_at = now() where id = x.id;
    perform team_people_say(x.id, null, 'Eterna', 'note', 'Put on the list. Their start in Eterna is still open');
    perform path_turns_sync(x.id, true);
    update path_turns set told_at = now(), mailed_at = now() where person_id = x.id and told_at is null;
    came := came || jsonb_build_array(jsonb_build_object('p', x.id, 'put', true, 'at', x.step_at) || case when x.handler is null then '{"led":true}'::jsonb else '{}'::jsonb end);
  end loop;
  return came;
end $$;
-- The same, taken back: only while nobody here has done anything with them.
create or replace function public.packet_unput(x jsonb) returns boolean language plpgsql security definer set search_path = public as $$
declare p team_people;
begin
  select * into p from team_people where id = (x ->> 'p')::uuid for update;
  if p.id is null or p.out is not null or p.confirmed_by is distinct from 'Eterna' or p.agent_id is not null or p.application_id is not null or exists (select 1 from team_path w where w.person_id = p.id)
     or exists (select 1 from team_people_log l where l.person_id = p.id and l.by_id is not null and l.at >= p.followed_at and l.text <> 'Eterna’s update was undone') then return false; end if;
  update team_people set out = 'eterna', followed_at = null, confirmed_at = null, confirmed_by = null, step_at = coalesce((x ->> 'at')::timestamptz, step_at), handler = case when x ? 'led' then null else handler end, updated_at = now() where id = p.id;
  delete from path_turns where person_id = p.id; delete from team_ai_asks where person_id = p.id; delete from team_tracker_news where person_id = p.id;
  return true;
end $$;

-- 7. Small changes to what's there. Each one is looked for first: if it reads another way by now, nothing is saved at all ------------
create temp table p1301 on commit drop as select fn, replace(was, E'\r', '') was, replace(now, E'\r', '') now, times, k from (values
    ('public.path_turns_now(team_people)', '  if w.person_id is null then return; end if;
  d := coalesce(w.done, ''{}''::jsonb) || p.done;',
      '  d := coalesce(w.done, ''{}''::jsonb) || p.done;
  -- P1301: Eterna sent their form back, its link may have run out, or they signed and no carrier moves. Also for somebody who has no page yet
  select t.key, t.note, t.since into key, note, since from packet_turn(p, packet_json(p), d, (s.imports -> ''contracting'' ->> ''at'')::timestamptz) t;
  if key is not null then return next; end if;
  note := null; since := null;
  if w.person_id is null then return; end if;', 1, 1),
    ('public.path_turns_sync(uuid,boolean)', 'when top.key = ''vtr'' then ''It’s your turn. VTR needs it 7 days before training.''',
      'when top.key = ''vtr'' then ''It’s your turn. VTR needs it 7 days before training.'' when top.key = ''fix'' then ''What they want changed is under Needs you.'' when top.key = ''relink'' then ''They’ve been on Eterna’s form for 10 days or more.'' when top.key = ''late'' or top.key = ''sign'' and path_eterna(p.team_id) then ''Bring them to Eterna’s contracting call.''', 1, 2),
    ('public.my_path_me(uuid)', '''flow'', w.auto_at is not null, ''turns'', path_turns_json(p.id),',
      '''flow'', w.auto_at is not null, ''packet'', packet_json(p), ''turns'', path_turns_json(p.id),', 1, 3),
    ('public.my_path_view(text,text)', '''{carriers,read_at,flow,turns,turn_who,held}''::text[]',
      '''{carriers,read_at,flow,turns,turn_who,held,packet}''::text[]', 1, 4),
    ('public.my_path_mail_list(timestamptz)', 'my_path_me(w.person_id) || jsonb_build_object(''pace'', w.pace,',
      'my_path_me(w.person_id) || jsonb_build_object(''done'', (select coalesce(jsonb_object_agg(e.k, jsonb_build_object(''at'', e.v ->> ''at'')), ''{}''::jsonb) from jsonb_each(coalesce(w.done, ''{}''::jsonb) || p.done) e(k, v)),      -- P1301: with the day, so a step that''s open again is open in the email too
           ''fix_new'', coalesce(p.eterna ->> ''status'' = ''Needs Agent Correction'' and (p.eterna ->> ''asked'')::timestamptz >= (select x.packet_at from app_settings x where x.id = 1), false), ''pace'', w.pace,', 1, 5),
    ('public.team_people_json(uuid)', '''imported_at'', p.imported_at, ''eterna'', p.eterna, ''calls'', door_calls_json(p.id),',
      '''imported_at'', p.imported_at, ''eterna'', p.eterna - ''{fix,asked,signed}''::text[], ''packet'', packet_json(p, (select path_eterna(p_team))) - ''fix'', ''calls'', door_calls_json(p.id),', 1, 6),
    ('public.team_tracker()', '''people'', team_people_json(tid), ''door'', door_for(tid),',
      '''people'', team_people_json(tid),
    -- P1301: what Eterna wants fixed, in its own words. Only here, for their leaders
    ''fixes'', coalesce((select jsonb_object_agg(p.id, p.eterna ->> ''fix'') from team_people p where p.team_id = tid and p.out is null and p.eterna ->> ''status'' = ''Needs Agent Correction'' and p.eterna ? ''fix''), ''{}''::jsonb), ''door'', door_for(tid),', 1, 7),
    ('public.eterna_person(uuid)', '''eterna'', p.eterna, ''calls'',',
      '''eterna'', p.eterna - ''{fix,asked,signed}''::text[], ''packet'', packet_json(p), ''upline'', p.eterna_more ->> ''upline'', ''calls'',', 1, 8),
    ('public.eterna_people_json(uuid)', '''gone'', q.eterna_gone, ''only'',',
      '''gone'', q.eterna_gone, ''upline'', q.eterna_more ->> ''upline'', ''lead'', (select u.full_name from profiles u where u.id = q.handler and u.deleted_at is null), ''only'',', 1, 9),
    ('public.my_eterna()', '''status'', p.eterna ->> ''status'', ''since'', p.eterna ->> ''at'') end,',
      '''status'', p.eterna ->> ''status'', ''since'', p.eterna ->> ''at'', ''fix'', case when p.eterna ->> ''status'' = ''Needs Agent Correction'' then p.eterna ->> ''fix'' end) end,', 1, 10),
    ('public.door_ctx(uuid,text,text)', '''eterna'', eterna, ''as'', to_jsonb(eterna_as),',
      '''eterna'', eterna, ''more'', eterna_more, ''as'', to_jsonb(eterna_as),', 1, 11),
    ('public.door_for(uuid)', 'from o group by o.ask, o.nm, o.which, o.pages) z), ''[]''::jsonb)) end from door_teams d',
      'from o group by o.ask, o.nm, o.which, o.pages) z), ''[]''::jsonb), ''uplines'', upline_asks(p_team)) end from door_teams d', 1, 12),
    ('public.my_path_save(text,jsonb,text)', '"sign_off":["Signed up for the Eterna sign off","signoff_session_at"]}'';',
      '"sign_off":["Signed up for the Eterna sign off","signoff_session_at"],"eterna_form":["Fill in Eterna’s form"],"eterna_sign":["Sign Eterna’s agreement"]}'';', 1, 13),
    ('public.team_tracker_change(uuid,jsonb)', '"signoff":["Final sign-off","signoff_at"]}'';',
      '"signoff":["Final sign-off","signoff_at"],"eterna_form":["Fill in Eterna’s form"],"eterna_sign":["Sign Eterna’s agreement"]}'';', 1, 14),
    ('public.recruit_change(uuid,jsonb,text,text)', '''{signed,ask,remind,answer,mail_again,unstuck}''::text[]',
      '''{signed,ask,remind,answer,mail_again,unstuck,fixed}''::text[]', 1, 15),
    ('public.recruit_change(uuid,jsonb,text,text)', 'in (''expectations'', ''contracts'', ''old_contracts''))',
      'in (''expectations'', ''contracts'', ''old_contracts'', ''eterna_form'', ''eterna_sign''))', 1, 16),
    ('public.recruit_change(uuid,jsonb,text,text)', '''{signed,ask,remind,answer,states,mail_again,unstuck}''::text[]',
      '''{signed,ask,remind,answer,states,mail_again,unstuck,fixed}''::text[]', 1, 17),
    ('public.path_say(uuid,jsonb,text,text)', '  if c ? ''mail_again'' then',
      '  -- P1301: they changed what Eterna sent back. It''s Eterna''s turn then; still there three days later, and it asks again
  if c ? ''fixed'' then
    if jsonb_typeof(c -> ''fixed'') is distinct from ''boolean'' then raise exception ''Nothing to change'' using errcode = ''P0001''; end if;
    if p.eterna ->> ''status'' is distinct from ''Needs Agent Correction'' then raise exception ''Eterna isn''''t waiting for that anymore'' using errcode = ''P0001'', hint = ''again''; end if;
    update team_people set fixed_at = case when (c ->> ''fixed'')::boolean then now() end, updated_at = now() where id = p.id;
    perform team_people_say(p.id, null, p_page, ''note'', case when (c ->> ''fixed'')::boolean then ''Fixed what Eterna asked for'' else ''Didn’t fix what Eterna asked for yet'' end);
  end if;
  if c ? ''mail_again'' then', 1, 18),
    ('public.eterna_set(uuid,text)', 'update team_people set out = ''eterna'', out_at = null, followed_at = null, updated_at = now() where id = p.id;',
      'update team_people set out = ''eterna'', out_at = null, followed_at = null, eterna_more = eterna_more || ''{"stay":true}''::jsonb, updated_at = now() where id = p.id;      -- P1301: and Eterna doesn''t put them back on', 1, 19),
    ('public.door_apply(uuid,text,date,uuid,jsonb,jsonb,uuid)', 'b jsonb := ''{}''; a jsonb := ''{}''; k text;',
      'b jsonb := ''{}''; a jsonb := ''{}''; k text; fx text; at_ timestamptz := coalesce((select z.at from door_runs z where z.id = p_run), now());      -- P1301
       ', 1, 20),
    ('public.door_apply(uuid,text,date,uuid,jsonb,jsonb,uuid)', '    n.carriers := cars;',
      '    n.carriers := cars;
    if p_row ->> ''outside'' ~ ''^\d{1,2}$'' and (p.eterna_more ->> ''outside'')::int is distinct from (p_row ->> ''outside'')::int then n.eterna_more := n.eterna_more || jsonb_build_object(''outside'', (p_row ->> ''outside'')::int, ''out_at'', at_) || case when (p_row ->> ''outside'')::int > 0 then ''{"had":true}''::jsonb else ''{}''::jsonb end; end if;      -- P1301: carriers they still have somewhere else', 1, 21),
    ('public.door_apply(uuid,text,date,uuid,jsonb,jsonb,uuid)', 'n.eterna := p.eterna || jsonb_build_object(''at'', p_row -> ''onb'' ->> ''at'');   -- P1289: they came in before that date did
    end if;',
      'n.eterna := p.eterna || jsonb_build_object(''at'', p_row -> ''onb'' ->> ''at'');   -- P1289: they came in before that date did
    end if;
    -- P1301: the first day it was signed, and what Eterna wants fixed. The note comes once, when it changed: a run without one leaves the last one as it is.
    st := n.eterna ->> ''status'';
    n.eterna := (n.eterna - ''signed'') || jsonb_strip_nulls(jsonb_build_object(''signed'', case when packet_stage(st) in (''look'', ''ok'') then
      coalesce(p.eterna ->> ''signed'', case when packet_stage(p.eterna ->> ''status'') in (''look'', ''ok'') then p.eterna ->> ''at'' end, n.eterna ->> ''at'') end));
    if st = ''Needs Agent Correction'' then
      fx := case when p_row ->> ''fix'' !~ ''@|\d{7}'' then nullif(left(btrim(p_row ->> ''fix''), 700), '''') end;
      if p.eterna ->> ''status'' is distinct from st then      -- sent back just now. Somebody seen here for the first time: since the day Eterna says
        n.eterna := n.eterna || jsonb_strip_nulls(jsonb_build_object(''fix'', fx, ''asked'', case when p.eterna is null and (n.eterna ->> ''at'')::date < (at_ at time zone ''America/Chicago'')::date then ((n.eterna ->> ''at'')::date + time ''12:00'') at time zone ''America/Chicago'' else at_ end));
      elsif fx is not null and fx is distinct from p.eterna ->> ''fix'' then      -- other words: Eterna asks again. The first words we get for somebody it waits for already aren''t new
        n.eterna := n.eterna || jsonb_build_object(''fix'', fx) || case when p.eterna ? ''fix'' then jsonb_build_object(''asked'', at_) else ''{}''::jsonb end;
      elsif fx is null and p_row ? ''noFix'' and p.eterna ? ''fix'' then n.eterna := (n.eterna - ''fix'') || jsonb_build_object(''asked'', at_); end if;      -- other words, with something in them that stays out
    end if;
    if btrim(p_row ->> ''upline'') ~ ''^[^<>"@]{2,120}$'' and btrim(p_row ->> ''upline'') is distinct from p.eterna_more ->> ''upline'' then
      n.eterna_more := n.eterna_more || jsonb_build_object(''upline'', btrim(p_row ->> ''upline''));
      if upline_free(p) then n.handler := upline_run(p_run, p_team, n.eterna_more ->> ''upline''); end if;      -- who invited them is their leader, when it''s clear who that is
    end if;', 1, 22),
    ('public.door_apply(uuid,text,date,uuid,jsonb,jsonb,uuid)', 'array[''npn'', ''email'', ''program'', ''states'', ''carriers'', ''eterna'', ''stats'']',
      'array[''npn'', ''email'', ''program'', ''states'', ''carriers'', ''eterna'', ''stats'', ''eterna_more'', ''handler'']', 1, 23),
    ('public.door_apply(uuid,text,date,uuid,jsonb,jsonb,uuid)', 'eterna = n.eterna, stats = n.stats, eterna_seen =',
      'eterna = n.eterna, stats = n.stats, eterna_more = n.eterna_more, handler = n.handler, eterna_seen =', 1, 24),
    ('public.door_save(uuid)', '  perform team_people_sync(r.team_id);   -- P1289: whoever signed up goes on the row Eterna has for them',
      '  -- P1301: this one is kept, so from here on it''s Eterna''s word about their steps
  if r.kind in (''onboarding'', ''contracting'') then
    update team_people q set eterna_kept = q.eterna_kept || jsonb_build_object(r.kind, r.at) where q.team_id = r.team_id and q.id = any (r.found) and coalesce((q.eterna_kept ->> r.kind)::timestamptz < r.at, true);
  end if;
  -- signed, and not on the contracting page: nothing of theirs changed, so this is what makes their leader''s line look again (path_follow_person)
  if r.kind = ''contracting'' then
    update team_people q set updated_at = now() where q.team_id = r.team_id and q.out is null and q.step <> ''selling'' and q.id <> all (r.found) and packet_stage(q.eterna ->> ''status'') in (''look'', ''ok'') and not contract_moved(q.carriers);
  end if;
  perform team_people_sync(r.team_id);   -- P1289: whoever signed up goes on the row Eterna has for them
  if r.kind = ''onboarding'' then bef := bef || packet_put(r.team_id, r.found); end if;   -- P1301: open and moved lately: on the list', 1, 25),
    ('public.door_run_undo(uuid)', '    if x ? ''new'' then continue; end if;   -- P1289',
      '    if x ? ''new'' then continue; end if;   -- P1289
    if x ? ''put'' then if not packet_unput(x) then kept := kept + 1; end if; continue; end if;   -- P1301', 1, 26),
    ('public.door_run_undo(uuid)', 'stats = nullif(q.stats, ''null''::jsonb), eterna_seen =',
      'stats = nullif(q.stats, ''null''::jsonb), eterna_more = q.eterna_more, handler = q.handler, eterna_seen =', 1, 27),
    ('public.door_run_undo(uuid)', 'if r.kind = ''contracting'' then perform path_unmove(p.id, r.at); end if;',
      'if r.kind in (''contracting'', ''onboarding'') then perform path_unmove(p.id, r.at); end if;', 1, 28),
    ('public.door_run_undo(uuid)', '  perform pay_unapply(r.id);   -- P1284',
      '  -- P1301: back to the last one that was kept before it
  if r.kind in (''onboarding'', ''contracting'') then
    update team_people q set eterna_kept = case when z.at is null then q.eterna_kept - r.kind else q.eterna_kept || jsonb_build_object(r.kind, z.at) end
      from (select f.id, (select max(o.at) from door_runs o where o.team_id = r.team_id and o.kind = r.kind and o.status = ''saved'' and f.id = any (o.found)) at from unnest(r.found) f(id)) z where q.id = z.id;
  end if;
  perform pay_unapply(r.id);   -- P1284', 1, 29),
    ('public.my_way()', '    if not way_can(p, p.agent_id) then return ''{"on":false}''::jsonb; end if;',
      '    if not way_can(p, p.agent_id) then return ''{"on":false}''::jsonb || coalesce(fix_mine(auth.uid()), ''{}''::jsonb); end if;      -- P1301: on the list as selling, and no sale yet', 1, 30),
    ('public.my_way()', '  if p.id is null then return ''{"on":false}''::jsonb; end if;',
      '  if p.id is null then return ''{"on":false}''::jsonb || coalesce(fix_mine(auth.uid()), ''{}''::jsonb); end if;      -- P1301: they sell already, and Eterna wants something fixed', 1, 31),
    ('public.my_way_save(jsonb,text)', '  if p.id is null then raise exception ''This is closed now. Open the page again.'' using errcode = ''P0001'', hint = ''out''; end if;',
      '  if p_change ? ''fixed'' and not exists (select 1 from team_path x where x.person_id = p.id and x.user_id = p.agent_id and x.way is not null) then      -- P1301: no list on their Overview
    select q.* into p from team_people q where q.id = (fix_mine(auth.uid()) #>> ''{fix,me,id}'')::uuid;
    if p.id is null then raise exception ''Eterna isn''''t waiting for that anymore'' using errcode = ''P0001'', hint = ''again''; end if;
    perform path_say(p.id, jsonb_build_object(''fixed'', p_change -> ''fixed''), split_part(btrim(p.name), '' '', 1) || '' (their page)'', door_today()::text);
    return my_way();
  end if;
  if p.id is null then raise exception ''This is closed now. Open the page again.'' using errcode = ''P0001'', hint = ''out''; end if;', 1, 32),
    ('public.team_people_merge(uuid,uuid,boolean)', '    eterna_as = array(select distinct v from unnest(k.eterna_as || d.eterna_as) v),',
      '    -- P1301: the later word of each
    fixed_at = greatest(k.fixed_at, d.fixed_at),
    eterna_kept = coalesce((select jsonb_object_agg(z.key, z.at) from (select e.key, max((e.value #>> ''{}'')::timestamptz) at from (select * from jsonb_each(k.eterna_kept) union all select * from jsonb_each(d.eterna_kept)) e group by e.key) z), ''{}''::jsonb),
    eterna_more = d.eterna_more || k.eterna_more || case when d.eterna_more ->> ''out_at'' > coalesce(k.eterna_more ->> ''out_at'', '''') then jsonb_build_object(''outside'', d.eterna_more -> ''outside'', ''out_at'', d.eterna_more -> ''out_at'') else ''{}''::jsonb end,
    eterna_as = array(select distinct v from unnest(k.eterna_as || d.eterna_as) v),', 1, 33),
    ('public.my_path_mail_take(uuid,text)', 'set mails = mails || jsonb_build_object(p_mail, now()), mail_at = now()',
      'set mails = mails || (select jsonb_object_agg(k, now()) from unnest(string_to_array(p_mail, '' '')) k), mail_at = now()      -- P1301: more than one thing in it', 1, 34),
    ('public.my_path_mail_back(uuid,text)', 'set mails = mails - p_mail, mail_at = null',
      'set mails = mails - string_to_array(p_mail, '' ''), mail_at = null', 1, 35),
    ('public.account_clear_person(uuid,profiles,boolean)', 'eterna = null, eterna_as = ''{}'', eterna_seen = ''{}'',',
      'eterna = null, fixed_at = null, eterna_kept = ''{}'', eterna_more = ''{}'', eterna_as = ''{}'', eterna_seen = ''{}'',', 1, 36),
    ('public.account_let_go(uuid, profiles, uuid[], text[], text[], text[])', 'eterna = case when npn_ then null else p.eterna end where id = p.id;',
      'eterna = case when npn_ then null else p.eterna end, fixed_at = case when npn_ then null else p.fixed_at end, eterna_kept = case when npn_ then ''{}''::jsonb else p.eterna_kept end, eterna_more = case when npn_ then ''{}''::jsonb else p.eterna_more end where id = p.id;', 1, 37)
  ) v(fn, was, now, times, k);
do $do$
declare f record; r record; d text; n int; crlf boolean;
begin
  for f in select fn from p1301 group by fn order by min(k) loop
    d := pg_get_functiondef(to_regprocedure(f.fn));
    if d is null then raise exception 'P1301: % isn''t there', f.fn; end if;
    crlf := position(E'\r\n' in d) > 0;      -- one of them has the line ends of Windows: it keeps them, so the undo gives back the very same text
    d := replace(d, E'\r', '');
    for r in select * from p1301 where fn = f.fn order by k loop
      if position(r.now in d) > 0 then continue; end if;      -- done already
      n := (length(d) - length(replace(d, r.was, ''))) / length(r.was);
      if n <> r.times then raise exception 'P1301: % says something else now (% found, % wanted): %', f.fn, n, r.times, left(r.was, 90); end if;
      d := replace(d, r.was, r.now);
    end loop;
    execute case when crlf then replace(d, E'\n', E'\r\n') else d end;
  end loop;
end $do$;
drop table p1301;

-- 8. Rights: the page asks for its own things only. The rest is for the functions above, and for the server -------------------------
do $$
declare f text;
begin
  foreach f in array array['packet_stage(text)', 'contract_moved(jsonb)', 'packet_json(team_people,boolean)', 'packet_says(jsonb,jsonb,text)', 'packet_no(jsonb,jsonb,jsonb,text)', 'packet_done(jsonb,jsonb,jsonb,text)', 'packet_turn(team_people,jsonb,jsonb,timestamptz)', 'packet_signed(team_people,team_path,jsonb,jsonb,date)',
    'upline_key(text)', 'upline_who(uuid,text)', 'upline_one(uuid,text)', 'upline_run(uuid,uuid,text)', 'upline_free(team_people)', 'upline_asks(uuid)', 'upline_answer(text,uuid)', 'packet_put(uuid,uuid[])', 'packet_unput(jsonb)', 'fix_mine(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  grant execute on function public.upline_answer(text, uuid) to authenticated;
end $$;

-- 9. The day this goes live. Nobody hears a thing about it: what waits for a leader today is on their page, already told -------------
-- The updates that were kept so far: who each of them had.
update public.team_people p set eterna_kept = x.kept
  from (select q.id, jsonb_object_agg(q.kind, q.at) kept from (select f.id, r.kind, max(r.at) at from door_runs r cross join lateral unnest(r.found) f(id) where r.status = 'saved' and r.kind in ('onboarding', 'contracting') group by f.id, r.kind) q group by q.id) x
 where p.id = x.id and p.eterna_kept = '{}'::jsonb;
do $$
declare x record;
begin
  for x in select d.team_id from door_teams d where d.is_on loop
    begin perform packet_put(x.team_id, array(select id from team_people where team_id = x.team_id and out = 'eterna')); exception when others then raise warning 'P1301 on the list %: %', x.team_id, sqlerrm; end;
  end loop;
  for x in select p.id from team_people p join team_tracker_settings s on s.team_id = p.team_id and s.paths_on where p.out is null and p.eterna is not null loop
    begin
      perform path_turns_sync(x.id, true);
      update path_turns t set told_at = now(), mailed_at = now() where t.person_id = x.id and t.told_at is null and t.key in ('fix', 'relink', 'late');
    exception when others then raise warning 'P1301 first look %: %', x.id, sqlerrm; end;
  end loop;
end $$;
create constraint trigger path_follow_person after insert or update on public.team_people deferrable initially deferred for each row execute function public.path_follow();
