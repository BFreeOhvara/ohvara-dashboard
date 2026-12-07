-- 306_p1130_one_campaign — P1130 Part A: one campaign for many uploads.
--
-- Brayden (Dec 6): "let's say they have 5 lead bundles... they have to start 5 separate text campaigns, or they could
-- just start one larger one. That would be easier."
--
-- 1. Upload can go INTO a running campaign of the same lead type (reactivation_create gets p_into). Default in the
--    portal: the newest running campaign of that type. Adding needs no new card check: the campaign already passed it.
-- 2. Merge: two or more campaigns of the same type become one (reactivation_merge). Everyone keeps their place in the
--    text sequence (txt_step / txt_started_at / txt_next_at move with them, the contact id does not change, so the
--    outbox dedupe key 'rx:<contact>:d<day>' still stops a second copy of any text). A phone in more than one of them
--    keeps the row that is furthest along; the other copy is removed (removed_reason 'duplicate'). The emptied lists
--    become status 'merged' (merged_into points at the survivor) and drop off the agent's list.
-- 3. Dedupe by phone across ALL of that agent's campaigns on every upload (counted as duplicates: "12 duplicates
--    skipped"). Before: only repeats inside the same file.
--
-- NOT APPLIED until Brayden says yes.

begin;

-- ── Columns and checks ──────────────────────────────────────────────────────────────────────────────────────────
alter table public.reactivation_lists drop constraint if exists reactivation_lists_status_check;
alter table public.reactivation_lists add constraint reactivation_lists_status_check check (status in
  ('draft', 'waiting_payment', 'payment_failed', 'waiting_scrub', 'working', 'paused', 'done', 'cancelled', 'merged'));
alter table public.reactivation_lists
  add column if not exists merged_into uuid references public.reactivation_lists(id) on delete set null,
  add column if not exists merged_at   timestamptz;

alter table public.reactivation_contacts drop constraint if exists reactivation_contacts_removed_reason_check;
alter table public.reactivation_contacts add constraint reactivation_contacts_removed_reason_check
  check (removed_reason in ('national_dnc', 'litigator', 'dnc', 'list_cancelled', 'duplicate'));

-- One phone per agent across live campaigns is what the code keeps; this index makes the check fast.
create index if not exists reactivation_contacts_agent_phone_idx on public.reactivation_contacts (agent_id, phone) where status <> 'removed';

-- ── 1 + 3. Upload: new campaign or into a running one; dedupe across all of the agent's campaigns ──────────────────
drop function if exists public.reactivation_create(text, jsonb, boolean, text, text);
create or replace function public.reactivation_create(p_name text, p_rows jsonb, p_attest boolean, p_attest_version text default 'p1100-draft'::text,
                                                      p_lead_type text default 'mortgage_protection'::text, p_into uuid default null)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare
  me uuid := auth.uid(); s reactivation_settings; lic text[]; lid uuid; x jsonb; ph text; st text; lim jsonb; room int; tgt reactivation_lists;
  seen text[] := '{}'; rm jsonb := jsonb_build_object('bad_number', 0, 'duplicate', 0, 'existing', 0, 'unlicensed', 0, 'dnc', 0, 'over_limit', 0);
  kept int := 0; why text; d dnc_numbers; dup boolean; ndup int := 0; lt text := coalesce(nullif(p_lead_type, ''), 'mortgage_protection');
  k text;
