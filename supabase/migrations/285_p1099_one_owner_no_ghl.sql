-- 285 — P1099 (Nov 29): one owner, no GoHighLevel.
--
-- Jordan is out of Ohvara. Brayden is the only owner, so the profit is no longer split:
--   1. app_settings.owner_split_pct goes (it was Brayden's share of a 50/50 split; the owner now gets 100%).
--      The live-switch guard is re-made without it; owner_payouts_on and show_sample_data stay guarded.
-- GoHighLevel is no longer part of Ohvara (Ohvara builds its own texting, P1100). The bridge never went live
-- (ghl_settings.enabled was always false, ghl_outbox empty), and its functions now answer 410:
--   2. The three triggers that queued leads, no-shows and opt-outs for GoHighLevel are dropped (dead: they only
--      wrote to ghl_outbox, and only when ghl_enabled()). The ghl_* tables and functions stay; nothing is deleted.
--
-- Jordan's account itself is deleted through the auth admin API (not here): no data rows referenced it.

begin;

-- 1. One owner: no split ─────────────────────────────────────────────────────────────────────────────────────────
drop trigger if exists app_settings_live_guard on public.app_settings;
alter table public.app_settings drop constraint if exists app_settings_owner_split_pct_check;
alter table public.app_settings drop column if exists owner_split_pct;
create trigger app_settings_live_guard before update on public.app_settings
  for each row execute function live_flags_guard('show_sample_data', 'owner_payouts_on');

-- 2. GoHighLevel out: stop queueing for the retired bridge ─────────────────────────────────────────────────────────
drop trigger if exists leads_ghl_enqueue on public.leads;
drop trigger if exists inbound_events_ghl_no_show on public.inbound_events;
drop trigger if exists sms_opt_outs_ghl on public.sms_opt_outs;

comment on table public.ghl_settings is 'Retired P1099 (Nov 29): GoHighLevel is no longer part of Ohvara. Kept for history; nothing reads or writes it.';
comment on table public.ghl_outbox is 'Retired P1099 (Nov 29): the GoHighLevel bridge is gone; nothing queues here any more.';

commit;
