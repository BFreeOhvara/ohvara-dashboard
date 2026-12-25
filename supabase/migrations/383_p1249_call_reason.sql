-- 383_p1249_call_reason.sql — P1249: why they called, the policy being replaced, and the 10-second quick log.
--
--   * Call sheet answers added (all in call_sheets.info, none of them health): call_for (the reason, a pick list), replacing
--     (yes or no), old_carrier, old_number, old_plan (cancel, keep, undecided), effective (the new policy's effective date).
--     ended and back: how the call ended, as Athena heard it. Nothing happens until the agent taps Save.
--   * call_sheet_save takes "end" { reason, back?, k }: the quick log. Who called and how it ended in one trip, so it works
--     with no internet. The same agent, phone and first name again = the same record; every call goes in call_sheets.log.
--   * Two more endings: 'no' (Not interested) and 'helped' (Got their answer, which never touches the lead).
--   * What's working also splits by call_for.
--   * Kept: call_for stays for What's working, like the lead type and source (a pick list, nothing about the person). Every
--     other new answer and the log go with the rest of the sheet: 30 days, 90 days, or at once for a wrong number.
--   * Who can see what, the private number guard and the erase dates are unchanged. old_number follows the rule the policy
--     number on Sold already has: a long number is fine, anything written like a Social Security number is not.
--   * On where call sheets are already on (the test team). Undo: supabase/undo/383_undo.sql.

do $$
begin
  if position('call_sheet_private' in pg_get_functiondef('public.call_sheet_field(text,text)'::regprocedure)) = 0 then raise exception 'P1249: needs 376 first'; end if;
end $$;

alter table public.call_sheets add column if not exists log jsonb not null default '[]'::jsonb;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'call_sheets_log_list') then
    alter table public.call_sheets add constraint call_sheets_log_list check (jsonb_typeof(log) = 'array');
  end if;
end $$;
comment on column public.call_sheets.log is 'P1249: every call on this sheet that ended without a sale: { at, for, end, back }. Erased with the sheet.';

-- How a call ended, in words. The same list as REASONS and ENDS in src/lib/callSheet1241.js.
create or replace function public.call_sheet_reason(p text) returns text
language sql immutable set search_path = public as $$
  select case p when 'think' then 'Wants to think about it' when 'spouse' then 'Wants to talk it over' when 'price' then 'Price' when 'compare' then 'Comparing other offers'
    when 'covered' then 'Already covered' when 'call_dropped' then 'The call dropped' when 'busy' then 'Bad time to talk' when 'no_fit' then 'No plan fit' when 'other' then 'Another reason'
    when 'no' then 'Not interested' when 'helped' then 'Got their answer' end
$$;
revoke all on function public.call_sheet_reason(text) from public, anon, authenticated;

create or replace function public.call_sheet_log(s public.call_sheets, p_reason text, p_back timestamptz, p_k text, p_for text) returns jsonb
language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(x.g order by x.n), '[]'::jsonb) from (
    select g, n from jsonb_array_elements(s.log || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('at', now(), 'k', left(p_k, 40), 'back', p_back, 'end', call_sheet_reason(p_reason),
             'for', coalesce((select f.v from call_sheet_field('call_for', p_for) f where f.why is null and f.v <> ''), s.info ->> 'call_for'))))) with ordinality o(g, n)
     order by n desc limit 40) x
$$;
revoke all on function public.call_sheet_log(public.call_sheets, text, timestamptz, text, text) from public, anon, authenticated;

create or replace function public.call_sheet_json(s public.call_sheets) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', s.id, 'lead_id', s.lead_id, 'policy_id', s.policy_id, 'with_sheet', s.with_sheet, 'came', s.came, 'status', s.status,
           'info', s.info, 'calls', to_jsonb(s.calls), 'reason', s.reason, 'next_at', s.next_at, 'sale', s.sale, 'ref', s.ref, 'log', s.log,
           'discord', (select case when s.sale is null then null when w.id is null then 'off' when w.discord_state = 'waiting' then 'waiting' else 'on' end from (select 1) o left join team_wins w on w.id = s.win_id),
           'created_at', s.created_at, 'updated_at', s.updated_at, 'done_at', s.done_at)
$$;

