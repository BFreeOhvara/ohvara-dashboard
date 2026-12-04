-- P1122: leads call the AI caller's number (469) back. Retell answers on 469 (Twilio SIP trunk), ai-caller's inbound
-- webhook finds the lead by the caller's number and opens an ai_calls row with purpose 'inbound' (status 'talking').
-- Its result goes down the same path as the AI's call-backs (reply / flow / callback: never a retry, no first-call
-- outcome), labelled "They called us back. ..." on the lead's timeline.

alter table public.ai_calls drop constraint ai_calls_purpose_check;
alter table public.ai_calls add constraint ai_calls_purpose_check
  check (purpose = any (array['first', 'retry', 'reply', 'flow', 'callback', 'inbound']));

-- ai_caller_result (last full definition: see the migration that last replaced it): only the call-back branch changes.
do $$
declare def text := pg_get_functiondef('public.ai_caller_result(uuid, text, jsonb)'::regprocedure);
  old_head text := $o$if c.purpose in ('reply', 'flow', 'callback') then
    label := 'Called them back. ' || said;$o$;
  new_head text := $n$if c.purpose in ('reply', 'flow', 'callback', 'inbound') then
    label := case when c.purpose = 'inbound'
                  then 'They called us back. ' || case when p_outcome = 'no_answer' then 'Hung up before a result' else said end
                  else 'Called them back. ' || said end;$n$;
begin
  if position(new_head in def) > 0 then return; end if; -- already applied
  if position(old_head in def) = 0 then raise exception 'ai_caller_result changed; update P1122 migration by hand'; end if;
  execute replace(def, old_head, new_head);
end $$;
