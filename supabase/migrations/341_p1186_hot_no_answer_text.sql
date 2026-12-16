-- 341_p1186_hot_no_answer_text — Hot leads "No answer" texts the lead right away, and can be undone (P1186, Brayden Dec 15).
--
-- "They reply, best to get them on the phone right now. Maybe they can't answer. I want him to be able to mark no answer,
-- and then we send them a message asking if it was a bad time and have them respond."
--
--   1. sms_templates step 'missed', one per lead type (Brayden's wording, approved in the prompt). Straight quotes only,
--      so the text stays plain GSM (no curly quotes forcing a unicode text).
--   2. reactivation_hot_no_answer (was 303): one 'rx_missed' text, now if the lead's texting window is open, else at the
--      next allowed time (sms_window_next; the outbox checks the window again when it sends). No text for a do-not-text
--      contact or a blocked number. Back on the follow-up texts with the next one a day after this text (it used to be
--      a day after the click, and no text). Past the last follow-up text: no more texts after this one (it used to send
--      the booking link: one text, not two). Returns what the page needs for its toast: texted, text_at, first.
--      What the contact looked like before goes into the timeline note, for Undo.
--      No double text with the booking link (Brayden's Dec 15 test: the 15-minute "hot, not called" link went at 5:48 PM
--      and No answer came a minute later): a link still queued is cancelled and this text goes instead; a link or re-text
--      that already went in the last hour means no second text (texted = false, recent_at = when it went).
--   3. reactivation_hot_no_answer_undo (new): within 5 minutes and before they reply, puts the lead back in Hot leads
--      as it was, cancels the text if it hasn't gone, and removes the "No answer" note. It counts as called (the agent
--      did just try), so the "hot, not called" booking link doesn't fire on them a minute later.
--   4. reactivation_text_reply: a reply also cancels a queued 'rx_missed' (like the follow-up texts and the check-in).

-- ── 1. the text ─────────────────────────────────────────────────────────────────────────────────────────────────────
insert into public.sms_templates (lead_type, step, body, approved)
select lt, 'missed', 'Hey {first}, it''s Kinward Protection. Just tried calling about your ' || what
       || ' quote. Is now a bad time? Reply with a better time or "call me" and we''ll call right back.', true
  from (values ('any', 'life insurance'), ('mortgage_protection', 'mortgage protection'), ('final_expense', 'final expense'),
               ('term_life', 'term life'), ('iul', 'IUL'), ('veterans', 'life insurance'), ('truckers', 'life insurance'),
               ('general_life', 'life insurance')) v(lt, what)
on conflict (lead_type, step) do update set body = excluded.body, approved = true, updated_at = now();

