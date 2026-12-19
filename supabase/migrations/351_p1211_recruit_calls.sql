-- P1211 (Brayden, Dec 18): applicants on saintimperialgroup.com book a short recruitment call. It lands on EVERY Team
-- Leader's portal calendar (a "Recruiting" layer). Any leader can Accept it (it's theirs); another leader can Request to
-- take it, and the one who has it accepts or denies. Every move is logged on the applicant's Recruiting card.
--   * Slots: 15-minute calls when at least one leader is free (their weekly recruiting hours; default Mon-Sat
--     9 AM-7 PM Central), never more calls at once than free leaders, at least 2 hours' notice, up to 14 days out.
--   * The applicant books, moves or cancels with the private link from their application (book_token); service role only
--     (the public function recruit-call). Emails to the applicant are sent by that function.
--   * Alerts: a booking → every leader (bell + push + email) + admins + Discord #leaders-chat (no phone/email there).
--     Unclaimed 1 hour before → leaders again + admins warned. The owner: 15 minutes before, then "How did it go?".
--   * Recruiting: new stage "Call booked" (booked) between New and Contacted. Booking moves New → Call booked;
--     the applicant cancelling moves it back. "How did it go?": Next step → Interview, No show → New, Not a fit → Not a fit.
-- No texts to applicants (SMS waits on Brayden's yes: A2P / consent).

-- 1. Stage "Call booked"; the applicant's private booking link; a "call" kind in the log.
alter table public.team_applications drop constraint if exists team_applications_stage_check;
alter table public.team_applications add constraint team_applications_stage_check
  check (stage in ('new', 'booked', 'contacted', 'interview', 'contracting', 'joined', 'not_fit'));
alter table public.team_applications add column if not exists book_token text;
create unique index if not exists team_applications_book_token on public.team_applications (book_token) where book_token is not null;
alter table public.team_application_log drop constraint if exists team_application_log_kind_check;
alter table public.team_application_log add constraint team_application_log_kind_check
  check (kind in ('stage', 'note', 'assign', 'invite', 'call'));

-- 2. Each leader's recruiting hours (their own clock). No row = the default week.
create table if not exists public.recruit_hours (
  leader_id  uuid primary key references public.profiles(id) on delete cascade,
  week       jsonb not null check (jsonb_typeof(week) = 'object'),
  tz         text not null default 'America/Chicago',
  updated_at timestamptz not null default now()
);
alter table public.recruit_hours enable row level security;
revoke all on public.recruit_hours from anon, authenticated;

create or replace function public.recruit_default_week() returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_build_object(
    'Mon', jsonb_build_object('on', true, 'start', '9:00 AM', 'end', '7:00 PM'),
    'Tue', jsonb_build_object('on', true, 'start', '9:00 AM', 'end', '7:00 PM'),
    'Wed', jsonb_build_object('on', true, 'start', '9:00 AM', 'end', '7:00 PM'),
    'Thu', jsonb_build_object('on', true, 'start', '9:00 AM', 'end', '7:00 PM'),
    'Fri', jsonb_build_object('on', true, 'start', '9:00 AM', 'end', '7:00 PM'),
    'Sat', jsonb_build_object('on', true, 'start', '9:00 AM', 'end', '7:00 PM'),
    'Sun', jsonb_build_object('on', false, 'start', '9:00 AM', 'end', '7:00 PM'))
$$;

-- '9:00 AM' → 540 (minutes after midnight); null when it isn't a clock.
create or replace function public.recruit_clock_min(p text) returns int
language plpgsql immutable set search_path = public as $$
declare m text[] := regexp_match(coalesce(p, ''), '^\s*(\d{1,2}):(\d{2})\s*([AaPp][Mm])\s*$');
begin
  if m is null or m[1]::int not between 1 and 12 or m[2]::int > 59 then return null; end if;
  return ((m[1]::int % 12) + case when upper(m[3]) = 'PM' then 12 else 0 end) * 60 + m[2]::int;
end; $$;

-- 'Fri, Dec 19 at 2:30 PM CT' (Central: the team's clock, the same in every alert).
create or replace function public.recruit_when(p timestamptz) returns text
language sql stable set search_path = public as $$
  select to_char(p at time zone 'America/Chicago', 'Dy, Mon FMDD "at" FMHH12:MI AM') || ' CT'
$$;

-- 3. The calls, and the requests to take one over.
create table if not exists public.recruit_calls (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid not null references public.team_applications(id) on delete cascade,
  team_id         uuid not null references public.agent_teams(id) on delete cascade,
  starts_at       timestamptz not null,
  minutes         int not null default 15 check (minutes between 5 and 120),
  tz              text,                       -- the applicant's zone, to show times back to them
  status          text not null default 'booked' check (status in ('booked', 'canceled')),
  owner_id        uuid references public.profiles(id) on delete set null,
  claimed_at      timestamptz,
  outcome         text check (outcome in ('next', 'no_show', 'not_fit')),
  outcome_at      timestamptz,
  outcome_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  moved_at        timestamptz,
  canceled_at     timestamptz,
  canceled_by     text,
  nudged_at       timestamptz,                -- unclaimed 1 h before: leaders reminded, admins warned
  owner_told_at   timestamptz,                -- the owner's 15-minute reminder
  ask_at          timestamptz,                -- "How did it go?" asked
  mail_confirm_at timestamptz,                -- applicant emails (recruit-call)
  mail_remind_at  timestamptz,
  discord_at      timestamptz
);
create unique index if not exists recruit_calls_one_open on public.recruit_calls (application_id) where status = 'booked';
create index if not exists recruit_calls_team_at on public.recruit_calls (team_id, starts_at) where status = 'booked';
alter table public.recruit_calls enable row level security;
revoke all on public.recruit_calls from anon, authenticated;

create table if not exists public.recruit_call_requests (
  id         uuid primary key default gen_random_uuid(),
  call_id    uuid not null references public.recruit_calls(id) on delete cascade,
  from_id    uuid not null references public.profiles(id) on delete cascade,
  to_id      uuid references public.profiles(id) on delete set null,
  status     text not null default 'pending' check (status in ('pending', 'accepted', 'denied', 'void')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index if not exists recruit_call_requests_one on public.recruit_call_requests (call_id, from_id) where status = 'pending';
alter table public.recruit_call_requests enable row level security;
revoke all on public.recruit_call_requests from anon, authenticated;

-- 4. Alerts (bell + push + email, each can be muted in Settings).
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select v.type, v.roles, v.label, v.mail, 'notify', true, true, false, true,
       coalesce((select max(sort) from public.notification_types), 0) + v.n, true
  from (values ('recruit_call', array['agent'], 'A recruitment call was booked', true, 1),
               ('recruit_call_handoff', array['agent'], 'A leader asked to take your recruitment call', true, 2),
               ('recruit_call_soon', array['agent'], 'Recruitment call reminders', false, 3),
               ('recruit_call_admin', array['admin'], 'Recruitment call booked, or nobody claimed it', true, 4)) v(type, roles, label, mail, n)
 where not exists (select 1 from public.notification_types t where t.type = v.type);

-- 5. Open times for a team: every 15 minutes, 2 hours to 14 days out, where free leaders outnumber the calls already
--    there. A leader is free when it's inside their hours and they don't own a call then. p_skip: the call being moved.
create or replace function public.recruit_open_slots(p_team uuid, p_skip uuid default null, p_now timestamptz default now())
returns setof timestamptz language sql stable security definer set search_path = public as $$
  with lim as (
    select to_timestamp(ceil(extract(epoch from p_now + interval '2 hours') / 900) * 900) t0, p_now + interval '14 days' t1),
  slot as (select generate_series(t0, t1, interval '15 minutes') s from lim),
  lead as (
    select l id, coalesce(h.week, recruit_default_week()) w, coalesce(h.tz, 'America/Chicago') tz
      from team_leaders(p_team) l left join recruit_hours h on h.leader_id = l),
  free as (
    select x.s, count(*) n
      from slot x cross join lead d
      cross join lateral (select x.s at time zone d.tz loc) a
      cross join lateral (select d.w -> (array['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'])[extract(dow from a.loc)::int + 1] dw,
                                 extract(hour from a.loc)::int * 60 + extract(minute from a.loc)::int m) b
     where coalesce((b.dw ->> 'on')::boolean, false)
       and b.m >= recruit_clock_min(b.dw ->> 'start') and b.m + 15 <= recruit_clock_min(b.dw ->> 'end')
       and not exists (select 1 from recruit_calls c where c.owner_id = d.id and c.status = 'booked' and c.id is distinct from p_skip
                          and c.starts_at < x.s + interval '15 minutes' and c.starts_at + make_interval(mins => c.minutes) > x.s)
     group by x.s)
  select f.s from free f
   where f.n > (select count(*) from recruit_calls c where c.team_id = p_team and c.status = 'booked' and c.owner_id is null
                  and c.id is distinct from p_skip
                  and c.starts_at < f.s + interval '15 minutes' and c.starts_at + make_interval(mins => c.minutes) > f.s)
   order by f.s
$$;

-- 6. The applicant's link (team-apply, right after their application is saved): their open application's token, made
--    once and kept (so the emailed link keeps working). booked = they already have a call (no token handed out again).
create or replace function public.recruit_book_token(p_email text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a team_applications; c recruit_calls;
begin
  select * into a from team_applications where lower(email) = lower(btrim(p_email)) and status = 'pending'
   order by created_at desc limit 1 for update;
  if a.id is null then return jsonb_build_object('ok', false); end if;
  select * into c from recruit_calls where application_id = a.id and status = 'booked';
  if c.id is not null then return jsonb_build_object('ok', true, 'booked', true, 'at', c.starts_at); end if;
  if a.book_token is null then
    a.book_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    update team_applications set book_token = a.book_token where id = a.id;
  end if;
  return jsonb_build_object('ok', true, 'token', a.book_token);
end; $$;

-- The applicant's view: first name, their call (if any), and the open times.
create or replace function public.recruit_call_view(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a team_applications; c recruit_calls; t agent_teams;
begin
  if coalesce(length(p_token), 0) < 32 then raise exception 'That link isn''t right' using errcode = 'P0001', hint = 'bad_token'; end if;
  select * into a from team_applications where book_token = p_token;
  if a.id is null then raise exception 'That link isn''t right' using errcode = 'P0001', hint = 'bad_token'; end if;
  select * into t from agent_teams where id = a.team_id;
  select * into c from recruit_calls where application_id = a.id and status = 'booked';
  return jsonb_build_object('ok', true, 'first', a.first_name, 'team', t.name, 'minutes', 15, 'closed', a.status <> 'pending',
    'call', case when c.id is null then null else jsonb_build_object('at', c.starts_at, 'minutes', c.minutes, 'tz', c.tz,
                                                                      'past', c.starts_at < now()) end,
    'slots', case when a.status <> 'pending' then '[]'::jsonb
                  else coalesce((select jsonb_agg(s order by s) from recruit_open_slots(a.team_id, c.id) s), '[]'::jsonb) end);
end; $$;

-- Book (or move) the call.
create or replace function public.recruit_call_book(p_token text, p_at timestamptz, p_tz text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a team_applications; c recruit_calls; t agent_teams; moved boolean := false; was timestamptz; nm text; det text; l uuid;
        ztz text := case when p_tz is not null and exists (select 1 from pg_timezone_names where name = p_tz) then p_tz end;
begin
  if coalesce(length(p_token), 0) < 32 then raise exception 'That link isn''t right' using errcode = 'P0001', hint = 'bad_token'; end if;
  select * into a from team_applications where book_token = p_token for update;
  if a.id is null then raise exception 'That link isn''t right' using errcode = 'P0001', hint = 'bad_token'; end if;
  if a.status <> 'pending' then raise exception 'This application is closed' using errcode = 'P0001', hint = 'closed'; end if;
  perform pg_advisory_xact_lock(hashtext('recruit_calls:' || a.team_id::text));  -- one booking at a time per team
  select * into c from recruit_calls where application_id = a.id and status = 'booked' for update;
  if c.id is not null and c.starts_at <= now() then raise exception 'Your call time has passed' using errcode = 'P0001', hint = 'past'; end if;
  if p_at is null or not exists (select 1 from recruit_open_slots(a.team_id, c.id) s where s = p_at) then
    raise exception 'That time was just taken. Pick another.' using errcode = 'P0001', hint = 'taken';
  end if;
  select * into t from agent_teams where id = a.team_id;
  nm := a.first_name || ' ' || a.last_name;
  if c.id is null then
    insert into recruit_calls (application_id, team_id, starts_at, tz) values (a.id, a.team_id, p_at, ztz) returning * into c;
  else
    was := c.starts_at; moved := true;
    update recruit_calls set starts_at = p_at, tz = coalesce(ztz, tz), moved_at = now(), nudged_at = null, owner_told_at = null,
                             ask_at = null, mail_confirm_at = null, mail_remind_at = null
     where id = c.id returning * into c;
  end if;
  insert into team_application_log (application_id, by_name, kind, note)
  values (a.id, a.first_name || ' (on the site)', 'call',
          case when moved then 'Moved the call from ' || recruit_when(was) || ' to ' || recruit_when(p_at) else 'Booked a call for ' || recruit_when(p_at) end);
  if a.stage = 'new' then
    update team_applications set stage = 'booked', stage_at = now() where id = a.id;
    insert into team_application_log (application_id, by_name, kind, from_stage, to_stage) values (a.id, 'Booked on the site', 'stage', 'new', 'booked');
  end if;
  det := recruit_when(p_at) || ' · ' || initcap(team_recruit_path_word(a.path)) || ' · ' || a.state
         || case when c.owner_id is null then '. Open it to accept it.' else '.' end;
  if moved and c.owner_id is not null then
    perform notify(c.owner_id, 'recruit_call', nm || ' moved your recruitment call', det, '/agent/calendar?recruit=' || c.id, true,
                   'rcall_move:' || c.id || ':' || extract(epoch from p_at)::bigint, jsonb_build_object('application_id', a.id));
  else
    for l in select team_leaders(a.team_id) loop
      perform notify(l, 'recruit_call', case when moved then nm || ' moved their recruitment call' else 'Recruitment call booked: ' || nm end,
                     det, '/agent/calendar?recruit=' || c.id, true,
                     'rcall:' || c.id || ':' || extract(epoch from p_at)::bigint || ':' || l, jsonb_build_object('application_id', a.id));
    end loop;
    perform route_notify_admins('recruit_call_admin', case when moved then nm || ' moved their recruitment call' else 'Recruitment call booked: ' || nm end,
                                recruit_when(p_at) || ' with ' || t.name || '. Waiting for a Team Leader to accept it.', '/admin/agents?tab=ours',
                                'rcall:' || c.id || ':' || extract(epoch from p_at)::bigint);
  end if;
  return jsonb_build_object('ok', true, 'id', c.id, 'at', c.starts_at, 'minutes', c.minutes, 'moved', moved, 'was', was,
                            'first', a.first_name, 'email', a.email, 'team', t.name, 'token', a.book_token);
end; $$;

-- Cancel (the applicant). Back to New ("Needs a time"); whoever had it, or every leader, is told.
create or replace function public.recruit_call_cancel(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a team_applications; c recruit_calls; l uuid; nm text;
begin
  if coalesce(length(p_token), 0) < 32 then raise exception 'That link isn''t right' using errcode = 'P0001', hint = 'bad_token'; end if;
  select * into a from team_applications where book_token = p_token for update;
  if a.id is null then raise exception 'That link isn''t right' using errcode = 'P0001', hint = 'bad_token'; end if;
  select * into c from recruit_calls where application_id = a.id and status = 'booked' for update;
  if c.id is null then return jsonb_build_object('ok', true, 'none', true); end if;
  if c.starts_at <= now() then raise exception 'Your call time has passed' using errcode = 'P0001', hint = 'past'; end if;
  update recruit_calls set status = 'canceled', canceled_at = now(), canceled_by = 'applicant' where id = c.id;
  update recruit_call_requests set status = 'void', decided_at = now() where call_id = c.id and status = 'pending';
  nm := a.first_name || ' ' || a.last_name;
  insert into team_application_log (application_id, by_name, kind, note) values (a.id, a.first_name || ' (on the site)', 'call', 'Canceled the call for ' || recruit_when(c.starts_at));
  if a.stage = 'booked' then
    update team_applications set stage = 'new', stage_at = now() where id = a.id;
    insert into team_application_log (application_id, by_name, kind, from_stage, to_stage) values (a.id, 'Canceled on the site', 'stage', 'booked', 'new');
  end if;
  for l in select x from (select c.owner_id x where c.owner_id is not null union select team_leaders(a.team_id) where c.owner_id is null) q loop
    perform notify(l, 'recruit_call', nm || ' canceled their recruitment call', recruit_when(c.starts_at) || ' is free again. They''re back in Recruiting as Needs a time.',
                   '/agent/team?tab=recruiting', false, 'rcall_cancel:' || c.id || ':' || l, jsonb_build_object('application_id', a.id));
  end loop;
  return jsonb_build_object('ok', true, 'id', c.id, 'at', c.starts_at, 'tz', c.tz, 'first', a.first_name, 'email', a.email,
                            'team', (select name from agent_teams where id = a.team_id));
end; $$;

revoke all on function public.recruit_default_week() from public, anon, authenticated;
revoke all on function public.recruit_clock_min(text) from public, anon, authenticated;
revoke all on function public.recruit_when(timestamptz) from public, anon, authenticated;
revoke all on function public.recruit_open_slots(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.recruit_book_token(text) from public, anon, authenticated;
revoke all on function public.recruit_call_view(text) from public, anon, authenticated;
revoke all on function public.recruit_call_book(text, timestamptz, text) from public, anon, authenticated;
revoke all on function public.recruit_call_cancel(text) from public, anon, authenticated;
grant execute on function public.recruit_book_token(text) to service_role;
grant execute on function public.recruit_call_view(text) to service_role;
grant execute on function public.recruit_call_book(text, timestamptz, text) to service_role;
grant execute on function public.recruit_call_cancel(text) to service_role;

-- 7. The leaders' side. Who: a Team Leader of a house team (team_recruit_team), or an admin (sees, can't claim).
create or replace function public.recruit_is_leader(p_team uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and auth.uid() in (select team_leaders(p_team))
$$;
revoke all on function public.recruit_is_leader(uuid) from public, anon, authenticated;

-- The calls for the calendar (and the Recruiting cards): window around now, with the applicant and pending requests.
create or replace function public.recruit_calls(p_from timestamptz default null, p_to timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); adm boolean := is_admin(); tid uuid := team_recruit_team();
begin
  if me is null or (not adm and tid is null) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  return jsonb_build_object('me', me, 'admin', adm, 'leader', tid is not null,
    'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name)
                           from profiles p where p.id in (select team_leaders(coalesce(tid, agent_team_ours())))), '[]'::jsonb),
    'calls', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'at', c.starts_at, 'minutes', c.minutes, 'tz', c.tz, 'owner_id', c.owner_id, 'owner_name', op.full_name,
        'claimed_at', c.claimed_at, 'outcome', c.outcome, 'created_at', c.created_at, 'moved_at', c.moved_at,
        'app', jsonb_build_object('id', a.id, 'first', a.first_name, 'name', a.first_name || ' ' || a.last_name, 'email', a.email,
                 'phone', a.phone, 'state', a.state, 'licensed', a.licensed, 'path', a.path, 'years', a.years, 'note', a.note,
                 'source', a.source, 'utm', a.utm, 'stage', a.stage, 'status', a.status),
        'requests', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'from_id', q.from_id, 'from_name', fp.full_name, 'at', q.created_at)
                                 order by q.created_at)
                                from recruit_call_requests q join profiles fp on fp.id = q.from_id
                               where q.call_id = c.id and q.status = 'pending'), '[]'::jsonb))
        order by c.starts_at)
      from recruit_calls c join team_applications a on a.id = c.application_id join agent_teams t on t.id = c.team_id
      left join profiles op on op.id = c.owner_id
     where c.status = 'booked' and t.kind = 'house' and (adm or c.team_id = tid)
       and c.starts_at >= coalesce(p_from, now() - interval '14 days') and c.starts_at < coalesce(p_to, now() + interval '30 days')), '[]'::jsonb));
