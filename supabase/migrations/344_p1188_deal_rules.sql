-- 344_p1188_deal_rules — Brayden's deal rules (Dec 17): the bot tracks AP, carrier and DRAFT DATE (not product) and only
-- counts approved deals (it reads that from the post; nothing here changes what counts).
--   * team_wins.draft_date: the date the policy drafts (a date in the post, or the post day for IMM). Null for old rows.
--   * team_win_sync takes {carrier, ap, draft} per deal and treats a new draft date as a change (Discord line edited).
--   * team_win_json returns 'draft'.
--   * team_win_label(team, sender): the name Discord shows for a sender (agent "First L." / leader-set name / WhatsApp
--     name), so the leaders' "Needs a draft date" message names them the same way. Service role only.
-- Re-runnable. No data change.

begin;

alter table public.team_wins add column if not exists draft_date date;

create or replace function public.team_win_json(w team_wins) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', w.id, 'msg', w.source_msg_id,
           'name', coalesce((select team_short_name(p.full_name) from profiles p where p.id = a.agent),
                            (select team_sender_label(s, true) from team_wa_senders s where s.team_id = w.team_id and s.sender_key = w.sender_key),
                            'Someone'),
           'matched', a.agent is not null, 'carrier', w.carrier, 'product', w.product, 'ap', w.ap, 'draft', w.draft_date,
           'posted_at', w.posted_at, 'discord_message_id', w.discord_message_id, 'discord_state', w.discord_state,
           'deleted', w.deleted_at is not null)
    from (select team_sender_agent(w.team_id, w.sender_key) agent) a
$$;

-- One WhatsApp post → its deals (p_deals: [{carrier, ap, draft}] (product still accepted), [] = not a deal any more). The sender is tracked
-- by number from their first deal. Idempotent: the same post again changes nothing; an edit updates the deals and drops
-- any it no longer has. Returns each deal's state for Discord: 'new' (post it), 'changed' (edit it), 'same', 'gone'
-- (delete it), 'deleted' (a leader removed it: leave it).
create or replace function public.team_win_sync(p_team uuid, p_msg text, p_sender text, p_sender_name text,
                                                p_posted_at timestamptz, p_deals jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare tid uuid := team_bot_team(p_team); d jsonb; i int := 0; mid text; old team_wins; nw team_wins;
        st text; out jsonb := '[]'::jsonb; nm text := left(nullif(btrim(p_sender_name), ''), 60);
        car text; prod text; amt numeric; dr date; at timestamptz := coalesce(p_posted_at, now());
begin
  if tid is null then raise exception 'No team' using errcode = 'P0001'; end if;
  if coalesce(btrim(p_msg), '') = '' or coalesce(btrim(p_sender), '') = '' or length(p_sender) > 80 then
    raise exception 'Message and sender required' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_deals, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_deals, '[]'::jsonb)) > 10 then
    raise exception 'Deals must be a list of at most 10' using errcode = '22023';
  end if;

  if jsonb_array_length(coalesce(p_deals, '[]'::jsonb)) > 0 then
    insert into team_wa_senders (team_id, sender_key, wa_name, first_at, last_at) values (tid, p_sender, nm, at, at)
    on conflict (team_id, sender_key) do update
      set wa_name = coalesce(excluded.wa_name, team_wa_senders.wa_name),
          first_at = least(team_wa_senders.first_at, excluded.first_at), last_at = greatest(team_wa_senders.last_at, excluded.last_at);
  end if;

  for d in select value from jsonb_array_elements(coalesce(p_deals, '[]'::jsonb)) loop
    i := i + 1; mid := p_msg || '#' || i;
    car := left(nullif(btrim(d->>'carrier'), ''), 60); prod := left(nullif(btrim(d->>'product'), ''), 60);
    dr := case when (d->>'draft') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then (d->>'draft')::date end;
    amt := case when (d->>'ap') ~ '^[0-9]+(\.[0-9]+)?$' and (d->>'ap')::numeric > 0 and (d->>'ap')::numeric < 1000000
                then round((d->>'ap')::numeric, 2) end;
    select * into old from team_wins where source = 'whatsapp' and source_msg_id = mid for update;
    if old.id is null then
      insert into team_wins (team_id, source_msg_id, sender_key, sender_name, carrier, product, ap, draft_date, posted_at)
      values (tid, mid, p_sender, nm, car, prod, amt, dr, at) returning * into nw;
      st := 'new';
    elsif old.deleted_at is not null and old.deleted_why in ('leader', 'admin') then
      nw := old; st := 'deleted';                     -- a leader removed it: an edit never brings it back
    elsif old.deleted_at is null and old.carrier is not distinct from car and old.product is not distinct from prod and old.ap is not distinct from amt
          and old.draft_date is not distinct from dr then
      nw := old; st := 'same';
    else
      update team_wins set carrier = car, product = prod, ap = amt, draft_date = dr, sender_name = coalesce(nm, sender_name),
                           deleted_at = null, deleted_by = null, deleted_why = null, updated_at = now()
       where id = old.id returning * into nw;
      st := case when old.deleted_at is null then 'changed' else 'new' end;
      if st = 'new' and nw.discord_state = 'gone' then
        update team_wins set discord_state = 'pending', discord_message_id = null where id = nw.id returning * into nw;
      end if;
    end if;
    out := out || jsonb_build_array(team_win_json(nw) || jsonb_build_object('state', st));
  end loop;

  -- deals the post no longer has (edited down, or not a deal any more)
  for old in select * from team_wins where source = 'whatsapp' and deleted_at is null
                and left(source_msg_id, length(p_msg) + 1) = p_msg || '#'
                and substr(source_msg_id, length(p_msg) + 2) ~ '^[0-9]{1,3}$'
                and substr(source_msg_id, length(p_msg) + 2)::int > i loop
    update team_wins set deleted_at = now(), deleted_why = 'edited', updated_at = now() where id = old.id returning * into nw;
    out := out || jsonb_build_array(team_win_json(nw) || jsonb_build_object('state', 'gone'));
  end loop;
  return out;
end; $$;

create or replace function public.team_win_label(p_team uuid, p_sender text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select team_short_name(p.full_name) from profiles p where p.id = team_sender_agent(team_bot_team(p_team), p_sender)),
                  (select team_sender_label(s, true) from team_wa_senders s where s.team_id = team_bot_team(p_team) and s.sender_key = p_sender))
$$;

revoke all on function public.team_win_json(public.team_wins) from public, anon, authenticated;
grant execute on function public.team_win_json(public.team_wins) to service_role;
revoke all on function public.team_win_sync(uuid, text, text, text, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.team_win_sync(uuid, text, text, text, timestamptz, jsonb) to service_role;
revoke all on function public.team_win_label(uuid, text) from public, anon, authenticated;
grant execute on function public.team_win_label(uuid, text) to service_role;

commit;