-- ── 2. No answer ────────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.reactivation_hot_no_answer(p_lead uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rc reactivation_contacts; s reactivation_settings; n int; next_ text; at_ timestamptz;
        oid uuid; prev jsonb; recent timestamptz;
begin
  select c.* into rc from reactivation_contacts c join leads l on l.reactivation_id = c.id
   where l.id = p_lead and l.assigned_rep_id = me and l.reactivated_at is not null for update of c;
  if rc.id is null then raise exception 'Not your lead' using errcode = '42501'; end if;
  if rc.status <> 'hot' then raise exception 'This lead isn''t a hot lead any more' using errcode = '55000'; end if;
  select * into s from reactivation_settings where id;
  n := coalesce(cardinality(s.text_days), 0);
  prev := jsonb_build_object('status', rc.status, 'txt_state', rc.txt_state, 'txt_next_at', rc.txt_next_at,
                             'link_due_at', rc.link_due_at, 'hot_called_at', rc.hot_called_at, 'replied_at', rc.replied_at);
  if rc.txt_state = 'dnc' then
    update reactivation_contacts set status = 'stop', hot_called_at = null, updated_at = now() where id = rc.id;
    next_ := 'stopped';
  else
    update sms_outbox set status = 'cancelled', failure = 'no answer text instead'
     where contact_id = rc.id and status = 'queued' and purpose = 'rx_link';
    select max(coalesce(o.sent_at, o.claimed_at, o.created_at)) into recent from sms_outbox o
     where o.contact_id = rc.id and o.purpose in ('rx_link', 'rx_retext', 'rx_missed') and o.status in ('sending', 'sent')
       and coalesce(o.sent_at, o.claimed_at, o.created_at) > now() - interval '1 hour';
    at_ := coalesce(sms_window_next(rc.state, now()), now());
    if recent is null then oid := sms_enqueue(rc.phone, rc.state, rc.agent_id, rc.id, 1, 'rx_missed', reactivation_text_body(rc.id, 'missed'), at_,
                       'rx:' || rc.id || ':missed:' || floor(extract(epoch from now()))::bigint); end if;
    if oid is null then at_ := null; end if;
    if rc.txt_step < n then
      update reactivation_contacts set status = 'texting', txt_state = 'active', txt_next_at = coalesce(at_, now()) + interval '1 day',
             hot_called_at = null, link_due_at = null, updated_at = now()
       where id = rc.id;
      next_ := 'texts';
    else
      update reactivation_contacts set status = 'no_answer', txt_state = 'done', txt_next_at = null, hot_called_at = null,
             link_due_at = null, updated_at = now()
       where id = rc.id;
      next_ := 'done';
    end if;
  end if;
  insert into inbound_events (lead_id, agent_id, kind, label, detail, actor_name, actor_role)
  values (p_lead, me, 'note',
          case when oid is not null then 'No answer. We texted them: "Is now a bad time?"'
               when recent is not null then 'No answer. They got a text from us in the last hour, so no second text.' else 'No answer.' end,
          jsonb_build_object('reactivation', true, 'hot_no_answer', true, 'next', next_, 'text_id', oid, 'text_at', at_, 'prev', prev),
          'You', 'agent');
  perform reactivation_list_check(rc.list_id);
  return jsonb_build_object('ok', true, 'next', next_, 'texted', oid is not null, 'text_at', at_, 'recent_at', recent,
                            'first', nullif(trim(regexp_replace(coalesce(rc.first_name, ''), '[^A-Za-z'' -]', '', 'g')), ''));
end;
$$;
revoke execute on function public.reactivation_hot_no_answer(uuid) from public, anon;
grant execute on function public.reactivation_hot_no_answer(uuid) to authenticated;

-- ── 3. Undo ─────────────────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.reactivation_hot_no_answer_undo(p_lead uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); rc reactivation_contacts; ev inbound_events; p jsonb; went boolean := false;
begin
  select c.* into rc from reactivation_contacts c join leads l on l.reactivation_id = c.id
   where l.id = p_lead and l.assigned_rep_id = me and l.reactivated_at is not null for update of c;
  if rc.id is null then raise exception 'Not your lead' using errcode = '42501'; end if;
  if rc.status = 'hot' then return jsonb_build_object('ok', true, 'already', true); end if;
  select e.* into ev from inbound_events e
   where e.lead_id = p_lead and e.kind = 'note' and (e.detail ->> 'hot_no_answer')::boolean
   order by e.created_at desc limit 1;
  if ev.id is null or ev.created_at < now() - interval '5 minutes' or ev.detail -> 'prev' is null then
    raise exception 'Too late to undo that' using errcode = '55000';
  end if;
  p := ev.detail -> 'prev';
  if rc.replied_at is distinct from (p ->> 'replied_at')::timestamptz then
    raise exception 'They already replied. Find them in your leads.' using errcode = '55000';
  end if;
  if ev.detail ->> 'text_id' is not null then
    update sms_outbox set status = 'cancelled', failure = 'undone'
     where id = (ev.detail ->> 'text_id')::uuid and status = 'queued';
    went := not found;
  end if;
  update reactivation_contacts set status = 'hot', txt_state = p ->> 'txt_state', txt_next_at = (p ->> 'txt_next_at')::timestamptz,
         link_due_at = (p ->> 'link_due_at')::timestamptz, hot_called_at = coalesce((p ->> 'hot_called_at')::timestamptz, now()),
         updated_at = now()
   where id = rc.id;
  delete from inbound_events where id = ev.id;
  perform reactivation_list_check(rc.list_id);
  return jsonb_build_object('ok', true, 'text_went', went);
end;
$$;
revoke execute on function public.reactivation_hot_no_answer_undo(uuid) from public, anon;
grant execute on function public.reactivation_hot_no_answer_undo(uuid) to authenticated;

-- ── 4. a reply cancels a queued "missed you" text too ───────────────────────────────────────────────────────────────
-- One line of reactivation_text_reply changes; the rest stays exactly as live has it, so it is edited in place.
do $do$
declare d text := pg_get_functiondef('public.reactivation_text_reply(text, text, text, text, timestamptz, text, text, text)'::regprocedure);
        o text := $o$(purpose like 'rx_d%' or purpose = 'rx_checkin')$o$;
begin
  if position(o in d) = 0 then raise exception 'P1186: reactivation_text_reply has changed; edit its cancel line by hand'; end if;
  execute replace(d, o, $n$(purpose like 'rx_d%' or purpose in ('rx_checkin', 'rx_missed'))$n$);
end $do$;