begin
  if me is null or (select role::text from profiles where id = me) is distinct from 'agent' then
    raise exception 'Agents only' using errcode = '42501';
  end if;
  if not coalesce(p_attest, false) then raise exception 'Tick the line about the list first' using hint = 'attest'; end if;
  if p_into is not null then
    select * into tgt from reactivation_lists where id = p_into for update;
    if tgt.id is null or tgt.agent_id is distinct from me then raise exception 'No such campaign' using errcode = '42501'; end if;
    if tgt.status not in ('draft', 'working') then
      raise exception 'That campaign isn''t running. Start a new one instead.' using hint = 'not_running';
    end if;
    lt := tgt.lead_type;  -- same lead type only: the campaign's type wins
    if coalesce(nullif(p_lead_type, ''), lt) <> lt then
      raise exception 'That campaign is for another lead type.' using hint = 'lead_type';
    end if;
  end if;
  if not exists (select 1 from upload_lead_types where key = lt) then
    raise exception 'Pick a lead type' using hint = 'lead_type';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'The list is empty' using hint = 'empty'; end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception 'Up to 5,000 people per list' using hint = 'too_many'; end if;
  s := reactivation_settings_for(me);
  if exists (select 1 from reactivation_deliveries where agent_id = me and status = 'failed') then
    raise exception 'Update your card first: a $% charge didn''t go through.', s.delivered_cents / 100
      using hint = 'card_owed';
  end if;
  lim := reactivation_limits(me);
  room := (lim ->> 'room')::int;
  if room <= 0 then
    raise exception 'You can have up to % people in campaigns until % appointments are paid.', lim ->> 'max_callable', s.new_until_paid
      using hint = 'over_limit';
  end if;
  lic := coalesce((select coalesce(licensed_states, states) from agent_lead_settings where agent_id = me), '{}');
  if tgt.id is null then
    insert into reactivation_lists (agent_id, name, status, uploaded, price_cents_each, attest_text, attest_version, attested_at, model, lead_type)
    values (me, left(coalesce(nullif(trim(p_name), ''), 'Old leads'), 120), 'draft', jsonb_array_length(p_rows), s.delivered_cents,
            case when s.channel = 'text'
                 then 'These people asked to be contacted about life insurance, and they agreed to be contacted by phone and text. I have the right to have Kinward Protection text them for me, and I’m responsible for this list.'
                 else 'These people asked to be contacted about life insurance, and I have the right to have them contacted by phone. I’m responsible for this list.' end,
            left(coalesce(p_attest_version, 'p1100-draft'), 40), now(), 'per_delivered', lt)
    returning id into lid;
  else
    lid := tgt.id;
  end if;
  for x in select * from jsonb_array_elements(p_rows) loop
    ph := reactivation_phone(x ->> 'phone');
    st := upper(trim(coalesce(x ->> 'state', '')));
    why := null;
    if ph is null then why := 'bad_number';
    elsif ph = any(seen) then why := 'duplicate';
    -- P1130: already in one of this agent's campaigns (any list not thrown away) → a duplicate, skipped.
    elsif exists (select 1 from reactivation_contacts c join reactivation_lists l on l.id = c.list_id
                   where c.agent_id = me and c.phone = ph and c.status <> 'removed' and l.status not in ('cancelled', 'merged')) then why := 'duplicate';
    elsif exists (select 1 from leads l where l.assigned_rep_id = me and sms_e164(l.phone) = ph)
       or exists (select 1 from policies p where p.agent_id = me and sms_e164(p.client_phone) = ph) then why := 'existing';
    elsif st !~ '^[A-Z]{2}$' or not (st = any(lic)) then why := 'unlicensed';
    else
      select * into d from dnc_numbers where phone = ph;
      if sms_is_opted_out(ph) or coalesce(d.internal, false) or coalesce(d.national, false) then why := 'dnc'; end if;
    end if;
    if why is null and kept >= room then why := 'over_limit'; end if;
    if ph is not null then seen := seen || ph; end if;
    if why is not null then rm := jsonb_set(rm, array[why], to_jsonb((rm ->> why)::int + 1)); continue; end if;
    dup := exists (select 1 from reactivation_contacts c where c.phone = ph and c.agent_id <> me);
    if dup then ndup := ndup + 1; end if;
    insert into reactivation_contacts (list_id, agent_id, first_name, last_name, phone, state, age, mortgage_cents, lead_date, source, dupe,
                                       status, next_at)
    values (lid, me, left(nullif(trim(x ->> 'first'), ''), 60), left(nullif(trim(x ->> 'last'), ''), 60), ph, st,
            case when (x ->> 'age') ~ '^\d{1,3}$' and (x ->> 'age')::int between 18 and 110 then (x ->> 'age')::int end,
            case when (x ->> 'mortgage_cents') ~ '^\d{1,12}$' and (x ->> 'mortgage_cents')::bigint > 0 then (x ->> 'mortgage_cents')::bigint end,
            left(nullif(trim(x ->> 'lead_date'), ''), 40), left(nullif(trim(x ->> 'source'), ''), 80), dup,
            -- Into a running campaign: they join the queue now, day 0 first (same as a started list).
            case when tgt.status = 'working' then 'queued' else 'waiting_scrub' end,
            case when tgt.status = 'working' then now() end);
    kept := kept + 1;
  end loop;
  if kept = 0 then raise exception 'After cleaning, nobody is left to text.' using hint = 'empty'; end if;
  if tgt.id is null then
    update reactivation_lists set removed = rm, callable = kept, amount_cents = 0, over_limit = (rm ->> 'over_limit')::int, dupes = ndup,
           updated_at = now() where id = lid;
  else
    -- Add the counts onto the campaign's own.
    for k in select jsonb_object_keys(rm) loop
      tgt.removed := jsonb_set(coalesce(tgt.removed, '{}'::jsonb), array[k], to_jsonb(coalesce((tgt.removed ->> k)::int, 0) + (rm ->> k)::int));
    end loop;
    update reactivation_lists set uploaded = uploaded + jsonb_array_length(p_rows), callable = callable + kept, removed = tgt.removed,
           over_limit = coalesce(over_limit, 0) + (rm ->> 'over_limit')::int, dupes = coalesce(dupes, 0) + ndup,
           updated_at = now()
     where id = lid;
  end if;
  return jsonb_build_object('list_id', lid, 'added', tgt.id is not null, 'status', coalesce(tgt.status, 'draft'),
                            'uploaded', jsonb_array_length(p_rows), 'callable', kept, 'removed', rm, 'dupes', ndup,
                            'duplicates', (rm ->> 'duplicate')::int,
                            'delivered_cents', s.delivered_cents, 'amount_cents', 0, 'limits', lim, 'lead_type', lt,
                            'texts_live', (select texts_live from upload_lead_types where key = lt));
