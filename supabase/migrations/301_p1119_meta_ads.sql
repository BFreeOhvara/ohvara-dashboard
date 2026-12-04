-- P1119 Part 2 — the fresh leads engine on Meta (plan: brain/ohvara/Meta Ads Plan.md, approved by Brayden Dec 3).
--
-- One Meta campaign per agent, copied from Brayden's paused template, one live creative at a time. The meta-ads edge
-- function is the only writer to Meta; this file holds the tables it reads and writes, the admin/agent RPCs, the CRM
-- stage feed (Conversions API queue) and the cron kicks. EVERYTHING that would touch Meta is behind the switch
-- app_settings.meta_ads_live (off): the kicks do nothing and no stage event is queued while it is off.
--
-- Reuses (not rebuilt): agent_campaign_control (237: run/stop, daily budget, funded cap; pending = pushed_at is null
-- or < changed_at; the 'appts' row drives the campaign, the landing page only makes form leads),
-- campaign_control_confirm (237), lead_spend_record_delivered (237: the nightly spend feed and its true-up),
-- agent_setup_ticks 'campaign' (P1099: the Setup ticket's campaign step is ticked by the engine now), notify() (282).
--
-- New tables (admins read, the service role writes): meta_ads_settings, meta_region_keys, meta_campaigns,
-- ad_creatives, creative_runs, ad_insights_daily, ad_creative_scores, meta_swaps, meta_lead_match, meta_capi_events,
-- meta_ads_log. Storage bucket ad-creatives (private, admins).
-- Admin RPCs: admin_meta_ads, admin_meta_settings_save, admin_meta_live_set, admin_creative_save,
--   admin_creative_status, admin_swap_decide, admin_meta_retry.
-- Agent RPC: my_lead_results (leads, booked, live transfers, spend, cost per lead: 7 and 30 days; no ad words).

do $$
begin
  if to_regclass('public.agent_campaign_control') is null or to_regprocedure('public.lead_spend_record_delivered(uuid,text,date,integer,text)') is null then
    raise exception 'P1119 needs the billing engine (237) applied first';
  end if;
  if to_regprocedure('public.web_intake_lead(jsonb,jsonb)') is null then raise exception 'P1119 needs 287 (kinward web leads)'; end if;
end $$;

-- ── 1. The switch ─────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.app_settings add column if not exists meta_ads_live boolean not null default false;
comment on column public.app_settings.meta_ads_live is
  'P1119: the Meta engine (campaigns, budgets, swaps, Conversions API). Off = nothing is sent to Meta. Brayden flips it.';

-- ── 2. Settings (one row) ─────────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.meta_ads_settings (
  id                      boolean primary key default true check (id),
  ad_account_id           text check (ad_account_id is null or ad_account_id ~ '^act_[0-9]{5,25}$'),
  page_id                 text check (page_id is null or page_id ~ '^[0-9]{5,25}$'),
  pixel_id                text check (pixel_id is null or pixel_id ~ '^[0-9]{5,25}$'),
  template_campaign_id    text check (template_campaign_id is null or template_campaign_id ~ '^[0-9]{5,25}$'),
  graph_version           text not null default 'v25.0' check (graph_version ~ '^v[0-9]{2}\.[0-9]$'),
  target_cpl_cents        int not null default 2500 check (target_cpl_cents between 100 and 100000),
  judge_mult              numeric not null default 3 check (judge_mult between 1 and 20),
  loser_index             numeric not null default 0.67 check (loser_index between 0.1 and 1),
  loser_zero_mult         numeric not null default 2 check (loser_zero_mult between 1 and 10),
  winner_index            numeric not null default 1.25 check (winner_index between 1 and 5),
  winner_min_agents       int not null default 2 check (winner_min_agents between 1 and 50),
  winner_min_leads        int not null default 8 check (winner_min_leads between 1 and 1000),
  tired_ratio             numeric not null default 0.70 check (tired_ratio between 0.1 and 1),
  tired_freq              numeric not null default 3.5 check (tired_freq between 1 and 20),
  swap_mode               text not null default 'approve' check (swap_mode in ('approve', 'auto')),
  swap_min_days           int not null default 7 check (swap_min_days between 1 and 60),
  baseline_days           int not null default 60 check (baseline_days between 7 and 365),
  new_agent_min_cents     int not null default 30000 check (new_agent_min_cents >= 0),
  purchase_value_cents    int not null default 100000 check (purchase_value_cents >= 0),
  capi_test_code          text check (capi_test_code is null or capi_test_code ~ '^[A-Za-z0-9]{3,40}$'),
  template                jsonb,           -- the read-only dump of the template (campaign, ad set, ad settings)
  template_checked_at     timestamptz,
  account                 jsonb,           -- name, status, currency, amount_spent, spend_cap (cents) from the last check
  token_ok                boolean,
  token_checked_at        timestamptz,
  updated_at              timestamptz not null default now(),
  updated_by              uuid
);
insert into public.meta_ads_settings (id) values (true) on conflict do nothing;
comment on table public.meta_ads_settings is
  'P1119: the Meta IDs (not secret; the token is the META_SYSTEM_TOKEN edge secret) and the scoring/rotation thresholds. Defaults = Meta Ads Plan, approved Dec 3.';

-- ── 3. State → Meta region key (filled by meta-ads "check" from Meta''s location search) ──────────────────────────
create table if not exists public.meta_region_keys (
  state      text primary key check (state ~ '^[A-Z]{2}$'),
  key        text not null,
  name       text,
  updated_at timestamptz not null default now()
);

-- ── 4. One campaign per agent ─────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.meta_campaigns (
  agent_id          uuid primary key references public.profiles(id),
  campaign_id       text,
  adset_id          text,
  live_ad_id        text,
  live_creative_id  uuid,
  status            text not null default 'creating' check (status in ('creating', 'active', 'paused', 'error')),
  budget_cents      int,
  spend_cap_cents   bigint,
  states            text[],
  synced_at         timestamptz,
  last_error        text,
  error_at          timestamptz,
  attempts          int not null default 0,
  next_try_at       timestamptz,
  created_at        timestamptz not null default now()
);
comment on table public.meta_campaigns is
  'P1119: each agent''s Kinward campaign (copied from the template): IDs, what Meta has now, the last error and retry time.';

-- ── 5. The creative library ───────────────────────────────────────────────────────────────────────────────────────
create table if not exists public.ad_creatives (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (char_length(name) between 1 and 80),
  image_path     text not null check (char_length(image_path) between 1 and 300),  -- in the ad-creatives bucket
  meta_image_hash text,
  headline       text not null check (char_length(headline) between 1 and 60),
  primary_text   text not null check (char_length(primary_text) between 1 and 600),
  description    text check (description is null or char_length(description) <= 60),
  angle          text not null check (char_length(angle) between 1 and 40),
  status         text not null default 'testing' check (status in ('testing', 'winner', 'tired', 'retired')),
  notes          text check (notes is null or char_length(notes) <= 500),
  created_by     uuid,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- Agent × creative: one row per ad made. stopped_at null = still running (or in review).
create table if not exists public.creative_runs (
  id             bigserial primary key,
  agent_id       uuid not null references public.profiles(id),
  creative_id    uuid not null references public.ad_creatives(id),
  ad_id          text,
  meta_creative_id text,
  started_at     timestamptz not null default now(),
  delivering_at  timestamptz,
  stopped_at     timestamptz,
  stop_reason    text check (stop_reason is null or stop_reason in ('loser', 'tired', 'swap', 'retired', 'campaign_gone', 'failed'))
);
create index if not exists creative_runs_agent on public.creative_runs (agent_id, started_at desc);
create unique index if not exists creative_runs_ad on public.creative_runs (ad_id) where ad_id is not null;

-- Ad × day from Meta's insights (nightly; yesterday and today are re-pulled until final).
create table if not exists public.ad_insights_daily (
  ad_id        text not null,
  day          date not null,
  agent_id     uuid references public.profiles(id),
  creative_id  uuid references public.ad_creatives(id),
  campaign_id  text,
  spend_cents  int not null default 0 check (spend_cents >= 0),
  impressions  int not null default 0,
  clicks       int not null default 0,
  reach        int not null default 0,
  leads        int not null default 0,
  updated_at   timestamptz not null default now(),
  primary key (ad_id, day)
);
create index if not exists ad_insights_agent_day on public.ad_insights_daily (agent_id, day);

-- The nightly score per creative (all agents, state-adjusted) for Admin › Creatives.
create table if not exists public.ad_creative_scores (
  creative_id     uuid primary key references public.ad_creatives(id),
  computed_at     timestamptz not null default now(),
  spend_cents     int not null default 0,
  leads           int not null default 0,
  booked          int not null default 0,
  expected_leads  numeric,
  expected_booked numeric,
  lead_index      numeric,
  booked_index    numeric,
  cpl_cents       int,
  ctr             numeric,
  frequency       numeric,
  agents_judged   int not null default 0,
  agents_now      int not null default 0,
  verdict         text check (verdict is null or verdict in ('testing', 'winner', 'loser', 'tired'))
);

-- Swaps: proposed by the nightly rotate, approved by an admin (or auto), made by the next tick.
create table if not exists public.meta_swaps (
  id            bigserial primary key,
  agent_id      uuid not null references public.profiles(id),
  from_creative uuid references public.ad_creatives(id),
  to_creative   uuid not null references public.ad_creatives(id),
  reason        text not null check (reason in ('loser', 'tired', 'retired')),
  why           text,
  status        text not null default 'proposed' check (status in ('proposed', 'approved', 'making', 'waiting', 'done', 'rejected', 'failed')),
  new_ad_id     text,
  proposed_at   timestamptz not null default now(),
  decided_by    uuid,
  decided_at    timestamptz,
  done_at       timestamptz,
  error         text
);
create unique index if not exists meta_swaps_open on public.meta_swaps (agent_id) where status in ('proposed', 'approved', 'making', 'waiting');

-- What Meta needs to match a web lead later (kept from the form; hashed only when sent). Admins only.
create table if not exists public.meta_lead_match (
  lead_id      uuid primary key references public.leads(id) on delete cascade,
  event_id     text,
  fbc          text,
  fbp          text,
  ip           text,
  user_agent   text,
  page_url     text,
  campaign_id  text,
  ad_id        text,
  created_at   timestamptz not null default now()
);

-- Conversions API queue: one row per lead and stage, sent once.
create table if not exists public.meta_capi_events (
  id          bigserial primary key,
  lead_id     uuid not null references public.leads(id) on delete cascade,
  stage       text not null check (stage in ('lead', 'schedule', 'purchase', 'not_a_fit')),
  event_id    text not null,
  event_time  timestamptz not null default now(),
  status      text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  attempts    int not null default 0,
  response    text,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz,
  unique (lead_id, stage)
);
create index if not exists meta_capi_pending on public.meta_capi_events (created_at) where status = 'pending';

-- Every call the engine makes that matters (create, budget, pause, swap, errors). Admin › Ads shows the last ones.
create table if not exists public.meta_ads_log (
  id        bigserial primary key,
  at        timestamptz not null default now(),
  agent_id  uuid,
  kind      text not null,
  ok        boolean not null,
  detail    text
);
create index if not exists meta_ads_log_at on public.meta_ads_log (at desc);

do $$
declare t text;
begin
  foreach t in array array['meta_ads_settings', 'meta_region_keys', 'meta_campaigns', 'ad_creatives', 'creative_runs',
    'ad_insights_daily', 'ad_creative_scores', 'meta_swaps', 'meta_lead_match', 'meta_capi_events', 'meta_ads_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin_read', t);
    if t <> 'meta_lead_match' then
      execute format('grant select on public.%I to authenticated', t);
      execute format('create policy %I on public.%I for select to authenticated using (public.is_admin())', t || '_admin_read', t);
    end if;
  end loop;
end $$;

-- ── 6. Creative images: private bucket, admins only (the function reads it with the service role) ─────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ad-creatives', 'ad-creatives', false, 10485760, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;
drop policy if exists ad_creatives_admin_read on storage.objects;
create policy ad_creatives_admin_read on storage.objects for select to authenticated
  using (bucket_id = 'ad-creatives' and public.is_admin());
drop policy if exists ad_creatives_admin_write on storage.objects;
create policy ad_creatives_admin_write on storage.objects for insert to authenticated
  with check (bucket_id = 'ad-creatives' and public.is_admin());
drop policy if exists ad_creatives_admin_delete on storage.objects;
create policy ad_creatives_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'ad-creatives' and public.is_admin());

-- ── 7. Notification types (admins) ────────────────────────────────────────────────────────────────────────────────
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort)
select v.type, array['admin'], v.label, v.email, case when v.email then 'notify' end, true, true, false, true,
       coalesce((select max(sort) from public.notification_types), 0) + v.n
  from (values ('meta_ads_error', 'An agent''s lead campaign hit an error', true, 1),
               ('meta_swap_ready', 'A creative swap is ready to approve', false, 2),
               ('meta_account_limit', 'The ad account is near its spending limit', true, 3)) v(type, label, email, n)
 where not exists (select 1 from public.notification_types t where t.type = v.type);

