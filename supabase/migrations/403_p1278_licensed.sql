-- P1278 — Create account and every agent invite ask "Are you licensed to sell life insurance?", and the answer opens the right portal.
--   * The server decides: whoever has to answer is only made an agent after a yes. Not asked yet, or "Not yet" = a recruit, so no leads, no
--     dialer, no bill, and never a team member (a leader who pays for the team's Dialer pays nothing until Make an agent).
--   * "Not yet" from a leader's invite or a team's link: the recruit portal, on that team, with that leader. One person, one row (P1264's rules).
--   * "Not yet" with no team, or a team without the recruit portal: the short page (recruit_home says so), which books a call with our team.
--   * Picked wrong: from their own portal, from Settings in the first week, or by a leader from the person's page.
-- Behind app_settings.licensed_ask: off (nobody is asked), test (invites from CC Test Agency), all. Accounts we already have are never asked.
-- Adds only: three tables get columns, one is new, and the functions that change are edited in place. supabase/undo/403_undo.sql puts it all back.
do $$ begin if to_regprocedure('public.recruit_from_agent(uuid, uuid)') is null or to_regprocedure('public.team_people_merge(uuid, uuid, boolean)') is null or to_regprocedure('public.account_clear(public.profiles)') is null then raise exception 'P1278: needs 381, 395 and 397 first'; end if; end $$;

-- ── what's kept ──────────────────────────────────────────────────────────────────────────────────
alter table public.app_settings add column if not exists licensed_ask text not null default 'off' check (licensed_ask in ('off', 'test', 'all'));
alter table public.pending_signups add column if not exists asked boolean not null default false, add column if not exists licensed boolean, add column if not exists team_id uuid,
  add column if not exists invited_by uuid, add column if not exists invite_id uuid, add column if not exists link_id uuid;
alter table public.team_path add column if not exists licensed_at timestamptz, add column if not exists licensed_by text;   -- "I already have my license", said in the portal. By = a leader said it

create table if not exists public.licensed_answers (
  user_id        uuid primary key references public.profiles(id) on delete cascade,
  licensed       boolean,                          -- null = not asked yet: they have no portal at all
  at             timestamptz,
  how            text check (how in ('signup', 'invite', 'link', 'page', 'portal', 'settings', 'leader')),
  own            boolean not null default true,    -- they made this account themselves, so the password on it is theirs
  team_id        uuid references public.agent_teams(id) on delete set null,
  invited_by     uuid references public.profiles(id) on delete set null,
  invite_id      uuid references public.rep_invites(id) on delete set null,
  link_id        uuid references public.team_join_links(id) on delete set null,
  application_id uuid references public.team_applications(id) on delete set null,   -- the call they asked for from the short page
  wait           boolean not null default false,   -- somebody with their name and email is on the list: their portal opens once the email is confirmed
  told_at        timestamptz,                      -- their leader knows
  placed_at      timestamptz,                      -- they got a portal. Whoever a leader takes off the list after that doesn't come back by opening the page: a new invite clears it
  log            jsonb not null default '[]',      -- answers before this one
  created_at     timestamptz not null default now(),
  check ((licensed is null) = (at is null))
);
create index if not exists licensed_answers_application on public.licensed_answers (application_id) where application_id is not null;
alter table public.licensed_answers enable row level security;
revoke all on public.licensed_answers from public, anon, authenticated, recruit;

insert into public.notification_types (type, roles, label, push, email_via, fires, money, in_bell, can_mute, email_default, sort)
values ('team_new', array['agent'], 'Someone new joins your team', false, null, true, false, true, true, false, 180) on conflict (type) do nothing;

-- ── small pieces ─────────────────────────────────────────────────────────────────────────────────
-- Is this invite (its team, whoever sent it) asked? With no invite: only when everyone is.
create function public.licensed_ask_on(p_team uuid, p_by uuid) returns boolean language sql stable security definer set search_path = public as $$
  select case (select licensed_ask from app_settings where id = 1) when 'all' then true when 'test' then coalesce(p_team = test_team_id(), false) or coalesce(on_test_team(p_by), false) else false end
$$;
-- They made the account themselves and nobody has shown the email is theirs. For a person on the list: not when they're there because this very account
-- asked for a call, since that's who their leader said yes to.
create function public.licensed_unproven(p_user uuid, p_person uuid default null) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles u join licensed_answers l on l.user_id = u.id where u.id = p_user and l.own and u.email_confirm_pending
                    and not exists (select 1 from team_people p where p.id = p_person and p.application_id = l.application_id))
$$;
create function public.licensed_role(p_user uuid, p_role text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('p1246.switch', 'on', true);
  update profiles set role = p_role::user_role where id = p_user and role::text <> p_role;
  perform set_config('p1246.switch', '', true);
end; $$;
-- The same answer twice changes nothing; another one keeps the old in the log.
create function public.licensed_set(p_user uuid, p_licensed boolean, p_how text, p_own boolean default true) returns void language sql security definer set search_path = public as $$
  insert into licensed_answers as l (user_id, licensed, at, how, own, placed_at) select p_user, p_licensed, now(), p_how, p_own, case when exists (select 1 from team_path where user_id = p_user) then now() end
  on conflict (user_id) do update set log = case when l.licensed is null then l.log else l.log || jsonb_build_array(jsonb_build_object('licensed', l.licensed, 'at', l.at, 'how', l.how)) end,
     licensed = excluded.licensed, at = excluded.at, how = excluded.how
   where l.licensed is distinct from excluded.licensed
$$;
-- Which invite brought them here (one they open later counts too).
create function public.licensed_from(p_user uuid, p_team uuid, p_by uuid, p_invite uuid, p_link uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update licensed_answers set team_id = p_team, invited_by = p_by, invite_id = p_invite, link_id = p_link, wait = false, told_at = null, placed_at = null,
         how = case when licensed is null then how when p_link is not null then 'link' else 'invite' end where user_id = p_user;
  update profiles set signup_source = 'invite' where id = p_user and role::text = 'recruit';
end; $$;
-- One quiet line in the bell for every leader of the team. Trouble with it never stops a sign-up.
create function public.licensed_tell(p_user uuid, p_team uuid, p_title text, p_detail text, p_link text, p_key text) returns void language plpgsql security definer set search_path = public as $$
declare l uuid;
begin
  for l in select x from team_leaders(p_team) x where x <> p_user loop
    begin perform notify(l, 'team_new', p_title, p_detail, p_link, false, p_key, jsonb_build_object('team_id', p_team));
    exception when others then raise warning 'licensed_tell: %', sqlerrm; end;
  end loop;
end; $$;
-- A row moves, and its application with it.
create function public.licensed_step(p_person uuid, p_step text, p_who text) returns void language plpgsql security definer set search_path = public as $$
declare p team_people;
begin
  select * into p from team_people where id = p_person for update;
  if p.id is null or p.step = p_step then return; end if;
  update team_people set step = p_step, step_at = now(), step_dates = step_dates || jsonb_build_object(p_step, now()), updated_at = now() where id = p.id;
  if p.application_id is not null then perform team_people_app_stage(p.application_id, p_step, p_who); end if;
end; $$;
-- Where "not licensed" starts: nobody goes back a step, except from Contracting when that was only because they'd said they were licensed.
create function public.licensed_start(p team_people) returns text language sql immutable set search_path = public as $$
  select case when team_step_no(p.step) < team_step_no('studying') or (p.step in ('npn', 'contracting') and p.npn is null and p.done = '{}'::jsonb) then 'studying' else p.step end
$$;
-- Their portal, on the account they already sign in to. One a leader sent to another address and nobody opened is theirs now, and the links in that inbox stop.
create function public.licensed_path(p_person uuid, p_user uuid, p_by uuid) returns void language plpgsql security definer set search_path = public as $$
declare w team_path; em text := (select lower(btrim(email)) from profiles where id = p_user); tok text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  select * into w from team_path where person_id = p_person for update;
  if w.user_id is not null then raise exception 'They have a portal already' using errcode = 'P0001'; end if;
  if w.person_id is null then insert into team_path (person_id, team_id, token, email, made_by, user_id) select id, team_id, tok, em, p_by, p_user from team_people where id = p_person;
  else
    if w.email <> em then delete from recruit_links where person_id = p_person; end if;
    update team_path set user_id = p_user, first_pass = null, opened_at = null, expires_at = now() + interval '180 days', email = em, token = case when w.email = em then token else tok end,
           stop_code = case when w.email = em then stop_code else gen_random_uuid() end, sent_at = case when w.email = em then sent_at end where person_id = p_person;
  end if;
  update licensed_answers set wait = false, placed_at = now(), told_at = coalesce(told_at, now()) where user_id = p_user;
end; $$;
-- A password nobody knows, and signed out everywhere: for an account made with an email that isn't shown to be theirs, when a leader's portal is put on it.
-- Whoever has the inbox opens it from the email and adds their own.
create function public.licensed_new_pass(p_user uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update auth.users set encrypted_password = extensions.crypt(encode(extensions.gen_random_bytes(24), 'hex'), extensions.gen_salt('bf', 10)), updated_at = now() where id = p_user;
  delete from auth.sessions where user_id = p_user;
  update licensed_answers set own = false where user_id = p_user;
  update team_path set first_pass = (select md5(encrypted_password) from auth.users where id = p_user) where user_id = p_user;
end; $$;
-- The invite behind a Google or Apple sign-up. The held spots are one pool, so two people at once can get each other's: we only say whose it is
-- when nobody else's could have been taken. The page sends the invite itself a moment later (claim_oauth).
create function public.licensed_hold(p_hold uuid, p_email text) returns table (asked boolean, team uuid, by_ uuid, invite uuid, link uuid) language plpgsql stable security definer set search_path = public as $$
declare h invite_oauth_holds; i rep_invites; t agent_teams;
begin
  select * into h from invite_oauth_holds where id = p_hold;
  if h.link_id is not null then
    select x.* into t from team_join_links l join agent_teams x on x.id = l.team_id where l.id = h.link_id;
    team := t.id; by_ := t.leader_id;
  else
    select * into i from rep_invites where id = h.invite_id;
    by_ := i.created_by; team := case when agent_team_led_by(i.created_by) = i.team_id then i.team_id end;
  end if;
  asked := licensed_ask_on(team, by_); invite := h.invite_id; link := h.link_id;
  if exists (select 1 from invite_oauth_holds o where o.id <> h.id and (o.invite_id is distinct from h.invite_id or o.link_id is distinct from h.link_id)
              and o.created_at > now() - interval '15 minutes' and (o.email is null or o.email = p_email)) then team := null; by_ := null; invite := null; link := null; end if;
  return next;
end; $$;

-- ── "Not yet": where they go ─────────────────────────────────────────────────────────────────────
-- no = not someone this is for · here = has a portal · ask = hasn't answered · alone = no team · no_portal = their team has none (its leader is told)
-- name = no name yet · confirm = they're on the list, and the email has to be theirs first · placed = their portal is there.
create function public.licensed_place(p_user uuid, p_person uuid default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare u profiles; l licensed_answers; t agent_teams; p team_people; nu team_people; a team_applications; em text; ph text; nm text; page text; came text; says text := ''; st text;
        n int; pid uuid; lead uuid; proven boolean; portal boolean; known boolean := false;
begin
  select * into u from profiles where id = p_user for update;
  select * into l from licensed_answers where user_id = p_user for update;
  if l.user_id is null or u.role::text <> 'recruit' or not u.is_active or u.deleted_at is not null then return '{"at":"no"}'::jsonb; end if;
  if exists (select 1 from team_path where user_id = u.id) then return '{"at":"here"}'::jsonb; end if;
  if l.licensed is distinct from false then return '{"at":"ask"}'::jsonb; end if;
  em := lower(btrim(u.email)); ph := sms_e164(u.phone); nm := btrim(coalesce(u.full_name, '')); proven := not coalesce(u.email_confirm_pending, false);
  select * into t from agent_teams where id = l.team_id and active;
  portal := coalesce((select paths_on from team_tracker_settings where team_id = t.id), false);

  -- a leader said yes and made a portal for this email, and it's waiting. Not another team's, when an invite to a team with portals brought them.
  if proven and p_person is null then
    select x.person_id into pid from team_path x join team_people q on q.id = x.person_id join team_tracker_settings s on s.team_id = x.team_id and s.paths_on
     where x.email = em and x.user_id is null and q.agent_id is null and not team_path_shut(q) and (not portal or x.team_id = t.id) order by x.made_at desc limit 1;
    if pid is not null then
      perform recruit_account(pid, u.id);
      update team_people set phone = coalesce(phone, ph), updated_at = now() where id = pid;
      return jsonb_build_object('at', 'placed', 'person_id', pid);
    end if;
  end if;
  if t.id is null then return '{"at":"alone"}'::jsonb; end if;
  lead := case when l.invited_by in (select team_leaders(t.id)) then l.invited_by else t.leader_id end;
  came := case when l.how = 'settings' then 'Said they aren’t licensed yet, from their settings.' when l.link_id is not null then 'Joined from the team sign-up link. Not licensed yet.' else 'Joined from an invite. Not licensed yet.' end;
  if nm in ('', 'New user') then return '{"at":"name"}'::jsonb; end if;
  if not portal then
    if l.told_at is null then
      update licensed_answers set told_at = now() where user_id = u.id;
      perform licensed_tell(u.id, t.id, nm || ' isn’t licensed yet', 'They used your invite. They join your team as an agent once they say they’re licensed.', '/agent/team', 'licensed_wait:' || u.id);
    end if;
    return '{"at":"no_portal"}'::jsonb;
  end if;

  perform team_people_sync(t.id);   -- everyone who's here already is on the list after this, and the list is ours until we're done
  page := split_part(nm, ' ', 1) || ' (their page)';
  if p_person is not null then select * into p from team_people where id = p_person and team_id = t.id and agent_id is null; end if;      -- their own line, from when they were an agent here
  if p.id is null then
    nu := team_people_as(t.id, nm, ph, em);
    select x.* into p from team_people x left join team_path y on y.person_id = x.id left join team_applications o on o.id = x.application_id
     where x.team_id = t.id and x.agent_id is null and y.user_id is null
       and (lower(x.email) = em or y.email = em or lower(o.email) = em or sms_e164(x.phone) = ph or ph = any (x.sender_keys)) and team_people_match(x, nu) = 'sure'
     order by (coalesce(lower(x.email) = em, false) or coalesce(y.email = em, false) or coalesce(lower(o.email) = em, false)) desc, (x.out is null) desc, x.created_at limit 1;
    if p.id is null then
      -- the list's own rule: exactly that name, once, and nothing else we know about them
      select count(*), min(x.id::text)::uuid into n, pid from team_people x where x.team_id = t.id and team_name_same(x.name, nm);
      if n = 1 then select x.* into p from team_people x where x.id = pid and x.agent_id is null and x.application_id is null and x.phone is null and x.email is null and x.npn is null and x.sender_keys = '{}' and x.out is null
         and not exists (select 1 from team_path y where y.person_id = x.id); end if;
    end if;
    -- What's on that row shows on their portal. Shown to be them: the email, or the phone the invite was texted to. Else only a row that says nothing they didn't type.
    if p.id is not null and not proven
       and not (exists (select 1 from rep_invites i where i.id = l.invite_id and i.channel = 'sms' and sms_e164(i.invited_phone) = ph) and coalesce(sms_e164(p.phone) = ph, false))
       and (exists (select 1 from team_path y where y.person_id = p.id) or exists (select 1 from team_path_files f where f.person_id = p.id) or (p.phone is not null and sms_e164(p.phone) is distinct from ph)) then
      update licensed_answers set wait = true, told_at = now() where user_id = u.id;
      if l.told_at is null then perform licensed_tell(u.id, t.id, nm || ' made their account', 'They have to confirm their email, then their portal opens.', '/agent/team?tab=agents&person=' || p.id, 'licensed_wait:' || u.id); end if;
      return '{"at":"confirm"}'::jsonb;
    end if;
  end if;

  known := p.id is not null;
  if known then
    -- what they typed that we have another way is written down, not saved over it
    says := case when team_name_same(p.name, nm) then '' else ' Typed the name ' || nm || '.' end
         || case when ph is not null and p.phone is not null and sms_e164(p.phone) is distinct from ph then ' Typed the phone ' || ph || '.' else '' end
         || case when p.email is not null and lower(p.email) <> em then ' Typed the email ' || em || '.' else '' end;
    st := licensed_start(p);
    select * into a from team_applications where id = p.application_id for update;
    if a.stage = 'not_fit' then a := null; says := says || ' They applied before, and that was closed. It’s still in Recruiting.'; end if;
    if a.id is not null then
      if p.npn is null then update team_applications set licensed = false, path = 'getting_licensed' where id = a.id; end if;
      update team_applications set assigned_to = coalesce(assigned_to, p.handler, lead) where id = a.id;
      perform team_people_app_stage(a.id, st, page);
    end if;
    update team_people x set application_id = a.id, phone = coalesce(x.phone, ph), email = coalesce(x.email, em), handler = coalesce(x.handler, lead), step = st,
           step_at = case when x.step <> st then now() else x.step_at end, step_dates = case when x.step <> st then x.step_dates || jsonb_build_object(st, now()) else x.step_dates end,
           out = null, out_at = null, confirmed_at = now(), confirmed_by = page, updated_at = now() where x.id = p.id returning * into p;
  else
    insert into team_people (team_id, name, phone, email, step, step_at, step_dates, handler, confirmed_at, confirmed_by)
    values (t.id, left(nm, 120), ph, em, 'studying', now(), jsonb_build_object('studying', now()), lead, now(), page) returning * into p;
  end if;

  perform licensed_path(p.id, u.id, lead);
  update profiles set signup_source = 'invite', is_test = (t.id is not distinct from test_team_id()) where id = u.id;
  perform team_people_say(p.id, null, page, 'step', came || says);
  perform licensed_tell(u.id, t.id, nm || case when l.how = 'settings' then ' isn’t licensed yet' else ' joined your team' end,
    case when known and l.how is distinct from 'settings' then 'Not licensed yet. They were on your list already, at ' || team_step_word(p.step) || ', and have their recruit portal now.' else 'Not licensed yet. They have their recruit portal, at ' || team_step_word(p.step) || '.' end,
    '/agent/team?tab=agents&person=' || p.id, 'licensed_new:' || u.id || case when l.how = 'settings' then ':settings' else '' end);
  return jsonb_build_object('at', 'placed', 'person_id', p.id);
end; $$;

-- ── "Yes, I'm licensed", on a team ───────────────────────────────────────────────────────────────
-- After the invite put them on the team. The list says so, and their leaders get one quiet line (a team link told them already).
create function public.licensed_joined(p_user uuid) returns void language plpgsql security definer set search_path = public as $$
declare u profiles; m agent_team_members; t agent_teams; p team_people; nm text; page text;
begin
  select * into u from profiles where id = p_user;
  select * into m from agent_team_members where agent_id = p_user;
  select * into t from agent_teams where id = m.team_id;
  if t.id is null or u.role::text <> 'agent' or not exists (select 1 from licensed_answers where user_id = p_user and licensed) or p_user in (select team_leaders(t.id)) then return; end if;
  nm := btrim(coalesce(u.full_name, '')); page := split_part(nm, ' ', 1) || ' (their page)';
  if t.kind = 'house' then
    perform team_people_sync(t.id);
    select * into p from team_people where team_id = t.id and agent_id = p_user;
    if p.id is not null then
      update team_applications set licensed = true, path = 'licensed' where id = p.application_id and stage <> 'not_fit' and path is distinct from 'team' and (licensed is not true or path is distinct from 'licensed');
      if team_step_no(p.step) < team_step_no('contracting') then perform licensed_step(p.id, 'contracting', page); end if;
      perform team_people_say(p.id, null, page, 'step', case when m.how = 'link' then 'Joined from the team sign-up link.' else 'Joined from an invite.' end || ' Said they’re licensed.');
    end if;
  end if;
  if m.how is distinct from 'link' then
    perform licensed_tell(p_user, t.id, coalesce(nullif(nm, ''), 'A new agent') || ' joined your team', 'They said they’re licensed.', case when p.id is not null then '/agent/team?tab=agents&person=' || p.id else '/agent/team' end, 'licensed_new:' || p_user);
  end if;
end; $$;

-- "I'm licensed", said on the short page: onto the team whose invite they used, if it's still there.
create function public.licensed_join(p_user uuid) returns void language plpgsql security definer set search_path = public as $$
declare l licensed_answers; t agent_teams;
begin
  select * into l from licensed_answers where user_id = p_user;
  select * into t from agent_teams where id = l.team_id;
  if t.id is null or l.licensed is not true or not team_link_team_on(t.id) or agent_team_of(p_user) is not null or agent_team_led_by(p_user) is not null then return; end if;
  if l.link_id is not null then perform team_link_joined(p_user, t.id); else perform agent_team_put(p_user, t.id, 'invite', coalesce(l.invited_by, t.leader_id)); end if;
  perform licensed_joined(p_user);
end; $$;

-- ── the answer of somebody who's signed in and has no portal yet ─────────────────────────────────
create function public.licensed_answer(p_user uuid, p_licensed boolean, p_how text, p_name text default null, p_phone text default null, p_terms text default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare u profiles; l licensed_answers; nm text; ph text;
begin
  if p_licensed is null then raise exception 'Tell us if you’re licensed' using errcode = 'P0001', hint = 'licensed'; end if;
  select * into u from profiles where id = p_user for update;
  select * into l from licensed_answers where user_id = p_user for update;
  if u.id is null or not u.is_active or u.deleted_at is not null or l.user_id is null then raise exception 'This isn’t open to you' using errcode = '42501'; end if;
  if u.role::text = 'agent' and p_licensed and l.licensed then return '{"ok":true,"role":"agent","already":true}'::jsonb; end if;   -- tapped twice
  if u.role::text <> 'recruit' or exists (select 1 from team_path where user_id = u.id) then raise exception 'You already have your portal' using errcode = 'P0001', hint = 'portal'; end if;
  nm := btrim(coalesce(u.full_name, ''));
  if nm in ('', 'New user') or (nm !~ '\s' and btrim(coalesce(p_name, '')) ~ '\s') then nm := left(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 120); end if;
  if nm = '' or nm like '%@%' then raise exception 'Add your first and last name' using errcode = 'P0001', hint = 'name'; end if;
  ph := coalesce(u.phone, sms_e164(p_phone));
  if ph is null or (u.phone is null and ph !~ '^\+1[2-9][0-9]{9}$') then raise exception 'Add a 10-digit US cell number' using errcode = 'P0001', hint = 'phone'; end if;
  if u.terms_accepted_at is null and u.signup_source = 'self' and coalesce(length(p_terms), 0) not between 6 and 20 then raise exception 'Agree to the terms first' using errcode = 'P0001', hint = 'terms'; end if;
  update profiles set full_name = nm, phone = ph, terms_version = case when terms_accepted_at is null and length(p_terms) between 6 and 20 then p_terms else terms_version end,
         terms_accepted_at = case when terms_accepted_at is null and length(p_terms) between 6 and 20 then now() else terms_accepted_at end where id = u.id;
  -- The invite they came from is used once, by one person. Someone else has it by now, or it ran out or was taken back: they came on their own.
  if l.invite_id is not null then
    update rep_invites set used_at = coalesce(used_at, now()), used_by = u.id where id = l.invite_id and (used_by = u.id or (used_by is null and used_at is null and expires_at > now()));
    if not found then update licensed_answers set team_id = null, invited_by = null, invite_id = null where user_id = u.id; end if;
  elsif l.licensed is null and l.link_id is null then update licensed_answers set team_id = null, invited_by = null where user_id = u.id; end if;
  perform licensed_set(u.id, p_licensed, p_how);
  if not p_licensed then return '{"ok":true,"role":"recruit"}'::jsonb; end if;
  perform licensed_role(u.id, 'agent');
  -- the call they asked for while they weren't: the same application, now an agent's
  update team_applications a set licensed = true, path = 'licensed', agent_id = u.id where a.id = l.application_id and a.status = 'pending' and a.agent_id is null and not exists (select 1 from team_applications o where o.agent_id = u.id and o.status = 'pending');
  if found then insert into team_application_log (application_id, by_name, kind, note) values (l.application_id, nm, 'note', 'Said they’re licensed, in their Ohvara account.'); end if;
  return '{"ok":true,"role":"agent"}'::jsonb;
end; $$;

-- What recruit_home says to somebody without a portal: the question, or the short page. An older app only reads "none".
create function public.licensed_me(p_user uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare u profiles; l licensed_answers; t agent_teams; a team_applications; c recruit_calls; nm text; portal boolean; whole boolean; r jsonb;
begin
  select * into u from profiles where id = p_user; select * into l from licensed_answers where user_id = p_user;
  if l.user_id is null or l.placed_at is not null then return '{}'::jsonb; end if;      -- they had a portal and a leader took it back: "Your portal isn't on this sign-in", like before
  select * into t from agent_teams where id = l.team_id and active;
  nm := btrim(coalesce(u.full_name, '')); if nm = 'New user' then nm := ''; end if; whole := nm ~ '\S\s+\S';
  r := jsonb_build_object('first', split_part(nm, ' ', 1), 'team', t.name);
  if l.licensed is distinct from false then
    return r || jsonb_build_object('ask', true, 'name', nm, 'need_name', not whole, 'need_phone', u.phone is null, 'need_terms', u.terms_accepted_at is null);
  end if;
  portal := coalesce((select paths_on from team_tracker_settings where team_id = t.id), false);
  select * into a from team_applications where id = l.application_id;
  select * into c from recruit_calls where application_id = a.id and status = 'booked';
  return r || jsonb_build_object('short', true, 'email', u.email, 'phone', u.phone, 'confirm', u.email_confirm_pending, 'wait', l.wait and u.email_confirm_pending, 'told', t.id is not null and not portal, 'need_last', not whole,
      'state', a.state, 'invited', a.status = 'invited', 'book', case when a.status = 'pending' then a.book_token end, 'call', case when a.status = 'pending' and c.id is not null then jsonb_build_object('at', c.starts_at, 'minutes', c.minutes) end,
      'again', case when join_again_on(a) > (now() at time zone 'America/Chicago')::date then join_again_on(a) end)
    || case when (t.id is not null and portal and nm <> '' and not (l.wait and u.email_confirm_pending))
              or (not u.email_confirm_pending and exists (select 1 from team_path x join team_people q on q.id = x.person_id join team_tracker_settings s on s.team_id = x.team_id and s.paths_on
                                                           where x.email = lower(btrim(u.email)) and x.user_id is null and q.agent_id is null and not team_path_shut(q) and (not portal or x.team_id = t.id)))
            then '{"try":true}'::jsonb else '{}'::jsonb end;
end; $$;

-- "Book a call": the same call as saintimperialgroup.com. They're in Recruiting as getting licensed, once.
create function public.licensed_book(p_user uuid, p_state text, p_last text default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare u profiles; l licensed_answers; a team_applications; nm text; f text; la text; em text; dt date;
begin
  select * into u from profiles where id = p_user for update;
  select * into l from licensed_answers where user_id = p_user for update;
  if l.user_id is null or u.role::text <> 'recruit' or not u.is_active or u.deleted_at is not null or l.licensed is distinct from false or exists (select 1 from team_path where user_id = u.id) then raise exception 'This isn’t open to you' using errcode = '42501'; end if;
  if coalesce(u.is_test, false) or coalesce(u.is_demo, false) or coalesce(l.team_id = test_team_id(), false) or on_test_team(l.invited_by) then raise exception 'Not on a sample account' using errcode = 'P0001', hint = 'demo'; end if;
  em := lower(btrim(u.email));
  select * into a from team_applications where id = l.application_id;
  if a.status is distinct from 'pending' then
    dt := join_again_on(a);
    if dt > (now() at time zone 'America/Chicago')::date then raise exception 'You can book again %', to_char(dt, 'FMMonth FMDD') using errcode = 'P0001', hint = 'wait'; end if;
    -- one that's open with this email and wasn't made here (they applied on the site): theirs once the email is
    select * into a from team_applications where lower(email) = em and status = 'pending' order by created_at desc limit 1;
    if a.id is not null and u.email_confirm_pending then raise exception 'Confirm your email first, then pick a time' using errcode = 'P0001', hint = 'confirm'; end if;
    if a.id is null then
      nm := btrim(regexp_replace(coalesce(u.full_name, ''), '\s+', ' ', 'g')); f := split_part(nm, ' ', 1); la := btrim(substr(nm, length(f) + 1)); if la = '' then la := btrim(coalesce(p_last, '')); end if;
      if f = '' or la = '' then raise exception 'Add your last name' using errcode = 'P0001', hint = 'last'; end if;
      if coalesce(sms_e164(u.phone), '') !~ '^\+1[2-9][0-9]{9}$' then raise exception 'Add a 10-digit US cell number' using errcode = 'P0001', hint = 'phone'; end if;
      if coalesce(p_state, '') !~ '^[A-Za-z]{2}$' then raise exception 'Pick your state' using errcode = 'P0001', hint = 'state'; end if;
      if nm !~ '\s' then update profiles set full_name = left(f || ' ' || la, 120) where id = u.id; end if;
      perform team_application_add(left(f, 60), left(la, 60), em, sms_e164(u.phone), upper(p_state), false, 'new', null, 'Ohvara account', 'getting_licensed');
      select * into a from team_applications where lower(email) = em and status = 'pending' order by created_at desc limit 1;
    end if;
    update licensed_answers set application_id = a.id where user_id = u.id;
  end if;
  return jsonb_build_object('ok', true, 'book', join_book_token(a.id));
end; $$;

-- ── picked wrong ─────────────────────────────────────────────────────────────────────────────────
-- In the portal: "I already have my license", theirs or their leader's, and back while there's no license number.
create function public.licensed_portal(p_person uuid, p_yes boolean, p_page text, p_by text) returns void language plpgsql security definer set search_path = public as $$
declare w team_path; p team_people; is_ boolean;
begin
  select * into w from team_path where person_id = p_person for update;
  select * into p from team_people where id = p_person for update;
  if p_yes is null then raise exception 'Nothing to change' using errcode = 'P0001'; end if;
  is_ := coalesce(my_path_me(p.id) ->> 'path' = 'licensed', false);
  if p_yes = is_ then return; end if;
  if not p_yes and p.npn is not null then raise exception 'There’s a license number on file already' using errcode = 'P0001'; end if;
  update team_path set licensed_at = case when p_yes then now() end, licensed_by = case when p_yes then p_by end where person_id = p.id;
  update team_applications set licensed = p_yes, path = case when p_yes then 'licensed' else 'getting_licensed' end where id = p.application_id;
  if p_yes and team_step_no(p.step) < team_step_no('contracting') then perform licensed_step(p.id, 'contracting', p_page);
  elsif not p_yes and p.step = 'contracting' then perform licensed_step(p.id, 'studying', p_page); end if;
  update team_people set confirmed_at = now(), confirmed_by = p_page, updated_at = now() where id = p.id;
  if w.user_id is not null then perform licensed_set(w.user_id, p_yes, case when p_by is null then 'portal' else 'leader' end, false); end if;
  perform team_people_say(p.id, null, p_page, 'step', case when p_yes then case when p_by is null then 'Already has their license. No course' else 'Marked as already licensed. No course' end
                                                           else case when p_by is null then 'Doesn’t have their license yet' else 'Marked as not licensed yet' end end);
end; $$;

-- In Settings, the first week: may they say "not licensed yet" themselves? Empty = yes.
create function public.licensed_can(p_user uuid) returns text language plpgsql stable security definer set search_path = public as $$
declare u profiles; l licensed_answers; m agent_team_members;
begin
  select * into u from profiles where id = p_user; select * into l from licensed_answers where user_id = p_user; select * into m from agent_team_members where agent_id = p_user;
  if u.id is null or u.role::text <> 'agent' or not u.is_active or u.deleted_at is not null then return 'no'; end if;
  if not licensed_ask_on(coalesce(m.team_id, l.team_id), coalesce(l.invited_by, m.added_by)) then return 'off'; end if;
  if exists (select 1 from agent_teams where leader_id = u.id) or agent_team_led_by(u.id) is not null then return 'leader'; end if;
  if exists (select 1 from team_path where user_id = u.id) then return 'portal'; end if;      -- they were a recruit here: their leader can take that back
  if u.created_at < now() - interval '7 days' then return 'late'; end if;
  if u.stripe_subscription_id is not null or exists (select 1 from policies where agent_id = u.id) or exists (select 1 from leads where u.id in (assigned_closer_id, assigned_rep_id, transfer_agent_id))
     or exists (select 1 from team_wins w where w.deleted_at is null and (w.agent_id = u.id or (w.team_id = m.team_id and w.sender_key in (select sms_e164(u.phone) union select unnest(p.sender_keys) from team_people p where p.agent_id = u.id))))
     or exists (select 1 from team_people p where p.agent_id = u.id and p.step = 'selling')
     or exists (select 1 from agent_billing_plans b where b.agent_id = u.id and (b.setup_paid_at is not null or b.signed_up_at is not null or b.paid_start is not null or b.card_on_file_at is not null or b.leads_setup_at is not null))
     or (exists (select 1 from dialer_subscriptions s where s.agent_id = u.id and s.status in ('active', 'canceling', 'past_due')) and agency_covers(u.id, 'dialer') is null) then return 'worked'; end if;
  return null;
end; $$;
create function public.my_licensed() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('can', auth.uid() is not null and licensed_can(auth.uid()) is null)
$$;
-- They go to the recruit portal (or the short page), on the same row. Every old sign-in ends: it could still open an agent's portal.
create function public.licensed_not_yet(p_user uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare u profiles; l licensed_answers; m agent_team_members; a team_applications; why text; pid uuid;
begin
  select * into u from profiles where id = p_user for update;
  why := licensed_can(p_user);
  if why is not null then raise exception '%', case why when 'worked' then 'You already have leads, sales or a plan here, so only your leader can change this.' else 'Only your leader can change this now.' end using errcode = 'P0001', hint = why; end if;
  select * into m from agent_team_members where agent_id = u.id;
  select * into l from licensed_answers where user_id = u.id;
  perform licensed_set(u.id, false, 'settings');
  update licensed_answers set team_id = m.team_id, invited_by = case when l.team_id is not distinct from m.team_id then coalesce(l.invited_by, m.added_by) else m.added_by end, told_at = null, placed_at = null, wait = false where user_id = u.id;
  if m.team_id is not null then
    perform pg_advisory_xact_lock(hashtext('team_people:' || m.team_id));
    perform agent_team_put(u.id, null, null, u.id);
    -- nobody took them off the team, so they don't hear that somebody did
    perform account_drop_bells(array(select id from notifications where profile_id = u.id and dedupe_key = 'team_left:' || u.id || ':' || now()::text));
    update team_people set agent_id = null, updated_at = now() where team_id = m.team_id and agent_id = u.id returning id into pid;
  end if;
  select * into a from team_applications where agent_id = u.id and status = 'pending' for update;      -- they'd asked to join us, from Billing
  if a.id is not null then
    update team_applications set agent_id = null, licensed = false, path = 'getting_licensed', offered_at = null, offered_by = null where id = a.id;
    update licensed_answers set application_id = a.id, team_id = coalesce(team_id, case when a.offered_at is not null then a.team_id end), invited_by = coalesce(invited_by, a.offered_by) where user_id = u.id;
  end if;
  perform licensed_role(u.id, 'recruit');
  return licensed_place(u.id, pid);
end; $$;

-- ── a portal their leader sends, on an account they made themselves ──────────────────────────────
-- They opened a link their leader sent. An emailed one shows the inbox is theirs. p_here: this browser is signed in to that account already, so it's
-- them and their password stays; else it's a new one, because whoever made the account may not be whoever has the inbox.
create function public.licensed_account(p_person uuid, p_user uuid, p_raw text, p_here boolean default false) returns void language plpgsql security definer set search_path = public as $$
begin
  perform 1 from profiles where id = p_user for update;
  if licensed_unproven(p_user) then
    if p_here is not true then perform licensed_new_pass(p_user); end if;
    if coalesce((select how from recruit_links where hash = recruit_hash(p_raw)), 'email') <> 'copy' then update profiles set email_confirm_pending = false where id = p_user; end if;
  end if;
  perform set_config('p1278.here', case when p_here then p_user::text else '' end, true);
  perform recruit_account(p_person, p_user);
  perform set_config('p1278.here', '', true);
end; $$;

-- Deleting any account: what they answered goes, and their name comes off the answers of people they invited.
create function public.licensed_account_gone(p_user uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  delete from licensed_answers where user_id = p_user;
  update licensed_answers set invited_by = null where invited_by = p_user;
end; $$;

-- They delete an account that never got a portal: the call they asked for goes too, and the row it made. A row that was there before it only lets go of it.
-- (With a portal it's P1260's rule: their leaders keep the name, as somebody who left.)
create function public.licensed_forget(p_user uuid) returns void language plpgsql security definer set search_path = public as $$
declare a team_applications; u profiles; x record;
begin
  select o.* into a from team_applications o join licensed_answers l on l.application_id = o.id where l.user_id = p_user;
  if a.id is null then return; end if;
  perform pg_advisory_xact_lock(hashtext('team_people:' || a.team_id));
  select * into u from profiles where id = p_user;
  for x in select id, created_at >= a.created_at own from team_people where application_id = a.id and agent_id is null loop
    if x.own then perform account_clear_person(x.id, u, true); else update team_people set application_id = null, updated_at = now() where id = x.id; end if;
  end loop;
  perform account_clear_application(a.id, p_user);
end; $$;

-- ── what changes in the functions we have ────────────────────────────────────────────────────────
do $do$
declare d text; was text; now_ text; f text; i int;
  c constant text[] := array[
    -- a new account: who has to answer isn't an agent before a yes
    'public.handle_new_user()', E'  v_hold uuid;\n', E'  v_hold uuid;\n  v_asked boolean; v_said boolean; v_team uuid; v_by uuid; v_invite uuid; v_link uuid;   -- P1278\n',
    'public.handle_new_user()', E'    returning role, source, terms_version, terms_accepted_at\n    into v_pending_role, v_source, v_terms_version, v_terms_accepted_at;',
      E'    returning role, source, terms_version, terms_accepted_at, asked, licensed, team_id, invited_by, invite_id, link_id\n    into v_pending_role, v_source, v_terms_version, v_terms_accepted_at, v_asked, v_said, v_team, v_by, v_invite, v_link;',
    'public.handle_new_user()', E'      v_role := ''agent'';\n      v_source := ''invite'';\n', E'      v_role := ''agent'';\n      v_source := ''invite'';\n      select h.asked, h.team, h.by_, h.invite, h.link into v_asked, v_team, v_by, v_invite, v_link from licensed_hold(v_hold, lower(new.email)) h;   -- P1278\n',
    'public.handle_new_user()', E'    v_role := ''agent'';\n    v_source := ''self'';\n', E'    v_role := ''agent'';\n    v_source := ''self'';\n    v_asked := licensed_ask_on(null, null);   -- P1278\n',
    'public.handle_new_user()', E'  -- P1004: ''admin'' only from', E'  -- P1278: whoever has to say if they''re licensed is an agent only after a yes. Not asked yet, or not licensed: no leads, no dialer, no bill.\n  v_asked := coalesce(v_asked, false) and coalesce(v_pending_role, v_role) = ''agent'';\n  if v_asked then v_role := case when v_said then ''agent'' else ''recruit'' end; end if;\n\n  -- P1004: ''admin'' only from',
    'public.handle_new_user()', E'    v_terms_accepted_at\n  );\n  return new;', E'    v_terms_accepted_at\n  );\n  if v_asked then\n    insert into licensed_answers (user_id, licensed, at, how, team_id, invited_by, invite_id, link_id)\n    values (new.id, v_said, case when v_said is not null then now() end, case when v_said is null then null when v_link is not null then ''link'' when v_invite is not null then ''invite'' else ''signup'' end,\n            (select id from agent_teams where id = v_team), (select id from profiles where id = v_by), (select id from rep_invites where id = v_invite), (select id from team_join_links where id = v_link));\n  end if;\n  return new;',
    -- somebody without a portal: the question or the short page
    'public.recruit_no_portal()', E' limit 1))\n    from profiles u', E' limit 1))\n           || case when exists (select 1 from team_path w where w.was @> jsonb_build_array(jsonb_build_object(''user_id'', u.id))) then ''{}''::jsonb else licensed_me(u.id) end\n    from profiles u',
    'public.recruit_home(text)', E'  if no is not null then return jsonb_build_object(''me'', no); end if;', E'  if no ? ''try'' then      -- P1278: their portal can open now\n    begin perform licensed_place(auth.uid()); exception when others then raise warning ''licensed_place: %'', sqlerrm; end;\n    no := recruit_no_portal();\n  end if;\n  if no is not null then return jsonb_build_object(''me'', no - ''try''); end if;',
    -- the portal
    'public.recruit_view(uuid, boolean)', '''hello'', w.hello_at is null, ''pace'', w.pace,', '''hello'', w.hello_at is null, ''confirm'', coalesce((select x.email_confirm_pending from profiles x where x.id = w.user_id), false), ''joined'', exists (select 1 from licensed_answers x where x.user_id = w.user_id and x.invite_id is not null or x.user_id = w.user_id and x.link_id is not null), ''licensed_at'', w.licensed_at, ''pace'', w.pace,',
    'public.my_path_me(uuid)', '''path'', coalesce(a.path, case when p.npn is not null and not p.dates ? ''course_start'' then ''licensed'' end),', '''path'', case when w.licensed_at is not null then ''licensed'' else coalesce(a.path, case when p.npn is not null and not p.dates ? ''course_start'' then ''licensed'' end) end,',
    'public.team_paths_json(uuid)', '''path'', coalesce(a.path, case when p.npn is not null and not p.dates ? ''course_start'' then ''licensed'' end),', '''path'', case when w.licensed_at is not null then ''licensed'' else coalesce(a.path, case when p.npn is not null and not p.dates ? ''course_start'' then ''licensed'' end) end,',
    'public.recruit_change(uuid, jsonb, text, text)', E'  if c ? ''said'' then\n', E'  if c ? ''licensed'' then      -- P1278\n    perform licensed_portal(p.id, case when jsonb_typeof(c -> ''licensed'') = ''boolean'' then (c ->> ''licensed'')::boolean end, page, p_by);\n    select * into p from team_people where id = p_person;\n  end if;\n\n  if c ? ''said'' then\n',
    'public.recruit_has_pass(uuid)', 'and coalesce(u.encrypted_password, '''') <> '''' and md5(u.encrypted_password) is distinct from w.first_pass)', 'and (coalesce(u.encrypted_password, '''') <> '''' and md5(u.encrypted_password) is distinct from w.first_pass or exists (select 1 from auth.identities g where g.user_id = u.id and g.provider in (''google'', ''apple''))))',
    'public.recruit_account(uuid, uuid)', E'  update team_path set user_id = p_user, opened_at = null, first_pass = (select md5(coalesce(u.encrypted_password, '''')) from auth.users u where u.id = p_user) where person_id = p_person;', E'  -- P1278: an account somebody made themselves with an email nobody showed is theirs gets a new password first, and is signed out\n  if licensed_unproven(p_user, p_person) and coalesce(current_setting(''p1278.here'', true), '''') <> p_user::text then perform licensed_new_pass(p_user); end if;\n  update team_path set user_id = p_user, opened_at = null, first_pass = case when not exists (select 1 from licensed_answers l where l.user_id = p_user and l.own) then (select md5(coalesce(u.encrypted_password, '''')) from auth.users u where u.id = p_user) end where person_id = p_person;\n  update licensed_answers set wait = false, placed_at = now() where user_id = p_user;',
    'public.recruit_account(uuid, uuid)', 'set full_name = (select name from team_people where id = p_person), is_test = (w.team_id is not distinct from test_team_id()) where id = p_user;', 'set full_name = case when btrim(coalesce(full_name, '''')) not in ('''', ''New user'') and exists (select 1 from licensed_answers l where l.user_id = p_user and l.own) then full_name else (select name from team_people where id = p_person) end, is_test = (w.team_id is not distinct from test_team_id()), signup_source = ''invite'' where id = p_user;',
    'public.recruit_link(uuid, text, text, boolean)', E'and not exists (select 1 from team_path x where x.user_id = u.id)) limit 1;   -- a half-made one', E'and not exists (select 1 from team_path x where x.user_id = u.id) and not (w.user_id is not null and licensed_unproven(u.id))) limit 1;   -- a half-made one',
    'public.my_path_mail_list(timestamp with time zone)', '(w.sent_at is not null or exists (select 1 from recruit_links l where', '(w.sent_at is not null or exists (select 1 from licensed_answers l join profiles u on u.id = l.user_id where l.user_id = w.user_id and l.own and not u.email_confirm_pending and (w.made_at at time zone w.tz)::date < (p_now at time zone w.tz)::date) or exists (select 1 from recruit_links l where',
    -- the leader's list
    'public.team_people_sync(uuid)', 'from (select case when r.npn is not null then ''contracting'' else ''studying'' end st) x;', 'from (select case when r.npn is not null or exists (select 1 from licensed_answers l where l.user_id = r.agent_id and l.licensed) then ''contracting'' else ''studying'' end st) x;',
    'public.team_people_json(uuid)', '''sender_keys'', to_jsonb(p.sender_keys), ''not_same'', to_jsonb(p.not_same),', '''sender_keys'', to_jsonb(p.sender_keys), ''not_same'', to_jsonb(p.not_same), ''licensed'', (select jsonb_build_object(''said'', q.licensed, ''at'', q.at, ''how'', q.how) from licensed_answers q where q.licensed is not null and q.user_id = coalesce(p.agent_id, (select w.user_id from team_path w where w.person_id = p.id))),',
    'public.team_link_joined(uuid, uuid)', 'nm || '' made their account from your team sign-up link.''', 'nm || '' made their account from your team sign-up link.'' || case when exists (select 1 from licensed_answers where user_id = p_agent and licensed) then '' They said they’re licensed.'' else '''' end',
    'public.my_notification_list()', 'and (t.type <> ''team_news'' or team_news_team() is not null)', 'and (t.type <> ''team_news'' or team_news_team() is not null) and (t.type <> ''team_new'' or agent_team_led_by(p.id) is not null)',
    -- a leader: "Make a recruit" for somebody who joined from an invite and isn't licensed. The limits are the same
    'public.recruit_from_agent(uuid, uuid)', 'by_ profiles;', 'by_ profiles; joined boolean := false;',
    'public.recruit_from_agent(uuid, uuid)', 'if w.person_id is null or by_.id is null or not (', 'if p.id is null or by_.id is null or not (',
    'public.recruit_from_agent(uuid, uuid)', E'  if p.agent_id is distinct from w.user_id or p.agent_id in', E'  if not exists (select 1 from team_tracker_settings where team_id = p.team_id and paths_on) then raise exception ''Recruit portals are off for this team'' using errcode = ''P0001''; end if;      -- P1278\n  if w.user_id is null and exists (select 1 from licensed_answers where user_id = p.agent_id) and not exists (select 1 from team_path where user_id = p.agent_id) then      -- they joined from an invite and have no portal yet\n    perform licensed_path(p.id, p.agent_id, p_by); select * into w from team_path where person_id = p.id; joined := true;\n  end if;\n  if p.agent_id is distinct from w.user_id or p.agent_id in',
    'public.recruit_from_agent(uuid, uuid)', '''step'', ''Made a recruit again'');', '''step'', case when joined then ''Made a recruit. Not licensed yet'' else ''Made a recruit again'' end);\n  perform licensed_set(w.user_id, false, ''leader'') from licensed_answers where user_id = w.user_id;\n  if joined then\n    if p.npn is null then update team_applications set licensed = false, path = ''getting_licensed'' where id = p.application_id; end if;\n    perform licensed_step(p.id, licensed_start(p), by_.full_name);\n  end if;',
    'public.recruit_to_agent(uuid, uuid, integer)', E'  -- their states, as they''d add them: not checked yet\n', E'  perform licensed_set(u.id, true, ''leader'') from licensed_answers where user_id = u.id;      -- P1278\n  -- their states, as they''d add them: not checked yet\n',
    -- deleting an account
    'public.account_clear(profiles)', E'  delete from agent_intro_seen where user_id = uid;\n', E'  delete from agent_intro_seen where user_id = uid;\n  perform licensed_account_gone(uid);      -- P1278\n',
    'public.recruit_delete(uuid)', E'  perform recruit_delete_other(p_uid);\n', E'  if w.person_id is null and current_setting(''ohvara.gone_on'', true) = p_uid::text then perform licensed_forget(p_uid); end if;      -- P1278\n  perform recruit_delete_other(p_uid);\n'
  ];
begin
  for i in 1 .. array_length(c, 1) / 3 loop
    f := c[i * 3 - 2]; was := replace(c[i * 3 - 1], '\n', E'\n'); now_ := replace(c[i * 3], '\n', E'\n'); d := pg_get_functiondef(f::regprocedure);
    -- some were saved with Windows line endings: they keep them, so the undo puts back exactly what was there
    if position(E'\r' in d) > 0 then was := replace(was, E'\n', E'\r\n'); now_ := replace(now_, E'\n', E'\r\n'); end if;
    continue when position(now_ in d) > 0;
    if length(d) - length(replace(d, was, '')) <> length(was) then raise exception 'P1278: % changed since this was written: %', f, was; end if;
    execute replace(d, was, now_);
  end loop;
end $do$;

-- Recruits' names, emails and phones are for them and admins: any agent could read them before, and now there are more of them.
alter policy profiles_select on public.profiles using ((auth.uid() is not null) and ((id = auth.uid()) or ((not (select is_locked_self_signup())) and (not coalesce(is_test, false))
  and (((role)::text not in ('agent', 'recruit')) or (select is_admin()) or ((role)::text = 'agent' and profile_listed(id))))));

-- ── who may run what ─────────────────────────────────────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array['licensed_ask_on(uuid, uuid)', 'licensed_unproven(uuid, uuid)', 'licensed_role(uuid, text)', 'licensed_set(uuid, boolean, text, boolean)', 'licensed_from(uuid, uuid, uuid, uuid, uuid)', 'licensed_tell(uuid, uuid, text, text, text, text)',
      'licensed_step(uuid, text, text)', 'licensed_start(public.team_people)', 'licensed_path(uuid, uuid, uuid)', 'licensed_new_pass(uuid)', 'licensed_hold(uuid, text)', 'licensed_place(uuid, uuid)', 'licensed_joined(uuid)', 'licensed_join(uuid)', 'licensed_answer(uuid, boolean, text, text, text, text)', 'licensed_me(uuid)',
      'licensed_book(uuid, text, text)', 'licensed_portal(uuid, boolean, text, text)', 'licensed_can(uuid)', 'my_licensed()', 'licensed_not_yet(uuid)', 'licensed_account(uuid, uuid, text, boolean)', 'licensed_forget(uuid)', 'licensed_account_gone(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated, recruit', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
grant execute on function public.my_licensed() to authenticated;
notify pgrst, 'reload schema';
