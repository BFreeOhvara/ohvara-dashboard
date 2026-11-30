-- P1108 — Ohvara sells mortgage protection leads only (Brayden, Nov 29). The portal no longer shows or asks for a lead
-- type; this keeps the database consistent with that so nothing breaks:
--   1. leads.coverage_type and lead_intake.coverage_type default to 'mortgage_protection' (reactivation_lists.lead_type
--      already does, 286). Existing rows are left as they are (history).
--   2. coverage_types: the other five are hidden (keys are permanent, 281 blocks deletes), Mortgage protection stays
--      Most popular. coverage_type_set() already refuses a hidden type.
--   3. agent_coverage: every agent runs mortgage protection now; a pending switch to another type is cancelled.
--   4. sms_templates: only the mortgage protection campaign (and the shared 'any' steps) stays; the other five drafts go.
--      reactivation_lists of another type move to mortgage protection so their texts still resolve (nothing has been
--      texted: sms_live is off).
-- Buying leads (P1101) stays on hold; agents only import.
begin;

alter table public.leads alter column coverage_type set default 'mortgage_protection';
alter table public.lead_intake alter column coverage_type set default 'mortgage_protection';

-- Order matters: one Most popular at a time (unique index), never hidden and Most popular together (check).
update public.coverage_types set most_popular = false, updated_at = now()
 where key <> 'mortgage_protection' and most_popular;
update public.coverage_types set most_popular = true, hidden = false, updated_at = now()
 where key = 'mortgage_protection' and (not most_popular or hidden);
update public.coverage_types set hidden = true, updated_at = now()
 where key <> 'mortgage_protection' and not hidden;

update public.agent_coverage
   set types = array['mortgage_protection'], next_types = null, next_from = null, updated_at = now()
 where types <> array['mortgage_protection'] or next_types is not null;

update public.reactivation_lists set lead_type = 'mortgage_protection' where lead_type <> 'mortgage_protection';

delete from public.sms_templates where lead_type not in ('mortgage_protection', 'any');

commit;
