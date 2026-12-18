-- P1196 follow-up (Dec 18, Brayden) — the /name page:
--   1. New number = refile. A name that's already saved, typed with a NEW number: the old number is replaced by the new
--      one (its row deleted) and every past deal moves with it, so they stay under that person. Only when exactly one
--      saved row has that name (two people with one name → saved as new, nothing moved). Leaders get
--      "John Smith updated their number: (•••) •••-1234 → (•••) •••-5678".
--   2. Edit right after saving: every save hands back a one-time edit code (valid 30 minutes, only its hash is kept, in
--      team_bot_state 'name_edit:<number>'). With it the same person can fix a typo in their name or number at once.
--   3. Same number again with a different name (no edit code): still 'taken', never overwritten, never says the name.
--   5. US numbers only: +1 and 10 digits.
-- Deals move BEFORE the old row is deleted (team_wins → team_wa_senders is ON DELETE CASCADE). No table change.
-- Replaces team_wa_page_name(uuid, text, text, text) from 346. Service role only. Re-runnable.

begin;

drop function if exists public.team_wa_page_name(uuid, text, text, text);

-- Move a number's deals (and its leader link / first-seen) to another number, then delete the old number's row.
create or replace function public.team_wa_move_sender(p_team uuid, p_from text, p_to text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare o team_wa_senders;
begin
  select * into o from team_wa_senders where team_id = p_team and sender_key = p_from for update;
  if not found or p_from = p_to then return; end if;
  insert into team_wa_senders (team_id, sender_key, wa_name, first_at, last_at)
  values (p_team, p_to, o.wa_name, o.first_at, o.last_at) on conflict (team_id, sender_key) do nothing;
  update team_wa_senders n set wa_name = coalesce(n.wa_name, o.wa_name), first_at = least(n.first_at, o.first_at),
         last_at = greatest(n.last_at, o.last_at), agent_id = coalesce(n.agent_id, o.agent_id),
         linked_by = case when n.agent_id is null then o.linked_by else n.linked_by end,
         linked_at = case when n.agent_id is null then o.linked_at else n.linked_at end
   where n.team_id = p_team and n.sender_key = p_to;
  update team_wins set sender_key = p_to where team_id = p_team and sender_key = p_from;   -- before the delete (cascade)
  delete from team_wa_senders where team_id = p_team and sender_key = p_from;
  delete from team_bot_state where key = 'name_edit:' || p_from;
end; $$;

-- A fresh edit code for a number (returned once; only its hash is stored).
create or replace function public.team_wa_edit_code(p_number text) returns text
language plpgsql volatile security definer set search_path = public as $$
declare tok text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  delete from team_bot_state where key like 'name_edit:%' and coalesce((value->>'until')::timestamptz, now()) < now();
  insert into team_bot_state (key, value, updated_at)
  values ('name_edit:' || p_number, jsonb_build_object('h', encode(sha256(convert_to(tok, 'UTF8')), 'hex'), 'until', now() + interval '30 minutes'), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return tok;
end; $$;

create or replace function public.team_wa_page_name(p_team uuid, p_number text, p_first text, p_last text,
                                                    p_edit text default null, p_edit_number text default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare tid uuid := team_bot_team(p_team); s team_wa_senders; old team_wa_senders; st jsonb; n int; tgt text;
        f text := nullif(regexp_replace(btrim(coalesce(p_first, '')), '\s+', ' ', 'g'), '');
        l text := nullif(regexp_replace(btrim(coalesce(p_last, '')), '\s+', ' ', 'g'), '');
        nm text;
begin
  if tid is null then raise exception 'No team' using errcode = 'P0001'; end if;
  if coalesce(p_number, '') !~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$' then
    raise exception 'Add your 10-digit WhatsApp number' using errcode = '22023';
  end if;
  if f is null or l is null or length(f) > 30 or length(l) > 30
     or f !~ '[[:alpha:]]' or l !~ '[[:alpha:]]' or (f || l) ~ '[0-9@#$%&*_=+<>/\\|{}\[\]!?:;,"()~^`]' then
    raise exception 'Add your first and last name' using errcode = '22023';
  end if;
  nm := f || ' ' || l;

  -- 2. An edit right after saving: the code must match the number it was given for, within 30 minutes.
  if p_edit is not null then
    select value into st from team_bot_state where key = 'name_edit:' || coalesce(p_edit_number, '');
    if st is null or (st->>'until')::timestamptz < now() or st->>'h' <> encode(sha256(convert_to(p_edit, 'UTF8')), 'hex') then
      raise exception 'That edit timed out. Fill the form in again' using errcode = '22023';
    end if;
    select * into old from team_wa_senders where team_id = tid and sender_key = p_edit_number for update;
    if not found or nullif(btrim(old.real_name), '') is null then
      raise exception 'That edit timed out. Fill the form in again' using errcode = '22023';
    end if;
    if p_number <> p_edit_number then                       -- the number changed: same rules as a refile
      if team_sender_agent(tid, p_number) is not null then return jsonb_build_object('state', 'taken'); end if;
      select * into s from team_wa_senders where team_id = tid and sender_key = p_number;
      if found and nullif(btrim(s.real_name), '') is not null then return jsonb_build_object('state', 'taken'); end if;
      perform team_wa_move_sender(tid, p_edit_number, p_number);
      update team_wa_senders set real_name = nm, named_by = null, named_at = now() where team_id = tid and sender_key = p_number;
      perform team_bot_name_note_add(jsonb_build_object('kind', 'moved', 'name', nm, 'ends', right(p_number, 4),
                                     'from_ends', right(p_edit_number, 4), 'old_name', btrim(old.real_name), 'at', now()));
    elsif btrim(old.real_name) is distinct from nm then
      update team_wa_senders set real_name = nm, named_by = null, named_at = now() where team_id = tid and sender_key = p_number;
      perform team_bot_name_note_add(jsonb_build_object('kind', 'renamed', 'name', nm, 'old_name', btrim(old.real_name),
                                     'ends', right(p_number, 4), 'at', now()));
    end if;
    delete from team_bot_state where key = 'name_edit:' || p_edit_number;
    return jsonb_build_object('state', 'saved', 'name', nm, 'edit', team_wa_edit_code(p_number));
  end if;

  -- 3. This number already has a name (or is an agent's cell): never overwrite, never say the name.
  if team_sender_agent(tid, p_number) is not null then return jsonb_build_object('state', 'taken'); end if;
  insert into team_wa_senders (team_id, sender_key) values (tid, p_number) on conflict (team_id, sender_key) do nothing;
  select * into s from team_wa_senders where team_id = tid and sender_key = p_number for update;
  if nullif(btrim(s.real_name), '') is not null then return jsonb_build_object('state', 'taken'); end if;

  -- 1. The name is already saved on exactly one other number → refile: that number is replaced by this one.
  select count(*), min(sender_key) into n, tgt from team_wa_senders
   where team_id = tid and sender_key <> p_number and lower(btrim(real_name)) = lower(nm);
  if n = 1 then
    select btrim(real_name) into nm from team_wa_senders where team_id = tid and sender_key = tgt;   -- keep their saved spelling
    perform team_wa_move_sender(tid, tgt, p_number);
    update team_wa_senders set real_name = nm, named_by = null, named_at = now() where team_id = tid and sender_key = p_number;
    perform team_bot_name_note_add(jsonb_build_object('kind', 'moved', 'name', nm, 'ends', right(p_number, 4),
                                   'from_ends', right(tgt, 4), 'at', now()));
    return jsonb_build_object('state', 'saved', 'moved', true, 'name', nm, 'edit', team_wa_edit_code(p_number));
  end if;

  update team_wa_senders set real_name = nm, named_by = null, named_at = now() where team_id = tid and sender_key = p_number;
  perform team_bot_name_note_add(jsonb_build_object('kind', 'saved', 'name', nm, 'ends', right(p_number, 4), 'us', true, 'at', now()));
  return jsonb_build_object('state', 'saved', 'name', nm, 'edit', team_wa_edit_code(p_number));
end; $$;

revoke all on function public.team_wa_move_sender(uuid, text, text) from public, anon, authenticated;
grant execute on function public.team_wa_move_sender(uuid, text, text) to service_role;
revoke all on function public.team_wa_edit_code(text) from public, anon, authenticated;
grant execute on function public.team_wa_edit_code(text) to service_role;
revoke all on function public.team_wa_page_name(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.team_wa_page_name(uuid, text, text, text, text, text) to service_role;

commit;
