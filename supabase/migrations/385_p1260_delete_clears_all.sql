-- 385_p1260_delete_clears_all.sql — P1260: deleting an account clears everything the person gave us, files too.
-- account_delete (279) clears what existed in November. Everything built since stayed behind: recruit answers, files and check-ins, Athena's
-- chats and to-dos, the cell for calls, sign-in devices, license photos, carrier emails, their name in bells and history.
--   * account_gone_clear runs the moment profiles.deleted_at is set, in the same transaction, whatever deleted the account. If it fails, nothing
--     is deleted and they can try again: half a clean-up is the bug this fixes.
--   * What stays, and why: scripts/delete-decisions.mjs. src/p1260.test.js fails when a new table points at a person and nobody decided.
--   * ON for the test team only (account_clear_on). Everyone else: app_settings.delete_clears_all, and that waits for Brayden's yes.
--   * account_delete itself is not touched. A recruit's own delete (384) uses the same clean-up; their name stays on the team's list, as they're told.
-- Adds only: a switch, functions, one trigger.

alter table public.app_settings add column if not exists delete_clears_all boolean not null default false;
comment on column public.app_settings.delete_clears_all is 'P1260: deleting an account clears everything for everyone. Off = the test team only.';

create function public.account_clear_on(p_uid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select bool_or(delete_clears_all) from app_settings), false) or on_test_team(p_uid)
      or exists (select 1 from team_path w join agent_teams t on t.id = w.team_id where w.user_id = p_uid and t.is_test)
$$;
-- Their rows on a team's list: the recruit they were, the agent they are.
create function public.account_people(p_uid uuid) returns setof uuid language sql stable security definer set search_path = public as $$
  select person_id from team_path where user_id = p_uid union select id from team_people where agent_id = p_uid
$$;
-- Who someone is, as one search: their name, email, NPN and phone in the ways we write it. Whole words only, any capitals.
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
  if j is null or re is null or j::text !~* re then return j; end if;
  return case jsonb_typeof(j) when 'string' then to_jsonb(account_unname(j #>> '{}', re))
    when 'array' then (select coalesce(jsonb_agg(account_unname(x, re) order by n), '[]') from jsonb_array_elements(j) with ordinality y(x, n))
    when 'object' then (select coalesce(jsonb_object_agg(k, account_unname(v, re)), '{}') from jsonb_each(j) z(k, v)) else j end;
end; $$;
-- Bells go with their email and phone alert.
create function public.account_drop_bells(p uuid[]) returns void language sql security definer set search_path = public as $$
  delete from notification_emails where notification_id = any(p);
  delete from notification_pushes where notification_id = any(p);
  delete from notifications where id = any(p);
$$;

-- ── their files ─────────────────────────────────────────────────────────────────────────────────────────────────────
-- delete-account asks for these and removes them BEFORE the rows that say where they are. Whatever is in their folders, even an upload that
-- never finished. Empty for the two accounts account_delete refuses, so nothing is lost to a delete that can't happen.
create function public.account_files(p_uid uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare u profiles;
begin
  select * into u from profiles where id = p_uid;
  if u.id is null or u.deleted_at is not null or not account_clear_on(p_uid) then return '[]'::jsonb; end if;
  if u.role::text = 'admin' and (u.is_owner or not exists (select 1 from profiles where id <> p_uid and role = 'admin' and is_active and deleted_at is null)) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('bucket', o.bucket_id, 'path', o.name) order by o.bucket_id, o.name) from storage.objects o
    where (o.bucket_id in ('licence-docs', 'bug-screenshots') and starts_with(o.name, p_uid || '/'))
       or (o.bucket_id = 'recruit-files' and o.name in (select account_recruit_files(p_uid)))), '[]'::jsonb);
end; $$;
create function public.account_recruit_files(p_uid uuid) returns setof text language sql stable security definer set search_path = public as $$
  select f.path from team_path_files f where f.person_id in (select account_people(p_uid))
  union select o.name from team_people p join storage.objects o on o.bucket_id = 'recruit-files' and starts_with(o.name, p.team_id || '/' || p.id || '/') where p.id in (select account_people(p_uid))
$$;
-- A recruit's own delete: the same list, so an upload that never finished goes too.
create or replace function public.recruit_delete_files(p_uid uuid) returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(f), '{}') from account_recruit_files(p_uid) f where exists (select 1 from profiles where id = p_uid and role::text = 'recruit')
$$;