-- Every admin gets it (dedupe per key). Used by the function through the service role.
create or replace function public.meta_ads_alert(p_type text, p_title text, p_detail text, p_key text, p_data jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare a record;
begin
  for a in select id from profiles where role::text = 'admin' and coalesce(is_active, true) loop
    perform public.notify(a.id, p_type, p_title, p_detail, '/admin/ads', p_type <> 'meta_swap_ready', p_key, p_data);
  end loop;
end; $$;

-- ── 8. The web form keeps what Meta needs to match the lead, and queues the server Lead event ──────────────────────
-- p.meta = { event_id, fbc, fbp } from kinwardprotection.com (only when the Pixel is on there). The Lead event goes
-- through the Conversions API with the browser's event ID, so Meta counts it once.
create or replace function public.web_intake_lead(p jsonb, c jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ver  text := nullif(btrim(c->>'version'), '');
  r      jsonb;
  v_lead uuid;
  m      jsonb := case when jsonb_typeof(p->'meta') = 'object' then p->'meta' end;
  v_eid  text;
begin
  if coalesce((c->>'checked')::boolean, false) is not true then raise exception 'consent not given' using errcode = '22023'; end if;
  if v_ver is null or v_ver is distinct from p->>'consent_text_version'
     or not exists (select 1 from ai_consent_versions where version = v_ver) then
    raise exception 'unknown consent version' using errcode = '22023';
  end if;
  r := public.ghl_intake_lead(p - 'meta');
  v_lead := (r->>'lead_id')::uuid;
  insert into lead_consents (lead_id, intake_key, source, version, wording, checked, consented_at, ip, user_agent, page_url)
  values (v_lead, left(p->>'intake_key', 120), 'kinward_web', v_ver, c->>'wording', true,
          coalesce((c->>'consented_at')::timestamptz, now()), left(c->>'ip', 64), left(c->>'user_agent', 500),
          left(c->>'page_url', 500));
  -- P1119: first touch wins (a repeat phone keeps the first lead's click).
  if v_lead is not null and m is not null then
    v_eid := case when coalesce(m->>'event_id', '') ~ '^[A-Za-z0-9._-]{8,80}$' then m->>'event_id' end;
    insert into meta_lead_match (lead_id, event_id, fbc, fbp, ip, user_agent, page_url, campaign_id, ad_id)
    values (v_lead, v_eid,
            case when char_length(coalesce(m->>'fbc', '')) <= 500 and coalesce(m->>'fbc', '') ~ '^fb\.[0-9]\.[0-9]{10,16}\.[A-Za-z0-9_-]{10,}$' then m->>'fbc' end,
            case when coalesce(m->>'fbp', '') ~ '^fb\.[0-9]\.[0-9]{10,16}\.[0-9]{5,25}$' then m->>'fbp' end,
            left(c->>'ip', 64), left(c->>'user_agent', 500), left(c->>'page_url', 500),
            left(p->>'campaign_id', 80), left(p->>'ad_id', 80))
    on conflict (lead_id) do nothing;
    if v_eid is not null and coalesce((select meta_ads_live from app_settings order by id limit 1), false) then
      insert into meta_capi_events (lead_id, stage, event_id) values (v_lead, 'lead', v_eid) on conflict do nothing;
      perform public.meta_ads_kick('capi');
    end if;
  end if;
  return r;
end; $$;
revoke execute on function public.web_intake_lead(jsonb, jsonb) from public, anon, authenticated;
grant  execute on function public.web_intake_lead(jsonb, jsonb) to service_role;

-- ── 9. CRM stages back to Meta ────────────────────────────────────────────────────────────────────────────────────
-- Only for web leads Meta can match (a meta_lead_match row), only while the switch is on, each stage once.
--   booked appointment or a live transfer the agent took → schedule; sold → purchase (fixed value from settings, never
--   the premium); not interested / bad lead → not_a_fit (custom kw_not_a_fit). Nothing about health or the policy.
create or replace function public.meta_stage_of(o public.leads, n public.leads) returns text[] language sql immutable as $$
  select array_remove(array[
    case when (n.inbound_stage in ('booked', 'met', 'sold') and coalesce(o.inbound_stage, '') not in ('booked', 'met', 'sold'))
           or (n.transfer_status = 'connected' and o.transfer_status is distinct from 'connected')
           or (n.va_outcome in ('booked', 'transferred') and o.va_outcome is distinct from n.va_outcome)
           or (n.first_call_outcome in ('booked', 'transferred') and o.first_call_outcome is distinct from n.first_call_outcome)
         then 'schedule' end,
    case when (n.outcome = 'sold' and o.outcome is distinct from 'sold') or (n.inbound_stage = 'sold' and o.inbound_stage is distinct from 'sold')
         then 'purchase' end,
    case when (n.outcome = 'not_interested' and o.outcome is distinct from 'not_interested')
           or (n.bad_lead_at is not null and o.bad_lead_at is null)
         then 'not_a_fit' end], null)
$$;

create or replace function public.leads_meta_stage() returns trigger language plpgsql security definer set search_path = public as $$
declare s text; queued boolean := false;
begin
  if not coalesce((select meta_ads_live from app_settings order by id limit 1), false) then return null; end if;
  if not exists (select 1 from meta_lead_match where lead_id = new.id) then return null; end if;
  foreach s in array public.meta_stage_of(old, new) loop
    insert into meta_capi_events (lead_id, stage, event_id) values (new.id, s, 'kw_' || s || '_' || new.id) on conflict do nothing;
    queued := queued or found;
  end loop;
  if queued then perform public.meta_ads_kick('capi'); end if;
  return null;
exception when others then
  raise warning 'leads_meta_stage: %', sqlerrm;  -- never blocks a lead update
  return null;
end; $$;
drop trigger if exists leads_meta_stage on public.leads;
create trigger leads_meta_stage after update of inbound_stage, transfer_status, va_outcome, first_call_outcome, outcome, bad_lead_at
  on public.leads for each row execute function public.leads_meta_stage();

-- ── 10. Kicks (cron and on demand) ────────────────────────────────────────────────────────────────────────────────
create or replace function public.meta_ads_kick(p_action text) returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not coalesce((select meta_ads_live from app_settings order by id limit 1), false) then return false; end if;
  if p_action not in ('tick', 'nightly', 'capi') then return false; end if;
  perform public.fulfillment_cron_post('meta-ads', jsonb_build_object('action', p_action));
  return true;
exception when others then raise warning 'meta_ads_kick: %', sqlerrm; return false;
end; $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('meta-ads-tick', 'meta-ads-nightly');
    -- Every 5 minutes: control changes → Meta, swaps waiting on delivery, stage events.
    perform cron.schedule('meta-ads-tick', '*/5 * * * *', 'select public.meta_ads_kick(''tick'')');
    -- 1:10 AM Central (7:10 UTC): yesterday's insights → spend feed, scores, swap proposals (and auto swaps).
    perform cron.schedule('meta-ads-nightly', '10 7 * * *', 'select public.meta_ads_kick(''nightly'')');
  end if;
exception when others then raise warning 'meta-ads schedule: %', sqlerrm;
end $$;

-- ── 11. Admin RPCs ────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.admin_meta_ads() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s meta_ads_settings;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  select * into s from meta_ads_settings where id;
  return jsonb_build_object(
    'live', coalesce((select meta_ads_live from app_settings order by id limit 1), false),
    'settings', to_jsonb(s) - 'template',
    'template', s.template,
    'regions', (select count(*) from meta_region_keys),
    'campaigns', coalesce((select jsonb_agg(x order by x->>'name') from (
      select jsonb_build_object(
        'agent_id', p.id, 'name', p.full_name, 'code', p.agent_code,
        'states', coalesce(nullif(ls.states, '{}'), ls.licensed_states),
        'run', c.run, 'budget_cents', c.daily_budget_cents, 'cap_cents', c.cap_cents, 'reason', c.reason,
        'pending', c.pushed_at is null or c.pushed_at < c.changed_at, 'engine_state', c.engine_state,
        'campaign_id', m.campaign_id, 'status', m.status, 'meta_budget_cents', m.budget_cents, 'spend_cap_cents', m.spend_cap_cents,
        'last_error', m.last_error, 'error_at', m.error_at, 'synced_at', m.synced_at,
        'creative_id', m.live_creative_id, 'creative', (select name from ad_creatives where id = m.live_creative_id),
        'last_swap', (select max(done_at) from meta_swaps w where w.agent_id = p.id and w.status = 'done'),
        'spend_cents', (select coalesce(sum(spend_cents), 0) from ad_insights_daily i where i.agent_id = p.id),
        'collected_cents', (select coalesce(sum(spend_cents), 0) from lead_spend_charges g where g.agent_id = p.id and g.status = 'paid'),
        'spend_7_cents', (select coalesce(sum(spend_cents), 0) from ad_insights_daily i where i.agent_id = p.id and i.day >= current_date - 7),
        'leads_7', (select coalesce(sum(leads), 0) from ad_insights_daily i where i.agent_id = p.id and i.day >= current_date - 7)) x
        from agent_campaign_control c
        join profiles p on p.id = c.agent_id
        left join agent_lead_settings ls on ls.agent_id = p.id
        left join meta_campaigns m on m.agent_id = p.id
       where c.lead_type = 'appts' and (c.run or m.agent_id is not null)) q(x)), '[]'::jsonb),
    'creatives', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'name', a.name, 'image_path', a.image_path, 'headline', a.headline, 'primary_text', a.primary_text,
        'description', a.description, 'angle', a.angle, 'status', a.status, 'notes', a.notes, 'created_at', a.created_at,
        'score', to_jsonb(sc) - 'creative_id',
        'agents_ever', (select count(distinct r.agent_id) from creative_runs r where r.creative_id = a.id))
        order by a.status = 'retired', a.created_at desc)
      from ad_creatives a left join ad_creative_scores sc on sc.creative_id = a.id), '[]'::jsonb),
    'swaps', coalesce((select jsonb_agg(jsonb_build_object(
        'id', w.id, 'agent_id', w.agent_id, 'agent', p.full_name, 'from', f.name, 'to', t.name, 'reason', w.reason, 'why', w.why,
        'status', w.status, 'proposed_at', w.proposed_at, 'done_at', w.done_at, 'error', w.error) order by w.id desc)
      from (select * from meta_swaps order by id desc limit 40) w
      join profiles p on p.id = w.agent_id left join ad_creatives f on f.id = w.from_creative join ad_creatives t on t.id = w.to_creative), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(to_jsonb(l) order by l.id desc) from (select * from meta_ads_log order by id desc limit 30) l), '[]'::jsonb),
    'capi', jsonb_build_object(
      'pending', (select count(*) from meta_capi_events where status = 'pending'),
      'sent_7', (select count(*) from meta_capi_events where status = 'sent' and sent_at > now() - interval '7 days'),
      'failed_7', (select count(*) from meta_capi_events where status = 'failed' and created_at > now() - interval '7 days')));
