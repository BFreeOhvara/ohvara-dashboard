-- Migration 352 (number pending Brayden's yes): a contact marked Sold from the Dialer gets status 'sold' (Prompt 1011,
-- Brayden Dec 19: "marking Sold should update the contact's status like Not interested does").
--
-- In plain words:
--   * Until now dialer_call_outcome changed the contact's status only for Not interested; a Sold contact kept 'queued'.
--     It was never called or texted again (dialer_can_call needs queued/texting/link_sent/no_answer and spoken_at null;
--     the text tick needs spoken_at null), but the list showed it as waiting.
--   * Now Sold sets status 'sold' (a new allowed value), the same way Not interested sets 'not_interested'.
--   * Existing Sold contacts still on 'queued' are moved too.

begin;

alter table public.reactivation_contacts drop constraint if exists reactivation_contacts_status_check;
alter table public.reactivation_contacts add constraint reactivation_contacts_status_check check (status = any (array[
  'waiting_scrub', 'queued', 'calling', 'texting', 'link_sent', 'hot', 'booked', 'transferred', 'not_now',
  'not_interested', 'stop', 'wrong_number', 'no_answer', 'removed', 'sold']));

create or replace function public.dialer_call_outcome(p_agent uuid, p_call uuid, p_outcome text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare c dialer_calls;
begin
  if p_outcome not in ('no_answer', 'follow_up', 'not_interested', 'sold') then raise exception 'bad outcome' using errcode = '22023'; end if;
  select * into c from dialer_calls where id = p_call and agent_id = p_agent for update;
  if c.id is null then return jsonb_build_object('ok', false, 'reason', 'not_yours'); end if;
  update dialer_calls set outcome = p_outcome, outcome_at = now(),
         status = case when status = 'connected' then 'completed' else status end,
         ended_at = coalesce(ended_at, now())
   where id = p_call;
  update reactivation_contacts set dial_outcome = p_outcome,
         spoken_at = case when p_outcome = 'no_answer' then null else spoken_at end,
         status = case when p_outcome in ('not_interested', 'sold') then p_outcome else status end,
         updated_at = now()
   where id = c.contact_id;
  return jsonb_build_object('ok', true, 'session_id', c.session_id, 'call_sid', case when c.status = 'connected' then c.call_sid end);
end;
$function$;

update public.reactivation_contacts set status = 'sold', updated_at = now()
 where dial_outcome = 'sold' and status in ('queued', 'texting', 'link_sent', 'no_answer');

commit;