create or replace function public.call_sheet_field(p_key text, p_value text, out v text, out why text)
language plpgsql immutable set search_path = public as $$
declare d text;
begin
  v := btrim(coalesce(p_value, ''), E' \t\r\n');
  if v = '' then return; end if;
  if length(v) > (case when p_key in ('notes', 'conditions', 'medicines', 'why') then 2000 else 200 end) then why := 'bad'; return; end if;
  case
    when p_key = 'phone' then
      d := regexp_replace(v, '[^0-9]', '', 'g');
      if v ~ '^[0-9]{3}[-. ][0-9]{2}[-. ][0-9]{4}$' then why := 'ssn'; elsif v !~ '^[0-9+(). -]+$' or length(d) > 11 then why := 'bad'; end if;
    when p_key in ('dob', 'ben_dob', 'effective', 'back') then
      if v !~ '^(19|20)[0-9]{2}-[0-9]{2}-[0-9]{2}$' then why := 'bad'; else
        begin if v::date > '2100-01-01' or to_char(v::date, 'YYYY-MM-DD') <> v then why := 'bad'; end if; exception when others then why := 'bad'; end;
      end if;
    when p_key = 'state' then v := upper(v); if v !~ '^[A-Z]{2}$' then why := 'bad'; end if;
    when p_key = 'zip' then if v !~ '^[0-9]{1,5}(-[0-9]{0,4})?$' then why := case when call_sheet_private(v) is not null then call_sheet_private(v) else 'bad' end; end if;
    when p_key = 'draft_day' then if v !~ '^([1-9]|[12][0-9]|3[01])$' then why := 'bad'; end if;
    when p_key = 'tobacco' then if v not in ('yes', 'no', 'quit') then why := 'bad'; end if;
    when p_key = 'lead_type' then
      if v not in ('mortgage_protection', 'final_expense', 'iul', 'truckers', 'veterans', 'term_life', 'general_life', 'policy_help', 'policy_review') then why := 'bad'; end if;
    when p_key = 'source' then
      if v not in ('ohvara', 'facebook', 'google', 'bought', 'mail', 'tv', 'referral', 'own', 'other') then why := 'bad'; end if;
    when p_key = 'call_for' then
      if v not in ('cash_out', 'surrender', 'new_quote', 'beneficiary', 'death_claim', 'payment', 'cancel', 'questions', 'other') then why := 'bad'; end if;
    when p_key = 'replacing' then if v not in ('yes', 'no') then why := 'bad'; end if;
    when p_key = 'old_plan' then if v not in ('cancel', 'keep', 'undecided') then why := 'bad'; end if;
    when p_key = 'ended' then if v !~ '^[a-z_]{2,20}$' then why := 'bad'; end if;
    when p_key = 'old_number' then                                           -- a policy number: like the one on Sold, a run of digits is fine
      if v ~ '(^|[^0-9])[0-9]{3}[-. ]+[0-9]{2}[-. ]+[0-9]{4}([^0-9]|$)' then why := 'ssn';
      elsif length(v) > 40 then why := 'bad';
      elsif v ~* '(ssn|social|routing|account|acct|bank|checking|savings|driver|licen)' then why := call_sheet_private(v); end if;
    when p_key = 'email' then if v ~ '\s' then why := 'bad'; end if;
    else why := call_sheet_private(v);
  end case;
end; $$;