end; $$;

-- Accept an unclaimed call: it's mine (and I'm handling the applicant).
create or replace function public.recruit_call_claim(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c recruit_calls; who text; other text;
begin
  select * into c from recruit_calls where id = p_id for update;
  if c.id is null or c.status <> 'booked' then raise exception 'That call was canceled' using errcode = 'P0001'; end if;
  if not recruit_is_leader(c.team_id) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  if c.owner_id = me then return jsonb_build_object('ok', true, 'already', true); end if;
  if c.owner_id is not null then
    select full_name into other from profiles where id = c.owner_id;
    raise exception '% already took it. You can ask to take it.', split_part(coalesce(other, 'Another leader'), ' ', 1) using errcode = 'P0001', hint = 'taken';
  end if;
  select full_name into who from profiles where id = me;
  update recruit_calls set owner_id = me, claimed_at = now() where id = c.id;
  update team_applications set assigned_to = me where id = c.application_id;
  insert into team_application_log (application_id, by_id, by_name, kind, note) values (c.application_id, me, who, 'call', who || ' took the call');
  return jsonb_build_object('ok', true);
end; $$;

-- Ask the leader who has it to hand it over.
create or replace function public.recruit_call_request(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c recruit_calls; who text; nm text; rid uuid;
begin
  select * into c from recruit_calls where id = p_id for update;
  if c.id is null or c.status <> 'booked' then raise exception 'That call was canceled' using errcode = 'P0001'; end if;
  if not recruit_is_leader(c.team_id) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  if c.owner_id is null then raise exception 'Nobody has it yet. Accept it instead.' using errcode = 'P0001', hint = 'open'; end if;
  if c.owner_id = me then raise exception 'It''s already yours' using errcode = 'P0001'; end if;
  if c.starts_at + make_interval(mins => c.minutes) <= now() then raise exception 'That call is over' using errcode = 'P0001'; end if;
  if exists (select 1 from recruit_call_requests where call_id = c.id and from_id = me and status = 'pending') then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  insert into recruit_call_requests (call_id, from_id, to_id) values (c.id, me, c.owner_id) returning id into rid;
  select full_name into who from profiles where id = me;
  select first_name || ' ' || last_name into nm from team_applications where id = c.application_id;
  insert into team_application_log (application_id, by_id, by_name, kind, note) values (c.application_id, me, who, 'call', who || ' asked to take the call');
  perform notify(c.owner_id, 'recruit_call_handoff', who || ' wants to take your call with ' || nm,
                 recruit_when(c.starts_at) || '. Accept or deny.', '/agent/calendar?recruit=' || c.id, true,
                 'rcall_req:' || rid, jsonb_build_object('application_id', c.application_id));
  return jsonb_build_object('ok', true, 'id', rid);
end; $$;

-- The one who has it answers. Accept → it moves over (and they're handling the applicant). Other asks are closed.
create or replace function public.recruit_call_answer(p_request uuid, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); q recruit_call_requests; c recruit_calls; who text; them text; nm text;
begin
  select * into q from recruit_call_requests where id = p_request for update;
  if q.id is null then raise exception 'That ask is gone' using errcode = 'P0001'; end if;
  select * into c from recruit_calls where id = q.call_id for update;
  if q.status <> 'pending' or c.status <> 'booked' then raise exception 'That ask was already answered' using errcode = 'P0001', hint = 'done'; end if;
  if c.owner_id is distinct from me then raise exception 'Only the leader who has the call can answer' using errcode = '42501'; end if;
  select full_name into who from profiles where id = me;
  select full_name into them from profiles where id = q.from_id;
  select first_name || ' ' || last_name into nm from team_applications where id = c.application_id;
  if p_accept then
    if q.from_id not in (select team_leaders(c.team_id)) then raise exception 'They''re not a Team Leader anymore' using errcode = 'P0001'; end if;
    update recruit_call_requests set status = 'accepted', decided_at = now() where id = q.id;
    update recruit_call_requests set status = 'void', decided_at = now() where call_id = c.id and status = 'pending' and id <> q.id;
    update recruit_calls set owner_id = q.from_id, claimed_at = now(), owner_told_at = null where id = c.id;
    update team_applications set assigned_to = q.from_id where id = c.application_id;
    insert into team_application_log (application_id, by_id, by_name, kind, note) values (c.application_id, me, who, 'call', who || ' gave the call to ' || them);
  else
    update recruit_call_requests set status = 'denied', decided_at = now() where id = q.id;
    insert into team_application_log (application_id, by_id, by_name, kind, note) values (c.application_id, me, who, 'call', who || ' kept the call');
  end if;
  perform notify(q.from_id, 'recruit_call_handoff',
                 case when p_accept then who || ' gave you the call with ' || nm else who || ' is keeping the call with ' || nm end,
                 recruit_when(c.starts_at) || case when p_accept then '. It''s yours now.' else '.' end, '/agent/calendar?recruit=' || c.id,
                 false, 'rcall_ans:' || q.id, jsonb_build_object('application_id', c.application_id));
  return jsonb_build_object('ok', true, 'accepted', p_accept);
end; $$;

-- "How did it go?" (after the call starts): Next step → Interview, No show → New (needs a time), Not a fit → Not a fit.
-- The owner answers (or any leader if nobody took it).
create or replace function public.recruit_call_outcome(p_id uuid, p_outcome text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c recruit_calls; a team_applications; who text; st text;
begin
  select * into c from recruit_calls where id = p_id for update;
  if c.id is null or c.status <> 'booked' then raise exception 'That call was canceled' using errcode = 'P0001'; end if;
  if not recruit_is_leader(c.team_id) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  if c.owner_id is not null and c.owner_id <> me then raise exception 'Only the leader who has the call can mark it' using errcode = '42501'; end if;
  if p_outcome not in ('next', 'no_show', 'not_fit') then raise exception 'Pick how it went' using errcode = 'P0001'; end if;
  if c.starts_at > now() then raise exception 'The call hasn''t started yet' using errcode = 'P0001'; end if;
  select * into a from team_applications where id = c.application_id;
  select full_name into who from profiles where id = me;
  update recruit_calls set outcome = p_outcome, outcome_at = now(), outcome_by = me, owner_id = coalesce(owner_id, me),
                           claimed_at = coalesce(claimed_at, now()) where id = c.id;
  insert into team_application_log (application_id, by_id, by_name, kind, note)
  values (a.id, me, who, 'call', 'Call ' || case p_outcome when 'next' then 'went well: next step' when 'no_show' then 'no show' else 'done: not a fit' end);
  st := case p_outcome when 'next' then 'interview' when 'no_show' then 'new' else 'not_fit' end;
  if (p_outcome = 'next' and a.stage in ('new', 'booked', 'contacted'))
     or (p_outcome = 'no_show' and a.stage = 'booked')
     or (p_outcome = 'not_fit' and a.stage not in ('joined', 'not_fit')) then
    perform team_recruit_update(a.id, st);
  end if;
  if p_outcome = 'no_show' then
    -- they can pick a new time with the same link: free this booking
    update recruit_calls set status = 'canceled', canceled_at = now(), canceled_by = 'no_show' where id = c.id;
    update recruit_call_requests set status = 'void', decided_at = now() where call_id = c.id and status = 'pending';
  end if;
  if a.assigned_to is null then update team_applications set assigned_to = me where id = a.id; end if;
  return jsonb_build_object('ok', true, 'stage', st);
end; $$;

-- Recruiting hours: mine (or the default), and save.
create or replace function public.recruit_hours_mine() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); h recruit_hours;
begin
  if me is null or team_recruit_team() is null then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  select * into h from recruit_hours where leader_id = me;
  return jsonb_build_object('week', coalesce(h.week, recruit_default_week()), 'tz', coalesce(h.tz, 'America/Chicago'), 'saved', h.leader_id is not null);
end; $$;

create or replace function public.recruit_hours_save(p_week jsonb, p_tz text default 'America/Chicago') returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); d text; v jsonb; w jsonb := '{}'::jsonb; s int; e int;
begin
  if me is null or team_recruit_team() is null then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  if jsonb_typeof(p_week) <> 'object' then raise exception 'Pick your hours' using errcode = 'P0001'; end if;
  if p_tz is null or not exists (select 1 from pg_timezone_names where name = p_tz) then raise exception 'Pick your time zone' using errcode = 'P0001'; end if;
  foreach d in array array['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] loop
    v := p_week -> d;
    if v is null or jsonb_typeof(v) <> 'object' then v := jsonb_build_object('on', false, 'start', '9:00 AM', 'end', '7:00 PM'); end if;
    s := recruit_clock_min(v ->> 'start'); e := recruit_clock_min(v ->> 'end');
    if s is null or e is null then raise exception '% hours aren''t right', d using errcode = 'P0001'; end if;
    if coalesce((v ->> 'on')::boolean, false) and e - s < 15 then raise exception '% ends before it starts', d using errcode = 'P0001'; end if;
    w := w || jsonb_build_object(d, jsonb_build_object('on', coalesce((v ->> 'on')::boolean, false), 'start', v ->> 'start', 'end', v ->> 'end'));
  end loop;
  insert into recruit_hours (leader_id, week, tz, updated_at) values (me, w, p_tz, now())
  on conflict (leader_id) do update set week = excluded.week, tz = excluded.tz, updated_at = now();
  return jsonb_build_object('ok', true);
end; $$;

revoke all on function public.recruit_calls(timestamptz, timestamptz) from public, anon;
revoke all on function public.recruit_call_claim(uuid) from public, anon;
revoke all on function public.recruit_call_request(uuid) from public, anon;
revoke all on function public.recruit_call_answer(uuid, boolean) from public, anon;
revoke all on function public.recruit_call_outcome(uuid, text) from public, anon;
revoke all on function public.recruit_hours_mine() from public, anon;
revoke all on function public.recruit_hours_save(jsonb, text) from public, anon;
grant execute on function public.recruit_calls(timestamptz, timestamptz) to authenticated;
grant execute on function public.recruit_call_claim(uuid) to authenticated;
grant execute on function public.recruit_call_request(uuid) to authenticated;
grant execute on function public.recruit_call_answer(uuid, boolean) to authenticated;
grant execute on function public.recruit_call_outcome(uuid, text) to authenticated;
grant execute on function public.recruit_hours_mine() to authenticated;
grant execute on function public.recruit_hours_save(jsonb, text) to authenticated;

-- 8. Every minute: reminders on the leaders' side; applicant emails go out through recruit-call (kicked only when due).
create or replace function public.recruit_call_tick(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c record; l uuid; n_nudge int := 0; n_owner int := 0; n_ask int := 0; mail boolean;
begin
  -- Unclaimed, starting within the hour: every leader again, and admins warned.
  for c in select rc.*, a.first_name || ' ' || a.last_name nm from recruit_calls rc join team_applications a on a.id = rc.application_id
            where rc.status = 'booked' and rc.owner_id is null and rc.nudged_at is null
              and rc.starts_at > p_now and rc.starts_at <= p_now + interval '60 minutes' for update of rc skip locked loop
    update recruit_calls set nudged_at = p_now where id = c.id;
    for l in select team_leaders(c.team_id) loop
      perform notify(l, 'recruit_call_soon', 'Nobody has taken ' || c.nm || '''s call yet', recruit_when(c.starts_at) || '. Open it to accept it.',
                     '/agent/calendar?recruit=' || c.id, true, 'rcall_nudge:' || c.id || ':' || extract(epoch from c.starts_at)::bigint || ':' || l,
                     jsonb_build_object('application_id', c.application_id));
    end loop;
    perform route_notify_admins('recruit_call_admin', 'Warning: nobody has claimed ' || c.nm || '''s call',
                                recruit_when(c.starts_at) || '. No Team Leader has accepted it yet.', '/admin/agents?tab=ours',
                                'rcall_nudge:' || c.id || ':' || extract(epoch from c.starts_at)::bigint);
    n_nudge := n_nudge + 1;
  end loop;
  -- The owner, 15 minutes before.
  for c in select rc.*, a.first_name || ' ' || a.last_name nm, a.phone from recruit_calls rc join team_applications a on a.id = rc.application_id
            where rc.status = 'booked' and rc.owner_id is not null and rc.owner_told_at is null
              and rc.starts_at > p_now and rc.starts_at <= p_now + interval '15 minutes' for update of rc skip locked loop
    update recruit_calls set owner_told_at = p_now where id = c.id;
    perform notify(c.owner_id, 'recruit_call_soon', 'In 15 minutes: call ' || c.nm, recruit_when(c.starts_at) || '. Their number is on the card.',
                   '/agent/calendar?recruit=' || c.id, false, 'rcall_soon:' || c.id || ':' || extract(epoch from c.starts_at)::bigint,
                   jsonb_build_object('application_id', c.application_id));
    n_owner := n_owner + 1;
  end loop;
  -- After the call: "How did it go?" to the owner (or every leader if nobody took it).
  for c in select rc.*, a.first_name || ' ' || a.last_name nm from recruit_calls rc join team_applications a on a.id = rc.application_id
            where rc.status = 'booked' and rc.outcome is null and rc.ask_at is null
              and rc.starts_at + make_interval(mins => rc.minutes) <= p_now and rc.starts_at > p_now - interval '3 days' for update of rc skip locked loop
    update recruit_calls set ask_at = p_now where id = c.id;
    for l in select x from (select c.owner_id x where c.owner_id is not null union select team_leaders(c.team_id) where c.owner_id is null) q loop
      perform notify(l, 'recruit_call_soon', 'How did it go with ' || c.nm || '?', 'Next step, no show, or not a fit.',
                     '/agent/calendar?recruit=' || c.id, true, 'rcall_ask:' || c.id || ':' || l, jsonb_build_object('application_id', c.application_id));
    end loop;
    n_ask := n_ask + 1;
  end loop;
  -- Applicant emails due (confirmation not sent yet, or the 1-hour reminder) → recruit-call sends them.
  mail := exists (select 1 from recruit_calls where status = 'booked' and starts_at > p_now and (
            (mail_confirm_at is null and coalesce(moved_at, created_at) < p_now - interval '2 minutes')
            or (mail_remind_at is null and starts_at <= p_now + interval '65 minutes')));
  if mail then perform public.recruit_call_kick(); end if;
  return jsonb_build_object('nudged', n_nudge, 'owner', n_owner, 'asked', n_ask, 'mail', mail);
end; $$;

create or replace function public.recruit_call_kick() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  perform public.fulfillment_cron_post('recruit-call', jsonb_build_object('action', 'sweep'));
  return true;
exception when others then raise warning 'recruit_call_kick: %', sqlerrm; return false;
end; $$;

-- recruit-call's sweep: the emails due, marked as sent (given back if sending fails).
create or replace function public.recruit_call_mail_take(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  with due as (
    select rc.id, case when rc.mail_confirm_at is null and rc.starts_at > p_now + interval '65 minutes' then 'confirm'
                       when rc.mail_remind_at is null and rc.starts_at <= p_now + interval '65 minutes' then 'remind'
                       when rc.mail_confirm_at is null then 'confirm' end kind
      from recruit_calls rc
     where rc.status = 'booked' and rc.starts_at > p_now
       and ((rc.mail_confirm_at is null and coalesce(rc.moved_at, rc.created_at) < p_now - interval '2 minutes')
            or (rc.mail_remind_at is null and rc.starts_at <= p_now + interval '65 minutes'))
     order by rc.starts_at limit 20 for update skip locked),
  marked as (
    update recruit_calls rc set mail_confirm_at = coalesce(rc.mail_confirm_at, p_now),
                                mail_remind_at = case when d.kind = 'remind' then p_now else rc.mail_remind_at end
      from due d where rc.id = d.id
    returning rc.id, d.kind, rc.starts_at, rc.minutes, rc.tz, rc.application_id)
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'at', m.starts_at, 'minutes', m.minutes, 'tz', m.tz,
           'first', a.first_name, 'email', a.email, 'token', a.book_token, 'team', t.name)), '[]'::jsonb) into v
    from marked m join team_applications a on a.id = m.application_id join agent_teams t on t.id = a.team_id;
  return v;
end; $$;

-- The booking path marks its own confirmation sent (recruit-call sends it right away).
create or replace function public.recruit_call_mail_mark(p_id uuid, p_kind text, p_sent boolean) returns void
language sql security definer set search_path = public as $$
  update recruit_calls set mail_confirm_at = case when p_kind = 'confirm' then (case when p_sent then now() end) else mail_confirm_at end,
                           mail_remind_at = case when p_kind = 'remind' then (case when p_sent then now() end) else mail_remind_at end
   where id = p_id
$$;

revoke all on function public.recruit_call_tick(timestamptz) from public, anon, authenticated;
revoke all on function public.recruit_call_kick() from public, anon, authenticated;
revoke all on function public.recruit_call_mail_take(timestamptz) from public, anon, authenticated;
revoke all on function public.recruit_call_mail_mark(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.recruit_call_mail_take(timestamptz) to service_role;
grant execute on function public.recruit_call_mail_mark(uuid, text, boolean) to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'recruit-call-tick';
    perform cron.schedule('recruit-call-tick', '* * * * *', 'select public.recruit_call_tick()');
  end if;
exception when others then raise warning 'recruit-call schedule: %', sqlerrm;
end $$;

-- 9. The deal bot posts new bookings in #leaders-chat (name, state, path, time; no phone or email).
create or replace function public.team_bot_calls_take() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  with x as (
    update recruit_calls rc set discord_at = now()
     where rc.id in (select id from recruit_calls where discord_at is null and status = 'booked' and starts_at > now()
                       and created_at > now() - interval '1 day' order by created_at limit 10 for update skip locked)
    returning rc.id, rc.application_id, rc.starts_at)
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', a.first_name || ' ' || a.last_name, 'state', a.state, 'licensed', a.licensed,
           'path', a.path, 'at', x.starts_at, 'when', recruit_when(x.starts_at)) order by x.starts_at), '[]'::jsonb) into v
    from x join team_applications a on a.id = x.application_id;
  return v;
