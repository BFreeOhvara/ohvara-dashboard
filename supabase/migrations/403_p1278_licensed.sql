-- P1278 — Create account and every agent invite ask "Are you licensed to sell life insurance?", and the answer opens the right portal.
--   * The server decides: whoever has to answer is only made an agent after a yes. Not asked yet, or "Not yet" = a recruit, so no leads, no
--     dialer, no bill, and never a team member (a leader who pays for the team's Dialer pays nothing until Make an agent).
--   * "Not yet" from a leader's invite or a team's link: the recruit portal, on that team, with that leader. One person, one row (P1264's rules).
--   * "Not yet" with no team, or a team without the recruit portal: the short page (recruit_home says so), which books a call with our team.
--   * Picked wrong: from their own portal, from Settings in the first week, or by a leader from the person's page.
--   * Typing somebody's name, email or cell opens nothing of theirs: see "whose row is it?".
-- Behind app_settings.licensed_ask: off (nobody is asked), test (invites from CC Test Agency), all. Accounts we already have are never asked.
-- Adds only: four tables get columns, one is new, and the functions that change are edited in place. supabase/undo/403_undo.sql puts it all back.
do $$ begin if to_regprocedure('public.recruit_from_agent(uuid, uuid)') is null or to_regprocedure('public.team_people_merge(uuid, uuid, boolean)') is null or to_regprocedure('public.account_clear(public.profiles)') is null then raise exception 'P1278: needs 381, 395 and 397 first'; end if; end $$;

-- ── what's kept ──────────────────────────────────────────────────────────────────────────────────
alter table public.app_settings add column if not exists licensed_ask text not null default 'off' check (licensed_ask in ('off', 'test', 'all'));
alter table public.pending_signups add column if not exists asked boolean not null default false, add column if not exists licensed boolean, add column if not exists team_id uuid,
  add column if not exists invited_by uuid, add column if not exists invite_id uuid, add column if not exists link_id uuid, add column if not exists proven boolean not null default false;
alter table public.team_path add column if not exists licensed_at timestamptz, add column if not exists licensed_by text;   -- "I already have my license", said in the portal. By = a leader said it
alter table public.team_people add column if not exists brought text[] not null default '{}';   -- which of email, phone and app (the application) came onto a row that was here already, from a form somebody filled in: those don't show whose row it is. With a + a leader has said since that it's them. row = two rows became this one

create table if not exists public.licensed_answers (
  user_id        uuid primary key references public.profiles(id) on delete cascade,
  licensed       boolean,                          -- null = not asked yet: they have no portal at all
  at             timestamptz,
  how            text check (how in ('signup', 'invite', 'link', 'page', 'portal', 'settings', 'leader')),
  by_self        boolean not null default true,    -- they made this account themselves (not a leader's link): what they typed shows nothing about whose row it is
  own            boolean not null default true,    -- and the password on it is the one they picked then
  proven         boolean not null default false,   -- the inbox of its email is theirs: Google or Apple, an invite sent to it, a leader's link, or the confirm link opened where they signed up
  team_id        uuid references public.agent_teams(id) on delete set null,
  invited_by     uuid references public.profiles(id) on delete set null,
  invite_id      uuid references public.rep_invites(id) on delete set null,
  link_id        uuid references public.team_join_links(id) on delete set null,
  application_id uuid references public.team_applications(id) on delete set null,   -- the call they asked for from the short page
  wait           boolean not null default false,   -- somebody with their name and email is on the list, or their leader said a row is them: it opens once the email is theirs
  person_id      uuid,                             -- that row
  told_at        timestamptz,                      -- their leader knows
  placed_at      timestamptz,                      -- they got a portal. Whoever a leader takes off the list after that doesn't come back by opening the page: a new invite clears it
  log            jsonb not null default '[]',      -- answers before this one
  created_at     timestamptz not null default now(),
  check ((licensed is null) = (at is null))
);
create index if not exists licensed_answers_application on public.licensed_answers (application_id) where application_id is not null;
alter table public.licensed_answers enable row level security;
revoke all on public.licensed_answers from public, anon, authenticated, recruit;

-- The rows we have: an application, or an account, that's newer than its row was joined to it by what somebody typed.
update public.team_people p set brought = array_remove(array['app', case when lower(btrim(p.email)) = lower(btrim(a.email)) then 'email' end, case when sms_e164(p.phone) = sms_e164(a.phone) then 'phone' end], null)
  from public.team_applications a where a.id = p.application_id and a.created_at > p.created_at;
update public.team_people p set brought = (select array_agg(distinct v) from unnest(p.brought || array_remove(array[case when lower(btrim(p.email)) = lower(btrim(u.email)) then 'email' end, case when sms_e164(p.phone) = sms_e164(u.phone) then 'phone' end], null)) v)
  from public.agent_team_members m join public.profiles u on u.id = m.agent_id
 where p.agent_id = m.agent_id and p.team_id = m.team_id and m.joined_at > p.created_at and (lower(btrim(p.email)) = lower(btrim(u.email)) or sms_e164(p.phone) = sms_e164(u.phone));

insert into public.notification_types (type, roles, label, push, email_via, fires, money, in_bell, can_mute, email_default, sort)
values ('team_new', array['agent'], 'Someone new joins your team', false, null, true, false, true, true, false, 180) on conflict (type) do nothing;

-- ── small pieces ─────────────────────────────────────────────────────────────────────────────────
-- Is this invite (its team, whoever sent it) asked? With no invite: only when everyone is.
create function public.licensed_ask_on(p_team uuid, p_by uuid) returns boolean language sql stable security definer set search_path = public as $$
  select case (select licensed_ask from app_settings where id = 1) when 'all' then true when 'test' then coalesce(p_team = test_team_id(), false) or coalesce(on_test_team(p_by), false) else false end
$$;

-- ── whose row is it? ─────────────────────────────────────────────────────────────────────────────
-- Whoever makes an account types a name, an email and a cell, and none of that shows they're the person on the list with that name. So a row that says anything
-- this account didn't type (a license number, a date, another phone, a file, an application) opens for it only when
--   * the inbox of its email is theirs, and that email is on the row by a leader's hand or since the row was made, or
--   * their leader's own invite went to them: to the email they sign in with, or by text to the phone on that row, or
--   * a leader says it's them ("Not licensed yet" on that person, "Same person"), and the inbox is theirs.
-- With the right email but no proof yet it waits for the confirm link. Everybody else gets a row of their own, and the leader is asked "Same person?".
-- (The call they asked for from their account is theirs. One sent on the site is once the inbox is, and only under that email.)
create function public.licensed_own_app(p_app uuid, p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from licensed_answers l join profiles u on u.id = l.user_id join team_applications a on a.id = l.application_id where l.user_id = p_user and a.id = p_app
    and (a.source = 'Ohvara account' or ((l.proven or not l.by_self) and lower(btrim(a.email)) = lower(btrim(u.email)))))
$$;
create function public.licensed_private(p team_people, p_user uuid) returns boolean language sql stable security definer cost 5000 set search_path = public as $$
  select coalesce((select (p.npn is not null and p.npn is distinct from nullif(btrim(u.npn), '')) or (p.phone is not null and sms_e164(p.phone) is distinct from sms_e164(u.phone))
       or exists (select 1 from unnest(p.sender_keys) k where k is distinct from sms_e164(u.phone)) or exists (select 1 from unnest(team_people_emails(p)) e where e <> lower(btrim(u.email)))
       or cardinality(coalesce(p.states, '{}')) > 0 or cardinality(coalesce(p.training, '{}')) > 0 or p.program is not null or p.course_pct is not null or p.blocker is not null or p.check_at is not null or p.eterna is not null or p.stats is not null
       or coalesce(p.carriers, '[]') <> '[]'::jsonb or coalesce(p.done, '{}') <> '{}'::jsonb or coalesce(p.dates, '{}') - 'live_at' <> '{}'::jsonb
       or (p.application_id is not null and not licensed_own_app(p.application_id, u.id))
       or exists (select 1 from team_path_files f where f.person_id = p.id) or exists (select 1 from recruit_checkins c where c.person_id = p.id) or exists (select 1 from team_own_asks q where q.person_id = p.id and q.said_at is not null)
       or exists (select 1 from team_path w where w.person_id = p.id and w.user_id is distinct from u.id)
    from profiles u where u.id = p_user), true)
$$;
-- They made the account themselves and nobody has shown the inbox is theirs. With a person: and that row says something they didn't type.
create function public.licensed_unproven(p_user uuid, p_person uuid default null) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from licensed_answers l where l.user_id = p_user and l.own and not l.proven)
     and (p_person is null or coalesce((select licensed_private(p, p_user) from team_people p where p.id = p_person), true))
$$;
-- Is this email on the row by a leader's hand, or since the row was made?
create function public.licensed_known(p team_people, p_email text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from team_path w where w.person_id = p.id and w.email = p_email)
      or (coalesce(lower(btrim(p.email)) = p_email, false) and not 'email' = any (coalesce(p.brought, '{}')))
      or (not 'app' = any (coalesce(p.brought, '{}')) and exists (select 1 from team_applications a where a.id = p.application_id and lower(btrim(a.email)) = p_email))
$$;
create function public.licensed_shown(p team_people, p_user uuid) returns boolean language sql stable security definer cost 5000 set search_path = public as $$
  select exists (select 1 from licensed_answers l join profiles u on u.id = l.user_id where l.user_id = p_user and ((l.proven and licensed_known(p, lower(btrim(u.email))))
      or exists (select 1 from rep_invites i where i.id = l.invite_id and i.team_id = p.team_id
          and ((i.channel = 'email' and l.proven and lower(btrim(i.invited_email)) = lower(btrim(u.email)))
            or (i.channel = 'sms' and sms_e164(i.invited_phone) = sms_e164(u.phone)
                and ((coalesce(sms_e164(p.phone) = sms_e164(u.phone), false) and not 'phone' = any (coalesce(p.brought, '{}')))
                  or (not 'app' = any (coalesce(p.brought, '{}')) and exists (select 1 from team_applications a where a.id = p.application_id and sms_e164(a.phone) = sms_e164(u.phone)))))))))
$$;
-- May these two become one row? Not when one has the portal of an account somebody made themselves, and the other says something that account hasn't shown is
-- theirs. Nor, by itself, when one is an agent whose email nobody has shown is theirs and the other has somebody else's portal: it would close.
-- p_app: b just applied and isn't a row yet. p_said: a leader says it's one person, so only the inbox has to be theirs.
create function public.licensed_may_join(a team_people, b team_people, p_app uuid default null, p_said boolean default false) returns boolean language plpgsql stable security definer cost 5000 set search_path = public as $$
declare x uuid;
begin
  if p_app is not null then b.application_id := p_app; end if;
  if not p_said and ((licensed_unproven(a.agent_id) and exists (select 1 from team_path w where w.person_id = b.id and w.user_id is distinct from a.agent_id) and not licensed_shown(b, a.agent_id))
                  or (licensed_unproven(b.agent_id) and exists (select 1 from team_path w where w.person_id = a.id and w.user_id is distinct from b.agent_id) and not licensed_shown(a, b.agent_id))) then return false; end if;
  select w.user_id into x from team_path w join licensed_answers l on l.user_id = w.user_id and l.by_self where w.person_id = a.id;
  if x is not null and (not p_said or licensed_unproven(x)) and licensed_private(b, x) and not licensed_shown(b, x) then return false; end if;
  x := null; select w.user_id into x from team_path w join licensed_answers l on l.user_id = w.user_id and l.by_self where w.person_id = b.id;
  return x is null or (p_said and not licensed_unproven(x)) or not licensed_private(a, x) or licensed_shown(a, x);
end; $$;
-- What a form adds to a row that was here already.
create function public.licensed_brings(p_was text[], p_phone text, p_new_phone text, p_email text, p_new_email text, p_app boolean default false) returns text[] language sql immutable set search_path = public as $$
  select coalesce(array_agg(distinct v order by v), '{}') from unnest(coalesce(p_was, '{}') || case when p_app then '{app}'::text[] else '{}' end
    || case when p_phone is null and p_new_phone is not null then '{phone}'::text[] else '{}' end || case when p_email is null and p_new_email is not null then '{email}'::text[] else '{}' end) v
$$;
-- The row stays without them: what this account's own form put on it goes with them. p_all: their email and cell go however they got there.
create function public.licensed_let_go(p_person uuid, p_user uuid, p_all boolean default false) returns void language sql security definer set search_path = public as $$
  update team_people p set phone = case when t.ph then null else p.phone end, email = case when t.em then null else p.email end, updated_at = now(),
         brought = array(select v from unnest(p.brought) v where not (t.ph and v in ('phone', 'phone+')) and not (t.em and v in ('email', 'email+')))
    from (select x.id, coalesce((p_all or x.brought && '{phone,phone+}') and sms_e164(x.phone) = sms_e164(u.phone), false) ph,
                 coalesce((p_all or x.brought && '{email,email+}') and lower(btrim(x.email)) = lower(btrim(u.email)), false) em
            from team_people x, profiles u where x.id = p_person and u.id = p_user) t
   where p.id = t.id and (t.ph or t.em)
$$;
-- Two rows become one (k stays, d goes). For its email, and for its phone: where did it come from? null = a leader's hand had it on one of them. Else it's from a
-- form, with a + when a leader said the two are one person: only what was in doubt before that still is.
create function public.licensed_mark(p_what text, p_k text, p_d text, p_km text[], p_dm text[], p_kt boolean, p_dt boolean, p_said boolean) returns text language sql immutable set search_path = public as $$
  select (array[null, p_what || '+', p_what])[1 + case when p_k is null then case when p_d is null then 0 else d end when p_k = p_d then least(k, d) else k end]
    from (select case when p_what = any (p_km) then 2 when p_kt then case when p_said then 1 else 2 end when p_what || '+' = any (p_km) then 1 else 0 end k,
                 case when p_what = any (p_dm) then 2 when p_dt then case when p_said then 1 else 2 end when p_what || '+' = any (p_dm) then 1 else 0 end d) v
$$;
create function public.licensed_brought(k team_people, d team_people, p_said boolean default false) returns text[] language sql stable security definer set search_path = public as $$
  select array_remove(array['row',
      case when case when p_said then (k.application_id is not null and 'app' = any (k.brought)) or (d.application_id is not null and 'app' = any (d.brought)) else coalesce(k.application_id, d.application_id) is not null end then 'app' end,
      licensed_mark('email', lower(btrim(k.email)), lower(btrim(d.email)), k.brought, d.brought, kt, dt, p_said),
      licensed_mark('phone', coalesce(sms_e164(k.phone), k.phone), coalesce(sms_e164(d.phone), d.phone), k.brought, d.brought, kt, dt, p_said)], null)
    from (select k.agent_id is not null or (k.application_id is not null and not 'app' = any (k.brought)) or exists (select 1 from team_path w join licensed_answers l on l.user_id = w.user_id and l.by_self where w.person_id = k.id) kt,
                 d.agent_id is not null or (d.application_id is not null and not 'app' = any (d.brought)) or exists (select 1 from team_path w join licensed_answers l on l.user_id = w.user_id and l.by_self where w.person_id = d.id) dt) t
$$;

-- ── the account ──────────────────────────────────────────────────────────────────────────────────
create function public.licensed_role(p_user uuid, p_role text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('p1246.switch', 'on', true);
  update profiles set role = p_role::user_role where id = p_user and role::text <> p_role;
  perform set_config('p1246.switch', '', true);
end; $$;
-- Google or Apple has that same email for them.
create function public.licensed_google_is(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles u join auth.identities g on g.user_id = u.id and g.provider in ('google', 'apple') and lower(btrim(g.identity_data ->> 'email')) = lower(btrim(u.email)) where u.id = p_user)
$$;
-- The same answer twice changes nothing; another one keeps the old in the log. An account from before the question: the inbox is theirs when it has no password and
-- Google or Apple says so, or when it came from an invite that was emailed there.
create function public.licensed_set(p_user uuid, p_licensed boolean, p_how text, p_own boolean default true) returns void language sql security definer set search_path = public as $$
  insert into licensed_answers as l (user_id, licensed, at, how, by_self, own, proven, placed_at)
  select p_user, p_licensed, now(), p_how, p_own, p_own, (licensed_google_is(p_user) and exists (select 1 from auth.users a where a.id = p_user and coalesce(a.encrypted_password, '') = ''))
           or exists (select 1 from rep_invites i join profiles u on u.id = i.used_by where i.used_by = p_user and i.channel = 'email' and lower(btrim(i.invited_email)) = lower(btrim(u.email))), case when exists (select 1 from team_path where user_id = p_user) then now() end
  on conflict (user_id) do update set log = case when l.licensed is null then l.log else l.log || jsonb_build_array(jsonb_build_object('licensed', l.licensed, 'at', l.at, 'how', l.how)) end,
     licensed = excluded.licensed, at = excluded.at, how = excluded.how
   where l.licensed is distinct from excluded.licensed
$$;
-- Which invite brought them here (one they open later counts too).
create function public.licensed_from(p_user uuid, p_team uuid, p_by uuid, p_invite uuid, p_link uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update licensed_answers set team_id = p_team, invited_by = p_by, invite_id = p_invite, link_id = p_link, wait = false, person_id = null, told_at = null, placed_at = null,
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
    update team_path set user_id = p_user, opened_at = null, expires_at = now() + interval '180 days', email = em, token = case when w.email = em then token else tok end,
           stop_code = case when w.email = em then stop_code else gen_random_uuid() end, sent_at = case when w.email = em then sent_at end where person_id = p_person;
  end if;
  -- a password nobody knows yet (licensed_new_pass) isn't one of theirs: they're asked to pick one
  update team_path set first_pass = case when not exists (select 1 from licensed_answers where user_id = p_user and own) then (select md5(coalesce(encrypted_password, '')) from auth.users where id = p_user) end where person_id = p_person;
  update licensed_answers set wait = false, person_id = null, placed_at = now(), told_at = coalesce(told_at, now()) where user_id = p_user;
end; $$;
-- A password nobody knows, and signed out everywhere (but p_keep): for an account made with an email that isn't shown to be theirs, when a leader's portal is
-- put on it. Whoever has the inbox opens it from the email and adds their own. p_email: a Google or Apple sign-in under any other address goes too.
create function public.licensed_new_pass(p_user uuid, p_keep uuid default null, p_email text default null) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_email is not null then delete from auth.identities where user_id = p_user and provider in ('google', 'apple') and lower(btrim(identity_data ->> 'email')) is distinct from lower(btrim(p_email)); end if;
  update auth.users set encrypted_password = extensions.crypt(encode(extensions.gen_random_bytes(24), 'hex'), extensions.gen_salt('bf', 10)), updated_at = now() where id = p_user;
  delete from auth.sessions where user_id = p_user and id is distinct from p_keep;
  update licensed_answers set own = false where user_id = p_user;
  update team_path set first_pass = (select md5(encrypted_password) from auth.users where id = p_user) where user_id = p_user;
end; $$;
-- Google or Apple from an invite: the held spots are one pool, and a spot somebody left behind can go to anyone. So it only says whether this one is asked.
-- Which invite it was comes with the invite itself, a moment later (licensed_claim).
create function public.licensed_hold(p_hold uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select licensed_ask_on(coalesce(i.team_id, k.team_id), i.created_by) from invite_oauth_holds h left join rep_invites i on i.id = h.invite_id left join team_join_links k on k.id = h.link_id where h.id = p_hold), false)
$$;
-- This browser is signed in to that account with a password (the server looks: not with Google, whose password may be somebody else's). Then the inbox is theirs from
-- now on, and any other browser is signed out: it may be somebody who had the account before the password was changed.
create function public.licensed_here(p_user uuid, p_session uuid) returns boolean language plpgsql security definer set search_path = public as $$
begin
  if p_session is null or not exists (select 1 from auth.sessions where id = p_session and user_id = p_user) then return false; end if;
  delete from auth.sessions where user_id = p_user and id <> p_session;
  return true;
end; $$;
-- Signed in with Google or Apple on an account that was made with a password: that inbox is theirs, and the password may be somebody else's. True = it changed.
create function public.licensed_google() returns boolean language plpgsql security definer set search_path = public as $$
declare j jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb; me uuid := auth.uid();
begin
  if me is null or not coalesce(j -> 'amr' @> '[{"method":"oauth"}]', false) or not licensed_unproven(me) or not licensed_google_is(me) then return false; end if;
  perform licensed_new_pass(me, nullif(j ->> 'session_id', '')::uuid);
  update licensed_answers set proven = true where user_id = me;
  update profiles set email_confirm_pending = false where id = me and email_confirm_pending;
  return true;
end; $$;

-- ── "Not yet": where they go ─────────────────────────────────────────────────────────────────────
-- no = not someone this is for · here = has a portal · ask = hasn't answered · alone = no team · no_portal = their team has none (its leader is told)
-- name = no name yet · confirm = they're on the list, and the email has to be theirs first · placed = their portal is there.
-- p_person: their own line, from when they were an agent here. It opens by the same rule as any other.
-- A leader said yes and made a portal for this email, and nobody has opened it. Not another team's, when an invite to a team with portals brought them.
create function public.licensed_waiting(p_email text, p_team uuid default null, p_portal boolean default false, p_first uuid default null) returns uuid language sql stable security definer set search_path = public as $$
  select x.person_id from team_path x join team_people q on q.id = x.person_id join team_tracker_settings s on s.team_id = x.team_id and s.paths_on
   where x.email = p_email and x.user_id is null and q.agent_id is null and not team_path_shut(q) and (not p_portal or x.team_id = p_team) order by coalesce(x.person_id = p_first, false) desc, x.made_at desc limit 1
$$;
create function public.licensed_place(p_user uuid, p_person uuid default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare u profiles; l licensed_answers; t agent_teams; p team_people; nu team_people; a team_applications; em text; ph text; nm text; page text; came text; says text := ''; st text;
        n int; pid uuid; want uuid; lead uuid; portal boolean; known boolean := false; blank boolean := false;
begin
  select * into u from profiles where id = p_user for update;
  perform pg_advisory_xact_lock(hashtext('team_people:' || x.team_id)) from licensed_answers x where x.user_id = p_user and x.team_id is not null;      -- the list before the answer: that's the order a leader's own calls take them in
  select * into l from licensed_answers where user_id = p_user for update;
  if l.user_id is null or u.role::text <> 'recruit' or not u.is_active or u.deleted_at is not null then return '{"at":"no"}'::jsonb; end if;
  if exists (select 1 from team_path where user_id = u.id) then return '{"at":"here"}'::jsonb; end if;
  if l.placed_at is not null then return '{"at":"no"}'::jsonb; end if;      -- they had one, and it was taken back or went to somebody else's sign-in
  if l.licensed is distinct from false then return '{"at":"ask"}'::jsonb; end if;
  em := lower(btrim(u.email)); ph := sms_e164(u.phone); nm := btrim(coalesce(u.full_name, '')); want := coalesce(p_person, l.person_id);
  select * into t from agent_teams where id = l.team_id and active;
  portal := coalesce((select paths_on from team_tracker_settings where team_id = t.id), false);

  if l.proven and p_person is null then
    pid := licensed_waiting(em, t.id, portal, l.person_id);
    if pid is not null then
      perform recruit_account(pid, u.id);
      update team_people set brought = licensed_brings(brought, phone, ph, email, email), phone = coalesce(phone, ph), updated_at = now() where id = pid;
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
  if want is not null then select x.* into p from team_people x where x.id = want and x.team_id = t.id and x.agent_id is null and not exists (select 1 from team_path y where y.person_id = x.id and y.user_id is not null); end if;
  if l.wait and p.out_at > l.told_at then      -- their leader took that one off the list while it waited: like somebody whose portal was taken back
    update licensed_answers set wait = false, person_id = null, placed_at = now() where user_id = u.id; return '{"at":"no"}'::jsonb; end if;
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
  end if;
  -- What's on that row shows on their portal: see "whose row is it?"
  if p.id is not null and licensed_private(p, u.id) and not licensed_shown(p, u.id) and not (l.proven and coalesce(l.person_id = p.id, false)) then
    if not l.proven and (coalesce(l.person_id = p.id, false) or licensed_known(p, em)) then
      update licensed_answers set wait = true, person_id = p.id, told_at = now() where user_id = u.id;
      if l.told_at is null then perform licensed_tell(u.id, t.id, nm || ' made their account', 'They have to confirm their email, then their portal opens.', '/agent/team?tab=agents&person=' || p.id, 'licensed_wait:' || u.id); end if;
      return '{"at":"confirm"}'::jsonb;
    end if;
    if p_person is not null then perform licensed_let_go(p.id, u.id); end if;
    p := null;
  end if;

  known := p.id is not null; blank := known and p.email is null;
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
    update team_people x set application_id = a.id, brought = licensed_brings(x.brought, x.phone, ph, x.email, em), phone = coalesce(x.phone, ph), email = coalesce(x.email, em), handler = coalesce(x.handler, lead), step = st,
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
    case when known and l.how is distinct from 'settings' then 'Not licensed yet. They were on your list already, at ' || team_step_word(p.step) || ', and have their recruit portal now.' || case when blank then ' They signed up with ' || em || '.' else '' end else 'Not licensed yet. They have their recruit portal, at ' || team_step_word(p.step) || '.' end,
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
  if l.placed_at is not null then raise exception 'Your portal isn’t on this sign-in anymore. Ask your leader for a new invite.' using errcode = 'P0001', hint = 'gone'; end if;
  -- somebody on the list has that name and email: as an agent this account would take their row
  if p_licensed and l.wait and licensed_unproven(u.id) then raise exception 'Confirm your email first. We sent you a link.' using errcode = 'P0001', hint = 'confirm'; end if;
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
  update team_applications a set licensed = true, path = 'licensed', agent_id = u.id where a.id = l.application_id and licensed_own_app(a.id, u.id) and a.status = 'pending' and a.agent_id is null and not exists (select 1 from team_applications o where o.agent_id = u.id and o.status = 'pending');
  if found then insert into team_application_log (application_id, by_name, kind, note) values (l.application_id, nm, 'note', 'Said they’re licensed, in their Ohvara account.'); end if;
  return '{"ok":true,"role":"agent"}'::jsonb;
end; $$;

-- An invite or a team link, used by somebody who's signed in and has no portal yet: all of it, or nothing. p_session: see licensed_here. An invite that was emailed to
-- them, opened there, shows the inbox is theirs.
create function public.licensed_claim(p_user uuid, p_licensed boolean, p_team uuid, p_by uuid, p_invite uuid, p_link uuid, p_name text default null, p_phone text default null, p_terms text default null, p_session uuid default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare u profiles; i rep_invites;
begin
  if p_licensed is null then raise exception 'Tell us if you’re licensed' using errcode = 'P0001', hint = 'licensed'; end if;
  select * into u from profiles where id = p_user for update; perform 1 from licensed_answers where user_id = p_user for update;
  if p_invite is not null then
    select * into i from rep_invites where id = p_invite for update;
    if i.id is null or (i.used_at is not null and i.used_by is distinct from p_user) or (i.used_at is null and i.expires_at <= now()) then raise exception 'This invite link is invalid, expired, or already used.' using errcode = 'P0001', hint = 'gone'; end if;
  end if;
  if u.terms_accepted_at is null and coalesce(length(p_terms), 0) not between 6 and 20 then raise exception 'Agree to the terms first' using errcode = 'P0001', hint = 'terms'; end if;
  perform licensed_from(p_user, p_team, p_by, p_invite, p_link);
  if i.channel = 'email' and lower(btrim(i.invited_email)) = lower(btrim(u.email)) and licensed_unproven(u.id) and licensed_here(u.id, p_session) then
    update licensed_answers set proven = true where user_id = p_user; update profiles set email_confirm_pending = false where id = p_user and email_confirm_pending; end if;
  return licensed_answer(p_user, p_licensed, case when p_link is not null then 'link' else 'invite' end, p_name, p_phone, p_terms);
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
  return r || jsonb_build_object('short', true, 'email', u.email, 'phone', u.phone,
      'confirm', u.email_confirm_pending or (l.own and not l.proven and exists (select 1 from team_applications o where lower(o.email) = lower(btrim(u.email)) and o.status = 'pending' and o.id is distinct from l.application_id)),
      'wait', l.wait and not l.proven,
      -- there's a link in their inbox that opens it: ours, or the one their leader sent
      'mailed', exists (select 1 from email_confirm_tokens k where k.user_id = u.id and k.used_at is null and k.expires_at > now()) or exists (select 1 from recruit_links k where k.person_id = l.person_id and k.how <> 'copy' and k.used_at is null and k.expires_at > now()), 'told', t.id is not null and not portal, 'need_last', not whole,
      'state', a.state, 'invited', a.status = 'invited', 'book', case when a.status = 'pending' then a.book_token end, 'call', case when a.status = 'pending' and c.id is not null then jsonb_build_object('at', c.starts_at, 'minutes', c.minutes) end,
      'again', case when join_again_on(a) > (now() at time zone 'America/Chicago')::date then join_again_on(a) end)
    || case when (t.id is not null and portal and nm <> '' and (l.proven or not l.wait))
              or (l.proven and licensed_waiting(lower(btrim(u.email)), t.id, portal) is not null)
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
    if a.id is not null and licensed_unproven(u.id) then raise exception 'Confirm your email first, then pick a time' using errcode = 'P0001', hint = 'confirm'; end if;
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
  if not licensed_ask_on(p.team_id, null) then raise exception 'This isn’t on for your team yet' using errcode = 'P0001'; end if;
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

-- A Dialer on their own card. A recruit can't use it, and would go on paying.
create function public.licensed_pays(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from dialer_subscriptions s where s.agent_id = p_user and s.status in ('active', 'canceling', 'past_due')) and agency_covers(p_user, 'dialer') is null
$$;
-- They've started here: leads (theirs too), sales, deals, a plan, a card or a Dialer of their own. Then nobody makes them a recruit, not from Settings and not their leader.
create function public.licensed_worked(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles u where u.id = p_user and u.stripe_subscription_id is not null) or exists (select 1 from policies where agent_id = p_user) or exists (select 1 from leads where p_user in (assigned_closer_id, assigned_rep_id, transfer_agent_id))
      or exists (select 1 from reactivation_lists where agent_id = p_user) or exists (select 1 from team_people p where p.agent_id = p_user and p.step = 'selling')
      or exists (select 1 from team_wins w where w.deleted_at is null and (w.agent_id = p_user or (w.team_id = (select m.team_id from agent_team_members m where m.agent_id = p_user)
                    and w.sender_key in (select sms_e164(u.phone) from profiles u where u.id = p_user union select unnest(p.sender_keys) from team_people p where p.agent_id = p_user))))
      or exists (select 1 from agent_billing_plans b where b.agent_id = p_user and (b.setup_paid_at is not null or b.signed_up_at is not null or b.paid_start is not null or b.card_on_file_at is not null or b.leads_setup_at is not null))
      or licensed_pays(p_user)
$$;
-- Their team pays for everyone's Dialer, and the week somebody got by saying yes too fast isn't paid yet: nobody pays it, and that Dialer is off. A week that's
-- paid already runs out like for anyone who leaves (dialer_team_stop).
create function public.licensed_dialer_off(p_user uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update lead_spend_charges set status = 'cancelled', key = key || ':' || id, updated_at = now(), note = left(coalesce(note || ' · ', '') || 'not licensed yet, not charged', 300)      -- its key is free again: they can be an agent the same day
   where agent_id = p_user and kind = 'dialer_month' and status = 'due' and payer_id is distinct from agent_id and payer_id is not null;
  if found then update dialer_subscriptions set status = 'ended', ended_at = now(), cancel_at = null, updated_at = now() where agent_id = p_user and status in ('active', 'canceling', 'past_due'); end if;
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
  if licensed_worked(u.id) then return 'worked'; end if;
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
  if why is not null then raise exception '%', case why when 'worked' then 'You already have leads, sales or a plan here. Ask your leader.' else 'Only your leader can change this now.' end using errcode = 'P0001', hint = why; end if;
  select * into m from agent_team_members where agent_id = u.id;
  select * into l from licensed_answers where user_id = u.id;
  perform licensed_set(u.id, false, 'settings');
  update licensed_answers set team_id = m.team_id, invited_by = case when l.team_id is not distinct from m.team_id then coalesce(l.invited_by, m.added_by) else m.added_by end, told_at = null, placed_at = null, wait = false, person_id = null where user_id = u.id;
  if m.team_id is not null then
    perform pg_advisory_xact_lock(hashtext('team_people:' || m.team_id));
    perform agent_team_put(u.id, null, null, u.id);
    perform licensed_dialer_off(u.id);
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
-- They opened a link their leader sent. An emailed one shows the inbox is theirs. In a browser that's signed in to that account (licensed_here) it's them, and it
-- stays; else the password is a new one, because whoever made the account may not be whoever has the inbox.
create function public.licensed_account(p_person uuid, p_user uuid, p_raw text, p_session uuid default null) returns void language plpgsql security definer set search_path = public as $$
declare em text; k recruit_links; here boolean := false;
begin
  select lower(btrim(email)) into em from profiles where id = p_user for update;
  if licensed_unproven(p_user) then
    here := licensed_here(p_user, p_session);
    if not here then perform licensed_new_pass(p_user, null, em); end if;
  end if;
  select * into k from recruit_links where hash = recruit_hash(p_raw);
  if k.hash is not null and k.how <> 'copy' and coalesce(k.for_email, em) = em then
    update licensed_answers set proven = true where user_id = p_user and not proven;
    if found then update profiles set email_confirm_pending = false where id = p_user and email_confirm_pending; end if;
  end if;
  perform set_config('p1278.here', case when here then p_user::text else '' end, true);
  perform recruit_account(p_person, p_user);
  perform set_config('p1278.here', '', true);
end; $$;
-- A leader says two rows are one person (team_people_same), and one of them has the portal of an account somebody made themselves, whose inbox isn't shown to be
-- theirs, while the other says more. Null = join them now: the other one has an account of its own, and that one stays (team_people_merge). Else it waits, and
-- the page sends that person their link: opening it is what joins them (licensed_meet).
create function public.licensed_later(a team_people, b team_people, p_by uuid, p_who text) returns jsonb language plpgsql security definer set search_path = public as $$
declare x uuid; y uuid; mine team_people; oth team_people; f text;
begin
  select user_id into x from team_path where person_id = a.id and licensed_unproven(user_id);
  select user_id into y from team_path where person_id = b.id and licensed_unproven(user_id);
  if x is not null and y is not null then raise exception 'Neither of them has confirmed their email yet. Send the portal again to the right one. Once they open it, join the two here.' using errcode = 'P0001', hint = 'proof'; end if;
  if x is null and y is null then return null; end if;
  if x is not null then mine := a; oth := b; else mine := b; oth := a; end if;
  if exists (select 1 from team_path where person_id = oth.id and user_id is not null) then return null; end if;
  f := split_part(btrim(mine.name), ' ', 1);
  update licensed_answers set wait = true, person_id = oth.id, told_at = now() where user_id = coalesce(x, y);
  perform team_people_say(mine.id, p_by, p_who, 'note', 'Same person as ' || oth.name || '. They become one row when ' || f || ' opens the link we email');
  return jsonb_build_object('ok', true, 'same', true, 'waits', true, 'id', mine.id, 'email', (select email from team_path where person_id = mine.id));
end; $$;
-- The inbox is theirs now, so the two rows are one. Not if somebody else signs in on the other row since, or one of them was taken off the list: then their leader is asked again.
create function public.licensed_meet(p_user uuid) returns void language plpgsql security definer set search_path = public as $$
declare w team_path; l licensed_answers; o team_people; nm text;
begin
  select * into w from team_path where user_id = p_user;
  if w.person_id is null or not exists (select 1 from licensed_answers where user_id = p_user and wait) or licensed_unproven(p_user) then return; end if;
  perform pg_advisory_xact_lock(hashtext('team_people:' || w.team_id));
  select * into l from licensed_answers where user_id = p_user and wait for update;
  select * into o from team_people where id = l.person_id and team_id = w.team_id;
  update licensed_answers set wait = false, person_id = null where user_id = p_user and wait;
  if o.id is null or o.id = w.person_id or exists (select 1 from team_path where person_id = o.id and user_id is not null) or exists (select 1 from agent_team_members where agent_id = o.agent_id and joined_at > l.told_at)
    or exists (select 1 from team_people where id in (o.id, w.person_id) and out_at > l.told_at) then return; end if;
  select name into nm from team_people where id = w.person_id;
  perform team_people_merge(o.id, w.person_id, true);
  if not exists (select 1 from team_people where id = w.person_id) then perform team_people_say(o.id, null, 'Ohvara', 'note', 'Same person as ' || nm || '. Their email is confirmed, so the two are one row now'); end if;
end; $$;
-- They tapped the link in "Confirm your email" (account-email). Where they signed up: the inbox is theirs, and a portal that waited for that opens. Somewhere else,
-- while one waits: whoever has the inbox may not be whoever picked the password, so that goes, and open = a one-time link to the portal, where they pick their own.
-- Nothing waits, but they applied on the site with this email: from here on they can pick a time for that call (licensed_book), and no more than that. Not when
-- another account made that application, before it got another email.
-- Else only the email is confirmed, like for everyone. p_again: that same link once more, because a mail program opened it first. It works until they've picked one.
create function public.licensed_confirm(p_user uuid, p_session uuid default null, p_again boolean default false) returns jsonb language plpgsql security definer set search_path = public as $$
declare u profiles; l licensed_answers; pid uuid; r jsonb; em text;
begin
  select * into u from profiles where id = p_user for update;
  perform pg_advisory_xact_lock(hashtext('team_people:' || x.team_id)) from licensed_answers x where x.user_id = p_user and x.team_id is not null;      -- in licensed_place's order
  select * into l from licensed_answers where user_id = p_user for update; em := lower(btrim(u.email));
  if l.user_id is null or not u.is_active or u.deleted_at is not null then return '{}'::jsonb; end if;
  select w.person_id into pid from team_path w where w.user_id = u.id;
  if p_again then
    if u.role::text = 'recruit' and pid is not null and l.proven and not l.own and not recruit_has_pass(pid) then return jsonb_build_object('open', recruit_link_new(pid, 'mail', null)); end if;
    return '{}'::jsonb;
  end if;
  if not licensed_unproven(u.id) then return '{}'::jsonb; end if;
  if licensed_here(u.id, p_session) then
    update licensed_answers set proven = true where user_id = u.id;
    if l.wait then begin if pid is null then perform licensed_place(u.id); else perform licensed_meet(u.id); end if; exception when others then raise warning 'licensed_confirm: %', sqlerrm; end; end if;      -- opening their page tries again
    return '{}'::jsonb;
  end if;
  if u.role::text <> 'recruit' or (pid is null and l.licensed is distinct from false) or (pid is not null and not l.wait) then return '{}'::jsonb; end if;
  if not l.wait and licensed_waiting(em, l.team_id, coalesce((select paths_on from team_tracker_settings where team_id = l.team_id), false)) is null then
    if not exists (select 1 from team_applications where id = l.application_id and status = 'pending') then
      update licensed_answers set application_id = coalesce((select a.id from team_applications a where lower(a.email) = em and a.status = 'pending' and a.agent_id is null and not exists (select 1 from licensed_answers o where o.application_id = a.id and o.user_id <> u.id)
        order by a.created_at desc limit 1), application_id) where user_id = u.id;
    end if;
    return '{}'::jsonb;
  end if;
  begin
    perform licensed_new_pass(u.id, null, em); update licensed_answers set proven = true where user_id = u.id;
    if pid is null then
      r := licensed_place(u.id);
      if r ->> 'at' is distinct from 'placed' then raise exception 'no portal: %', r ->> 'at'; end if;
    else perform licensed_meet(u.id); end if;
    return jsonb_build_object('open', recruit_link_new((select person_id from team_path where user_id = u.id), 'mail', null));
  exception when others then raise warning 'licensed_confirm: %', sqlerrm; return '{}'::jsonb; end;      -- nothing changed: their password still works
end; $$;

-- Deleting any account: what they answered goes, and their name comes off the answers of people they invited.
create function public.licensed_account_gone(p_user uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  delete from licensed_answers where user_id = p_user;
  update licensed_answers set invited_by = null where invited_by = p_user;
end; $$;

-- They delete an account that never got a portal: the call they asked for goes too, and the row it made. A row that was there before, or that another row was
-- joined into, only lets go of it and of what they typed; and so does one a leader wrote more on, when nobody has shown the inbox is theirs.
-- (With a portal it's P1260's rule: their leaders keep the name, as somebody who left.)
create function public.licensed_forget(p_user uuid) returns void language plpgsql security definer set search_path = public as $$
declare a team_applications; u profiles; x record;
begin
  select o.* into a from team_applications o join licensed_answers l on l.application_id = o.id where l.user_id = p_user and licensed_own_app(o.id, p_user);
  if a.id is null then return; end if;
  perform pg_advisory_xact_lock(hashtext('team_people:' || a.team_id));
  select * into u from profiles where id = p_user;
  for x in select p.id, p.created_at >= a.created_at and not p.brought && '{app,row}' made, licensed_unproven(p_user) and licensed_private(p, p_user) more, licensed_shown(p, p_user) shown from team_people p where p.application_id = a.id and p.agent_id is null loop
    if x.made and not x.more then perform account_clear_person(x.id, u, true);
    else update team_people set application_id = null, brought = array_remove(brought, 'app'), updated_at = now() where id = x.id; perform licensed_let_go(x.id, p_user, x.made or x.shown); end if;
  end loop;
  perform account_clear_application(a.id, p_user);
end; $$;

-- ── what changes in the functions we have ────────────────────────────────────────────────────────
do $do$
declare d text; was text; now_ text; f text; i int;
  c constant text[] := array[
    -- a new account: who has to answer isn't an agent before a yes
    'public.handle_new_user()', E'  v_hold uuid;\n', E'  v_hold uuid;\n  v_asked boolean; v_said boolean; v_team uuid; v_by uuid; v_invite uuid; v_link uuid; v_proven boolean;   -- P1278\n',
    'public.handle_new_user()', E'    returning role, source, terms_version, terms_accepted_at\n    into v_pending_role, v_source, v_terms_version, v_terms_accepted_at;',
      E'    returning role, source, terms_version, terms_accepted_at, asked, licensed, team_id, invited_by, invite_id, link_id, proven\n    into v_pending_role, v_source, v_terms_version, v_terms_accepted_at, v_asked, v_said, v_team, v_by, v_invite, v_link, v_proven;',
    'public.handle_new_user()', E'      v_role := ''agent'';\n      v_source := ''invite'';\n', E'      v_role := ''agent'';\n      v_source := ''invite'';\n      v_asked := licensed_hold(v_hold); if v_asked then v_source := ''self''; end if;   -- P1278: an invite''s once they bring it (licensed_claim)\n',
    'public.handle_new_user()', E'    v_role := ''agent'';\n    v_source := ''self'';\n', E'    v_role := ''agent'';\n    v_source := ''self'';\n    v_asked := licensed_ask_on(null, null);   -- P1278\n',
    'public.handle_new_user()', E'  -- P1004: ''admin'' only from', E'  -- P1278: whoever has to say if they''re licensed is an agent only after a yes. Not asked yet, or not licensed: no leads, no dialer, no bill.\n  v_asked := coalesce(v_asked, false) and coalesce(v_pending_role, v_role) = ''agent'';\n  if v_asked then v_role := case when v_said then ''agent'' else ''recruit'' end; end if;\n\n  -- P1004: ''admin'' only from',
    'public.handle_new_user()', E'    v_terms_accepted_at\n  );\n  return new;', E'    v_terms_accepted_at\n  );\n  if v_asked then\n    insert into licensed_answers (user_id, licensed, at, how, proven, team_id, invited_by, invite_id, link_id)\n    values (new.id, v_said, case when v_said is not null then now() end, case when v_said is null then null when v_link is not null then ''link'' when v_invite is not null then ''invite'' else ''signup'' end, coalesce(v_proven, false) or coalesce(v_provider in (''google'', ''apple''), false),\n            (select id from agent_teams where id = v_team), (select id from profiles where id = v_by), (select id from rep_invites where id = v_invite), (select id from team_join_links where id = v_link));\n  end if;\n  return new;',
    -- another email: what showed the old inbox was theirs says nothing about this one, the links in the old one stop, and what waited for it doesn't anymore. Unless their leader
    -- corrected it (the portal has that address already): then what they said about another row still holds
    'public.sync_profile_email()', E'email_confirm_pending = false where id = new.id;\n', E'email_confirm_pending = false where id = new.id;\n    update public.licensed_answers l set proven = false, wait = l.wait and k.fixed, person_id = case when l.wait and k.fixed then l.person_id end, application_id = (select a.id from public.team_applications a where a.id = l.application_id and a.source = ''Ohvara account'')\n      from (select exists (select 1 from public.team_path w where w.user_id = new.id and w.email = lower(btrim(new.email))) fixed) k where l.user_id = new.id;      -- P1278\n    delete from public.email_confirm_tokens where user_id = new.id;\n',
    -- somebody without a portal: the question or the short page
    'public.recruit_no_portal()', E' limit 1))\n    from profiles u', E' limit 1))\n           || case when exists (select 1 from team_path w where w.was @> jsonb_build_array(jsonb_build_object(''user_id'', u.id))) then ''{}''::jsonb else licensed_me(u.id) end\n    from profiles u',
    'public.recruit_home(text)', E'  if no is not null then return jsonb_build_object(''me'', no); end if;', E'  if licensed_google() then no := recruit_no_portal(); end if;      -- P1278\n  if no is null and exists (select 1 from licensed_answers where user_id = auth.uid() and wait) then      -- their leader said another row is them too\n    begin perform licensed_meet(auth.uid()); exception when others then raise warning ''licensed_meet: %'', sqlerrm; end;\n    no := recruit_no_portal();\n  end if;\n  if no ? ''try'' then      -- their portal can open now\n    begin perform licensed_place(auth.uid()); exception when others then raise warning ''licensed_place: %'', sqlerrm; end;\n    no := recruit_no_portal();\n  end if;\n  if no is not null then return jsonb_build_object(''me'', no - ''try''); end if;',
    -- the portal
    'public.recruit_view(uuid, boolean)', '''hello'', w.hello_at is null, ''pace'', w.pace,', '''hello'', w.hello_at is null, ''confirm'', coalesce((select x.email_confirm_pending from profiles x where x.id = w.user_id), false), ''joined'', exists (select 1 from licensed_answers x where x.user_id = w.user_id and x.invite_id is not null or x.user_id = w.user_id and x.link_id is not null), ''licensed_at'', w.licensed_at, ''can_say'', licensed_ask_on(w.team_id, null), ''new_pass'', not p_leader and exists (select 1 from licensed_answers x where x.user_id = w.user_id and x.by_self and not x.own) and not recruit_has_pass(p_person), ''pace'', w.pace,',
    'public.my_path_me(uuid)', '''path'', coalesce(a.path, case when p.npn is not null and not p.dates ? ''course_start'' then ''licensed'' end),', '''path'', case when w.licensed_at is not null then ''licensed'' else coalesce(a.path, case when p.npn is not null and not p.dates ? ''course_start'' then ''licensed'' end) end,',
    'public.team_paths_json(uuid)', '''path'', coalesce(a.path, case when p.npn is not null and not p.dates ? ''course_start'' then ''licensed'' end),', '''path'', case when w.licensed_at is not null then ''licensed'' else coalesce(a.path, case when p.npn is not null and not p.dates ? ''course_start'' then ''licensed'' end) end,',
    'public.recruit_change(uuid, jsonb, text, text)', E'  if c ? ''said'' then\n', E'  if c ? ''licensed'' then      -- P1278\n    perform licensed_portal(p.id, case when jsonb_typeof(c -> ''licensed'') = ''boolean'' then (c ->> ''licensed'')::boolean end, page, p_by);\n    select * into p from team_people where id = p_person;\n  end if;\n\n  if c ? ''said'' then\n',
    'public.recruit_has_pass(uuid)', 'and coalesce(u.encrypted_password, '''') <> '''' and md5(u.encrypted_password) is distinct from w.first_pass)', 'and (coalesce(u.encrypted_password, '''') <> '''' and md5(u.encrypted_password) is distinct from w.first_pass or exists (select 1 from auth.identities g where g.user_id = u.id and g.provider in (''google'', ''apple''))))',
    'public.recruit_account(uuid, uuid)', E'  update team_path set user_id = p_user, opened_at = null, first_pass = (select md5(coalesce(u.encrypted_password, '''')) from auth.users u where u.id = p_user) where person_id = p_person;', E'  -- P1278: an account somebody made themselves, with an email nobody has shown is theirs. The link their leader sends there shows it, so it opens from there (licensed_account)\n  if licensed_unproven(p_user) and coalesce(current_setting(''p1278.here'', true), '''') <> p_user::text then\n    update licensed_answers l set wait = true, person_id = p_person where l.user_id = p_user and l.application_id = (select p.application_id from team_people p where p.id = p_person);      -- they asked for a call from it, so its page says where to look\n    return;\n  end if;\n  update team_path set user_id = p_user, opened_at = null, first_pass = case when not exists (select 1 from licensed_answers l where l.user_id = p_user and l.own) then (select md5(coalesce(u.encrypted_password, '''')) from auth.users u where u.id = p_user) end where person_id = p_person;\n  update licensed_answers set wait = false, person_id = null, placed_at = now() where user_id = p_user;',
    'public.recruit_account(uuid, uuid)', 'set full_name = (select name from team_people where id = p_person), is_test = (w.team_id is not distinct from test_team_id()) where id = p_user;', 'set full_name = case when btrim(coalesce(full_name, '''')) not in ('''', ''New user'') and exists (select 1 from licensed_answers l where l.user_id = p_user and l.own) then full_name else (select name from team_people where id = p_person) end, is_test = (w.team_id is not distinct from test_team_id()), signup_source = ''invite'' where id = p_user;',
    'public.recruit_link(uuid, text, text, boolean)', E'  if taken is not null then raise exception ''Someone already has an account with that email'' using errcode', E'  if taken is not null then      -- P1278: on this same list, their leader can join the two\n    select p.name into raw from team_people p where p.team_id = w.team_id and p.id <> p_id and (p.agent_id = taken or exists (select 1 from team_path x where x.person_id = p.id and x.user_id = taken)) limit 1;\n    raise exception ''%'', coalesce(raw || '' already signs in with that email, on another row of your list. If that’s the same person, tap Same person on one of the two.'', ''Someone already has an account with that email'') using errcode',
    'public.recruit_link(uuid, text, text, boolean)', E'where t.person_id = p_id returning * into w;\n    end if;\n', E'where t.person_id = p_id returning * into w;\n    end if;\n    -- P1278: somebody who made their account themselves picked its password, and maybe a Google sign-in, under the old address. Or made one with this address, and nobody has shown that inbox is theirs\n    if exists (select 1 from licensed_answers l where l.user_id = w.user_id and l.by_self and (other is null or (l.own and not l.proven))) then\n      perform licensed_new_pass(w.user_id, null, w.email); select * into w from team_path where person_id = p_id; end if;\n    update licensed_answers q set wait = coalesce(o.wait, false), person_id = case when o.wait then o.person_id end, told_at = case when o.wait then o.told_at else q.told_at end, placed_at = now()\n      from (select 1) one left join licensed_answers o on o.user_id = was.user_id where q.user_id = other;      -- what their leader said about another row goes with it\n',
    'public.recruit_link(uuid, text, text, boolean)', E'  update team_path set made_by = auth.uid() where person_id = p_id;\n', E'  update licensed_answers set wait = false, person_id = null where user_id = was.user_id and wait and was.user_id is distinct from w.user_id;      -- P1278: it isn''t theirs anymore\n  update team_path set made_by = auth.uid() where person_id = p_id;\n',
    -- the links the system makes (confirm your email, a new one for an old link) don't use up the leader's dozen a day
    'public.recruit_link_new(uuid, text, uuid)', 'from recruit_links where person_id = p_person and made_at >', 'from recruit_links where person_id = p_person and (made_by is null) = (p_by is null) and made_at >',
    'public.my_path_mail_list(timestamp with time zone)', '(w.sent_at is not null or exists (select 1 from recruit_links l where', '(w.sent_at is not null or exists (select 1 from licensed_answers l join profiles u on u.id = l.user_id where l.user_id = w.user_id and l.by_self and not u.email_confirm_pending and (w.made_at at time zone w.tz)::date < (p_now at time zone w.tz)::date) or exists (select 1 from recruit_links l where',
    -- an agent asks to join us, from Billing: that application came onto a row that was here
    'public.join_track(uuid)', 'update team_people p set application_id = a.id, out = null,', 'update team_people p set application_id = a.id, brought = licensed_brings(p.brought, null, null, null, null, true), out = null,',
    -- the leader's list
    'public.team_people_sync(uuid)', 'from (select case when r.npn is not null then ''contracting'' else ''studying'' end st) x;', 'from (select case when r.npn is not null or exists (select 1 from licensed_answers l where l.user_id = r.agent_id and l.licensed) then ''contracting'' else ''studying'' end st) x;',
    'public.team_people_sync(uuid)', E'     where p.team_id = p_team and (o.id is null or o.stage = ''not_fit'')\n', E'     where p.team_id = p_team and (o.id is null or o.stage = ''not_fit'') and licensed_may_join(p, nu, r.id)\n',
    'public.team_people_sync(uuid)', E'and p.application_id is null and team_name_same(p.name, r.nm);\n      if n <> 1 or not exists (select 1 from team_people p where p.id = pid and team_people_match(p, nu) in (''sure'', ''maybe''))', E'and p.application_id is null and team_name_same(p.name, r.nm);\n      if n <> 1 or not exists (select 1 from team_people p where p.id = pid and team_people_match(p, nu) in (''sure'', ''maybe'') and licensed_may_join(p, nu, r.id))',
    'public.team_people_sync(uuid)', 'update team_people set application_id = r.id, phone = coalesce(phone, r.phone),', 'update team_people set application_id = r.id, brought = licensed_brings(brought, phone, r.phone, email, r.email, true), phone = coalesce(phone, r.phone),',
    'public.team_people_sync(uuid)', E'select p.id into pid from team_people p where p.team_id = p_team and p.agent_id is null\n', E'select p.id into pid from team_people p where p.team_id = p_team and p.agent_id is null and licensed_may_join(p, nu)\n',
    'public.team_people_sync(uuid)', E'and not r.agent_id = any (p.not_same);\n      if n <> 1 or not exists (select 1 from team_people p where p.id = pid and team_people_match(p, nu) in (''sure'', ''maybe''))', E'and not r.agent_id = any (p.not_same);\n      if n <> 1 or not exists (select 1 from team_people p where p.id = pid and team_people_match(p, nu) in (''sure'', ''maybe'') and licensed_may_join(p, nu))',
    'public.team_people_sync(uuid)', 'update team_people set agent_id = r.agent_id, phone = coalesce(phone, r.phone),', 'update team_people set agent_id = r.agent_id, brought = licensed_brings(brought, phone, r.phone, email, r.email), phone = coalesce(phone, r.phone),',
    'public.leader_link_apply(text, text, text, text, text, text, boolean, text, text, text, date)', E'   where x.team_id = l.team_id and (lower(x.email) = em or lower(f.email) = em', E'   where x.team_id = l.team_id and licensed_may_join(x, team_people_as(l.team_id, nm, ph, em), ''00000000-0000-0000-0000-000000000000'') and (lower(x.email) = em or lower(f.email) = em',
    'public.leader_link_apply(text, text, text, text, text, text, boolean, text, text, text, date)', E'  update team_people x set\n    phone = coalesce(x.phone, ph),', E'  update team_people x set\n    brought = case when known then licensed_brings(x.brought, x.phone, ph, x.email, em, x.application_id is distinct from p.application_id) else x.brought end,      -- P1278\n    phone = coalesce(x.phone, ph),',
    'public.team_people_merge(uuid, uuid, boolean)', 'quiet text := current_setting(''ohvara.ask'', true);', 'quiet text := current_setting(''ohvara.ask'', true); br text[] := ''{}'';',
    'public.team_people_merge(uuid, uuid, boolean)', E'  if not p_said and team_people_match(k, d) = ''no'' then return; end if;\n', E'  if not p_said and (team_people_match(k, d) = ''no'' or not licensed_may_join(k, d)) then return; end if;\n  br := licensed_brought(k, d, p_said);      -- P1278\n',
    -- an account whose inbox nobody has shown is theirs never wins from one where somebody has
    'public.team_people_merge(uuid, uuid, boolean)', 'if (coalesce(l.user_id = coalesce(k.agent_id, d.agent_id), false), coalesce(case when l.opened_at', 'if (not licensed_unproven(l.user_id), coalesce(l.user_id = coalesce(k.agent_id, d.agent_id), false), coalesce(case when l.opened_at',
    'public.team_people_merge(uuid, uuid, boolean)', '> (coalesce(w.user_id = coalesce(k.agent_id, d.agent_id), false), coalesce(case when w.opened_at', '> (not licensed_unproven(w.user_id), coalesce(w.user_id = coalesce(k.agent_id, d.agent_id), false), coalesce(case when w.opened_at',
    'public.team_people_merge(uuid, uuid, boolean)', E'  update recruit_links set person_id = k.id where person_id = d.id;\n', E'  update recruit_links set person_id = k.id where person_id = d.id;\n  update licensed_answers set person_id = k.id where person_id = d.id;\n  update licensed_answers q set wait = false, person_id = null where (q.person_id = k.id and exists (select 1 from team_path y where y.person_id = k.id and y.user_id = q.user_id))\n    or (q.wait and q.user_id in (w.user_id, l.user_id) and not exists (select 1 from team_path y where y.user_id = q.user_id));      -- the one that lost its portal waits for nothing\n',
    'public.team_people_merge(uuid, uuid, boolean)', E'    application_id = app, agent_id = coalesce(k.agent_id, d.agent_id),\n', E'    application_id = app, agent_id = coalesce(k.agent_id, d.agent_id), brought = br,\n',
    'public.team_people_same(uuid, uuid, boolean)', 'two boolean := false;', 'two boolean := false; later jsonb;',
    'public.team_people_same(uuid, uuid, boolean)', E'  if p_same is not true then\n', E'  if p_same is not true then\n    update licensed_answers q set wait = false, person_id = null from team_path w where w.user_id = q.user_id and q.wait and (w.person_id, q.person_id) in ((a.id, b.id), (b.id, a.id));      -- P1278\n',
    'public.team_people_same(uuid, uuid, boolean)', E'    two := (select count(*) = 2 from team_path where person_id in (a.id, b.id));', E'    if not licensed_may_join(a, b, null, true) then later := licensed_later(a, b, me, who); if later is not null then return later; end if; end if;      -- P1278\n    two := (select count(*) = 2 from team_path where person_id in (a.id, b.id));',
    -- what they told us, and that their portal waits for their email. join = the row their leader said is them too, once it is. sure = that inbox is theirs. Nothing while the question is off for this team
    'public.team_people_json(uuid)', '''sender_keys'', to_jsonb(p.sender_keys), ''not_same'', to_jsonb(p.not_same),', '''sender_keys'', to_jsonb(p.sender_keys), ''not_same'', to_jsonb(p.not_same), ''licensed'', case when licensed_ask_on(p.team_id, null) then coalesce((select jsonb_build_object(''said'', q.licensed, ''at'', q.at, ''how'', q.how, ''wait'', q.wait and not q.proven and not y.has, ''join'', case when q.wait and y.has then q.person_id end, ''email'', (select lower(btrim(u.email)) from profiles u where u.id = q.user_id), ''sure'', not (q.own and not q.proven)) from licensed_answers q, lateral (select exists (select 1 from team_path z where z.user_id = q.user_id) has) y where q.licensed is not null and (q.user_id = coalesce(p.agent_id, (select w.user_id from team_path w where w.person_id = p.id)) or (q.person_id = p.id and q.wait and not y.has)) order by q.wait and not y.has, q.at desc limit 1), ''{}''::jsonb) end,',
    'public.team_link_joined(uuid, uuid)', 'nm || '' made their account from your team sign-up link.''', 'nm || '' made their account from your team sign-up link.'' || case when exists (select 1 from licensed_answers where user_id = p_agent and licensed) then '' They said they’re licensed.'' else '''' end',
    'public.my_notification_list()', 'and (t.type <> ''team_news'' or team_news_team() is not null)', 'and (t.type <> ''team_news'' or team_news_team() is not null) and (t.type <> ''team_new'' or agent_team_led_by(p.id) is not null)',
    -- a leader: "Make a recruit" for somebody who joined from an invite and isn't licensed. The limits are the same
    'public.recruit_from_agent(uuid, uuid)', 'by_ profiles;', 'by_ profiles; joined boolean := false; waits boolean := false;',
    'public.recruit_from_agent(uuid, uuid)', 'if w.person_id is null or by_.id is null or not (', 'if p.id is null or by_.id is null or not (',
    'public.recruit_from_agent(uuid, uuid)', E'  if p.agent_id is distinct from w.user_id or p.agent_id in', E'  -- P1278: they joined from an invite and have no portal yet. This row can say more than they typed: then it opens once their email is shown to be theirs\n  if w.user_id is null and exists (select 1 from licensed_answers where user_id = p.agent_id) and not exists (select 1 from team_path where user_id = p.agent_id) then\n    if not exists (select 1 from team_tracker_settings where team_id = p.team_id and paths_on) then raise exception ''Recruit portals are off for this team'' using errcode = ''P0001''; end if;\n    joined := true; waits := licensed_unproven(p.agent_id, p.id) and not licensed_shown(p, p.agent_id);\n    if waits then w.user_id := p.agent_id; else perform licensed_path(p.id, p.agent_id, p_by); select * into w from team_path where person_id = p.id; end if;\n  end if;\n  if p.agent_id is distinct from w.user_id or p.agent_id in',
    'public.recruit_from_agent(uuid, uuid)', 'if exists (select 1 from policies where agent_id = p.agent_id) or', 'if licensed_pays(p.agent_id) or (joined and licensed_worked(p.agent_id)) or exists (select 1 from policies where agent_id = p.agent_id) or',
    'public.recruit_from_agent(uuid, uuid)', E'then stops\n', E'then stops\n  if joined then perform licensed_dialer_off(p.agent_id); end if;      -- P1278\n',
    'public.recruit_from_agent(uuid, uuid)', E'''step'', ''Made a recruit again'');\n  return jsonb_build_object(''ok'', true);', E'''step'', case when joined then ''Made a recruit. Not licensed yet'' else ''Made a recruit again'' end);\n  perform licensed_set(w.user_id, false, ''leader'') from licensed_answers where user_id = w.user_id;\n  if joined then\n    if p.npn is null then update team_applications set licensed = false, path = ''getting_licensed'' where id = p.application_id; end if;\n    perform licensed_step(p.id, licensed_start(p), by_.full_name);\n    if waits then update licensed_answers set team_id = p.team_id, invited_by = p_by, wait = true, person_id = p.id, placed_at = null, told_at = now() where user_id = w.user_id; end if;\n  end if;\n  return jsonb_build_object(''ok'', true, ''waits'', waits);',
    'public.recruit_to_agent(uuid, uuid, integer)', E'  -- their states, as they''d add them: not checked yet\n', E'  perform licensed_set(u.id, true, ''leader'') from licensed_answers where user_id = u.id;      -- P1278\n  update licensed_answers set wait = false, person_id = null where user_id = u.id and wait;\n  -- their states, as they''d add them: not checked yet\n',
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
  foreach f in array array['licensed_ask_on(uuid, uuid)', 'licensed_own_app(uuid, uuid)', 'licensed_private(public.team_people, uuid)', 'licensed_unproven(uuid, uuid)', 'licensed_known(public.team_people, text)', 'licensed_shown(public.team_people, uuid)', 'licensed_may_join(public.team_people, public.team_people, uuid, boolean)',
      'licensed_brings(text[], text, text, text, text, boolean)', 'licensed_let_go(uuid, uuid, boolean)', 'licensed_mark(text, text, text, text[], text[], boolean, boolean, boolean)', 'licensed_later(public.team_people, public.team_people, uuid, text)', 'licensed_meet(uuid)', 'licensed_google_is(uuid)', 'licensed_here(uuid, uuid)', 'licensed_brought(public.team_people, public.team_people, boolean)', 'licensed_google()', 'licensed_claim(uuid, boolean, uuid, uuid, uuid, uuid, text, text, text, uuid)', 'licensed_confirm(uuid, uuid, boolean)', 'licensed_pays(uuid)', 'licensed_worked(uuid)', 'licensed_dialer_off(uuid)', 'licensed_role(uuid, text)', 'licensed_set(uuid, boolean, text, boolean)', 'licensed_from(uuid, uuid, uuid, uuid, uuid)', 'licensed_tell(uuid, uuid, text, text, text, text)',
      'licensed_step(uuid, text, text)', 'licensed_start(public.team_people)', 'licensed_path(uuid, uuid, uuid)', 'licensed_new_pass(uuid, uuid, text)', 'licensed_hold(uuid)', 'licensed_waiting(text, uuid, boolean, uuid)', 'licensed_place(uuid, uuid)', 'licensed_joined(uuid)', 'licensed_join(uuid)', 'licensed_answer(uuid, boolean, text, text, text, text)', 'licensed_me(uuid)',
      'licensed_book(uuid, text, text)', 'licensed_portal(uuid, boolean, text, text)', 'licensed_can(uuid)', 'my_licensed()', 'licensed_not_yet(uuid)', 'licensed_account(uuid, uuid, text, uuid)', 'licensed_forget(uuid)', 'licensed_account_gone(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated, recruit', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
grant execute on function public.my_licensed() to authenticated;
notify pgrst, 'reload schema';