end; $$;

create or replace function public.admin_meta_settings_save(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
  k text;
  allowed text[] := array['ad_account_id', 'page_id', 'pixel_id', 'template_campaign_id', 'graph_version', 'target_cpl_cents',
    'judge_mult', 'loser_index', 'loser_zero_mult', 'winner_index', 'winner_min_agents', 'winner_min_leads', 'tired_ratio',
    'tired_freq', 'swap_mode', 'swap_min_days', 'baseline_days', 'new_agent_min_cents', 'purchase_value_cents', 'capi_test_code'];
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if jsonb_typeof(p) <> 'object' then raise exception 'bad settings' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p) loop
    if not k = any(allowed) then raise exception 'unknown setting %', k using errcode = '22023'; end if;
  end loop;
  update meta_ads_settings set
    ad_account_id = case when p ? 'ad_account_id' then nullif(btrim(p->>'ad_account_id'), '') else ad_account_id end,
    page_id = case when p ? 'page_id' then nullif(btrim(p->>'page_id'), '') else page_id end,
    pixel_id = case when p ? 'pixel_id' then nullif(btrim(p->>'pixel_id'), '') else pixel_id end,
    template_campaign_id = case when p ? 'template_campaign_id' then nullif(btrim(p->>'template_campaign_id'), '') else template_campaign_id end,
    graph_version = coalesce(nullif(p->>'graph_version', ''), graph_version),
    target_cpl_cents = coalesce((p->>'target_cpl_cents')::int, target_cpl_cents),
    judge_mult = coalesce((p->>'judge_mult')::numeric, judge_mult),
    loser_index = coalesce((p->>'loser_index')::numeric, loser_index),
    loser_zero_mult = coalesce((p->>'loser_zero_mult')::numeric, loser_zero_mult),
    winner_index = coalesce((p->>'winner_index')::numeric, winner_index),
    winner_min_agents = coalesce((p->>'winner_min_agents')::int, winner_min_agents),
    winner_min_leads = coalesce((p->>'winner_min_leads')::int, winner_min_leads),
    tired_ratio = coalesce((p->>'tired_ratio')::numeric, tired_ratio),
    tired_freq = coalesce((p->>'tired_freq')::numeric, tired_freq),
    swap_mode = coalesce(nullif(p->>'swap_mode', ''), swap_mode),
    swap_min_days = coalesce((p->>'swap_min_days')::int, swap_min_days),
    baseline_days = coalesce((p->>'baseline_days')::int, baseline_days),
    new_agent_min_cents = coalesce((p->>'new_agent_min_cents')::int, new_agent_min_cents),
    purchase_value_cents = coalesce((p->>'purchase_value_cents')::int, purchase_value_cents),
    capi_test_code = case when p ? 'capi_test_code' then nullif(btrim(p->>'capi_test_code'), '') else capi_test_code end,
    updated_at = now(), updated_by = v_me
   where id;
  insert into admin_audit_log (actor, actor_name, via, action, target_table, target_id, new_values)
  values (v_me, (select full_name from profiles where id = v_me), 'admin_meta_settings_save', 'meta_settings', 'meta_ads_settings', 'true', p);