-- ── one person on a team's list ─────────────────────────────────────────────────────────────────────────────────────
-- p_name: their name goes too (an agent). A recruit is told their name stays on the list as someone who left, so theirs does.
create function public.account_clear_person(p_person uuid, p_name boolean) returns void language plpgsql security definer set search_path = public as $$
declare p team_people; mine bigint[]; pid text := p_person::text; re text;
begin
  select * into p from team_people where id = p_person for update;
  if p.id is null then return; end if;
  if p_name then re := account_words(array[p.name, p.email, p.phone, p.npn] || p.aliases); end if;
  -- what they filled in, uploaded and tapped
  delete from team_path_files where person_id = p.id;
  delete from recruit_checkins where person_id = p.id;
  delete from recruit_links where person_id = p.id;
  delete from team_path where person_id = p.id;
  -- their own lines in the history, there and on Activity. A leader's own notes stay.
  mine := array(select l.id from team_people_log l where l.person_id = p.id and (l.by_name like '%(their page)' or l.text like 'Typed a different NPN%' or l.by_id = p.agent_id or (l.by_id is null and l.by_name = p.name)));
  delete from activity_log where ref in (select 'plog:' || x from unnest(mine) x);
  delete from team_people_log where id = any(mine);
  delete from team_tracker_news where person_id = p.id;
  delete from team_call_days where person_id = p.id;
  -- Athena's questions and to-dos about them, and what she changed on their row
  delete from team_ai_asks where person_id = p.id;
  delete from team_ai_todos where person_id = p.id;
  update team_ai_actions set payload = '{}', before = null, after = null, title = case when p_name then account_unname(title, re) else title end where person_id = p.id;
  -- bells about them: "is stuck: ...", "passed the exam". Their emails and phone alerts too.
  perform account_drop_bells(array(select id from notifications where data ->> 'person_id' = pid or position(pid in coalesce(link, '')) > 0));
  -- Eterna's updates: their row in each one, and what Undo would put back
  delete from door_asks where person_id = p.id;
  update door_asks set options = array_remove(options, p.id) where p.id = any(options);
  update door_runs r set items = coalesce((select jsonb_agg(i) from jsonb_array_elements(r.items) i where i ->> 'p' is distinct from pid), '[]'),
         before = case when jsonb_typeof(r.before) = 'array' then coalesce((select jsonb_agg(b) from jsonb_array_elements(r.before) b where b ->> 'p' is distinct from pid), '[]') else r.before end
   where r.team_id = p.team_id and position(pid in r.items::text || coalesce(r.before::text, '')) > 0;
  -- the row itself. Their WhatsApp number comes off it; the deals posted from it stay the team's (account_clear links them first).
  update team_people set phone = null, email = null, npn = null, dates = '{}', done = '{}', step_dates = '{}', states = null, course_pct = null, blocker = null, check_at = null,
         carriers = '[]', stats = null, eterna = null, training = '{}', program = null,
         name = case when p_name then 'Deleted user' else name end, aliases = case when p_name then '{}' else aliases end, sender_keys = case when p_name then '{}' else sender_keys end,
         out = 'left', out_at = coalesce(out_at, now()), confirmed_at = now(), confirmed_by = 'Ohvara', updated_at = now() where id = p.id;
  if p_name then
    update activity_log set who = 'Deleted user', what = account_unname(what, re), meta = account_unname(meta, re) - 'said' where person_id = p.id;
    update team_people_log set text = account_unname(text, re) where person_id = p.id and text ~* re;
    perform team_people_say(p.id, null, 'Ohvara', 'step', 'Deleted their account');
  end if;
end; $$;