end;
$function$;
revoke all on function public.reactivation_create(text, jsonb, boolean, text, text, uuid) from public, anon;
grant execute on function public.reactivation_create(text, jsonb, boolean, text, text, uuid) to authenticated;

-- ── 2. Merge ─────────────────────────────────────────────────────────────────────────────────────────────────────
-- p_into survives (the agent picks it; the portal sends the oldest running one). Every list must be the agent's, the
-- same lead type, and draft or working (a list our team or a declined card paused can't be merged until it runs again).
-- The survivor runs if any of them ran. Returns { list_id, moved, duplicates }.
create or replace function public.reactivation_merge(p_into uuid, p_from uuid[])
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare me uuid := auth.uid(); tgt reactivation_lists; l reactivation_lists; ids uuid[]; r record; moved int := 0; dups int := 0;
        running boolean; first_start timestamptz; k text; sum_removed jsonb;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  ids := array(select distinct x from unnest(coalesce(p_from, '{}')) x where x is not null and x <> p_into);
  if cardinality(ids) = 0 then raise exception 'Pick at least two campaigns to merge' using hint = 'pick_two'; end if;
  select * into tgt from reactivation_lists where id = p_into for update;
  if tgt.id is null or tgt.agent_id is distinct from me then raise exception 'No such campaign' using errcode = '42501'; end if;
  if tgt.status not in ('draft', 'working') then raise exception 'Only running campaigns can be merged' using hint = 'not_running'; end if;
  running := tgt.status = 'working';
  first_start := tgt.started_at;
  sum_removed := coalesce(tgt.removed, '{}'::jsonb);
  for l in select * from reactivation_lists where id = any(ids) order by created_at for update loop
    if l.agent_id is distinct from me then raise exception 'No such campaign' using errcode = '42501'; end if;
    if l.lead_type <> tgt.lead_type then raise exception 'Only campaigns of the same lead type can be merged' using hint = 'lead_type'; end if;
    if l.status not in ('draft', 'working') then raise exception 'Only running campaigns can be merged' using hint = 'not_running'; end if;
    running := running or l.status = 'working';
    first_start := least(first_start, l.started_at);
    for k in select jsonb_object_keys(coalesce(l.removed, '{}'::jsonb)) loop
      sum_removed := jsonb_set(sum_removed, array[k], to_jsonb(coalesce((sum_removed ->> k)::int, 0) + coalesce((l.removed ->> k)::int, 0)));
    end loop;
  end loop;
  if cardinality(ids) <> (select count(*) from reactivation_lists where id = any(ids)) then raise exception 'No such campaign' using errcode = '42501'; end if;

  -- One row per phone across all of them: keep the one furthest along (delivered/hot/replied first, then most texts sent,
  -- then the oldest). Every other copy is removed as a duplicate (it keeps its history in its old list).
  for r in
    with pool as (
      select c.id, c.phone, c.list_id,
             row_number() over (partition by c.phone order by
               (c.status in ('booked', 'transferred', 'hot', 'link_sent', 'not_now')) desc, (c.lead_id is not null) desc,
               c.txt_step desc, c.created_at) rn
        from reactivation_contacts c
       where c.list_id = any(ids || p_into) and c.status <> 'removed')
    select id from pool where rn > 1
  loop
    update reactivation_contacts set status = 'removed', removed_reason = 'duplicate', next_at = null, txt_next_at = null, updated_at = now()
     where id = r.id;
    update sms_outbox set status = 'cancelled', failure = 'merged: duplicate' where contact_id = r.id and status = 'queued';
    dups := dups + 1;
  end loop;

  -- Everyone left moves into the survivor with their place in the sequence. A draft list's people join a running
  -- survivor's queue now (day 0 first); a running list's people join a draft survivor that then runs.
  update reactivation_contacts c set list_id = p_into,
         status = case when running and c.status = 'waiting_scrub' then 'queued' else c.status end,
         next_at = case when running and c.status = 'waiting_scrub' then now() else c.next_at end,
         updated_at = now()
   where c.list_id = any(ids) and c.status <> 'removed';
  get diagnostics moved = row_count;
  if running then
    update reactivation_contacts set status = 'queued', next_at = now(), updated_at = now()
     where list_id = p_into and status = 'waiting_scrub';
  end if;

  update reactivation_lists set status = 'merged', merged_into = p_into, merged_at = now(), updated_at = now() where id = any(ids);
  -- Lists merged into one of these earlier now point at the survivor too (one level, so its counts stay whole).
  update reactivation_lists set merged_into = p_into, updated_at = now() where merged_into = any(ids);
  update reactivation_lists t set
         status = case when running then 'working' else 'draft' end,
         started_at = case when running then coalesce(first_start, t.started_at, now()) else t.started_at end,
         paid_at = case when running then coalesce(t.paid_at, now()) else t.paid_at end,
         uploaded = t.uploaded + coalesce((select sum(uploaded) from reactivation_lists where id = any(ids)), 0),
         callable = (select count(*) from reactivation_contacts where list_id = p_into and status <> 'removed'),
         removed = jsonb_set(sum_removed, '{duplicate}', to_jsonb(coalesce((sum_removed ->> 'duplicate')::int, 0) + dups)),
         dupes = coalesce(t.dupes, 0) + coalesce((select sum(dupes) from reactivation_lists where id = any(ids)), 0),
         updated_at = now()
   where t.id = p_into;
  return jsonb_build_object('list_id', p_into, 'moved', moved, 'duplicates', dups, 'merged', cardinality(ids));
end;
$$;
revoke all on function public.reactivation_merge(uuid, uuid[]) from public, anon;
grant execute on function public.reactivation_merge(uuid, uuid[]) to authenticated;

-- ── The agent's campaigns: merged ones drop off (their people now show in the survivor) ─────────────────────────────
create or replace function public.my_reactivation_lists()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'status', l.status, 'created_at', l.created_at, 'model', l.model,
           'lead_type', l.lead_type, 'uploaded', l.uploaded, 'removed', l.removed, 'callable', l.callable, 'amount_cents', l.amount_cents,
           'price_cents_each', l.price_cents_each, 'refunded_cents', l.refunded_cents, 'paid_at', l.paid_at, 'started_at', l.started_at,
           'pause_kind', l.pause_kind, 'pause_reason', l.pause_reason, 'progress', reactivation_progress(l.id),
           'merged_count', (select count(*) from reactivation_lists m where m.merged_into = l.id),
           'delivered', (select count(*) from reactivation_deliveries d where (d.list_id = l.id or d.list_id in (select m.id from reactivation_lists m where m.merged_into = l.id)) and d.status = 'paid'),
           'charged_cents', (select coalesce(sum(d.amount_cents - d.refunded_cents), 0) from reactivation_deliveries d where (d.list_id = l.id or d.list_id in (select m.id from reactivation_lists m where m.merged_into = l.id)) and d.status in ('paid', 'refunded')),
           'owed', (select count(*) from reactivation_deliveries d where (d.list_id = l.id or d.list_id in (select m.id from reactivation_lists m where m.merged_into = l.id)) and d.status in ('failed', 'charging', 'pending')))
           order by l.created_at desc), '[]'::jsonb)
    from reactivation_lists l where l.agent_id = auth.uid() and l.status not in ('cancelled', 'merged')
$$;
revoke execute on function public.my_reactivation_lists() from public, anon;
grant execute on function public.my_reactivation_lists() to authenticated;

commit;