end; $$;

-- The switch. Turning it on needs the IDs and a token that passed the check.
create or replace function public.admin_meta_live_set(p_on boolean) returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); s meta_ads_settings;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  select * into s from meta_ads_settings where id;
  if p_on and (s.ad_account_id is null or s.page_id is null or s.pixel_id is null or s.template_campaign_id is null) then
    raise exception 'Add the ad account, Page, Pixel and template IDs first' using errcode = '22023';
  end if;
  if p_on and s.token_ok is not true then raise exception 'Run Check connection first' using errcode = '22023'; end if;
  update app_settings set meta_ads_live = p_on;
  insert into admin_audit_log (actor, actor_name, via, action, target_table, target_id, new_values)
  values (v_me, (select full_name from profiles where id = v_me), 'admin_meta_live_set', 'meta_ads_live', 'app_settings', '1', jsonb_build_object('on', p_on));
end; $$;

create or replace function public.admin_creative_save(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_id uuid := nullif(p->>'id', '')::uuid; v_path text := nullif(btrim(p->>'image_path'), '');
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if v_id is null then
    if v_path is null or v_path !~ '^[A-Za-z0-9/_.-]{3,300}$' then raise exception 'Upload the image first' using errcode = '22023'; end if;
    insert into ad_creatives (name, image_path, headline, primary_text, description, angle, notes, created_by)
    values (btrim(p->>'name'), v_path, btrim(p->>'headline'), btrim(p->>'primary_text'), nullif(btrim(p->>'description'), ''),
            lower(btrim(p->>'angle')), nullif(btrim(p->>'notes'), ''), v_me)
    returning id into v_id;
  else
    -- Text changes apply to the NEXT ad made from it; a running ad is never edited (it would restart learning).
    update ad_creatives set name = coalesce(nullif(btrim(p->>'name'), ''), name), headline = coalesce(nullif(btrim(p->>'headline'), ''), headline),
           primary_text = coalesce(nullif(btrim(p->>'primary_text'), ''), primary_text),
           description = case when p ? 'description' then nullif(btrim(p->>'description'), '') else description end,
           angle = coalesce(lower(nullif(btrim(p->>'angle'), '')), angle), notes = case when p ? 'notes' then nullif(btrim(p->>'notes'), '') else notes end,
           updated_at = now()
     where id = v_id;
    if not found then raise exception 'no such creative' using errcode = '22023'; end if;
  end if;
  insert into admin_audit_log (actor, actor_name, via, action, target_table, target_id, new_values)
  values (v_me, (select full_name from profiles where id = v_me), 'admin_creative_save', 'creative_save', 'ad_creatives', v_id::text, p);
  return v_id;
end; $$;

create or replace function public.admin_creative_status(p_id uuid, p_status text) returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if p_status not in ('testing', 'winner', 'tired', 'retired') then raise exception 'bad status' using errcode = '22023'; end if;
  update ad_creatives set status = p_status, updated_at = now() where id = p_id;
  if not found then raise exception 'no such creative' using errcode = '22023'; end if;
  insert into admin_audit_log (actor, actor_name, via, action, target_table, target_id, new_values)
  values (v_me, (select full_name from profiles where id = v_me), 'admin_creative_status', 'creative_status', 'ad_creatives', p_id::text, jsonb_build_object('status', p_status));
end; $$;

create or replace function public.admin_swap_decide(p_id bigint, p_ok boolean) returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  update meta_swaps set status = case when p_ok then 'approved' else 'rejected' end, decided_by = v_me, decided_at = now()
   where id = p_id and status = 'proposed';
  if not found then raise exception 'That swap is not waiting any more' using errcode = '22023'; end if;
  insert into admin_audit_log (actor, actor_name, via, action, target_table, target_id, new_values)
  values (v_me, (select full_name from profiles where id = v_me), 'admin_swap_decide', 'swap_decide', 'meta_swaps', p_id::text, jsonb_build_object('ok', p_ok));
  if p_ok then perform public.meta_ads_kick('tick'); end if;
end; $$;

-- Retry an agent's campaign now (after fixing whatever the error said): marks the control pending.
create or replace function public.admin_meta_retry(p_agent uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  update meta_campaigns set next_try_at = null, attempts = 0 where agent_id = p_agent;
  update agent_campaign_control set pushed_at = null where agent_id = p_agent and lead_type = 'appts';
  perform public.meta_ads_kick('tick');
end; $$;

-- ── 12. The agent's results (no ad words: leads, booked, live transfers, what the spend cost) ──────────────────────
create or replace function public.my_lead_results() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); out jsonb := '{}'::jsonb; d int;
begin
  if me is null then raise exception 'sign in' using errcode = '42501'; end if;
  foreach d in array array[7, 30] loop
    out := out || jsonb_build_object('d' || d, (
      select jsonb_build_object(
        'leads', count(*),
        'booked', count(*) filter (where l.inbound_stage in ('booked', 'met', 'sold') or l.va_outcome = 'booked' or l.first_call_outcome = 'booked'),
        'transfers', count(*) filter (where l.transfer_status = 'connected'),
        'spent_cents', (select coalesce(sum(x.billed_cents), 0) from lead_spend_delivered x where x.agent_id = me and x.day > current_date - d))
        from leads l
        join lead_intake i on i.lead_id = l.id and not coalesce(i.is_test, false)
       where l.assigned_rep_id = me and l.delivered_at > now() - make_interval(days => d)));
  end loop;
  return out;
end; $$;

-- ── 13. Service helpers for the meta-ads function ─────────────────────────────────────────────────────────────────
-- Agents with something for Meta to do: a pending control (237), an errored campaign whose retry time has come, or
-- states that changed since the campaign was set. The 'appts' control row drives the campaign (landing page = form leads).
create or replace function public.meta_pending_controls() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'agent_id', c.agent_id, 'run', c.run, 'daily_budget_cents', c.daily_budget_cents, 'cap_cents', c.cap_cents,
    'code', p.agent_code, 'name', p.full_name,
    'states', coalesce(nullif(ls.states, '{}'), ls.licensed_states, '{}'),
    'camp', to_jsonb(m))), '[]'::jsonb)
  from agent_campaign_control c
  join profiles p on p.id = c.agent_id
  left join agent_lead_settings ls on ls.agent_id = c.agent_id
  left join meta_campaigns m on m.agent_id = c.agent_id
  where c.lead_type = 'appts'
    and ((c.pushed_at is null or c.pushed_at < c.changed_at) and (c.run or m.agent_id is not null)
      or (m.status = 'error' and coalesce(m.next_try_at, now()) <= now())
      or (c.run and m.adset_id is not null and m.states is distinct from coalesce(nullif(ls.states, '{}'), ls.licensed_states)))
