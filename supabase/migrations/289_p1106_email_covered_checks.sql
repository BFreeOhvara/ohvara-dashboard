-- P1106 — Skip "Still on the books?" for policies whose carrier emails are connected.
-- A carrier counts as connected for an agent once at least one notice from that carrier has come through the agent's
-- forwarding address (payment_intake_emails, anything but a set-aside non-notice). The carrier is the one the reader
-- worked out (parsed.carrier), else the carrier of the policy it matched. A policy's carrier is its new carrier on a
-- replacement (new_carrier_name), else carrier_name, as policy_servicing_status reads it. Per carrier: an agent may forward Ethos
-- and not another carrier, so only that carrier's policies stop being asked about.
--
-- Changes:
--   1. notice_carriers_for(agent): the agent's connected carriers with the last notice time (internal).
--   2. client_email_covered(policy): true when the policy's carrier is connected for its agent.
--   3. agent_check_lists: covered policies are left out (the question is kept for every other policy, unchanged).
--      agent_books_check still accepts an answer for one (a list already on screen when a first notice lands).
--   4. my_notice_carriers(): { carriers: [{name, last_notice_at}], covered: [policy ids] } for the portal: Clients
--      leaves the covered policies out of its check box, the same as agent_check_lists.
--   5. my_carrier_emails: adds 'connected' (the carriers) for the Connect carrier emails card.
-- Additive: same signatures, new functions only. RUN TESTS: supabase/tests/p1106_email_covered_checks.sql.

do $$
begin
  if to_regprocedure('public.my_carrier_emails()') is null then raise exception 'p1106 needs 284 applied first'; end if;
  if to_regprocedure('public.agent_check_lists(date)') is null then raise exception 'p1106 needs 246 applied first'; end if;
end $$;

-- ── 1 + 2. Connected carriers ───────────────────────────────────────────────
create or replace function public.notice_carriers_for(p_agent uuid)
returns table (carrier text, last_notice_at timestamptz) language sql stable
set search_path = public as $$
  select min(x.name) as carrier, max(x.at) as last_notice_at
    from (select btrim(coalesce(nullif(btrim(e.parsed->>'carrier'), ''), p.new_carrier_name, p.carrier_name)) as name, e.received_at as at
            from payment_intake_emails e left join policies p on p.id = e.policy_id
           where e.agent_id = p_agent and e.status <> 'not_a_notice') x
   where coalesce(x.name, '') <> ''
   group by lower(x.name)
$$;
revoke all on function public.notice_carriers_for(uuid) from public, anon, authenticated;

create or replace function public.client_email_covered(p policies) returns boolean language sql stable
set search_path = public as $$
  select coalesce(btrim(coalesce(p.new_carrier_name, p.carrier_name)), '') <> ''
     and exists (select 1 from public.notice_carriers_for(p.agent_id) n
                  where lower(n.carrier) = lower(btrim(coalesce(p.new_carrier_name, p.carrier_name))))
$$;
revoke all on function public.client_email_covered(policies) from public, anon, authenticated;

-- ── 3. The check lists, without covered policies ────────────────────────────
create or replace function public.agent_check_lists(p_today date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_today date := coalesce(p_today, (now() at time zone 'America/Chicago')::date); v_delay int;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select check_delay_days into v_delay from book_settings limit 1;
  return coalesce((
    select jsonb_agg(jsonb_build_object('draft', d.draft, 'ask_on', d.draft + coalesce(v_delay, 3), 'day', extract(day from d.draft)::int, 'clients', d.clients) order by d.draft)
      from (select x.draft, jsonb_agg(jsonb_build_object('policy_id', x.id, 'first_name', x.client_first_name, 'last_name', x.client_last_name,
                                                          'carrier', x.carrier_name, 'monthly_premium', x.monthly_premium) order by x.client_last_name) as clients
              from (select p.*, public.client_check_due(p, v_today) as draft from policies p
                     where p.agent_id = auth.uid() and public.client_checkable(p) and not public.client_email_covered(p)) x
             where x.draft is not null group by x.draft) d), '[]'::jsonb);
end; $$;

-- ── 4. For the portal ───────────────────────────────────────────────────────
create or replace function public.my_notice_carriers() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  return jsonb_build_object(
    'carriers', coalesce((select jsonb_agg(jsonb_build_object('name', n.carrier, 'last_notice_at', n.last_notice_at) order by n.carrier)
                            from public.notice_carriers_for(auth.uid()) n), '[]'::jsonb),
    'covered', coalesce((select jsonb_agg(p.id order by p.id) from policies p
                          where p.agent_id = auth.uid() and p.archived_at is null and public.client_email_covered(p)), '[]'::jsonb));
end; $$;
revoke all on function public.my_notice_carriers() from public, anon;
grant execute on function public.my_notice_carriers() to authenticated;

-- ── 5. Connect carrier emails card: + connected ─────────────────────────────
create or replace function public.my_carrier_emails() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_addr text; a payment_intake_addresses%rowtype;
begin
  if auth.uid() is null or public.is_fulfillment() or public.is_admin() then
    raise exception 'Only an agent has a forwarding address' using errcode = '42501';
  end if;
  v_addr := public.payment_intake_address_for(auth.uid());
  select * into a from payment_intake_addresses where agent_id = auth.uid();
  return jsonb_build_object(
    'address', v_addr,
    'carriers', a.carriers,
    'suggested', coalesce((select jsonb_agg(jsonb_build_object('name', x.name, 'domain', public.carrier_notice_domain(x.name)) order by x.name)
                    from (select distinct carrier_name as name from policies
                           where agent_id = auth.uid() and archived_at is null and coalesce(carrier_name, '') <> '') x), '[]'::jsonb),
    'all', coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'domain', public.carrier_notice_domain(c.name)) order by c.is_core_carrier desc, c.name)
               from carriers c where c.is_active), '[]'::jsonb),
    'gmail', case when a.gmail_code_at > now() - interval '7 days'
                  then jsonb_build_object('code', a.gmail_code, 'link', a.gmail_link, 'at', a.gmail_code_at, 'for', a.gmail_from) end,
    'test_started_at', a.test_started_at,
    'test_ok', coalesce(a.test_started_at is not null and a.last_email_at >= a.test_started_at, false),
    'last_email_at', a.last_email_at,
    'last_notice_at', a.last_notice_at,
    'connected', public.my_notice_carriers()->'carriers',
    'recent', coalesce((select jsonb_agg(r order by r->>'at' desc) from (
                select jsonb_build_object('id', e.id, 'at', e.received_at, 'subject', e.subject, 'status', e.status,
                         'category', e.parsed->>'category',
                         'client', nullif(btrim(coalesce(p.client_first_name, '') || ' ' || coalesce(left(p.client_last_name, 1) || '.', '')), '')) r
                  from payment_intake_emails e left join policies p on p.id = e.policy_id
                 where e.agent_id = auth.uid() and e.status <> 'not_a_notice'
                 order by e.received_at desc limit 8) q), '[]'::jsonb));
end; $$;
