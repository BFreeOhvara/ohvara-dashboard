-- p1260_old_leftovers_count.sql — READ ONLY. How many people who already deleted their account left something behind, and what kind. Numbers only, no names.
-- From ohvara-dashboard: npx supabase db query --remote=jjextitmbptoaolacocs --read-only -f supabase/drafts/p1260_old_leftovers_count.sql
-- Dec 25, 2026: 10 deleted accounts, 8 with something personal.
with gone as materialized (
  select p.id, p.id::text t, p.role::text role, p.npn_name, p.carriers,
    lower((select a.new_values ->> 'email' from admin_audit_log a where a.target_table = 'profiles' and a.target_id = p.id::text and a.action = 'insert' order by a.at limit 1)) em,
    (select btrim(a.new_values ->> 'full_name') from admin_audit_log a where a.target_table = 'profiles' and a.target_id = p.id::text and a.action = 'insert' order by a.at limit 1) nm
  from profiles p where p.deleted_at is not null),
named as (select * from gone where length(nm) >= 5 and nm like '% %' and nm <> 'Deleted user' and not exists (select 1 from profiles x where x.deleted_at is null and lower(btrim(x.full_name)) = lower(nm))),
found as (
  select id, 'invite with their email, phone or name' what from gone g where exists (select 1 from rep_invites i where (i.used_by = g.id or lower(i.invited_email) = g.em) and (i.invited_email is not null or i.invited_phone is not null or i.prefill is not null))
  union all select id, 'computer or phone they signed in on, and the city' from gone g where exists (select 1 from account_devices d where d.user_id = g.id)
  union all select id, 'their cell for calls' from gone g where exists (select 1 from deedstone_agent_lines d where d.agent_id = g.id and (d.call_phone is not null or d.pending_phone is not null)) or exists (select 1 from deedstone_calls d where d.agent_id = g.id and d.agent_phone is not null)
  union all select id, 'name on the license registry, or carriers, on the profile' from gone g where g.npn_name is not null or g.carriers is not null
  union all select id, 'license review' from gone g where exists (select 1 from licence_reviews d where d.profile_id = g.id)
  union all select id, 'files in storage' from gone g where exists (select 1 from storage.objects o where o.bucket_id in ('licence-docs', 'bug-screenshots', 'avatars') and starts_with(o.name, g.t || '/'))
  union all select id, 'recruit answers, files or check-ins' from gone g where exists (select 1 from team_path w where w.user_id = g.id) or exists (select 1 from team_people p join team_path w on w.person_id = p.id where p.agent_id = g.id)
  union all select id, 'on a team list with a name or contact' from gone g where exists (select 1 from team_people p where p.agent_id = g.id and (p.phone is not null or p.email is not null or p.npn is not null or p.name <> 'Deleted user'))
  union all select id, 'an application with their email' from gone g where exists (select 1 from team_applications a where a.agent_id = g.id or lower(a.email) = g.em)
  union all select id, 'Athena chats or to-dos' from gone g where exists (select 1 from athena_messages m where m.agent_id = g.id) or exists (select 1 from athena_todos m where m.agent_id = g.id) or exists (select 1 from team_ai_messages m where m.leader_id = g.id)
  union all select id, 'carrier emails' from gone g where exists (select 1 from payment_intake_addresses m where m.agent_id = g.id) or exists (select 1 from payment_intake_emails m where m.agent_id = g.id)
  union all select id, 'name on an ad, a phone line or a bill, or the browser they agreed from' from gone g where exists (select 1 from ghl_campaign_agents m where m.agent_id = g.id and m.campaign_name is not null) or exists (select 1 from meta_ads_log m where m.agent_id = g.id and m.detail is not null and position(lower(g.nm) in lower(m.detail)) > 0)
      or exists (select 1 from deedstone_numbers m where m.agent_id = g.id and position(lower(g.nm) in lower(m.label)) > 0) or exists (select 1 from lead_spend_charges m where m.agent_id = g.id and position(lower(g.nm) in lower(m.note)) > 0) or exists (select 1 from agent_billing_plans m where m.agent_id = g.id and m.to_paid ? 'device')
  union all select id, 'old messages, notes or days off' from gone g where exists (select 1 from messages m where m.sender_id = g.id) or exists (select 1 from closer_followups m where m.agent_id = g.id) or exists (select 1 from va_day_off_requests m where m.va_id = g.id and m.reason is not null)
  union all select id, 'card name' from gone g where exists (select 1 from agent_billing_plans m where m.agent_id = g.id and m.card_label is not null) or exists (select 1 from reactivation_cards m where m.agent_id = g.id and m.last4 is not null)
  union all select id, 'name in someone''s bell or email' from named g where exists (select 1 from notifications n where position(lower(g.nm) in lower(concat_ws(' ', n.message, n.title, n.detail, n.data))) > 0) or exists (select 1 from notification_emails n where position(lower(g.nm) in lower(concat_ws(' ', n.subject, n.body))) > 0)
  union all select id, 'name on Activity' from named g where exists (select 1 from activity_log n where position(lower(g.nm) in lower(concat_ws(' ', n.who, n.what, n.meta))) > 0)
  union all select id, 'name on a lead''s history or a VA''s cancel' from gone g where exists (select 1 from inbound_events e where e.actor_id = g.id and e.actor_name is not null and e.actor_name <> 'Deleted user') or exists (select 1 from fulfillment_cancels e where e.agent_id = g.id and e.agent_name is not null and e.agent_name <> 'Deleted user')
  union all select id, 'only: opened the app, saw the intro, a used email code' from gone g where exists (select 1 from app_arrival a where a.user_id = g.id) or exists (select 1 from agent_intro_seen a where a.user_id = g.id) or exists (select 1 from email_confirm_tokens a where a.user_id = g.id) or exists (select 1 from agent_presence a where a.agent_id = g.id)
  union all select id, 'permanent: the admin log' from gone g where exists (select 1 from admin_audit_log a where (a.target_table = 'profiles' and a.target_id = g.t and (a.new_values ? 'email' or a.old_values ? 'email')) or (a.actor = g.id and a.actor_name is not null))
  union all select id, 'permanent: a client''s history' from gone g where exists (select 1 from policy_events e where e.actor_id = g.id and e.actor_name is not null and e.actor_name <> 'Deleted user')
)
select what, count(distinct id) as people from found group by 1
union all select 'TOTAL deleted accounts', count(*) from gone
union all select 'TOTAL with something personal (not counting the permanent logs or the "only" line)', count(distinct id) from found where what not like 'permanent%' and what not like 'only%'
union all select 'names we could look for', count(*) from named
order by 1
