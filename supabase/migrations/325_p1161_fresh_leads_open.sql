-- P1161 (Brayden, Dec 12): soft launch. The Dialer, uploaded leads and text campaigns are open to agents now; Fresh
-- leads (our own Meta ads) stay "Coming soon" until Brayden opens them after the $5 Meta test (P1144).
--   app_settings.fresh_leads_open (off)   the one switch. Admin › Ads shows it.
--   fresh_leads_open()                    anyone may read it (the sign-up page asks before sign-in finishes).
--   admin_fresh_leads_open(p_on)          admins only.
--   lead_spend_charges guard              while it's off, no new Fresh leads purchase can be started (sign-up or
--                                         Add), whatever the page shows. Agents who already have Fresh leads keep
--                                         them: their monthly and nightly charges aren't touched.

alter table public.app_settings add column if not exists fresh_leads_open boolean not null default false;
comment on column public.app_settings.fresh_leads_open is
  'P1161: off = Fresh leads shows Coming soon everywhere and can''t be bought. Brayden opens it after the Meta test (P1144).';

create or replace function public.fresh_leads_open()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select fresh_leads_open from app_settings limit 1), false)
$$;
revoke all on function public.fresh_leads_open() from public;
grant execute on function public.fresh_leads_open() to anon, authenticated, service_role;

create or replace function public.admin_fresh_leads_open(p_on boolean)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  update app_settings set fresh_leads_open = coalesce(p_on, false), updated_at = now();
  return fresh_leads_open();
end;
$$;
revoke all on function public.admin_fresh_leads_open(boolean) from public, anon;
grant execute on function public.admin_fresh_leads_open(boolean) to authenticated;

-- The guard. A sign-up or Add charge that would start Fresh leads is refused while the switch is off. Sign-up writes
-- its products in a second step (insert, then update), so both are checked; a row that already had leads is left alone.
create or replace function public.fresh_leads_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind in ('signup', 'product_add') and 'leads' = any(coalesce(new.products, '{}'::text[]))
     and (tg_op = 'INSERT' or not ('leads' = any(coalesce(old.products, '{}'::text[]))))
     and not fresh_leads_open() then
    raise exception 'Fresh leads are coming soon. Nothing was charged.' using errcode = 'P0001', hint = 'fresh_leads_soon';
  end if;
  return new;
end;
$$;
revoke all on function public.fresh_leads_guard() from public, anon, authenticated;

drop trigger if exists fresh_leads_guard on public.lead_spend_charges;
create trigger fresh_leads_guard before insert or update of products on public.lead_spend_charges
  for each row execute function public.fresh_leads_guard();