$$;

-- A campaign (then its ad set) exists in Meta: saved at once, the Setup ticket's campaign step ticked (P1099), and
-- the campaign ID mapped to the agent so a lead whose ?a= code was lost still routes (253's campaign fallback).
create or replace function public.meta_campaign_saved(p_agent uuid, p_campaign text, p_adset text, p_name text)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into meta_campaigns (agent_id, campaign_id, adset_id, status) values (p_agent, p_campaign, p_adset, 'paused')
  on conflict (agent_id) do update set campaign_id = excluded.campaign_id, adset_id = coalesce(excluded.adset_id, meta_campaigns.adset_id);
  -- One campaign per agent (232's unique index): an older mapping for this agent lets go first.
  update ghl_campaign_agents set agent_id = null
   where agent_id = p_agent and coalesce(lead_type, 'appts') = 'appts' and campaign_id <> p_campaign;
  insert into ghl_campaign_agents (campaign_id, campaign_name, fb_campaign_id, agent_id, lead_type, status, mapped_at, link_ref)
  values (p_campaign, left(p_name, 200), p_campaign, p_agent, 'appts', 'meta', now(), (select agent_code from profiles where id = p_agent))
  on conflict (campaign_id) do update set agent_id = excluded.agent_id, campaign_name = excluded.campaign_name, last_seen_at = now();
  insert into agent_setup_ticks (agent_id, step, done_by) values (p_agent, 'campaign', null) on conflict do nothing;
  insert into meta_ads_log (agent_id, kind, ok, detail) values (p_agent, 'campaign_saved', true, p_name || ' · ' || p_campaign || coalesce(' · ad set ' || p_adset, ''));
end; $$;

-- A swap's new ad delivers: the old run stops (why = the swap's reason), the new run is live, the campaign points at it.
create or replace function public.meta_swap_done(p_swap bigint, p_old_ad text) returns void language plpgsql security definer set search_path = public as $$
declare w meta_swaps;
begin
  select * into w from meta_swaps where id = p_swap for update;
  update creative_runs set stopped_at = now(), stop_reason = case w.reason when 'loser' then 'loser' when 'tired' then 'tired' else 'retired' end
   where ad_id = p_old_ad and stopped_at is null;
  update creative_runs set delivering_at = coalesce(delivering_at, now()) where ad_id = w.new_ad_id;
  update meta_campaigns set live_ad_id = w.new_ad_id, live_creative_id = w.to_creative where agent_id = w.agent_id;
  update meta_swaps set status = 'done', done_at = now(), error = null where id = p_swap;
end; $$;

create or replace function public.meta_swap_failed_run(p_swap bigint) returns void language sql security definer set search_path = public as $$
  update creative_runs set stopped_at = now(), stop_reason = 'failed'
   where ad_id = (select new_ad_id from meta_swaps where id = p_swap) and stopped_at is null
$$;

-- Swaps for the tick to work on (approved / making / waiting), with what it needs.
create or replace function public.meta_swaps_open(p_all boolean default false) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(w) || jsonb_build_object('code', p.agent_code, 'camp', to_jsonb(m)) order by w.id), '[]'::jsonb)
    from meta_swaps w join profiles p on p.id = w.agent_id left join meta_campaigns m on m.agent_id = w.agent_id
   where w.status in ('approved', 'making', 'waiting') or (p_all and w.status = 'proposed')