-- An application they sent. The team keeps the row, so its recruiting numbers don't move: who it was goes.
create function public.account_clear_application(p_app uuid, p_uid uuid) returns void language plpgsql security definer set search_path = public as $$
declare a team_applications; nm text; aid text := p_app::text; re text;
begin
  select * into a from team_applications where id = p_app for update;
  if a.id is null then return; end if;
  nm := btrim(a.first_name || ' ' || a.last_name);
  re := account_words(array[nm, a.email, a.phone, a.npn]);
  if a.status = 'pending' then   -- still open: nobody should call them
    update recruit_calls set status = 'canceled', canceled_at = now(), canceled_by = 'applicant' where application_id = a.id and status = 'booked' and starts_at > now();
    update recruit_call_requests set status = 'void', decided_at = now() where status = 'pending' and call_id in (select id from recruit_calls where application_id = a.id);
  end if;
  delete from recruit_answers where application_id = a.id;
  delete from team_application_log where application_id = a.id and kind = 'note' and (by_id = p_uid or (by_id is null and lower(by_name) in (lower(nm), lower(a.first_name))));
  update team_application_log set note = account_unname(note, re), by_name = case when by_id = p_uid or (by_id is null and lower(by_name) in (lower(nm), lower(a.first_name))) then 'Deleted user' else by_name end where application_id = a.id;
  update activity_log set who = 'Deleted user', what = account_unname(what, re), meta = account_unname(meta, re), actor_name = case when lower(actor_name) in (lower(nm), lower(a.first_name)) then 'Deleted user' else actor_name end where application_id = a.id;
  perform account_drop_bells(array(select id from notifications where data ->> 'application_id' = aid or position(aid in coalesce(dedupe_key, '')) > 0));
  update team_applications set first_name = 'Deleted', last_name = 'user', email = 'deleted-' || p_uid || '@deleted.invalid', phone = '+15555550100',   -- a number nobody can have
         note = null, npn = null, states = null, contracted_with = null, book_token = null,
         stage = case when status = 'pending' then 'not_fit' else stage end, stage_at = case when status = 'pending' then now() else stage_at end,
         decided_at = case when status = 'pending' then now() else decided_at end, status = case when status = 'pending' then 'withdrawn' else status end where id = a.id;
end; $$;

-- ── the account ─────────────────────────────────────────────────────────────────────────────────────────────────────
-- o = the profile as it was a moment ago: account_delete has already blanked the row itself.
create function public.account_clear(o profiles) returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := o.id; nm text := btrim(o.full_name); em text := lower(nullif(btrim(o.email), '')); gone text := 'Deleted user';
        was_recruit boolean := o.role::text = 'recruit'; ppl uuid[] := array(select account_people(o.id)); apps uuid[]; invs uuid[]; x uuid; re text;
