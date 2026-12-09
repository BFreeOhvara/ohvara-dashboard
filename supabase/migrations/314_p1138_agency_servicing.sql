-- Migration 314: agency Servicing price drop (Prompt 1138, Brayden Dec 9)
--
-- In plain words:
--   * Agency Servicing goes from $449 to $429 a month for the first 100 clients, and from $299 to $249 for each extra
--     100 clients. Public ($499 + $299) and our own team ($399 flat) don't change. Nothing else changes.
--   * The price lives in the one agency_settings row (308). billing_book_for / agency_team_book read that row at bill
--     time, so agents already on an agency get the new price from their next bill. No refund, no proration.
--   * The column defaults move too, so a fresh database seeds the same prices.
--   * Admin can still change these in Admin › Agents › Agencies (admin_agency_settings_save); this only sets them once.
--
-- NOT APPLIED until Brayden says yes.

begin;

alter table public.agency_settings alter column servicing_cents set default 42900;
alter table public.agency_settings alter column servicing_step_cents set default 24900;

update public.agency_settings
   set servicing_cents = 42900, servicing_step_cents = 24900, updated_at = now()
 where id;

commit;
