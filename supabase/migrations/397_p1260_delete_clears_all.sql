-- 397_p1260_delete_clears_all.sql — P1260: deleting an account clears everything the person gave us, files too.
-- account_delete (279) clears what existed in November. Everything built since stayed behind: recruit answers, files and check-ins, Athena's
-- chats and to-dos, the cell for calls, sign-in devices, license photos, carrier emails, their name in bells, history and the permanent logs.
--   * account_gone_clear runs the moment profiles.deleted_at is set, in the same transaction, whatever deleted the account. If any of it fails,
--     nothing is deleted and they can try again: half a clean-up is the bug this fixes.
--   * SURELY THEIRS. A row is touched only when an id says it's theirs, or a proven email or cell AND a first name that agrees (families share both).
--     Their name in something Ohvara wrote: only on teams they were on, and when nobody else has that name. What people can type about themselves
--     on their profile (name, email, phone, NPN) never decides alone whose rows go. A line that was matched to them by mistake is let go, not cleared.
--   * What stays, and why: scripts/delete-decisions.mjs. src/p1260.test.js fails when a new table points at a person and nobody decided.
--   * ON for the test team only (account_clear_on). Everyone: update app_settings set delete_clears_all = true. Waits for Brayden's yes.
--   * account_delete itself is not touched. A recruit's own delete (384) uses the same clean-up; their name stays on the team's list, as they're told.

alter table public.app_settings add column if not exists delete_clears_all boolean not null default false;
comment on column public.app_settings.delete_clears_all is 'P1260: deleting an account clears everything for everyone. Off = the test team only.';

-- ── 1. who, and what's theirs ───────────────────────────────────────────────────────────────────────────────────────
create function public.account_clear_on(p_uid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select bool_or(delete_clears_all) from app_settings), false) or on_test_team(p_uid)
      or exists (select 1 from team_path w join agent_teams t on t.id = w.team_id where w.user_id = p_uid and t.is_test)
$$;
create function public.account_gone(p uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = p and deleted_at is not null)
$$;
create function public.account_gone(p text) returns boolean language sql stable security definer set search_path = public as $$
  select case when p ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' then account_gone(p::uuid) else false end
$$;
-- When it was deleted: now, unless it was before this change. Nothing made after that is theirs, so someone who came back keeps their new things.
create function public.account_gone_at(p_uid uuid) returns timestamptz language sql stable security definer set search_path = public as $$
  select coalesce((select deleted_at from profiles where id = p_uid), now())
$$;
-- What is surely theirs. Emails: the one they sign in with, once it's confirmed, and the one an invite they used was sent to. Cells: confirmed by a
-- code call, or by the invite texted to it. Never one somebody with an account has now (an invite can be passed on). What's typed on a profile isn't
-- here: anyone can type anyone's.
create function public.account_email(p_uid uuid) returns text language sql stable security definer set search_path = public as $$
  select nullif(lower(btrim(u.email)), '') from auth.users u join profiles p on p.id = u.id where u.id = p_uid and u.email_confirmed_at is not null and not p.email_confirm_pending
$$;
create function public.account_emails(p_uid uuid) returns text[] language sql stable security definer set search_path = public as $$
  select array(select account_email(p_uid) where account_email(p_uid) is not null
         union select lower(btrim(i.invited_email)) from rep_invites i where i.used_by = p_uid and i.used_at is not null and btrim(i.invited_email) <> '' and not exists (select 1 from profiles x where x.id <> p_uid and x.deleted_at is null and lower(x.email) = lower(btrim(i.invited_email))))
$$;
create function public.account_cells(p_uid uuid) returns text[] language sql stable security definer set search_path = public as $$
  select array(select call_phone from deedstone_agent_lines where agent_id = p_uid and call_phone is not null
         union select i.invited_phone from rep_invites i where i.used_by = p_uid and i.used_at is not null and i.invited_phone is not null and not exists (select 1 from deedstone_agent_lines l join profiles x on x.id = l.agent_id and x.deleted_at is null where l.agent_id <> p_uid and l.call_phone = i.invited_phone))
$$;
-- P1264: two portals a leader joined are one person's. The sign-in that isn't used any more is still a recruit's account, with no portal of its own. When
-- they've become an agent and delete, it goes too, as it does when a recruit deletes (recruit_delete's "also"). Their portal, which says so, goes along the
-- way: while the clean-up runs it's what was true when it began (ohvara.also, set by account_forget and recruit_delete).
create function public.account_also(p_uid uuid) returns uuid[] language sql stable security definer set search_path = public as $$
  select case when split_part(current_setting('ohvara.also', true), ':', 1) = p_uid::text then string_to_array(split_part(current_setting('ohvara.also', true), ':', 2), ',')::uuid[]
    when account_clear_on(p_uid) then array(select u.id from profiles u where u.role::text = 'recruit' and u.deleted_at is null and u.id <> p_uid
     and u.id::text in (select e ->> 'user_id' from team_path w, jsonb_array_elements(w.was) e where w.user_id = p_uid)
     and not exists (select 1 from team_path x where x.user_id = u.id) order by u.id) else '{}' end
$$;
-- Every name they've had here: now, at sign-up, on what they did, and on their other sign-in.
create function public.account_names(o profiles) returns text[] language sql stable security definer set search_path = public as $$
  select array(select distinct n from (select btrim(regexp_replace(x, '\s*\(told .*\)$', '')) n from (
      select o.full_name x union all select raw_user_meta_data ->> 'full_name' from auth.users where id = o.id union all select full_name from profiles where id = any(account_also(o.id))
      union all select by_name from team_people_log where by_id = o.id union all select l.by_name from team_application_log l join team_applications a on a.id = l.application_id where l.by_id = o.id and lower(btrim(l.by_name)) <> lower(btrim(a.first_name || ' ' || a.last_name))) y) z      -- an answer to an application carries the applicant's name
    where length(n) >= 2 and n <> 'Deleted user')
$$;
-- A first name's everyday short form is the same name (Mike, Michael). Lowercase, letters only.
create function public.account_first(t text) returns text language sql immutable set search_path = public as $$
  select coalesce((select split_part(g, ' ', 1) from unnest(array['michael mike mikey mick', 'robert bob bobby rob robbie', 'william bill billy will willie', 'james jim jimmy', 'thomas tom tommy', 'david dave davey', 'nicholas nicolas nick nicky', 'anthony tony',
    'joseph joe joey', 'andrew andy drew', 'steven stephen steve stevie', 'richard rick ricky rich dick', 'edward ed eddie eddy ted teddy', 'charles charlie chuck', 'henry hank harry', 'lawrence larry laurence', 'gerald jerry gerry', 'john johnny jack', 'jonathan jon',
    'jacob jake', 'nathaniel nathan nate', 'zachary zack zach', 'vincent vince vinny', 'martin marty', 'francis frank frankie francisco', 'leonard lenny leonardo leo', 'reginald reggie', 'randall randy randolph', 'russell rusty', 'bernard bernie', 'manuel manny emmanuel',
    'katherine catherine kathryn kathleen kate katie kathy cathy kat', 'elizabeth liz lizzie beth betty eliza', 'margaret maggie meg peggy peg marguerite', 'patricia patty trish', 'patrick paddy', 'susan sue susie suzanne', 'deborah debra debbie deb', 'rebecca becky becca',
    'cynthia cindy', 'amanda mandy', 'angela angie', 'jacqueline jackie', 'christina tina kristina', 'melissa missy', 'nicole nikki', 'sandra sandy', 'michelle shelly', 'abigail abby', 'gabriela gabriella gabby', 'alexandra lexi alexis', 'theresa teresa terri', 'victoria vicky vicki tori',
    'jennifer jenny jen', 'dorothy dot dottie', 'theodore theo']) g where t = any(string_to_array(g, ' ')) limit 1), t)
$$;
-- P1244's rule for "the same person": the first names agree (Ben, Benny; or a short form). One name alone, or the same words in another order, count too.
-- A name without Latin letters has to be the very same.
create function public.account_same(a text, b text) returns boolean language sql immutable set search_path = public as $$
  select coalesce(lower(btrim(a)) = lower(btrim(b)), false) or coalesce((select x[1] <> '' and y[1] <> '' and (x @> y or y @> x or account_first(x[1]) = account_first(y[1])
       or (least(length(x[1]), length(y[1])) >= 2 and (starts_with(x[1], y[1]) or starts_with(y[1], x[1]))))
    from (select regexp_split_to_array(team_name_key(a), ' ') x, regexp_split_to_array(team_name_key(b), ' ') y) k), false)
$$;
create function public.account_same(a text, p_names text[]) returns boolean language sql immutable set search_path = public as $$
  select exists (select 1 from unnest(p_names) n where account_same(a, n))