end; $$;
create or replace function public.team_bot_calls_back(p_ids uuid[]) returns void
language sql security definer set search_path = public as $$
  update recruit_calls set discord_at = null where id = any(p_ids)
$$;
revoke all on function public.team_bot_calls_take() from public, anon, authenticated;
revoke all on function public.team_bot_calls_back(uuid[]) from public, anon, authenticated;
grant execute on function public.team_bot_calls_take() to service_role;
grant execute on function public.team_bot_calls_back(uuid[]) to service_role;
-- Calls already on the books before this deploy aren't posted again (none yet; harmless).
update public.recruit_calls set discord_at = now() where discord_at is null;

-- 10. team_recruit_update (P1210) knows the new stage "Call booked". Same function, one more allowed stage.
create or replace function public.team_recruit_update(p_id uuid, p_stage text default null, p_note text default null,
  p_assign uuid default null, p_unassign boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); adm boolean := is_admin(); tid uuid := team_recruit_team(); a team_applications; who text;
        nt text := nullif(btrim(coalesce(p_note, '')), ''); aname text;
begin
  if me is null or (not adm and tid is null) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  select * into a from team_applications where id = p_id for update;
  if a.id is null or (not adm and a.team_id <> tid) then raise exception 'That application is gone' using errcode = 'P0001'; end if;
  select full_name into who from profiles where id = me;
  if p_stage is not null and p_stage <> a.stage then
    if p_stage not in ('new', 'booked', 'contacted', 'interview', 'contracting', 'joined', 'not_fit') then
      raise exception 'Pick a stage' using errcode = 'P0001';
    end if;
    -- Back from Not a fit: open again, unless they've applied again since (that newer card is the open one).
    if a.stage = 'not_fit' and a.status = 'declined' then
      if exists (select 1 from team_applications x where lower(x.email) = lower(a.email) and x.status = 'pending' and x.id <> a.id) then
        raise exception 'They applied again. Use the newer card' using errcode = 'P0001';
      end if;
      update team_applications set status = 'pending', decided_by = null, decided_at = null where id = a.id;
    end if;
    if p_stage = 'not_fit' and a.status = 'pending' then
      -- the trigger logs the stage move; set the stage first so it doesn't log twice
      update team_applications set stage = 'not_fit', stage_at = now() where id = a.id;
      update team_applications set status = 'declined', decided_by = me, decided_at = now() where id = a.id;
      insert into team_application_log (application_id, by_id, by_name, kind, from_stage, to_stage) values (a.id, me, who, 'stage', a.stage, 'not_fit');
    else
      update team_applications set stage = p_stage, stage_at = now() where id = a.id;
      insert into team_application_log (application_id, by_id, by_name, kind, from_stage, to_stage) values (a.id, me, who, 'stage', a.stage, p_stage);
    end if;
  end if;
  if p_unassign and a.assigned_to is not null then
    update team_applications set assigned_to = null where id = a.id;
    insert into team_application_log (application_id, by_id, by_name, kind, note) values (a.id, me, who, 'assign', 'Nobody handling it');
  elsif p_assign is not null and p_assign is distinct from a.assigned_to then
    if p_assign not in (select team_leaders(a.team_id)) then raise exception 'Only a Team Leader can handle it' using errcode = 'P0001'; end if;
    update team_applications set assigned_to = p_assign where id = a.id;
    select full_name into aname from profiles where id = p_assign;
    insert into team_application_log (application_id, by_id, by_name, kind, note) values (a.id, me, who, 'assign', aname || ' is handling it');
    if p_assign <> me then
      perform notify(p_assign, 'team_application', who || ' gave you an applicant: ' || a.first_name || ' ' || a.last_name,
                     'You''re handling ' || a.first_name || ' ' || a.last_name || ' on Recruiting.', '/agent/team?tab=recruiting', true,
                     'team_app_assign:' || a.id || ':' || p_assign, jsonb_build_object('application_id', a.id));
    end if;
  end if;
  if nt is not null then
    if char_length(nt) > 1000 then raise exception 'Keep the note under 1,000 characters' using errcode = 'P0001'; end if;
    insert into team_application_log (application_id, by_id, by_name, kind, note) values (a.id, me, who, 'note', nt);
  end if;
  return jsonb_build_object('ok', true);
end; $$;
revoke all on function public.team_recruit_update(uuid, text, text, uuid, boolean) from public, anon;
grant execute on function public.team_recruit_update(uuid, text, text, uuid, boolean) to authenticated;
