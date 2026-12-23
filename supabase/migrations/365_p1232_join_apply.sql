-- P1232 (Brayden, Dec 22): "Join our team" in the portal = a short application + the same 15-minute call as
-- saintimperialgroup.com. "Build your own team" stays its own thing (P1131, no change here). No price changes.
--   * join_team_view()     where I stand: my facts (to prefill), my application, my call, the open times
--   * join_team_apply(p)   the application. It lands in team_applications (Recruiting + Tracker) with source "Ohvara account"
--                          and agent_id = the account, so nobody is in there twice. Every Team Leader and admin is told.
--   * join_team_withdraw() take it back (cancels a booked call, tells the leaders)
--   * team_recruit_offer() a leader or admin says yes to someone who already has an account ("Let them in")
--   * join_team_accept()   the agent's own yes: only this puts them on the team
-- Booking / moving / canceling the call is recruit-call (P1211) with the application's private link. No second booking system.
-- The one-tap "Request to join" is gone: open requests become applications and are asked to pick a time.
-- Tests: supabase/tests/p1232_join_apply.sql.

-- 1. The application knows the account, and the answers the site doesn't ask. ----------------------------------------
alter table public.team_applications
  add column if not exists agent_id        uuid references public.profiles(id) on delete set null,
  add column if not exists states          text[],
  add column if not exists npn             text,
  add column if not exists contracted      boolean,
  add column if not exists contracted_with text,
  add column if not exists offered_at      timestamptz,
  add column if not exists offered_by      uuid references public.profiles(id) on delete set null;
alter table public.team_applications alter column years drop not null;  -- a converted one-tap request never said
alter table public.team_applications drop constraint if exists team_applications_p1232_check;
alter table public.team_applications add constraint team_applications_p1232_check
  check ((npn is null or npn ~ '^[0-9]{4,10}$') and (contracted_with is null or char_length(contracted_with) <= 80)
         and (states is null or cardinality(states) between 1 and 60));
alter table public.team_applications drop constraint if exists team_applications_status_check;
alter table public.team_applications add constraint team_applications_status_check
  check (status in ('pending', 'invited', 'declined', 'withdrawn'));
create unique index if not exists team_applications_one_open_agent on public.team_applications (agent_id) where status = 'pending';
create index if not exists team_applications_agent on public.team_applications (agent_id, created_at desc) where agent_id is not null;

insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select 'join_application', array['agent'], 'Your application to join our team', true, 'notify', true, true, false, true,
       coalesce((select max(sort) from public.notification_types), 0) + 1, true
 where not exists (select 1 from public.notification_types where type = 'join_application');

-- 2. Helpers -------------------------------------------------------------------------------------------------------
-- The Ohvara agent account behind an application: the linked one, else the one with that (confirmed) email.
create or replace function public.team_application_account(p_agent uuid, p_email text) returns uuid
language sql stable security definer set search_path = public as $$
  select p.id from profiles p left join auth.users u on u.id = p.id
   where p.role::text = 'agent' and coalesce(p.is_active, true) and not coalesce(p.is_demo, false) and not coalesce(p.is_test, false)
     and (p.id = p_agent or (p_agent is null and lower(u.email) = lower(btrim(p_email)) and u.email_confirmed_at is not null))
   limit 1
$$;
-- May this person use Join our team? (a real, active agent login; unpaid accounts too)
create or replace function public.join_team_who() returns profiles
language plpgsql stable security definer set search_path = public as $$
declare p profiles;
begin
  select * into p from profiles where id = auth.uid() and role::text = 'agent' and coalesce(is_active, true);
  if p.id is null then raise exception 'Agents only' using errcode = '42501'; end if;
  return p;
end; $$;
create or replace function public.join_again_on(a team_applications) returns date
language sql immutable set search_path = public as $$
  select case when a.status = 'declined' then (a.decided_at at time zone 'America/Chicago')::date + 30 end