create or replace function public.call_sheet_save(p_id uuid, p_patch jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare quick boolean := jsonb_typeof(p_patch -> 'end') = 'object'; was boolean := false; e jsonb := p_patch -> 'end'; back_ timestamptz; said text; me uuid := call_sheet_me(); s call_sheets; ph text; i_ jsonb := p_patch -> 'info'; k text; val text; f record; refused jsonb := '{}'::jsonb; nw jsonb; h jsonb; lid uuid; ws uuid; at_ timestamptz;
  info_keys constant text[] := array['name', 'phone', 'email', 'address', 'city', 'state', 'zip', 'dob', 'birth_place', 'job', 'income', 'ben_name', 'ben_rel', 'ben_dob', 'draft_day', 'budget', 'lead_type', 'source',
    'call_for', 'replacing', 'old_carrier', 'old_number', 'old_plan', 'effective', 'ended', 'back'];
  health_keys constant text[] := array['height', 'weight', 'tobacco', 'conditions', 'medicines', 'doctor', 'why', 'notes'];
begin
  if p_id is null or jsonb_typeof(coalesce(p_patch, 'null')) <> 'object' or length(p_patch::text) > 40000 then raise exception 'Nothing to save' using errcode = '22023'; end if;
  if p_patch ->> 'lead_id' ~ '^[0-9a-f-]{36}$' then lid := (p_patch ->> 'lead_id')::uuid; end if;
  if p_patch ->> 'with_sheet' ~ '^[0-9a-f-]{36}$' then ws := (p_patch ->> 'with_sheet')::uuid; end if;
  if lid is not null and not exists (select 1 from leads where id = lid and assigned_rep_id = me and lead_type <> 'cancellation') then
    raise exception 'That lead isn''t yours' using errcode = '42501';
  end if;
  if ws is not null and not exists (select 1 from call_sheets where id = ws and agent_id = me) then ws := null; end if;
  perform pg_advisory_xact_lock(hashtextextended('call_sheet:' || me::text, 0));
  select * into s from call_sheets where id = p_id for update;
  if s.id is not null and s.agent_id <> me then raise exception 'That call sheet isn''t yours' using errcode = '42501'; end if;
  if s.id is null and lid is not null and ws is null then                    -- the same person again: one sheet, not two
    select * into s from call_sheets x where x.agent_id = me and x.lead_id = lid and x.status <> 'wrong' and x.erased_at is null and x.with_sheet is null
     order by x.updated_at desc limit 1 for update;
  end if;
  if s.id is null and quick and ws is null and i_ ->> 'phone' ~ '^[0-9+(). -]+$' then   -- P1249: a quick log for someone already logged: the same record
    ph := sms_e164(i_ ->> 'phone');
    select * into s from call_sheets x where ph is not null and x.agent_id = me and x.phone = ph and x.status <> 'wrong' and x.erased_at is null and x.with_sheet is null
       and (coalesce(btrim(x.info ->> 'name'), '') = '' or coalesce(btrim(i_ ->> 'name'), '') = ''
            or lower(split_part(btrim(x.info ->> 'name'), ' ', 1)) = lower(split_part(btrim(i_ ->> 'name'), ' ', 1)))      -- a husband and wife can share a phone
     order by (x.status <> 'sold') desc, x.updated_at desc limit 1 for update;
    was := s.id is not null;
  end if;
  if quick and s.id is not null and exists (select 1 from jsonb_array_elements(s.log) g where g ->> 'k' = e ->> 'k') then      -- sent twice
    return call_sheet_json(s) || jsonb_build_object('refused', '{}'::jsonb, 'known', null, 'joined', was);
  end if;
  if was and s.status = 'sold' then i_ := '{}'::jsonb;                       -- what sold it stays as it was; this call goes in the log
  elsif was and coalesce(btrim(s.info ->> 'name'), '') <> '' then i_ := i_ - 'name'; end if;
  if s.id is null then
    if (select count(*) from call_sheets where agent_id = me and created_at > now() - interval '1 day') >= 400 then
      raise exception 'That''s a lot of call sheets for one day. Try again tomorrow' using errcode = '54000';
    end if;
    insert into call_sheets (id, agent_id, lead_id, with_sheet, ref, came) values (p_id, me, lid, ws, call_sheet_ref(),
      case when p_patch ->> 'came' in ('lead', 'dialer', 'live') then p_patch ->> 'came' else 'new' end) returning * into s;
  elsif s.status = 'wrong' or s.erased_at is not null then
    raise exception 'This call sheet was closed' using errcode = '55000', hint = 'closed';
  end if;

  nw := s.info;
  if jsonb_typeof(i_) = 'object' then
    for k, val in select * from jsonb_each_text(i_) loop
      if not k = any (info_keys) then continue; end if;
      select * into f from call_sheet_field(k, val);
      if f.why is not null then refused := refused || jsonb_build_object(k, f.why);
      elsif f.v = '' then nw := nw - k; else nw := nw || jsonb_build_object(k, f.v); end if;
    end loop;
  end if;
  if jsonb_typeof(p_patch -> 'health') = 'object' then
    h := coalesce((select data from call_sheet_health where sheet_id = s.id), '{}'::jsonb);
    for k, val in select * from jsonb_each_text(p_patch -> 'health') loop
      if not k = any (health_keys) then continue; end if;
      select * into f from call_sheet_field(k, val);
      if f.why is not null then refused := refused || jsonb_build_object(k, f.why);
      elsif f.v = '' then h := h - k; else h := h || jsonb_build_object(k, f.v); end if;
    end loop;
    insert into call_sheet_health (sheet_id, data) values (s.id, h) on conflict (sheet_id) do update set data = excluded.data, updated_at = now();
  end if;
  begin at_ := least((p_patch ->> 'call')::timestamptz, now()); exception when others then at_ := null; end;
  if at_ < now() - interval '3 days' then at_ := null; end if;
  update call_sheets set info = nw, phone = sms_e164(nw ->> 'phone'), lead_id = coalesce(lead_id, lid), updated_at = now(),
         calls = case when at_ is not null and (cardinality(calls) = 0 or at_ > calls[cardinality(calls)] + interval '30 minutes') and cardinality(calls) < 100
                      then calls || at_ else calls end,
         status = case when at_ is not null and status = 'not_sold' and at_ > coalesce(done_at, at_) + interval '30 minutes' then 'open' else status end
   where id = s.id returning * into s;
  -- P1249: the quick log's ending, in the same trip, so it also works with no internet and sends itself later.
  if quick then
    begin back_ := (e ->> 'back')::timestamptz; exception when others then back_ := null; end;
    if back_ <= now() then back_ := now() + interval '15 minutes'; end if;   -- it waited for the internet past the time they picked
    if s.status = 'sold' then
      said := case when back_ is not null then 'This one is already marked Sold, so no call back was set' end;
      update call_sheets set log = call_sheet_log(s, e ->> 'reason', null, e ->> 'k', p_patch #>> '{info,call_for}') where id = s.id returning * into s;
    else
      begin
        perform call_sheet_not_sold(s.id, e ->> 'reason', back_);
      exception when others then                                             -- the lead said no (still being called by the team, say): the log is kept, and they're told
        if sqlstate = '22023' then raise; end if;
        said := sqlerrm;
        update call_sheets set status = 'not_sold', reason = call_sheet_reason(e ->> 'reason'), next_at = null, done_at = now(), log = call_sheet_log(s, e ->> 'reason', null, null, null) where id = s.id;
      end;
      update call_sheets set log = jsonb_set(log, array[(jsonb_array_length(log) - 1)::text, 'k'], to_jsonb(left(e ->> 'k', 40))) where id = s.id and e ->> 'k' is not null and jsonb_array_length(log) > 0;
      select * into s from call_sheets where id = s.id;
    end if;
  end if;
  return call_sheet_json(s) || jsonb_build_object('refused', refused, 'joined', was, 'said', said,
    'known', case when s.lead_id is null and s.with_sheet is null then call_sheet_known(me, s.phone) end);
end; $$;

create or replace function public.call_sheet_not_sold(p_id uuid, p_reason text, p_next_at timestamptz default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare s call_sheets := call_sheet_mine(p_id); lid uuid; l record; words text;
begin
  if s.status = 'sold' then raise exception 'This one is already marked Sold' using errcode = '55000'; end if;
  words := call_sheet_reason(p_reason);
  if words is null then raise exception 'Pick a reason' using errcode = '22023', hint = 'reason'; end if;
  if p_next_at is not null and (p_next_at <= now() or p_next_at > now() + interval '2 years') then raise exception 'Pick a follow up date in the future' using errcode = '22023', hint = 'next'; end if;
  if p_reason = 'helped' and p_next_at is null then                          -- P1249: they only needed an answer. Nothing about the lead or a follow up already set changes
    update call_sheets set status = 'not_sold', reason = words, next_at = case when next_at > now() then next_at end, done_at = now(), updated_at = now(),
           info = info - 'ended' - 'back', log = call_sheet_log(s, p_reason, null, null, null) where id = s.id returning * into s;
    return call_sheet_json(s);
  end if;
  lid := call_sheet_lead(s, false);
  select outcome, inbound_stage into l from leads where id = lid;
  if p_next_at is not null then
    if lid is null or l.outcome in ('sold', 'not_interested') or l.inbound_stage in ('sold', 'lost') then
      s.lead_id := null; lid := call_sheet_lead(s, true); perform set_inbound_outcome(lid, 'follow_up', words, p_next_at);
    elsif l.outcome = 'follow_up' or l.inbound_stage = 'follow_up' then                                             -- talked again, still a follow up: a new day
      update leads set follow_up_at = p_next_at, outcome_at = now(), outcome_by = auth.uid() where id = lid;
      insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_id, actor_name, actor_role)
      select lid, s.agent_id, 'outcome', 'Follow up', jsonb_build_object('outcome', 'follow_up', 'from_stage', 'follow_up', 'note', words, 'follow_up_at', p_next_at),
             p.id, coalesce(nullif(btrim(p.full_name), ''), 'Unknown'), p.role::text from profiles p where p.id = auth.uid();
    else perform set_inbound_outcome(lid, 'follow_up', words, p_next_at); end if;
  elsif lid is not null and not (coalesce(l.outcome, '') in ('sold', 'not_interested') or coalesce(l.inbound_stage, '') in ('sold', 'lost')) then
    perform set_inbound_outcome(lid, 'not_interested', null, null, words);
  end if;                                                                     -- nobody to follow up and no lead: only the sheet says so
  update call_sheets set status = 'not_sold', reason = words, next_at = p_next_at, lead_id = lid, done_at = now(), updated_at = now(),
         info = info - 'ended' - 'back', log = call_sheet_log(s, p_reason, p_next_at, null, null) where id = s.id returning * into s;
  return call_sheet_json(s);
end; $$;

create or replace function public.call_sheet_erase(p_id uuid) returns void
language sql volatile security definer set search_path = public as $$
  delete from call_sheet_health where sheet_id = p_id;
  update call_sheets set info = coalesce((select jsonb_object_agg(key, value) from jsonb_each(info) where key in ('lead_type', 'source', 'call_for')), '{}'::jsonb),
         phone = null, log = '[]'::jsonb, sale = case when sale is not null then jsonb_strip_nulls(jsonb_build_object('ap', sale -> 'ap')) end, erased_at = now() where id = p_id;
$$;

create or replace function public.call_sheet_stats(p_days int default 90) returns jsonb
language sql stable security definer set search_path = public as $$
  with me as (select call_sheet_me() id), since as (select now() - make_interval(days => greatest(1, least(coalesce(p_days, 90), 730))) t),
  x as (
    select coalesce(s.info ->> 'lead_type', l.lead_type) lt, coalesce(nullif(s.info ->> 'source', 'ohvara'), case l.lead_source when 'meta' then 'facebook' else l.lead_source end, s.info ->> 'source') src,
           s.info ->> 'call_for' cf, s.status = 'sold' sold, case when s.status = 'sold' then coalesce(l.sale_ap, c.sale_ap, (s.sale ->> 'ap')::numeric) end ap
      from call_sheets s join me on me.id = s.agent_id cross join since left join leads l on l.id = s.lead_id left join policies c on c.id = s.policy_id
     where s.status <> 'wrong' and coalesce(s.done_at, s.created_at) >= since.t
    union all
    select l.lead_type, case l.lead_source when 'meta' then 'facebook' else l.lead_source end, null::text, l.outcome = 'sold', case when l.outcome = 'sold' then l.sale_ap end
      from leads l join me on me.id = l.assigned_rep_id cross join since
     where l.outcome is not null and l.lead_type <> 'cancellation' and coalesce(l.outcome_at, l.created_at) >= since.t
       and not exists (select 1 from call_sheets s where s.lead_id = l.id and s.agent_id = me.id and s.status <> 'wrong')),
  g as (select lt, src, cf, count(*) talked, count(*) filter (where sold) sales, coalesce(sum(ap), 0) ap from x group by lt, src, cf)
  select jsonb_build_object('days', (select extract(day from now() - t)::int from since),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('lead_type', lt, 'source', src, 'call_for', cf, 'talked', talked, 'sales', sales, 'ap', ap) order by sales desc, talked desc, lt, src, cf) from g), '[]'::jsonb))
$$;