$$;

-- Pending Conversions API events with the lead's contact (hashed by the function before sending) and the click IDs.
create or replace function public.meta_capi_pending(p_limit int default 100) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(e) || jsonb_build_object('lead', jsonb_build_object('email', l.email, 'phone', l.phone), 'match', to_jsonb(m) - 'lead_id')
         order by e.id), '[]'::jsonb)
    from (select * from meta_capi_events where status = 'pending' order by id limit greatest(1, least(p_limit, 500))) e
    join leads l on l.id = e.lead_id left join meta_lead_match m on m.lead_id = e.lead_id
$$;

create or replace function public.meta_capi_done(p_id bigint, p_status text, p_response text) returns void language sql security definer set search_path = public as $$
  update meta_capi_events set status = p_status, attempts = attempts + 1, response = left(p_response, 500),
         sent_at = case when p_status = 'sent' then now() else sent_at end
   where id = p_id
$$;

-- Booked leads per ad since a day (the booked index). The ad comes from the ad link's utm_content (= Meta's ad ID).
create or replace function public.meta_booked_by_ad(p_since date) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(ad, n), '{}'::jsonb) from (
    select coalesce(m.ad_id, i.ad_id) ad, count(*) n
      from leads l
      join lead_intake i on i.lead_id = l.id
      left join meta_lead_match m on m.lead_id = l.id
     where coalesce(m.ad_id, i.ad_id) is not null and l.delivered_at >= p_since
       and (l.inbound_stage in ('booked', 'met', 'sold') or l.va_outcome in ('booked', 'transferred') or l.first_call_outcome in ('booked', 'transferred')
            or l.transfer_status = 'connected')
     group by 1) x
$$;

-- ── 14. Grants ────────────────────────────────────────────────────────────────────────────────────────────────────
do $$
declare f text;
begin
  foreach f in array array['public.meta_ads_alert(text, text, text, text, jsonb)', 'public.meta_ads_kick(text)',
    'public.leads_meta_stage()', 'public.meta_stage_of(public.leads, public.leads)', 'public.meta_pending_controls()',
    'public.meta_campaign_saved(uuid, text, text, text)', 'public.meta_swap_done(bigint, text)', 'public.meta_swap_failed_run(bigint)',
    'public.meta_swaps_open(boolean)', 'public.meta_capi_pending(integer)', 'public.meta_capi_done(bigint, text, text)',
    'public.meta_booked_by_ad(date)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array['public.admin_meta_ads()', 'public.admin_meta_settings_save(jsonb)', 'public.admin_meta_live_set(boolean)',
    'public.admin_creative_save(jsonb)', 'public.admin_creative_status(uuid, text)', 'public.admin_swap_decide(bigint, boolean)',
    'public.admin_meta_retry(uuid)', 'public.my_lead_results()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