$$;
create or replace function public.join_book_token(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  update team_applications set book_token = coalesce(book_token, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
   where id = p_id returning book_token into t;
  return t;
end; $$;
-- My application: the open one (one from the site with my confirmed email becomes mine), else my last one.
create or replace function public.join_mine(p_me uuid) returns team_applications
language plpgsql security definer set search_path = public as $$
declare a team_applications; em text;
begin
  select * into a from team_applications where agent_id = p_me and status = 'pending';
  if a.id is null then
    select lower(email) into em from auth.users where id = p_me and email_confirmed_at is not null;
    update team_applications x set agent_id = p_me
      from agent_teams t where x.agent_id is null and x.status = 'pending' and lower(x.email) = em
       and t.id = x.team_id and t.kind = 'house' and not t.is_test returning x.* into a;
  end if;
  if a.id is null then select * into a from team_applications where agent_id = p_me order by created_at desc limit 1; end if;
  if a.status = 'pending' and a.book_token is null then a.book_token := join_book_token(a.id); end if;
  return a;
end; $$;
-- Tell every leader and the admins that someone applied.
create or replace function public.join_tell_leaders(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a team_applications; nm text; det text; l uuid;
begin
  select * into a from team_applications where id = p_id;
  nm := a.first_name || ' ' || a.last_name;
  det := nm || ' (' || a.state || ', ' || team_recruit_path_word(a.path) || ') applied to join '
         || (select name from agent_teams where id = a.team_id) || ' from their Ohvara account.';
  for l in select team_leaders(a.team_id) loop
    perform notify(l, 'team_application', 'New applicant: ' || nm, det, '/agent/team?tab=recruiting', true,
                   'team_app:' || a.id, jsonb_build_object('application_id', a.id));
  end loop;
  perform route_notify_admins('team_application_admin', 'New applicant: ' || nm, det, '/admin/agents?tab=ours', 'team_app:' || a.id);
end; $$;
-- Someone who was on our Tracker before (left, or applied before) keeps their one record.
create or replace function public.join_track(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a team_applications;
begin
  select * into a from team_applications where id = p_id;
  update team_people p set application_id = a.id, out = null, out_at = null, updated_at = now()
   where p.id = (select x.id from team_people x left join team_applications o on o.id = x.application_id
                  where x.team_id = a.team_id and x.agent_id = a.agent_id and (o.id is null or o.stage = 'not_fit') order by x.created_at limit 1)
     and not exists (select 1 from team_people y where y.application_id = a.id);
  perform team_people_sync(a.team_id);
  update team_people set npn = coalesce(npn, a.npn), states = coalesce(states, a.states) where application_id = a.id;
exception when others then
  raise warning 'join_track: %', sqlerrm;  -- the Tracker catches up the next time it's opened; never lose the application
end; $$;

-- 3. Where I stand -------------------------------------------------------------------------------------------------
create or replace function public.join_team_view() returns jsonb
language plpgsql security definer set search_path = public as $$
declare p profiles := join_team_who(); a team_applications; c recruit_calls; t agent_teams; own agent_teams; oth text; sts text[]; w text[]; ok boolean;
begin
  ok := not coalesce(p.is_demo, false) and not coalesce(p.is_test, false);
  select * into t from agent_teams where id = agent_team_ours() and active and leader_id is not null;
  if not ok then t := null; end if;
  if ok then a := join_mine(p.id); end if;
  if a.id is not null then select * into c from recruit_calls where application_id = a.id and status = 'booked'; end if;
  select * into own from agent_teams where leader_id = p.id and kind = 'agency' and status in ('active', 'past_due', 'canceling') limit 1;
  select x.name into oth from agent_team_requests r join agent_teams x on x.id = r.team_id where r.agent_id = p.id and r.status = 'pending' limit 1;
  select array_agg(distinct upper(l.state) order by upper(l.state)) into sts from agent_licenses l
   where l.profile_id = p.id and l.lapsed_at is null and l.state ~* '^[a-z]{2}$';
  if sts is null then select licensed_states into sts from agent_lead_settings where agent_id = p.id; end if;
  w := regexp_split_to_array(btrim(coalesce(p.full_name, '')), '\s+');
  return jsonb_build_object('ok', true, 'team', t.name,
    'me', jsonb_build_object('first', coalesce(w[1], ''), 'last', coalesce(array_to_string(w[2:], ' '), ''), 'email', coalesce(p.email, ''),
                             'phone', coalesce(p.phone, ''), 'states', to_jsonb(coalesce(sts, '{}')), 'npn', coalesce(p.npn, '')),
    'app', case when a.id is null or a.status in ('withdrawn', 'invited') then null else jsonb_build_object(
      'id', a.id, 'status', a.status, 'stage', a.stage, 'at', a.created_at, 'phone', a.phone, 'token', case when a.status = 'pending' then a.book_token end,
      'call', case when c.id is null or a.status <> 'pending' then null else jsonb_build_object('at', c.starts_at, 'minutes', c.minutes) end,
      'offered', a.offered_at is not null and a.status = 'pending', 'again_on', join_again_on(a)) end,
    'owner', case when own.id is null then null else jsonb_build_object('name', own.name) end,
    'other', case when oth is null then null else jsonb_build_object('team', oth) end,
    'slots', case when a.status = 'pending' and a.offered_at is null
                  then coalesce((select jsonb_agg(s order by s) from recruit_open_slots(a.team_id, c.id) s), '[]'::jsonb) else '[]'::jsonb end);
end; $$;

-- 4. Apply ---------------------------------------------------------------------------------------------------------
create or replace function public.join_team_apply(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me profiles := join_team_who(); t agent_teams; a team_applications; em text; sts text[]; ph text; np text; yrs text; dt date;
begin
  if coalesce(me.is_demo, false) or coalesce(me.is_test, false) then raise exception 'Not on a sample account' using errcode = 'P0001', hint = 'demo'; end if;
  if agent_team_of(me.id) is not null then raise exception 'You''re already on a team' using errcode = 'P0001', hint = 'on_team'; end if;
  if agent_team_led_by(me.id) is not null or exists (select 1 from agent_teams where leader_id = me.id and kind = 'agency' and status in ('active', 'past_due', 'canceling')) then
    raise exception 'You run your own team. You''d need to close it before you join ours.' using errcode = 'P0001', hint = 'owner';
  end if;
  select * into t from agent_teams where id = agent_team_ours() and active and leader_id is not null;
  if t.id is null then raise exception 'We''re not taking applications right now' using errcode = 'P0001', hint = 'no_team'; end if;
  perform pg_advisory_xact_lock(hashtext('join_apply:' || me.id::text));  -- a double tap is one application
  a := join_mine(me.id);
  if a.status = 'pending' then return jsonb_build_object('ok', true, 'again', true, 'id', a.id); end if;
  dt := join_again_on(a);
  if dt > (now() at time zone 'America/Chicago')::date then
    raise exception 'You can apply again %', to_char(dt, 'FMMonth FMDD') using errcode = 'P0001', hint = 'wait';
  end if;
  if (select count(*) from team_applications where agent_id = me.id and created_at > now() - interval '30 days') >= 3 then
    raise exception 'You''ve applied a few times this month. Message Support and we''ll help.' using errcode = 'P0001', hint = 'limit';
  end if;

  em := lower(btrim(coalesce(p ->> 'email', ''))); ph := sms_e164(p ->> 'phone'); np := nullif(btrim(coalesce(p ->> 'npn', '')), ''); yrs := p ->> 'years';
  if jsonb_typeof(p -> 'states') = 'array' then select array_agg(distinct upper(x) order by upper(x)) into sts from jsonb_array_elements_text(p -> 'states') x; end if;
  if btrim(coalesce(p ->> 'first', '')) = '' or btrim(coalesce(p ->> 'last', '')) = '' then raise exception 'Add your first and last name' using errcode = 'P0001'; end if;
  if em !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' then raise exception 'That email doesn''t look right' using errcode = 'P0001'; end if;
  if ph is null or ph !~ '^\+1[2-9][0-9]{9}$' then raise exception 'Add a 10-digit US cell number' using errcode = 'P0001'; end if;
  if sts is null or cardinality(sts) > 60 or exists (select 1 from unnest(sts) s where s !~ '^[A-Z]{2}$') then raise exception 'Pick at least one state' using errcode = 'P0001'; end if;
  if jsonb_typeof(p -> 'licensed') is distinct from 'boolean' or jsonb_typeof(p -> 'contracted') is distinct from 'boolean' then raise exception 'Answer every question' using errcode = 'P0001'; end if;
  if yrs is null or yrs not in ('new', 'lt1', '1-2', '3-5', '6-10', '10+') then raise exception 'Pick your years in insurance' using errcode = 'P0001'; end if;
  if np is not null and np !~ '^[0-9]{4,10}$' then raise exception 'An NPN is 4 to 10 digits' using errcode = 'P0001'; end if;
  if exists (select 1 from team_applications where lower(email) = em and status = 'pending') then
    raise exception 'That email is already on another application. Use the email you sign in with.' using errcode = 'P0001', hint = 'email_used';
  end if;

  insert into team_applications (team_id, first_name, last_name, email, phone, state, licensed, years, note, source, path, stage_at,
                                 agent_id, states, npn, contracted, contracted_with)
  values (t.id, left(btrim(p ->> 'first'), 60), left(btrim(p ->> 'last'), 60), em, ph, sts[1], (p ->> 'licensed')::boolean, yrs,
          nullif(left(btrim(coalesce(p ->> 'why', '')), 600), ''), 'Ohvara account',
          case when (p ->> 'licensed')::boolean then 'licensed' else 'getting_licensed' end, now(),
          me.id, sts, np, (p ->> 'contracted')::boolean,
          case when (p ->> 'contracted')::boolean then nullif(left(btrim(coalesce(p ->> 'contracted_with', '')), 80), '') end)
  returning * into a;
  perform join_book_token(a.id);
  perform join_tell_leaders(a.id);
  perform join_track(a.id);
  return jsonb_build_object('ok', true, 'id', a.id);
end; $$;

-- 5. Take it back --------------------------------------------------------------------------------------------------
create or replace function public.join_team_withdraw() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me profiles := join_team_who(); a team_applications; c recruit_calls; nm text; l uuid;
begin
  select * into a from team_applications where agent_id = me.id and status = 'pending' for update;
  if a.id is null then return jsonb_build_object('ok', true, 'none', true); end if;
  select * into c from recruit_calls where application_id = a.id and status = 'booked' and starts_at > now() for update;
  if c.id is not null then
    update recruit_calls set status = 'canceled', canceled_at = now(), canceled_by = 'applicant' where id = c.id;
    update recruit_call_requests set status = 'void', decided_at = now() where call_id = c.id and status = 'pending';
  end if;
  update team_applications set status = 'withdrawn', stage = 'not_fit', stage_at = now(), decided_at = now(), decided_by = me.id, offered_at = null, offered_by = null where id = a.id;
  nm := a.first_name || ' ' || a.last_name;
  insert into team_application_log (application_id, by_id, by_name, kind, from_stage, to_stage) values (a.id, me.id, nm, 'stage', a.stage, 'not_fit');
  insert into team_application_log (application_id, by_id, by_name, kind, note) values (a.id, me.id, nm, 'note', 'Withdrew their application');
  for l in select x from (select coalesce(c.owner_id, a.assigned_to) x where coalesce(c.owner_id, a.assigned_to) is not null
                          union select team_leaders(a.team_id) where coalesce(c.owner_id, a.assigned_to) is null) q loop
    perform notify(l, 'team_application', nm || ' withdrew their application',
                   case when c.id is null then 'Nothing to do.' else 'Their call on ' || recruit_when(c.starts_at) || ' is canceled.' end,
                   '/agent/team?tab=recruiting', false, 'team_app_withdrawn:' || a.id || ':' || l, jsonb_build_object('application_id', a.id));
  end loop;
  return jsonb_build_object('ok', true);
end; $$;

-- 6. A leader (or admin) lets someone in who already has an account: an offer, never a silent move. ------------------
create or replace function public.team_recruit_offer(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); adm boolean := is_admin(); tid uuid := team_recruit_team(); a team_applications; who text; acct uuid; tname text;
        early boolean;
begin
  if me is null or (not adm and tid is null) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  select * into a from team_applications where id = p_id for update;
  if a.id is null or (not adm and a.team_id <> tid) then raise exception 'That application is gone' using errcode = 'P0001'; end if;
  if a.status <> 'pending' then raise exception 'That application was already answered' using errcode = 'P0001', hint = 'done'; end if;
  if a.offered_at is not null then return jsonb_build_object('ok', true, 'already', true); end if;
  acct := team_application_account(a.agent_id, a.email);
  if acct is null then raise exception 'They don''t have an Ohvara account yet. Send them an invite.' using errcode = 'P0001', hint = 'no_account'; end if;
  if agent_team_of(acct) is not null or agent_team_led_by(acct) is not null then
    raise exception 'They''re already on a team in Ohvara' using errcode = 'P0001', hint = 'on_team';
  end if;
  if exists (select 1 from team_applications where agent_id = acct and status = 'pending' and id <> a.id) then
    raise exception 'They have another open application. Use that card.' using errcode = 'P0001', hint = 'twice';
  end if;
  select full_name into who from profiles where id = me;
  select name into tname from agent_teams where id = a.team_id;
  early := a.stage in ('new', 'booked', 'contacted', 'interview');
  update team_applications set agent_id = acct, offered_at = now(), offered_by = me, assigned_to = coalesce(assigned_to, case when not adm then me end),
         stage = case when early then 'joined' else stage end, stage_at = case when early then now() else stage_at end where id = a.id;
  insert into team_application_log (application_id, by_id, by_name, kind, from_stage, to_stage, note)
  values (a.id, me, who, 'invite', a.stage, case when early then 'joined' else a.stage end, 'Let them in. Waiting for their yes in Ohvara');
  perform notify(acct, 'join_application', 'You''re in', tname || ' said yes. Open Billing to join: team prices start with your next bill.',
                 '/agent/billing', true, 'join_offer:' || a.id || ':' || extract(epoch from now())::bigint, jsonb_build_object('application_id', a.id));
  return jsonb_build_object('ok', true);
end; $$;

-- 7. Their yes -----------------------------------------------------------------------------------------------------
create or replace function public.join_team_accept() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me profiles := join_team_who(); a team_applications; t agent_teams; own agent_teams; nm text; l uuid;
begin
  select * into a from team_applications where agent_id = me.id and status = 'pending' for update;
  if a.id is null or a.offered_at is null then raise exception 'There''s no offer to accept right now' using errcode = 'P0001', hint = 'no_offer'; end if;
  if agent_team_of(me.id) is not null then raise exception 'You''re already on a team' using errcode = 'P0001', hint = 'on_team'; end if;
  select * into own from agent_teams where leader_id = me.id and kind = 'agency' and status in ('active', 'past_due', 'canceling', 'pending') limit 1 for update;
  if own.status = 'pending' then
    -- a team they started and never paid for: closed the same way agency_cancel does, unless the card is going through now
    if exists (select 1 from lead_spend_charges where team_id = own.id and kind = 'agency_month' and status in ('processing', 'awaiting', 'paid')) then
      raise exception 'Your own team''s payment is going through. Close that team first.' using errcode = 'P0001', hint = 'owner';
    end if;
    perform agency_cancel();
  elsif own.id is not null then
    raise exception 'You run your own team. Close it before you join ours.' using errcode = 'P0001', hint = 'owner';
  end if;
  select * into t from agent_teams where id = a.team_id;
  if not t.active then raise exception 'That team isn''t open right now' using errcode = 'P0001', hint = 'no_team'; end if;
  perform join_track(a.id);
  -- their Tracker record is their account from now on
  update team_people set agent_id = me.id, updated_at = now() where application_id = a.id and agent_id is null
     and not exists (select 1 from team_people x where x.team_id = a.team_id and x.agent_id = me.id);
  perform agent_team_put(me.id, a.team_id, 'request', coalesce(a.offered_by, me.id));
  update team_applications set status = 'invited', decided_at = now(), decided_by = a.offered_by where id = a.id;
  nm := a.first_name || ' ' || a.last_name;
  insert into team_application_log (application_id, by_id, by_name, kind, note) values (a.id, me.id, nm, 'invite', 'Joined the team in Ohvara');
  for l in select team_leaders(a.team_id) loop
    perform notify(l, 'team_application', nm || ' joined ' || t.name, 'They''re on your Team page now.', '/agent/team', false,
                   'team_app_joined:' || a.id || ':' || l, jsonb_build_object('application_id', a.id));
  end loop;
  return jsonb_build_object('ok', true, 'team', t.name);
end; $$;

-- 8. "Not right now" reaches them; a closed application has no open offer. -------------------------------------------
create or replace function public.team_applications_account() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'declined' and old.status = 'pending' then
    new.offered_at := null; new.offered_by := null;
    new.decided_at := coalesce(new.decided_at, now());
    if new.agent_id is not null then
      perform notify(new.agent_id, 'join_application', 'Not right now',
        (select name from agent_teams where id = new.team_id) || ' isn''t moving forward right now. You can apply again '
          || to_char(join_again_on(new), 'FMMonth FMDD') || '. Your plan and bill didn''t change.',
        '/agent/billing', false, 'join_no:' || new.id || ':' || extract(epoch from now())::bigint, jsonb_build_object('application_id', new.id));
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists team_applications_account on public.team_applications;
create trigger team_applications_account before update of status on public.team_applications
  for each row execute function public.team_applications_account();

-- 9. The leaders' and admins' lists: the account and the new answers. ------------------------------------------------
create or replace function public.team_recruits() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); adm boolean := is_admin(); tid uuid := team_recruit_team();
begin
  if me is null or (not adm and tid is null) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'me', me,
    'leaders', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by p.full_name)
                           from profiles p where p.id in (select team_leaders(coalesce(tid, agent_team_ours())))), '[]'::jsonb),
    'apps', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'first', a.first_name, 'last', a.last_name, 'name', a.first_name || ' ' || a.last_name,
        'email', a.email, 'phone', a.phone, 'state', a.state, 'licensed', a.licensed, 'path', a.path, 'years', a.years,
        'note', a.note, 'source', a.source, 'utm', a.utm, 'at', a.created_at, 'stage', a.stage, 'stage_at', a.stage_at,
        'status', a.status, 'invited', a.invite_id is not null, 'team', t.name,
        'assigned_to', a.assigned_to, 'assigned_name', ap.full_name,
        'states', a.states, 'npn', a.npn, 'contracted', a.contracted, 'contracted_with', a.contracted_with,
        'account', a.agent_id is not null or ac.id is not null, 'on_team', ac.id is not null and agent_team_of(ac.id) = a.team_id,
        'offered', a.status = 'pending' and a.offered_at is not null,
        'log', coalesce((select jsonb_agg(jsonb_build_object('at', g.at, 'by', g.by_name, 'kind', g.kind, 'from', g.from_stage,
                                 'to', g.to_stage, 'note', g.note) order by g.at desc, g.id desc)
                           from team_application_log g where g.application_id = a.id), '[]'::jsonb))
        order by a.created_at desc)
      from team_applications a join agent_teams t on t.id = a.team_id left join profiles ap on ap.id = a.assigned_to
      left join lateral (select team_application_account(a.agent_id, a.email) id where a.status = 'pending') ac on true
     where t.kind = 'house' and (adm and not t.is_test or a.team_id = tid)), '[]'::jsonb));