$$;
-- The same, and the last name agrees too (Maria Lopez isn't Maria Gomez).
create function public.account_full(a text, b text) returns boolean language sql immutable set search_path = public as $$
  select account_same(a, b) and coalesce((select cardinality(x) = 1 or cardinality(y) = 1 or x @> y or y @> x or starts_with(x[cardinality(x)], y[cardinality(y)]) or starts_with(y[cardinality(y)], x[cardinality(x)])
    from (select regexp_split_to_array(team_name_key(a), ' ') x, regexp_split_to_array(team_name_key(b), ' ') y) k), false)
$$;
-- Who a line on a team's list says it is. The other names it went by count only when that name is one word: two people with one first name get joined too.
create function public.account_line_names(p team_people) returns text[] language sql immutable set search_path = public as $$
  select case when btrim(p.name) ~ '\s' then array[p.name] else p.name || array(select x from unnest(p.aliases) x where btrim(x) ~ '\s') end
$$;
-- The applications they sent, from their account or before it. A family can share an email or a phone, so the first name has to agree too, unless both
-- the email and the phone are theirs. One under another email counts when the list has it on their own line, with their whole name and the phone they
-- typed. One sent with the email of their other sign-in counts too, unless it's on somebody else's line: joined by mistake, and added again since.
-- (case: the name is only compared once something ties the row, or every row in the table pays for it.)
create function public.account_applications(o profiles) returns setof uuid language sql stable security definer set search_path = public as $$
  with me as materialized (select o.id uid, account_emails(o.id) ems, array(select account_email(x) from unnest(account_also(o.id)) x) also, account_cells(o.id) cells, account_names(o) names, sms_e164(o.phone) typed, account_gone_at(o.id) gone_at,
      array(select application_id from team_people where agent_id = o.id and application_id is not null) held)
  select a.id from team_applications a, me where (a.agent_id = uid and a.source = 'Ohvara account')
      or case when a.agent_id = uid or (a.agent_id is null and a.created_at <= gone_at and (lower(a.email) = any(ems) or a.phone = any(cells) or (cardinality(cells) > 0 and a.phone !~ '^\+1[0-9]{10}$' and sms_e164(a.phone) = any(cells))))
         then account_same(a.first_name || ' ' || a.last_name, names) or (lower(a.email) = any(ems) and sms_e164(a.phone) = any(cells || typed))
         when a.agent_id is null and a.id = any(held) then sms_e164(a.phone) = typed and exists (select 1 from unnest(names) n where account_full(a.first_name || ' ' || a.last_name, n)) else false end
      or case when a.agent_id is null and a.created_at <= gone_at and lower(a.email) = any(also) then account_same(a.first_name || ' ' || a.last_name, names) and not exists (select 1 from team_people q where q.application_id = a.id and q.agent_id is distinct from uid) else false end
$$;
-- Their lines on a team's list: the recruit they were, the agent they are, and one from before the account. The list also matches accounts to lines by a
-- typed phone, and copies the account's email, phone and license number onto the line. So on a line that carries their id those prove something only when
-- the whole name agrees; and a line with somebody else's portal on it is never theirs, whatever it carries.
create function public.account_people(o profiles) returns setof uuid language sql stable security definer set search_path = public as $$
  with me as materialized (select o.id uid, o.role::text <> 'recruit' agent, case when o.npn_status = 'verified' then o.npn end checked, sms_e164(o.phone) typed, account_emails(o.id) ems, account_cells(o.id) cells, account_names(o) names,
      array(select account_applications(o)) apps, account_gone_at(o.id) gone_at)
  select person_id from team_path where user_id = o.id
  union select p.id from team_people p, me where agent and (p.agent_id = uid or p.application_id = any(apps) or (p.agent_id is null and p.created_at <= gone_at and uid <> all(p.not_same))) and (      -- not_same: a leader said it isn't them
      -- it holds an application of theirs, and says their name or the one they applied with. Not when it's the name of a teammate whose account is on it.
      case when p.application_id = any(apps) then (account_same(p.name, names) or exists (select 1 from team_applications a where a.id = p.application_id and account_same(p.name, a.first_name || ' ' || a.last_name)))
           and not exists (select 1 from profiles g where g.id = p.agent_id and g.id <> uid and g.deleted_at is null and account_full(p.name, g.full_name)) else false end
      or case when p.agent_id is null and (lower(p.email) = any(ems) or p.phone = any(cells) or (cardinality(cells) > 0 and p.phone !~ '^\+1[0-9]{10}$' and sms_e164(p.phone) = any(cells)))
         then exists (select 1 from unnest(account_line_names(p)) x where account_same(x, names)) else false end
      -- made for them, or tied by something proven; or the very same name with the phone they typed
      or case when p.agent_id = uid then exists (select 1 from unnest(account_line_names(p)) x, unnest(names) n where case
              when lower(p.email) = any(ems) or sms_e164(p.phone) = any(cells) or p.npn = checked or p.created_at >= coalesce((select min(l.at) from agent_team_log l where l.team_id = p.team_id and l.agent_id = uid and l.what = 'joined'), '-infinity')
              then account_full(x, n) else sms_e164(p.phone) = typed and (lower(btrim(x)) = lower(btrim(n)) or (team_name_key(x) <> '' and team_name_key(x) = team_name_key(n))) end) else false end)
    and not exists (select 1 from team_path w where w.person_id = p.id and w.user_id <> uid and not account_gone(w.user_id))
$$;
-- Every team they were on, led or did something for, by id. An admin's name can be on any of our own teams.
create function public.account_teams(o profiles, p_people uuid[]) returns setof uuid language sql stable security definer set search_path = public as $$
  select team_id from agent_team_members where agent_id = o.id
  union select id from agent_teams where leader_id = o.id or (o.role::text = 'admin' and kind = 'house')
  union select team_id from agent_team_log where team_id is not null and o.id in (agent_id, by_id)
  union select team_id from team_people where agent_id = o.id or id = any(p_people) or id in (select person_id from team_people_log where by_id = o.id)
  union select team_id from team_applications where id in (select application_id from team_application_log where by_id = o.id)
$$;

-- ── 2. words ────────────────────────────────────────────────────────────────────────────────────────────────────────
-- Names, emails and phones as one search. A phone in each way we write it. Whole words only, any capitals.
create function public.account_words(p text[]) returns text language sql immutable set search_path = public as $$
  select '(^|[^[:alnum:]])(' || string_agg(w, '|' order by length(w) desc, w) || ')(?![[:alnum:]])' from (
    select distinct regexp_replace(regexp_replace(btrim(x), '([].^$*+?(){}|\\[-])', '\\\1', 'g'), '\s+', '\\s+', 'g') w
      from unnest(p || array(select v from unnest(p) n, unnest(array[right(n, 10), '(' || substr(n, 3, 3) || ') ' || substr(n, 6, 3) || '-' || right(n, 4), substr(n, 3, 3) || '-' || substr(n, 6, 3) || '-' || right(n, 4)]) v where n ~ '^\+1[0-9]{10}$')) x
     where length(btrim(x)) >= 5 and lower(btrim(x)) <> 'deleted user') z
$$;
create function public.account_unname(t text, re text) returns text language sql immutable set search_path = public as $$
  select case when t ~* re then regexp_replace(t, re, '\1Deleted user', 'gi') else t end
$$;
-- The same inside saved cards and settings: only the words in it, never a number or a key.
create function public.account_unname(j jsonb, re text) returns jsonb language plpgsql immutable set search_path = public as $$
begin
  if j is null or re is null then return j; end if;
  return case jsonb_typeof(j) when 'string' then to_jsonb(account_unname(j #>> '{}', re))
    when 'array' then (select coalesce(jsonb_agg(account_unname(x, re) order by n), '[]') from jsonb_array_elements(j) with ordinality y(x, n))
    when 'object' then (select coalesce(jsonb_object_agg(k, account_unname(v, re)), '{}') from jsonb_each(j) z(k, v)) else j end;
end; $$;
-- "by": "Casey Rivers" on someone else's step. Only who did it, never the note beside it. p_at: only the ones made at these moments.
create function public.account_unby(j jsonb, nm text, p_at text[]) returns jsonb language plpgsql immutable set search_path = public as $$
begin
  if j is null or position(to_jsonb(nm)::text in j::text) = 0 then return j; end if;
  return case jsonb_typeof(j) when 'array' then (select coalesce(jsonb_agg(account_unby(x, nm, p_at) order by n), '[]') from jsonb_array_elements(j) with ordinality y(x, n))
    when 'object' then (select coalesce(jsonb_object_agg(k, case when k in ('by', 'by_name', 'confirmed_by', 'handler_name') and v = to_jsonb(nm) and (p_at is null or j ->> case k when 'confirmed_by' then 'confirmed_at' else 'at' end = any(p_at)) then '"Deleted user"'::jsonb else account_unby(v, nm, p_at) end), '{}') from jsonb_each(j) z(k, v)) else j end;
end; $$;
-- May this name be looked for in sentences? Two words, none of them ours ("Test Agent", "Team Leader", "New Lead"), and nobody else we know has it,
-- not even inside a longer one ("Ann Smith" in "Mary Ann Smith").
create function public.account_name_alone(p_name text, p_uid uuid, p_people uuid[], p_apps uuid[]) returns boolean language plpgsql stable security definer set search_path = public as $$
declare w text := account_words(array[p_name]); us uuid[] := array_prepend(p_uid, account_also(p_uid));
begin
  if w is null or btrim(p_name) !~ '\s' or p_name ~* '\m(team|leader|leaders|agent|agents|user|admin|owner|lead|leads|client|clients|policy|call|calls|text|texts|deal|deals|sale|sales|new|test|portal|athena|ohvara|eterna|support|message|appointment)\M' then return false; end if;
  return not exists (select 1 from profiles where id <> all(us) and deleted_at is null and full_name ~* w)
     and not exists (select 1 from team_people where id <> all(p_people) and name ~* w)
     and not exists (select 1 from team_applications where id <> all(p_apps) and first_name || ' ' || last_name ~* w)
     and not exists (select 1 from leads where contact_name ~* w)
     and not exists (select 1 from policies where client_first_name || ' ' || client_last_name ~* w)
     and not exists (select 1 from reactivation_contacts where first_name || ' ' || last_name ~* w)
     and not exists (select 1 from front_desk_calls where name ~* w) and not exists (select 1 from deedstone_inbound where name ~* w) and not exists (select 1 from deedstone_calls where client_name ~* w) and not exists (select 1 from team_number_texts where name ~* w);
end; $$;

-- ── 3. their files ──────────────────────────────────────────────────────────────────────────────────────────────────
-- delete-account and recruit-path ask for these and remove them BEFORE the rows that say where they are. Whatever is in their folders, even an
-- upload that never finished. Empty for the two accounts account_delete refuses, so nothing is lost to a delete that can't happen.
create function public.account_files(p_uid uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare u profiles; own text[];      -- whose folders: theirs, and their other sign-in's
begin
  select * into u from profiles where id = p_uid;
  if u.id is null or u.deleted_at is not null or not account_clear_on(p_uid) then return '[]'::jsonb; end if;
  if u.role::text = 'admin' and (u.is_owner or not exists (select 1 from profiles where id <> p_uid and role = 'admin' and is_active and deleted_at is null)) then return '[]'::jsonb; end if;
  own := array_prepend(p_uid, account_also(p_uid))::text[];
  return coalesce((select jsonb_agg(jsonb_build_object('bucket', o.bucket_id, 'path', o.name) order by o.bucket_id, o.name) from storage.objects o
    where (o.bucket_id in ('licence-docs', 'bug-screenshots', 'avatars') and split_part(o.name, '/', 1) = any(own) and position('/' in o.name) > 0)
       or (o.bucket_id = 'recruit-files' and (o.name in (select f.path from team_path_files f where f.person_id in (select account_people(u)))
             or exists (select 1 from team_people p where p.id in (select account_people(u)) and starts_with(o.name, p.team_id || '/' || p.id || '/'))))), '[]'::jsonb);
end; $$;

-- ── 4. small steps the clean-up repeats ─────────────────────────────────────────────────────────────────────────────
-- Bells go with their email and phone alert.
create function public.account_drop_bells(p uuid[]) returns void language sql security definer set search_path = public as $$
  delete from notification_emails where notification_id = any(p);
  delete from notification_pushes where notification_id = any(p);
  delete from notifications where id = any(p);
$$;
-- Who may have been told about them: their teams' people and leaders, and our own staff.
create function public.account_near(p_teams uuid[]) returns uuid[] language sql stable security definer set search_path = public as $$
  select array(select agent_id from agent_team_members where team_id = any(p_teams) union select leader_id from agent_teams where id = any(p_teams) union select id from profiles where role::text in ('admin', 'fulfillment'))
$$;
-- Who they were, out of everything Ohvara wrote to or about those people. A message somebody else typed stays as they typed it.
create function public.account_sweep(p_teams uuid[], re text) returns void language plpgsql security definer set search_path = public as $$
declare near_ uuid[] := account_near(p_teams); people uuid[] := array(select id from team_people where team_id = any(p_teams)); apps uuid[] := array(select id from team_applications where team_id = any(p_teams));
begin
  if re is null then return; end if;
  update notifications set message = account_unname(message, re), title = account_unname(title, re), detail = account_unname(detail, re), data = account_unname(data, re) where profile_id = any(near_) and concat_ws(' ', message, title, detail, data) ~* re;
  update notification_emails set subject = account_unname(subject, re), body = account_unname(body, re) where profile_id = any(near_) and concat_ws(' ', subject, body) ~* re;
  update notification_pushes set title = account_unname(title, re), body = account_unname(body, re) where profile_id = any(near_) and concat_ws(' ', title, body) ~* re;
  update activity_log set who = account_unname(who, re), what = account_unname(what, re), meta = account_unname(meta, re), actor_name = account_unname(actor_name, re) where team_id = any(p_teams) and concat_ws(' ', who, what, meta, actor_name) ~* re;
  update team_people_log set text = left(account_unname(text, re), 1100) where person_id = any(people) and text ~* re;
  update team_application_log set note = left(account_unname(note, re), 1000) where application_id = any(apps) and note ~* re;
  update team_ai_messages set text = left(account_unname(text, re), 4000), cards = account_unname(cards, re) where team_id = any(p_teams) and concat_ws(' ', text, cards) ~* re;
  update team_ai_asks set ask = account_unname(ask, re), recruit = account_unname(recruit, re) where team_id = any(p_teams) and concat_ws(' ', ask, recruit) ~* re;
  update team_ai_actions set title = account_unname(title, re), payload = account_unname(payload, re), before = account_unname(before, re), after = account_unname(after, re) where team_id = any(p_teams) and concat_ws(' ', title, payload, before, after) ~* re;
  update team_ai_calls set opener = account_unname(opener, re), closer = account_unname(closer, re), transcript = account_unname(transcript, re), mem = account_unname(mem, re), pending = account_unname(pending, re), cards = account_unname(cards, re)
   where team_id = any(p_teams) and concat_ws(' ', opener, closer, transcript, mem, pending, cards) ~* re;
  update athena_messages set text = left(account_unname(text, re), 4000), cards = account_unname(cards, re) where agent_id = any(near_) and concat_ws(' ', text, cards) ~* re;
  update athena_actions set who = account_unname(who, re), words = account_unname(words, re), payload = account_unname(payload, re), undo = account_unname(undo, re) where agent_id = any(near_) and concat_ws(' ', who, words, payload, undo) ~* re;
  update door_runs set notes = account_unname(notes, re) where team_id = any(p_teams) and notes::text ~* re;
end; $$;

-- ── 5. one person on a team's list ──────────────────────────────────────────────────────────────────────────────────
-- p_name: their name goes too (an agent). A recruit is told their name stays on the list as someone who left, so theirs does.
-- o: the account. Their WhatsApp number is tied to it, so the deals stay the team's and the list doesn't grow them back (account_hide_numbers).
create function public.account_clear_person(p_person uuid, o profiles, p_name boolean) returns void language plpgsql security definer set search_path = public as $$
declare p team_people; p_uid uuid := o.id; mine bigint[]; pid text := p_person::text; re text; ids text[]; said text[]; ones text[]; us uuid[] := array_prepend(o.id, account_also(o.id)); ask_was text := coalesce(current_setting('ohvara.ask', true), '');
begin
  select * into p from team_people where id = p_person for update;
  if p.id is null then return; end if;
  ones := array(select distinct split_part(btrim(x), ' ', 1) from unnest(p.name || p.aliases) x where btrim(x) <> '');      -- a bell from before two lines became one says the other name
  perform set_config('ohvara.ask', 'gone', true);      -- no "was taken off the list" to their leaders: the history line says why
  -- what to look for in sentences: only what nobody else has. A leader's own email on a recruit's line, a phone two people share or a short license number says nothing.
  ids := array(select distinct x from unnest(array[p.email, (select email from team_path where person_id = p.id)] || array(select e ->> 'email' from team_path w, jsonb_array_elements(w.was) e where w.person_id = p.id)) x where not exists (select 1 from team_people q where q.id <> p.id and q.agent_id is distinct from p_uid and lower(q.email) = lower(x)) and not exists (select 1 from profiles where id <> all(us) and deleted_at is null and lower(email) = lower(x)))
      || case when length(p.npn) >= 7 and not exists (select 1 from team_people q where q.id <> p.id and q.agent_id is distinct from p_uid and q.npn = p.npn) and not exists (select 1 from profiles where id <> all(us) and npn = p.npn) then array[p.npn] else '{}' end
      || case when not exists (select 1 from team_people q where q.id <> p.id and q.agent_id is distinct from p_uid and sms_e164(q.phone) = sms_e164(p.phone)) and not exists (select 1 from profiles where id <> all(us) and deleted_at is null and sms_e164(phone) = sms_e164(p.phone)) then array[sms_e164(p.phone)] else '{}' end;
  re := account_words(case when p_name then array[p.name] || p.aliases || ids else ids end);
  -- a WhatsApp number that's theirs and nobody else's on that team. One with somebody else's real name isn't, whatever phone they typed.
  update team_wa_senders s set agent_id = p_uid, linked_by = null, linked_at = null where s.team_id = p.team_id and s.agent_id is null and coalesce(team_sender_agent(s.team_id, s.sender_key), p_uid) = p_uid
     and (s.sender_key = any(p.sender_keys) or s.sender_key = sms_e164(p.phone) or nullif(team_name_key(s.real_name), '') = team_name_key(p.name))
     and (nullif(btrim(s.real_name), '') is null or account_same(s.real_name, p.name || account_names(o)))
     and not exists (select 1 from team_wins w where w.team_id = s.team_id and w.sender_key = s.sender_key and w.deleted_at is null and w.posted_at > account_gone_at(p_uid))      -- still selling from it
     and not exists (select 1 from team_people q where q.team_id = p.team_id and q.id <> p.id and q.agent_id is distinct from p_uid and (s.sender_key = any(q.sender_keys) or s.sender_key = sms_e164(q.phone) or (s.sender_key <> all(p.sender_keys) and team_name_key(q.name) = team_name_key(p.name))));
  -- their own words in the history: they go from bells that quote them too
  mine := array(select l.id from team_people_log l where l.person_id = p.id and (l.by_name like '%(their page)' or l.text like 'Typed a different NPN%' or l.text like 'Two rows became one.%' or l.by_id = p_uid or (l.by_id is null and (l.by_name = p.name or l.text like 'Signed up with %'))));
  said := array(select distinct case when length(btrim(x)) < 8 then ' is stuck: ' else '' end || left(btrim(x), 40) from (select substr(l.text, 12) x from team_people_log l where l.id = any(mine) and l.text like 'I''m stuck: %' union select p.blocker ->> 'note' where p.blocker ->> 'by' like '%(their page)') z where btrim(x) <> '');
  perform account_drop_bells(array(select n.id from notifications n where n.data ->> 'person_id' = pid or position(pid in coalesce(n.link, '')) > 0
     or (n.profile_id = any(account_near(array[p.team_id])) and exists (select 1 from unnest(ones) f where position(f in concat_ws(' ', n.message, n.title, n.detail)) > 0) and exists (select 1 from unnest(said) w where position(w in concat_ws(' ', n.message, n.title, n.detail)) > 0))));   -- it has to name them too: others write the same words
  -- what they filled in, uploaded and tapped
  delete from team_path_files where person_id = p.id;
  delete from recruit_checkins where person_id = p.id;
  delete from recruit_links where person_id = p.id;
  delete from team_path where person_id = p.id;
  delete from team_own_asks where person_id = p.id;
  -- their own lines in the history, there and on Activity. A leader's own notes stay.
  delete from activity_log where ref in (select 'plog:' || x from unnest(mine) x);
  delete from team_people_log where id = any(mine);
  delete from team_tracker_news where person_id = p.id;
  delete from team_call_days where person_id = p.id;
  -- Athena's questions and to-dos about them, and what she changed on their row
  delete from team_ai_asks where person_id = p.id;
  delete from team_ai_todos where person_id = p.id;
  update team_ai_actions set payload = '{}', before = null, after = null, title = account_unname(title, re) where person_id = p.id;
  -- Eterna's updates: their row in each one, what Undo would put back, and "is that one of yours?"
  delete from door_asks where person_id = p.id or (status = 'open' and p.id = any(options));
  update door_asks set options = array_remove(options, p.id) where p.id = any(options);
  update door_runs r set items = coalesce((select jsonb_agg(i) from jsonb_array_elements(r.items) i where i ->> 'p' is distinct from pid), '[]'),
         before = case when jsonb_typeof(r.before) = 'array' then coalesce((select jsonb_agg(b) from jsonb_array_elements(r.before) b where b ->> 'p' is distinct from pid), '[]') else r.before end
   where r.team_id = p.team_id and position(pid in r.items::text || coalesce(r.before::text, '')) > 0;
  -- the row itself
  update team_people set phone = null, email = null, npn = null, dates = '{}', done = '{}', step_dates = '{}', states = null, course_pct = null, blocker = null, check_at = null,
         carriers = '[]', stats = null, eterna = null, training = '{}', program = null, sender_keys = '{}',
         name = case when p_name then 'Deleted user' else name end, aliases = case when p_name then '{}' else aliases end,
         agent_id = case when agent_id = p_uid then agent_id end,
         application_id = case when exists (select 1 from team_applications a where a.id = application_id and a.id not in (select account_applications(o)) and not exists (select 1 from unnest(account_names(o)) n where account_full(a.first_name || ' ' || a.last_name, n))) then null else application_id end,      -- somebody else's: the list makes it a line of its own
         out = 'left', out_at = coalesce(out_at, now()), confirmed_at = now(), confirmed_by = 'Ohvara', updated_at = now() where id = p.id;
  update activity_log set who = case when p_name then 'Deleted user' else who end, what = left(account_unname(what, re), 240), meta = account_unname(meta, re) - 'said' where person_id = p.id;
  update team_people_log set text = left(account_unname(text, re), 1100) where person_id = p.id and text ~* re;
  if p_name then perform team_people_say(p.id, null, 'Ohvara', 'step', 'Deleted their account');
  else perform account_sweep(array[p.team_id], account_words(ids)); end if;   -- a recruit's contact details, out of their leaders' chats and bells
  perform set_config('ohvara.ask', ask_was, true);
end; $$;

-- Two people on one line. The list joins lines by a phone, an email or a first name, and a couple or a father and son can share those. The leaver's
-- portal on a line that is a teammate's own moves to a line by itself first, and that one is cleared. A teammate's account that sits on the leaver's own
-- line comes off it: the list gives them one again.
create function public.account_part(p_person uuid, o profiles) returns uuid language plpgsql security definer set search_path = public as $$
declare p team_people; g profiles; y uuid; nm text := left(coalesce(nullif(btrim(o.full_name), ''), 'Recruit'), 120);
begin
  select * into p from team_people where id = p_person for update;
  select * into g from profiles where id = p.agent_id and id <> o.id and deleted_at is null;
  if g.id is null then return p_person; end if;
  -- the very name of the leaver, or a name that isn't the teammate's: it's the leaver's line
  if lower(btrim(p.name)) = lower(nm) or not exists (select 1 from unnest(account_names(g)) n where account_full(p.name, n)) then update team_people set agent_id = null where id = p.id; return p.id; end if;
  insert into team_people (team_id, name, step, step_at, step_dates, handler) values (p.team_id, nm, p.step, p.step_at, p.step_dates, p.handler) returning id into y;
  update team_path set person_id = y where person_id = p.id;
  update team_path_files set person_id = y where person_id = p.id;
  update recruit_checkins set person_id = y where person_id = p.id;
  update recruit_links set person_id = y where person_id = p.id;
  update team_own_asks set person_id = y where person_id = p.id;
  update team_people_log set person_id = y where person_id = p.id and by_name like '%(their page)';
  return y;
end; $$;
-- A line that isn't theirs: the list had matched it to this account. The account comes off it, with the email, phone and license number the list had copied.
-- When somebody else's portal is on it under the leaver's name (two lines joined), it's that person's line from now on.
create function public.account_let_go(p_person uuid, o profiles, p_apps uuid[], p_names text[], p_emails text[], p_cells text[]) returns void language plpgsql security definer set search_path = public as $$
declare p team_people; w team_path; a team_applications; nm text; ph text; npn_ boolean;
begin
  select * into p from team_people where id = p_person for update;
  if p.id is null then return; end if;
  select * into w from team_path where person_id = p.id and user_id <> o.id and not account_gone(user_id);
  select * into a from team_applications where id = p.application_id and id <> all(p_apps);
  if w.person_id is not null and exists (select 1 from unnest(p_names) n where account_full(p.name, n)) then
    nm := left(coalesce((select nullif(btrim(full_name), '') from profiles where id = w.user_id and full_name not in ('New user', 'Deleted user')), (select x from unnest(p.aliases) x where not account_same(x, p_names) limit 1), 'Recruit'), 120);
    if lower(nm) = lower(btrim(p.name)) then nm := null; end if;      -- it has their name already
  end if;
  -- nm = the line was the leaver's until the two were joined, so what's on it was too
  ph := coalesce(sms_e164(w.info ->> 'phone'), (select k from unnest(p.sender_keys) k where k like '+%' and k <> all(p_cells) limit 1), sms_e164(a.phone),
    -- P1264: a join writes down the number the other row had when it was a different one
    (select sms_e164((regexp_match(g.text, '^Two rows became one\. The other had phone ([+0-9][0-9 ().-]*)'))[1]) from team_people_log g where g.person_id = p.id and g.text like 'Two rows became one. The other had phone %' order by g.at desc limit 1));
  npn_ := p.npn = o.npn and p.npn is distinct from a.npn;             -- with the carriers and numbers Eterna matched by it
  update team_people set agent_id = null, updated_at = now(), name = coalesce(nm, p.name),
         aliases = array(select x from unnest(p.aliases) x where lower(btrim(x)) <> lower(coalesce(nm, p.name)) and lower(btrim(x)) <> all(array(select lower(n) from unnest(p_names) n))),
         email = case when nm is not null or (lower(p.email) = any(p_emails) and lower(p.email) is distinct from lower(a.email)) then w.email else p.email end,
         phone = case when nm is not null then coalesce(ph, case when sms_e164(p.phone) = any(p_cells) then null else p.phone end)
                      when sms_e164(p.phone) = any(p_cells) and sms_e164(p.phone) <> all(p.sender_keys) and sms_e164(p.phone) is distinct from sms_e164(a.phone) and w.person_id is null then null else p.phone end,
         npn = case when npn_ then nullif(w.info ->> 'npn', '') else p.npn end,
         carriers = case when npn_ then '[]' else p.carriers end, stats = case when npn_ then null else p.stats end, eterna = case when npn_ then null else p.eterna end where id = p.id;
  -- P1264: what the leaver's own line did before the two were joined says the name the line has now
  if nm is not null then update activity_log set who = nm where person_id = p.id and exists (select 1 from unnest(p_names) n where account_full(who, n)); end if;
  perform team_people_say(p.id, null, 'Ohvara', 'note', 'An account matched to this person was deleted');
end; $$;
-- The WhatsApp numbers tied to them. The deals stay in the team's totals, under "Deleted user". When it's surely theirs (a confirmed cell, linked by a
-- leader, or their name on it) the number, the WhatsApp name and the words of the posts go. A number they only typed, under a name we don't know, keeps
-- both: it may be somebody else's, and a leader can unlink it.
create function public.account_hide_numbers(p_uid uuid, p_names text[], p_cells text[]) returns void language plpgsql security definer set search_path = public as $$
declare s team_wa_senders; k text; twins jsonb;
begin
  for s in select * from team_wa_senders where agent_id = p_uid and sender_key not like 'gone:%'
      and (nullif(btrim(real_name), '') is null or account_same(real_name, p_names))
      and not exists (select 1 from team_wins w where w.team_id = team_wa_senders.team_id and w.sender_key = team_wa_senders.sender_key and w.deleted_at is null and w.posted_at > account_gone_at(p_uid))
      and (linked_at is not null or sender_key = any(p_cells) or account_same(coalesce(nullif(btrim(real_name), ''), nullif(btrim(wa_name), '')), p_names)) for update loop
    k := 'gone:' || replace(gen_random_uuid()::text, '-', '');
    twins := (select jsonb_object_agg(id, twin) from team_wins where team_id = s.team_id and sender_key = s.sender_key and twin is not null);
    insert into team_wa_senders (team_id, sender_key, agent_id, first_at, last_at) values (s.team_id, k, p_uid, s.first_at, s.last_at);
    update team_wins set sender_key = k, sender_name = null, discord_name = null where team_id = s.team_id and sender_key = s.sender_key;   -- before the delete (it cascades). No name = the bot renames its Discord post
    update team_wins w set twin = t.value::uuid from jsonb_each_text(twins) t where w.id = t.key::uuid and w.twin is distinct from t.value::uuid;   -- a sale in both places still counts once
    delete from team_wa_senders where team_id = s.team_id and sender_key = s.sender_key;
    delete from team_win_posts where team_id = s.team_id and sender_key = s.sender_key;
    delete from team_bot_state where key = 'name_edit:' || s.sender_key or (key like 'confirm:%' and position(to_jsonb(s.sender_key)::text in value::text) > 0);
    update activity_log set who = 'A teammate' where ref like 'win:%' and split_part(ref, ':', 2) in (select id::text from team_wins where team_id = s.team_id and sender_key = k);
  end loop;
  update team_wins set discord_name = null where agent_id = p_uid and discord_name is not null;
end; $$;

-- An application they sent. The team keeps the row, so its recruiting numbers don't move: who it was goes.
create function public.account_clear_application(p_app uuid, p_uid uuid) returns void language plpgsql security definer set search_path = public as $$
declare a team_applications; nm text; aid text := p_app::text; re text;
begin
  select * into a from team_applications where id = p_app for update;
  if a.id is null then return; end if;
  nm := btrim(a.first_name || ' ' || a.last_name);
  re := account_words(array[nm, a.email, a.phone, a.npn]);
  -- nobody should be told to call them
  update recruit_calls set status = 'canceled', canceled_at = now(), canceled_by = 'applicant' where application_id = a.id and status = 'booked' and starts_at > now();
  update recruit_call_requests set status = 'void', decided_at = now() where status = 'pending' and call_id in (select id from recruit_calls where application_id = a.id);
  delete from recruit_answers where application_id = a.id;
  delete from team_application_log where application_id = a.id and kind = 'note' and (by_id = p_uid or (by_id is null and lower(by_name) in (lower(nm), lower(a.first_name))));
  update team_application_log set note = left(account_unname(regexp_replace(note, '\. Typed the (name|email|phone) .*$', ''), re), 1000),
         by_name = case when by_id = p_uid or (by_id is null and (lower(by_name) in (lower(nm), lower(a.first_name)) or note like 'Signed up with %')) then 'Deleted user' else by_name end where application_id = a.id;
  update activity_log set who = 'Deleted user', what = left(account_unname(what, re), 240), meta = account_unname(meta, re), actor_name = case when lower(actor_name) in (lower(nm), lower(a.first_name)) then 'Deleted user' else actor_name end where application_id = a.id;
  perform account_drop_bells(array(select id from notifications where data ->> 'application_id' = aid or position(aid in coalesce(dedupe_key, '')) > 0));
  update team_applications set first_name = 'Deleted', last_name = 'user', email = 'deleted-' || p_uid || '@deleted.invalid', phone = '+15555550100',   -- a number nobody can have
         note = null, npn = null, states = null, contracted_with = null, book_token = null,
         stage = case when status = 'pending' then 'not_fit' else stage end, stage_at = case when status = 'pending' then now() else stage_at end,
         decided_at = case when status = 'pending' then now() else decided_at end, status = case when status = 'pending' then 'withdrawn' else status end where id = a.id;
end; $$;

-- ── 6. the account ──────────────────────────────────────────────────────────────────────────────────────────────────
-- o = the profile as it was a moment ago: account_delete has already blanked the row itself.
create function public.account_clear(o profiles) returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := o.id; nm text := btrim(o.full_name); gone text := 'Deleted user'; was_recruit boolean := o.role::text = 'recruit';
        ems text[] := account_emails(o.id); cells text[] := account_cells(o.id); was text[] := account_names(o); mine text := account_words(account_names(o)); full_ text := account_words(array(select n from unnest(account_names(o)) n where n ~ '\s'));   -- one word ("Daniel") could be anybody in a sentence
        us uuid[] := array_prepend(o.id, account_also(o.id)); ems2 text[] := array(select account_email(x) from unnest(account_also(o.id)) x);      -- P1264: their other sign-in
        others uuid[]; near_ uuid[]; ppl uuid[]; apps uuid[]; teams uuid[]; invs uuid[]; names text[]; x uuid; one text; q text; re text; ph text := sms_e164(o.phone); same boolean; at_ text[];
begin
  -- one at a time with anything else that changes a team's list
  perform pg_advisory_xact_lock(hashtext('team_people:' || t)) from (select team_id t from team_people where handler = uid union select account_teams(o, array(select account_people(o))) order by 1) z;
  ppl := array(select account_part(x.id, o) from (select account_people(o) id) x); apps := array(select account_applications(o)); teams := array(select account_teams(o, ppl)); near_ := account_near(teams);
  -- what to look for in sentences, worked out while the names are still there
  if not was_recruit then
    names := array(select distinct k from (select unnest(was) k union select unnest(p.name || p.aliases) from team_people p where p.id = any(ppl)) z where account_same(k, was) and account_name_alone(k, uid, ppl, apps));
    re := account_words(names || array(select k from unnest(ems || ems2 || cells || ph || case when length(o.npn) >= 7 then o.npn end) k where not exists (select 1 from profiles where id <> all(us) and deleted_at is null and (lower(email) = k or sms_e164(phone) = k or npn = k))
      and not exists (select 1 from team_people where id <> all(ppl) and (lower(email) = k or sms_e164(phone) = k or npn = k)) and not exists (select 1 from team_applications where id <> all(apps) and (lower(email) = k or sms_e164(phone) = k or npn = k))
      and not exists (select 1 from leads where phone = k) and not exists (select 1 from reactivation_contacts where phone = k)));
  end if;

  -- a. signing in and looking around
  delete from account_devices where user_id = uid;
  delete from app_arrival where user_id = uid;
  delete from agent_intro_seen where user_id = uid;
  delete from email_confirm_tokens where user_id = uid;
  delete from invite_oauth_holds where used_by = uid or lower(email) = account_email(uid);
  delete from agent_presence where agent_id = uid;
  delete from va_presence where user_id = uid;
  delete from training_progress where rep_id = uid;
  delete from va_training_video where user_id = uid;
  delete from agent_upgrade_nudge where agent_id = uid;
  delete from agent_setup_ticks where agent_id = uid;

  -- b. Athena: their chats, to-dos and calls. What she cost stays (our own bill), without a word of it.
  delete from athena_actions where agent_id = uid;
  delete from athena_messages where agent_id = uid;
  delete from athena_todos where agent_id = uid;
  delete from athena_people where agent_id = uid;
  update athena_calls set page = null where agent_id = uid;
  delete from team_ai_messages where leader_id = uid;
  delete from team_ai_todos where who = uid;
  delete from team_ai_prefs where leader_id = uid;
  delete from team_ai_call_prefs where leader_id = uid;
  update team_ai_calls set from_phone = null, asks = '{}', opener = null, closer = null, mem = '{}', pending = null, cards = '[]', transcript = null where leader_id = uid or (leader_id is null and from_phone = any(cells));
  update team_ai_asks set said = null where said_by = uid and said is not null;
  update activity_log set meta = meta - 'said' where meta ->> 'said_by' = uid::text;
  delete from activity_log where agent_id = uid and kind = 'athena';

  -- c. their cell. Deals posted on WhatsApp from it stay in the team's totals, under "Deleted user".
  update team_wa_senders s set agent_id = uid, linked_by = null, linked_at = null where s.agent_id is null and s.team_id = any(teams) and s.sender_key = any(cells || ph) and (nullif(btrim(s.real_name), '') is null or account_same(s.real_name, was)) and coalesce(team_sender_agent(s.team_id, s.sender_key), uid) = uid
     and not exists (select 1 from team_people p where p.team_id = s.team_id and p.id <> all(ppl) and (s.sender_key = any(p.sender_keys) or s.sender_key = sms_e164(p.phone)))
     and not exists (select 1 from team_wins w where w.team_id = s.team_id and w.sender_key = s.sender_key and w.deleted_at is null and w.posted_at > account_gone_at(uid));
  delete from activity_log where subject_id = uid and kind = 'linked';
  update deedstone_agent_lines set call_phone = null, call_phone_at = null, pending_phone = null, code_hash = null, code_expires_at = null, code_calls = '{}', updated_at = now() where agent_id = uid;
  update deedstone_calls set agent_phone = null where agent_id = uid and agent_phone is not null;
  update deedstone_numbers set label = left(account_unname(label, mine), 60) where agent_id = uid;              -- "Team line: ..."
  delete from agent_sms_senders where agent_id = uid;

  -- d. papers, mail and calendar
  delete from licence_reviews where profile_id = uid;
  delete from payment_intake_emails where agent_id = uid;
  delete from payment_intake_addresses where agent_id = uid;
  delete from messages where sender_id = uid;
  delete from closer_followups where agent_id = uid;
  delete from agent_calendar_calls where agent_id = uid;
  delete from agent_blocked_days where agent_id = uid;
  delete from activity_log where agent_id = uid and kind = 'day_off';
  perform account_drop_bells(array(select n.id from notifications n join va_day_off_requests r on r.va_id = uid and n.dedupe_key like 'dayoff%' and position(r.id::text in n.dedupe_key) > 0));   -- they hold the reason
  delete from va_day_off_requests where va_id = uid;
  -- the bank, card and browser on screen. What was paid, and Stripe's own ids, stay.
  update agent_billing_plans set card_label = null, to_paid = to_paid - 'device' where agent_id = uid;
  update reactivation_cards set brand = null, last4 = null where agent_id = uid;
  update fulfillment_payout_accounts set bank_name = null, last4 = null where rep_id = uid;
  update lead_spend_charges set note = left(account_unname(note, mine), 300) where agent_id = uid and note ~* mine;   -- the line on a leader's bill for someone they paid for. The amount stays.
  update ghl_campaign_agents set campaign_name = left(account_unname(campaign_name, mine), 200) where agent_id = uid and campaign_name ~* mine;
  update meta_ads_log set detail = account_unname(detail, mine) where agent_id = uid and detail ~* mine;

  -- e. teams. Whoever a leader was looking after goes back to the team, so no recruit or client is left with someone who's gone.
  delete from agent_team_requests where agent_id = uid;
  update team_applications a set source = '/join/deleted-user', utm = a.utm || '{"source":"A leader''s link","landing":"/join/deleted-user"}'::jsonb from leader_links l where l.leader_id = uid and a.source = '/join/' || l.slug;
  delete from leader_links where leader_id = uid;      -- a public link with their name in it
  delete from recruit_hours where leader_id = uid;
  delete from team_news_reads where profile_id = uid;
  update recruit_call_requests set status = 'void', decided_at = now() where status = 'pending' and uid in (from_id, to_id);
  update recruit_calls set owner_id = null, claimed_at = null where owner_id = uid and status = 'booked' and starts_at > now();
  update team_applications set assigned_to = null where assigned_to = uid and stage <> 'not_fit';
  update team_people set handler = null where handler = uid;
  update team_path set made_by = null where made_by = uid;
  update save_policies set holder = null, held_at = null, updated_at = now() where holder = uid;
  update save_policies set offer_to = null, offer_at = null, updated_at = now() where offer_to = uid;
  update save_log set note = left(account_unname(note, mine), 200) where for_id = uid and note ~* mine;
  update agent_teams set npn = null where leader_id = uid and (npn = o.npn or o.npn is null);      -- a different number is the agency's own

  -- f. them on a team's list, and the applications they sent. A recruit's own delete did its part already (recruit_delete).
  if not was_recruit then
    -- somebody else's line or application that was matched to this account by a phone, an email or a name: let go
    others := array(select id from team_people where agent_id = uid and id <> all(ppl));
    foreach x in array others loop perform account_let_go(x, o, apps, was, ems, cells); end loop;
    update team_applications set agent_id = null where agent_id = uid and id <> all(apps);
    update team_people set application_id = null where id <> all(ppl) and application_id = any(apps);      -- theirs, on somebody else's line
    foreach x in array ppl loop perform account_clear_person(x, o, true); end loop;
    foreach x in array apps loop perform account_clear_application(x, uid); end loop;
  end if;
  perform account_hide_numbers(uid, was, cells);
  update team_people p set sender_keys = array(select k from unnest(p.sender_keys) k where exists (select 1 from team_wa_senders s where s.team_id = p.team_id and s.sender_key = k)) where p.id = any(others);      -- a number that was the leaver's is on nobody else's line
  -- invites they used, were sent, or never opened (unless one names somebody else who shares the phone)
  invs := array(select id from rep_invites where (used_by = uid and used_at is not null) or (created_at <= account_gone_at(uid) and ((lower(invited_email) = account_email(uid) and (used_by is null or used_by = uid or account_gone(used_by)))
     or (used_by is null and invited_phone = any(cells) and (coalesce(btrim(coalesce(prefill ->> 'first', prefill ->> 'first_name')), '') = '' or regexp_split_to_array(lower(btrim(coalesce(prefill ->> 'first', prefill ->> 'first_name'))), '\s+') && regexp_split_to_array(lower(nm), '\s+'))))));
  update rep_invites set invited_email = null, invited_phone = null, prefill = null where id = any(invs);
  update activity_log set who = gone where ref like 'invite:%' and split_part(ref, ':', 2) = any(invs::text[]);

  -- g. what account_delete left on the profile itself
  update profiles set npn_name = null, npn_status = 'unchecked', npn_checked_at = null, carriers = null, last_login_at = null, monthly_ap_goal = 20000 where id = uid;

  -- h. records other people still need: the record stays, the name on it doesn't
  if was_recruit or cardinality(was) = 0 then return; end if;
  update inbound_events set actor_name = gone where actor_id = uid;
  update fulfillment_cancels set agent_name = gone where agent_id = uid;
  update team_people_log set by_name = gone, text = left(account_unname(text, full_), 1100) where by_id = uid;
  update team_application_log set by_name = gone, note = left(account_unname(note, full_), 1000) where by_id = uid;
  update recruit_answers set by_name = gone where by_id = uid;
  update team_news set by_name = gone where by_id = uid;
  update team_wa_senders set named_by_name = gone where named_by = uid;
  update pay_looks set by_name = gone where by_id = uid;      -- an admin who opened someone's Pay page (P1243)
  update activity_log set who = 'A teammate', what = left(account_unname(what, full_), 240), meta = account_unname(meta, full_) where subject_id = uid and agent_id is distinct from uid;
  -- a bell that is about them by id says "Deleted user", whoever else has their name
  with b as (update notifications set message = account_unname(message, full_), title = account_unname(title, full_), detail = account_unname(detail, full_), data = account_unname(data, full_) where position(uid::text in concat_ws(' ', data, link, dedupe_key)) > 0 and concat_ws(' ', message, title, detail, data) ~* full_ returning id),
       m as (update notification_emails e set subject = account_unname(subject, full_), body = account_unname(body, full_) from b where e.notification_id = b.id)
  update notification_pushes p set title = account_unname(title, full_), body = account_unname(body, full_) from b where p.notification_id = b.id;
  -- "by Casey Rivers", exactly, on someone else's steps, files and imports. When a teammate, somebody on the list or an applicant has the same name (or
  -- that first name, if it's all we have), or it's one Ohvara signs with, only what was saved in the same moment as a history line that is theirs by id.
  foreach one in array was loop
    q := to_jsonb(one)::text;
    same := lower(one) in ('ohvara', 'eterna', 'athena', 'a teammate', 'deal posted', 'booked a call', 'canceled the call')
      or exists (select 1 from profiles f where f.id <> uid and f.deleted_at is null and f.id = any(near_) and (lower(btrim(f.full_name)) = lower(one) or (one !~ '\s' and lower(split_part(btrim(f.full_name), ' ', 1)) = lower(one))))
      or exists (select 1 from team_people p where p.team_id = any(teams) and p.id <> all(ppl) and (lower(btrim(p.name)) = lower(one) or (one !~ '\s' and lower(split_part(btrim(p.name), ' ', 1)) = lower(one))))
      or exists (select 1 from team_applications a where a.team_id = any(teams) and a.id <> all(apps) and (lower(btrim(a.first_name || ' ' || a.last_name)) = lower(one) or (one !~ '\s' and lower(btrim(a.first_name)) = lower(one))));
    at_ := case when same then array(select to_jsonb(at) #>> '{}' from team_people_log where by_id = uid) end;
    if not same then
      update team_path_files set by_name = gone where by_name = one and person_id in (select id from team_people where team_id = any(teams));
      update recruit_checkins set by_name = gone where by_name = one and person_id in (select id from team_people where team_id = any(teams));
      update team_people_log set by_name = gone where by_id is null and by_name = one and person_id in (select id from team_people where team_id = any(teams));
      update team_application_log set by_name = gone where by_id is null and by_name = one and application_id in (select id from team_applications where team_id = any(teams));
      update activity_log set actor_name = gone where team_id = any(teams) and actor_name = one;
      update save_log set note = gone where act = 'offer' and note = one and item_id in (select id from save_policies where team_id = any(teams));   -- who a client was offered to
    end if;
    -- two places keep only a leader's first name: a recruit reads it on their own portal
    q := to_jsonb(split_part(one, ' ', 1))::text;
    if not exists (select 1 from profiles f where f.id <> uid and f.deleted_at is null and f.id = any(near_) and lower(split_part(btrim(f.full_name), ' ', 1)) = lower(split_part(one, ' ', 1))) then
      update team_path set info_by = (select coalesce(jsonb_object_agg(k, case when v::text = q then '"Your leader"'::jsonb else v end), '{}') from jsonb_each(info_by) z(k, v)), before = case when (before -> 'by')::text = q then jsonb_set(before, '{by}', '"Your leader"') else before end
       where team_id = any(teams) and (position(q in info_by::text) > 0 or (before -> 'by')::text = q);
    end if;
    q := to_jsonb(one)::text;
    update team_path set done = account_unby(done, one, at_), before = account_unby(before, one, at_) where team_id = any(teams) and position(q in concat_ws(' ', done, before)) > 0;
    update team_people set confirmed_by = case when confirmed_by = one and (at_ is null or to_jsonb(confirmed_at) #>> '{}' = any(at_)) then gone else confirmed_by end, done = account_unby(done, one, at_), blocker = account_unby(blocker, one, at_), carriers = account_unby(carriers, one, at_)
     where team_id = any(teams) and (confirmed_by = one or position(q in concat_ws(' ', done, blocker, carriers)) > 0);
    update team_tracker_settings set imports = account_unby(imports, one, at_) where team_id = any(teams) and position(q in imports::text) > 0;
    update door_runs set before = account_unby(before, one, at_), prev_import = account_unby(prev_import, one, at_) where team_id = any(teams) and position(q in concat_ws(' ', before, prev_import)) > 0;
    -- what Undo would put back has to match, or their Undo says something changed
    update team_own_asks set back = account_unby(back, one, at_) where team_id = any(teams) and position(q in back::text) > 0;
    update team_ai_actions set before = account_unby(before, one, at_), after = account_unby(after, one, at_) where team_id = any(teams) and position(q in concat_ws(' ', before, after)) > 0;
  end loop;
  perform account_sweep(teams, re);
end; $$;

-- ── 7. the two permanent records ────────────────────────────────────────────────────────────────────────────────────
-- The admin log and the client history keep who did what and when. We tell people they're kept "without your name", so a deleted person's name and
-- contact details come off. That is the ONLY change either record allows: the exact row log_unnamed() gives back. Nothing else can be edited,
-- by anyone, and nobody who still has an account can be taken off. An invite's lines lose the address only after the line that says it was cleared, which
-- nobody can write by hand.
create function public.log_unnamed(p_table text, r jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare who constant text[] := array['full_name', 'email', 'phone', 'username', 'npn', 'npn_name', 'avatar_url', 'niche', 'carriers', 'eo_carrier', 'live_transfer_phone', 'caller_id_number', 'caller_id_pending_number', 'caller_id_twilio_sid', 'notification_prefs', 'last_login_at', 'working_hours_start', 'working_hours_end'];
        k text; off text[] := '{}';
begin
  if p_table = 'policy_events' then
    if r ->> 'actor_name' is not null and account_gone(r ->> 'actor_id') then r := jsonb_set(r, '{actor_name}', '"Deleted user"'); end if;
    foreach k in array array['from', 'to'] loop
      if r -> 'detail' ? (k || '_name') and account_gone(r -> 'detail' ->> k) then r := jsonb_set(r, array['detail', k || '_name'], '"Deleted user"'); end if;
    end loop;
  elsif p_table = 'admin_audit_log' then
    if r ->> 'actor_name' is not null and account_gone(r ->> 'actor') then r := jsonb_set(r, '{actor_name}', '"Deleted user"'); end if;
    if r ->> 'target_table' = 'profiles' and account_gone(r ->> 'target_id') then off := who;
    elsif r ->> 'target_table' = 'rep_invites' and exists (select 1 from admin_audit_log c where c.target_table = 'rep_invites' and c.target_id = r ->> 'target_id' and c.new_values = '{"cleared":true}' and c.id > (r ->> 'id')::bigint
        and not exists (select 1 from admin_audit_log d where d.target_table = 'rep_invites' and d.target_id = c.target_id and d.action = 'delete' and d.id between (r ->> 'id')::bigint and c.id)) then off := array['invited_email', 'invited_phone', 'prefill'];   -- an invite deleted and made again under the same id is not that invite
    elsif r ->> 'target_table' = 'rep_invites' and not exists (select 1 from rep_invites i where i.id::text = r ->> 'target_id') and exists (select 1 from auth.users u where lower(btrim(u.email)) = lower(btrim(coalesce(r -> 'new_values' ->> 'invited_email', r -> 'old_values' ->> 'invited_email')))
        and u.email_confirmed_at is not null and account_gone(u.id)) then off := array['invited_email', 'invited_phone', 'prefill'];                                    -- one that was canceled, sent to the email they signed in with
    elsif r ->> 'target_table' = 'ghl_campaign_agents' and account_gone(coalesce(r -> 'new_values' ->> 'agent_id', r -> 'old_values' ->> 'agent_id')) then off := array['campaign_name']; end if;
    foreach k in array array['old_values', 'new_values'] loop
      if jsonb_typeof(r -> k) = 'object' then r := jsonb_set(r, array[k], (r -> k) - off); end if;
    end loop;
  end if;
  return r;
end; $$;
-- A WhatsApp number kept under someone who deleted is let go when it's in use again: a new deal from it, or a teammate who has it now.
create function public.account_number_back(p_team uuid) returns void language sql security definer set search_path = public as $$
  update team_wa_senders s set agent_id = null from profiles g where s.team_id = p_team and g.id = s.agent_id and g.deleted_at is not null and account_clear_on(g.id)
     and (exists (select 1 from team_wins w where w.team_id = p_team and w.sender_key = s.sender_key and w.deleted_at is null and w.posted_at > g.deleted_at)
       or exists (select 1 from agent_team_members m join profiles p on p.id = m.agent_id and p.deleted_at is null left join deedstone_agent_lines l on l.agent_id = m.agent_id where m.team_id = p_team and s.sender_key in (l.call_phone, sms_e164(p.phone))))
$$;
create function public.account_clear_logs(p_uid uuid) returns void language plpgsql security definer set search_path = public as $$
declare uid text := p_uid::text;
begin
  update policy_events e set actor_name = z.r ->> 'actor_name', detail = nullif(z.r -> 'detail', 'null'::jsonb) from (select x.id, to_jsonb(x) was, log_unnamed('policy_events', to_jsonb(x)) r from policy_events x where x.actor_id = p_uid or x.detail ->> 'from' = uid or x.detail ->> 'to' = uid) z where e.id = z.id and z.r <> z.was;
  update admin_audit_log e set actor_name = z.r ->> 'actor_name', old_values = nullif(z.r -> 'old_values', 'null'::jsonb), new_values = nullif(z.r -> 'new_values', 'null'::jsonb) from (select x.id, to_jsonb(x) was, log_unnamed('admin_audit_log', to_jsonb(x)) r from admin_audit_log x
    where x.actor = p_uid or (x.target_table = 'profiles' and x.target_id = uid) or (x.target_table = 'rep_invites' and lower(btrim(coalesce(x.new_values ->> 'invited_email', x.old_values ->> 'invited_email'))) = account_email(p_uid)) or (x.target_table = 'rep_invites' and x.target_id in (select c.target_id from admin_audit_log c where c.at = now() and c.target_table = 'rep_invites' and c.new_values = '{"cleared":true}')) or (x.target_table = 'ghl_campaign_agents' and uid in (x.new_values ->> 'agent_id', x.old_values ->> 'agent_id'))) z where e.id = z.id and z.r <> z.was;
end; $$;

do $do$
declare d text; a text;
begin
  -- the one change a permanent record allows
  d := pg_get_functiondef('public.log_append_only()'::regprocedure); a := '  raise exception ''% is a permanent record and can''''t be changed'', tg_table_name';
  if position('log_unnamed' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1260: log_append_only changed since this was written'; end if;
    execute replace(d, a, '  if tg_level = ''ROW'' and tg_op = ''UPDATE'' and to_jsonb(new) = log_unnamed(tg_table_name, to_jsonb(old)) then return new; end if;   -- P1260' || E'\n' || a);
  end if;
  -- while the clean-up runs, the admin log says a row was cleared, not what it said: a name must not move from one table into another
  d := pg_get_functiondef('public.audit_row()'::regprocedure); a := '    if a = ''{}'' then return null; end if;';
  if position('ohvara.forget' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1260: audit_row changed since this was written'; end if;
    execute replace(d, a, a || E'\n' || '    if coalesce(current_setting(''ohvara.forget'', true), '''') = ''on'' then b := null; a := ''{"cleared":true}''; end if;   -- P1260');
  end if;
  -- someone who deleted stays a member, so the totals don't move, and keeps their WhatsApp deals. Neither puts them back on the list.
  d := pg_get_functiondef('public.team_people_sync(uuid)'::regprocedure);
  if position('account_gone' in d) = 0 then
    foreach a in array array['from team_wa_senders s where s.team_id = p_team', 'where m.team_id = p_team and coalesce(btrim(p.full_name), '''') <> ''''', '  -- a. applicants (not the closed ones)'] loop
      if position(a in d) = 0 then raise exception 'P1260: team_people_sync changed since this was written'; end if;
      d := replace(d, a, case when a like 'from%' then a || ' and not (account_gone(s.agent_id) and account_clear_on(s.agent_id))' when a like 'where%' then a || ' and not (p.deleted_at is not null and account_clear_on(p.id))' else '  perform account_number_back(p_team);   -- P1260' || E'\n' || a end);
    end loop;
    execute d;
  end if;
  -- a tab still open on another computer can't write a deleted person's device down again
  d := pg_get_functiondef('public.device_sign_in(text,text,text)'::regprocedure); a := '  if me is null or sid is null then return';
  if position('account_gone' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1260: device_sign_in changed since this was written'; end if;
    execute replace(d, a, '  if me is null or sid is null or account_gone(me) then return');
  end if;
  -- a board or a deal says "Deleted user", not "Deleted U."
  d := pg_get_functiondef('public.team_short_name(text)'::regprocedure); a := 'select case when w[2] is null then';
  if position('Deleted user' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1260: team_short_name changed since this was written'; end if;
    execute replace(d, a, 'select case when w = ''{Deleted,user}'' then ''Deleted user'' when w[2] is null then');
  end if;
  -- a recruit whose leader deleted reads "Your leader", never "Deleted"
  d := pg_get_functiondef('public.my_path_me(uuid)'::regprocedure); a := 'from profiles where id = coalesce(p.handler, w.made_by, t.leader_id);';
  if position('deleted_at' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1260: my_path_me changed since this was written'; end if;
    execute replace(d, a, 'from profiles where deleted_at is null and id = coalesce(p.handler, w.made_by, t.leader_id);');
  end if;
  d := pg_get_functiondef('public.recruit_view(uuid,boolean)'::regprocedure); a := 'into l from profiles x where x.id = coalesce(p.handler, w.made_by,';
  if position('x.deleted_at' in d) = 0 then
    if position(a in d) = 0 then raise exception 'P1260: recruit_view changed since this was written'; end if;
    execute replace(d, a, 'into l from profiles x where x.deleted_at is null and x.id = coalesce(p.handler, w.made_by,');
  end if;
  -- a recruit's own delete: the same clean-up, when it's on for them. Asked first, because their portal row (which says so) goes along the way.
  d := pg_get_functiondef('public.recruit_delete(uuid)'::regprocedure);
  if position('account_clear_person' in d) = 0 then
    a := '  select * into w from team_path where user_id = p_uid for update;';
    if position(a in d) = 0 then raise exception 'P1260: recruit_delete changed since this was written'; end if;
    d := replace(d, a, '  perform set_config(''ohvara.gone_on'', case when account_clear_on(p_uid) then p_uid::text else '''' end, true); perform set_config(''ohvara.also'', p_uid || '':'' || array_to_string(account_also(p_uid), '',''), true);' || E'\n' || a);
    -- P1264: their other sign-in is cleared as they are, switch on or off
    a := '    perform recruit_delete_other(l); perform account_delete(l);';
    if position(a in d) = 0 then raise exception 'P1260: recruit_delete changed since this was written'; end if;
    d := replace(d, a, '    if current_setting(''ohvara.gone_on'', true) <> '''' then perform set_config(''ohvara.gone_on'', l::text, true); end if;' || E'\n' || a);
    a := '    f := split_part(btrim(p.name), '' '', 1);';
    if position(a in d) = 0 then raise exception 'P1260: recruit_delete changed since this was written'; end if;
    execute replace(d, a, '    if current_setting(''ohvara.gone_on'', true) = p_uid::text then l := account_part(p.id, u); select * into p from team_people where id = l; end if;' || E'\n' || a || E'\n' || '    if current_setting(''ohvara.gone_on'', true) = p_uid::text then perform account_clear_person(p.id, u, false); end if;');
  end if;
end $do$;

-- ── 8. the moment an account goes ───────────────────────────────────────────────────────────────────────────────────
-- The other sign-in of an agent who was two joined portals. What came from it was on their own line and is gone with that; the account is left.
create function public.account_forget_also(p_uid uuid) returns void language plpgsql security definer set search_path = public as $$
declare on_was text := coalesce(current_setting('ohvara.gone_on', true), '');
begin
  perform recruit_delete_other(p_uid);
  perform set_config('ohvara.gone_on', p_uid::text, true);
  perform account_delete(p_uid);
  delete from auth.sessions where user_id = p_uid;
  perform set_config('ohvara.gone_on', on_was, true);
end; $$;
create function public.account_forget(o profiles) returns void language plpgsql security definer set search_path = public as $$
declare ask_was text := coalesce(current_setting('ohvara.ask', true), ''); also_was text := coalesce(current_setting('ohvara.also', true), ''); also uuid[] := '{}'; x uuid;
begin
  if o.role::text <> 'recruit' then also := account_also(o.id); end if;      -- a recruit's own delete does this itself (recruit_delete)
  perform set_config('ohvara.also', o.id || ':' || array_to_string(also, ','), true);
  perform set_config('ohvara.ask', 'gone', true);      -- no "is stuck", "was taken off the list" to their leaders while this runs
  perform set_config('ohvara.forget', 'on', true);     -- and no copy in the admin log
  perform account_clear(o);
  perform account_clear_logs(o.id);
  foreach x in array also loop perform account_forget_also(x); end loop;
  perform set_config('ohvara.forget', '', true);
  perform set_config('ohvara.also', also_was, true);
  perform set_config('ohvara.ask', ask_was, true);
end; $$;
create function public.account_gone_clear() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if account_clear_on(new.id) or current_setting('ohvara.gone_on', true) = new.id::text then perform account_forget(old); end if;
  return null;
end; $$;
create trigger account_gone_clear after update of deleted_at on public.profiles for each row when (old.deleted_at is null and new.deleted_at is not null) execute function public.account_gone_clear();

-- A bell that quotes a message or a bug report goes with it: account_delete deletes theirs a moment before the account.
create function public.account_quotes_gone() returns trigger language plpgsql security definer set search_path = public as $$
declare keys text[];
begin
  keys := array(select tg_argv[0] || (to_jsonb(g) ->> 'id') from was g where to_jsonb(g) ->> tg_argv[1] in (select x from (select distinct to_jsonb(w) ->> tg_argv[1] x from was w) z where account_clear_on(x::uuid)));
  if cardinality(keys) > 0 then
    perform account_drop_bells(array(select id from notifications where case tg_argv[0] when '' then type = 'team_message' and data ->> 'message_id' = any(keys) else dedupe_key = any(keys) end));
  end if;
  return null;
end; $$;
create trigger account_quotes_gone after delete on public.direct_messages referencing old table as was for each statement execute function public.account_quotes_gone('dm:', 'sender_id');
create trigger account_quotes_gone after delete on public.policy_messages referencing old table as was for each statement execute function public.account_quotes_gone('pm:', 'sender_id');
create trigger account_quotes_gone after delete on public.bug_reports referencing old table as was for each statement execute function public.account_quotes_gone('bug:', 'reporter_id');
create trigger account_quotes_gone after delete on public.team_messages referencing old table as was for each statement execute function public.account_quotes_gone('', 'sender_id');

do $do$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and proname in ('account_clear_on', 'account_gone', 'account_gone_at', 'account_email', 'account_emails', 'account_cells', 'account_also', 'account_names', 'account_first', 'account_same', 'account_full', 'account_line_names', 'account_applications', 'account_people', 'account_teams', 'account_words', 'account_unname', 'account_unby', 'account_name_alone', 'account_files', 'account_drop_bells', 'account_near', 'account_sweep',
      'account_clear_person', 'account_part', 'account_let_go', 'account_hide_numbers', 'account_clear_application', 'account_clear', 'log_unnamed', 'account_clear_logs', 'account_forget_also', 'account_forget', 'account_gone_clear', 'account_quotes_gone', 'account_number_back') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $do$;