begin
  -- one at a time with anything else that changes a team's list
  perform pg_advisory_xact_lock(hashtext('team_people:' || t)) from (select team_id t from team_people where id = any(ppl) or handler = uid union select team_id from agent_team_members where agent_id = uid order by 1) z;

  -- 1. signing in and looking around
  delete from account_devices where user_id = uid;
  delete from app_arrival where user_id = uid;
  delete from agent_intro_seen where user_id = uid;
  delete from email_confirm_tokens where user_id = uid;
  delete from invite_oauth_holds where used_by = uid or lower(email) = em;
  delete from agent_presence where agent_id = uid;
  delete from va_presence where user_id = uid;
  delete from training_progress where rep_id = uid;
  delete from va_training_video where user_id = uid;
  delete from agent_upgrade_nudge where agent_id = uid;
  delete from agent_setup_ticks where agent_id = uid;

  -- 2. Athena: their chats, to-dos and calls. What she cost stays (our own bill), without a word of it.
  delete from athena_actions where agent_id = uid;
  delete from athena_messages where agent_id = uid;
  delete from athena_todos where agent_id = uid;
  delete from athena_people where agent_id = uid;
  update athena_calls set page = null where agent_id = uid;
  delete from team_ai_messages where leader_id = uid;
  delete from team_ai_todos where who = uid;
  delete from team_ai_prefs where leader_id = uid;
  delete from team_ai_call_prefs where leader_id = uid;
  update team_ai_calls set from_phone = null, asks = '{}', opener = null, closer = null, mem = '{}', pending = null, cards = '[]', transcript = null where leader_id = uid;

  -- 3. their cell. Deals posted on WhatsApp from it stay in the team's totals, under "Deleted user".
  update team_wa_senders s set agent_id = uid, linked_by = null, linked_at = null where s.agent_id is null and exists (select 1 from agent_team_members m where m.agent_id = uid and m.team_id = s.team_id)
     and (s.sender_key in (sms_e164(o.phone), (select call_phone from deedstone_agent_lines where agent_id = uid)) or exists (select 1 from team_people p where p.agent_id = uid and p.team_id = s.team_id and s.sender_key = any(p.sender_keys)));
  update deedstone_agent_lines set call_phone = null, call_phone_at = null, pending_phone = null, code_hash = null, code_expires_at = null, code_calls = '{}', updated_at = now() where agent_id = uid;
  update deedstone_calls set agent_phone = null where agent_id = uid and agent_phone is not null;
  delete from agent_sms_senders where agent_id = uid;

  -- 4. papers, mail and calendar
  delete from licence_reviews where profile_id = uid;
  delete from payment_intake_emails where agent_id = uid;
  delete from payment_intake_addresses where agent_id = uid;
  delete from messages where sender_id = uid;
  delete from closer_followups where agent_id = uid;
  delete from agent_calendar_calls where agent_id = uid;
  delete from agent_blocked_days where agent_id = uid;
  delete from activity_log where agent_id = uid and kind = 'day_off';
  update va_day_off_requests set reason = null where va_id = uid and reason is not null;
  -- the bank and card names on screen. What was paid, and Stripe's own ids, stay.
  update agent_billing_plans set card_label = null where agent_id = uid and card_label is not null;
  update reactivation_cards set brand = null, last4 = null where agent_id = uid;
  update fulfillment_payout_accounts set bank_name = null, last4 = null where rep_id = uid;

  -- 5. teams. Whoever a leader was looking after goes back to the team, so no recruit is left with someone who's gone.
  delete from agent_team_requests where agent_id = uid;
  delete from leader_links where leader_id = uid;      -- a public link with their name in it
  delete from recruit_hours where leader_id = uid;
  delete from team_news_reads where profile_id = uid;
  update recruit_call_requests set status = 'void', decided_at = now() where status = 'pending' and uid in (from_id, to_id);
  update recruit_calls set owner_id = null, claimed_at = null where owner_id = uid and status = 'booked' and starts_at > now();
  update team_applications set assigned_to = null where assigned_to = uid and stage <> 'not_fit';
  update team_people set handler = null where handler = uid;
  update team_path set made_by = null where made_by = uid;

  -- 6. them on a team's list, and the applications they sent. A recruit's own delete did its part already (recruit_delete).
  apps := array(select a.id from team_applications a where not was_recruit and (a.agent_id = uid or lower(a.email) = em or a.id in (select application_id from team_people where id = any(ppl))));
  foreach x in array ppl loop perform account_clear_person(x, not was_recruit); end loop;
  foreach x in array apps loop perform account_clear_application(x, uid); end loop;
  invs := array(select id from rep_invites where used_by = uid or lower(invited_email) = em);
  update rep_invites set invited_email = null, invited_phone = null, prefill = null where id = any(invs);
  update activity_log set who = gone where ref like 'invite:%' and split_part(ref, ':', 2) = any(invs::text[]);
  -- bells that quote a message or a bug report account_delete just deleted
  perform account_drop_bells(array(select n.id from notifications n where (n.dedupe_key like 'dm:%' and not exists (select 1 from direct_messages d where 'dm:' || d.id = n.dedupe_key))
     or (n.dedupe_key like 'pm:%' and not exists (select 1 from policy_messages d where 'pm:' || d.id = n.dedupe_key)) or (n.dedupe_key like 'bug:%' and not exists (select 1 from bug_reports d where 'bug:' || d.id = n.dedupe_key))
     or (n.type = 'team_message' and not exists (select 1 from team_messages d where d.id::text = n.data ->> 'message_id'))));

  -- 7. what account_delete left on the profile itself
  update profiles set npn_name = null, npn_status = 'unchecked', npn_checked_at = null, carriers = null, last_login_at = null, monthly_ap_goal = 20000 where id = uid;

  -- 8. records other people still need: the record stays, the name on it doesn't
  if was_recruit then return; end if;
  update inbound_events set actor_name = gone where actor_id = uid;
  update fulfillment_cancels set agent_name = gone where agent_id = uid;
  update team_people_log set by_name = gone where by_id = uid;
  update team_application_log set by_name = gone where by_id = uid;
  update recruit_answers set by_name = gone where by_id = uid;
  update team_news set by_name = gone where by_id = uid;
  update team_wa_senders set named_by_name = gone where named_by = uid;
  update activity_log set who = 'A teammate' where subject_id = uid and agent_id is distinct from uid;
  -- "by Casey Rivers" on someone else's steps, files and imports
  re := account_words(array[nm]);
  if re is not null then
    update team_path_files set by_name = gone where by_name = nm;
    update team_path set done = account_unname(done, re), before = account_unname(before, re) where concat_ws(' ', done, before) ~* re;
    update team_people set confirmed_by = account_unname(confirmed_by, re), done = account_unname(done, re), blocker = account_unname(blocker, re), carriers = account_unname(carriers, re) where concat_ws(' ', confirmed_by, done, blocker, carriers) ~* re;
    update team_tracker_settings set imports = account_unname(imports, re) where imports::text ~* re;
  end if;
  -- Anything Ohvara wrote that says who they were: bells, emails, Activity, history, Athena with a leader. What another person typed in a
  -- message stays as they typed it. The name is left alone when a teammate, recruit, lead or client has the same one; email, phone and NPN aren't shared.
  re := account_words(array[em, sms_e164(o.phone), sms_e164(o.caller_id_number), o.npn, case when nm ~ '\s' and not exists (select 1 from profiles where id <> uid and deleted_at is null and lower(btrim(full_name)) = lower(nm))
     and not exists (select 1 from team_people where lower(btrim(name)) = lower(nm)) and not exists (select 1 from team_applications where lower(btrim(first_name || ' ' || last_name)) = lower(nm)) and not exists (select 1 from leads where lower(btrim(contact_name)) = lower(nm))
     and not exists (select 1 from policies where lower(btrim(client_first_name || ' ' || client_last_name)) = lower(nm)) and not exists (select 1 from reactivation_contacts where lower(btrim(first_name || ' ' || last_name)) = lower(nm)) then nm end]);
  if re is null then return; end if;
  update notifications set message = account_unname(message, re), title = account_unname(title, re), detail = account_unname(detail, re), data = account_unname(data, re) where concat_ws(' ', message, title, detail, data) ~* re;
  update notification_emails set subject = account_unname(subject, re), body = account_unname(body, re) where concat_ws(' ', subject, body) ~* re;
  update notification_pushes set title = account_unname(title, re), body = account_unname(body, re) where concat_ws(' ', title, body) ~* re;
  update activity_log set who = account_unname(who, re), what = account_unname(what, re), meta = account_unname(meta, re) where concat_ws(' ', who, what, meta) ~* re;
  update team_people_log set text = account_unname(text, re) where text ~* re;
  update team_application_log set note = account_unname(note, re) where note ~* re;
  update team_ai_messages set text = account_unname(text, re), cards = account_unname(cards, re) where concat_ws(' ', text, cards) ~* re;
  update team_ai_asks set ask = account_unname(ask, re), recruit = account_unname(recruit, re) where concat_ws(' ', ask, recruit) ~* re;
  update team_ai_actions set title = account_unname(title, re), payload = account_unname(payload, re), before = account_unname(before, re), after = account_unname(after, re) where concat_ws(' ', title, payload, before, after) ~* re;
  update team_ai_calls set opener = account_unname(opener, re), closer = account_unname(closer, re), transcript = account_unname(transcript, re), mem = account_unname(mem, re), pending = account_unname(pending, re), cards = account_unname(cards, re)
   where concat_ws(' ', opener, closer, transcript, mem, pending, cards) ~* re;
  update door_runs set notes = account_unname(notes, re) where notes::text ~* re;
  update deedstone_numbers set label = account_unname(label, re) where label ~* re;              -- "Team line: ..."
  update lead_spend_charges set note = account_unname(note, re) where note ~* re;                -- the line on a leader's bill for someone they paid for. The amount stays.
end; $$;

create function public.account_gone_clear() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if account_clear_on(new.id) then perform account_clear(old); end if;
  return null;
end; $$;
create trigger account_gone_clear after update of deleted_at on public.profiles for each row when (old.deleted_at is null and new.deleted_at is not null) execute function public.account_gone_clear();

-- A recruit's own delete takes the rest with it (Activity, Athena's questions, bells), right after it clears their row.
do $do$
declare d text := pg_get_functiondef('public.recruit_delete(uuid)'::regprocedure); a text := '    perform team_people_say(p.id, null, ''Ohvara'', ''step'', ''Deleted their account'');';
begin
  if position('account_clear_person' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'P1260: recruit_delete changed since this was written'; end if;
  execute replace(d, a, E'    perform account_clear_person(p.id, false);\n' || a);
end $do$;

do $do$ declare f regprocedure; begin
  for f in select oid::regprocedure from pg_proc where pronamespace = 'public'::regnamespace and proname in ('account_clear_on', 'account_people', 'account_words', 'account_unname', 'account_drop_bells', 'account_files', 'account_recruit_files', 'recruit_delete_files', 'account_clear_person', 'account_clear_application', 'account_clear', 'account_gone_clear') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $do$;