end; $$;
create or replace function public.team_applications_open() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.first_name || ' ' || a.last_name,
           'email', a.email, 'phone', a.phone, 'state', a.state, 'licensed', a.licensed, 'years', a.years, 'note', a.note,
           'team', t.name, 'at', a.created_at, 'source', a.source, 'stage', a.stage,
           'account', ac.id is not null, 'on_team', ac.id is not null and agent_team_of(ac.id) = a.team_id, 'offered', a.offered_at is not null,
           'call_at', (select c.starts_at from recruit_calls c where c.application_id = a.id and c.status = 'booked')) order by a.created_at)
    from team_applications a join agent_teams t on t.id = a.team_id
    left join lateral (select team_application_account(a.agent_id, a.email) id) ac on true
   where a.status = 'pending' and t.kind = 'house' and not t.is_test), '[]'::jsonb);
end; $$;

-- 10. Small wording + one rule in functions that stay as they are (patched in place; stops if a line isn't there). ----
do $do$
declare r record; d text;
begin
  for r in select * from (values
    ('public.recruit_call_book(text,timestamptz,text)', $a$a.first_name || ' (on the site)'$a$, 'a.first_name'),
    ('public.recruit_call_book(text,timestamptz,text)', $a$'Booked on the site'$a$, $a$'Booked a call'$a$),
    ('public.recruit_call_cancel(text)', $a$a.first_name || ' (on the site)'$a$, 'a.first_name'),
    ('public.recruit_call_cancel(text)', $a$'Canceled on the site'$a$, $a$'Canceled the call'$a$),
    ('public.agent_team_put(uuid,uuid,text,uuid)', 'Team prices apply: $10 per appointment now, team plan prices from your next bill.', 'Team prices start with your next bill.'),
    ('public.team_recruit_update(uuid,text,text,uuid,boolean)', $a$    -- Back from Not a fit: open again$a$,
      $a$    if a.status = 'withdrawn' then raise exception 'They withdrew. They can apply again any time.' using errcode = 'P0001'; end if;
    if a.offered_at is not null and a.status = 'pending' and p_stage in ('new', 'booked', 'contacted', 'interview') then
      raise exception 'You already let them in. Pick Not a fit to take it back.' using errcode = 'P0001';
    end if;
    -- Back from Not a fit: open again$a$)) v(fn, was, now_) loop
    d := pg_get_functiondef(r.fn::regprocedure);
    if position(r.now_ in d) > 0 and position(r.was in d) = 0 then continue; end if;
    if position(r.was in d) = 0 then raise exception 'P1232: % changed since this was written', r.fn; end if;
    execute replace(d, r.was, r.now_);
  end loop;
end $do$;

-- 11. The old one-tap request ----------------------------------------------------------------------------------------
-- An app that hasn't refreshed yet hears what to do.
create or replace function public.team_request_join(p_team uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform join_team_who();
  raise exception 'Joining is a short application now. Refresh Ohvara, open Billing, then tap Apply.' using errcode = 'P0001', hint = 'apply';
end; $$;
-- Requests still open → applications ("pick a time"). Someone we don't have enough on is asked to apply instead.
create or replace function public.join_requests_convert() returns int
language plpgsql security definer set search_path = public as $$
declare r record; aid uuid; n int := 0; w text[]; ph text; sts text[];
begin
  for r in select q.id, q.agent_id, q.team_id, q.created_at, p.full_name, p.email, p.phone, p.npn, t.name team from agent_team_requests q
             join profiles p on p.id = q.agent_id join agent_teams t on t.id = q.team_id where q.status = 'pending' and t.kind = 'house' and not t.is_test for update of q loop
    aid := null; w := regexp_split_to_array(btrim(coalesce(r.full_name, '')), '\s+'); ph := sms_e164(r.phone);
    select array_agg(distinct upper(l.state) order by upper(l.state)) into sts from agent_licenses l where l.profile_id = r.agent_id and l.lapsed_at is null and l.state ~* '^[a-z]{2}$';
    if sts is null then select nullif(licensed_states, '{}') into sts from agent_lead_settings where agent_id = r.agent_id; end if;
    select id into aid from team_applications where status = 'pending' and (agent_id = r.agent_id or lower(email) = lower(r.email)) limit 1;
    if aid is not null then
      update team_applications set agent_id = coalesce(agent_id, r.agent_id) where id = aid;
    elsif cardinality(w) >= 2 and ph ~ '^\+1[2-9][0-9]{9}$' and sts is not null and r.npn ~ '^[0-9]{4,10}$' and r.email is not null then
      insert into team_applications (team_id, first_name, last_name, email, phone, state, licensed, years, note, source, path, created_at, stage_at, agent_id, states, npn)
      values (r.team_id, w[1], array_to_string(w[2:], ' '), r.email, ph, sts[1], true, null, 'Asked to join with the old one-tap request.',
              'Ohvara account', 'licensed', r.created_at, now(), r.agent_id, sts, r.npn) returning id into aid;
    end if;
    update agent_team_requests set status = 'cancelled', decided_at = now() where id = r.id;
    if aid is not null then
      perform join_book_token(aid); perform join_tell_leaders(aid); perform join_track(aid);
      perform notify(r.agent_id, 'join_application', 'Pick a time for your call', 'Your request to join ' || r.team || ' is an application now. Pick a time for a 15-minute call in Billing.',
                     '/agent/billing', true, 'join_convert:' || r.id, jsonb_build_object('application_id', aid));
    else
      perform notify(r.agent_id, 'join_application', 'One more step to join', 'Joining ' || r.team || ' is a short application now. Tap Apply in Billing: it takes about a minute.',
                     '/agent/billing', true, 'join_convert:' || r.id, '{}'::jsonb);
    end if;
    n := n + 1;
  end loop;
  return n;
end; $$;
select public.join_requests_convert();

-- 12. Who can call what ----------------------------------------------------------------------------------------------
revoke all on function public.team_application_account(uuid, text), public.join_team_who(), public.join_again_on(team_applications), public.join_book_token(uuid),
  public.join_mine(uuid), public.join_tell_leaders(uuid), public.join_track(uuid), public.team_applications_account(), public.join_requests_convert() from public, anon, authenticated;
revoke all on function public.join_team_view(), public.join_team_apply(jsonb), public.join_team_withdraw(), public.join_team_accept(), public.team_recruit_offer(uuid),
  public.team_recruits(), public.team_applications_open(), public.team_request_join(uuid) from public, anon;
grant execute on function public.join_team_view(), public.join_team_apply(jsonb), public.join_team_withdraw(), public.join_team_accept(), public.team_recruit_offer(uuid),
  public.team_recruits(), public.team_applications_open(), public.team_request_join(uuid) to authenticated;
