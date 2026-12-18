-- P1196 (Dec 17) — "Add your name" page (saintimperialgroup.com/name): an agent types first name, last name and the
-- WhatsApp number they post deals from, once. No account, no sign-in.
--   * team_wa_page_name(team, number, first, last): saves "First Last" against that +E.164 number in team_wa_senders
--     (the deal bot's name store, P1188/P1192), once. The number already has a name, or is an agent's verified cell
--     (their deals already show their own name) → 'taken', and the answer never says what the name is. A number with no
--     deals yet gets a row, so its first deal already shows the name; past #wins posts re-word themselves through
--     team_bot_todo.rename, and the leaderboard / Team page work names out on every read. Each save leaves a note
--     (name + last 4, never the full number) for the bot to post in leaders-chat.
--   * team_bot_name_note_add(note) / team_bot_name_notes_take(): that note list, in team_bot_state 'name_notes'
--     (at most 50 waiting). The bot takes them each minute and puts back any it couldn't post.
-- Service role only (the team-name edge function and the bot). No table change. Re-runnable.

begin;

create or replace function public.team_bot_name_note_add(p_note jsonb) returns void
language sql volatile security definer set search_path = public as $$
  insert into team_bot_state (key, value, updated_at) values ('name_notes', jsonb_build_array(p_note), now())
  on conflict (key) do update
     set value = case when jsonb_typeof(team_bot_state.value) = 'array' then team_bot_state.value else '[]'::jsonb end
                 || jsonb_build_array(p_note),
         updated_at = now()
   where jsonb_typeof(team_bot_state.value) <> 'array' or jsonb_array_length(team_bot_state.value) < 50
$$;

create or replace function public.team_bot_name_notes_take() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v jsonb;
begin
  select value into v from team_bot_state where key = 'name_notes' for update;
  if v is null or jsonb_typeof(v) <> 'array' or jsonb_array_length(v) = 0 then return '[]'::jsonb; end if;
  update team_bot_state set value = '[]'::jsonb, updated_at = now() where key = 'name_notes';
  return v;
end; $$;

create or replace function public.team_wa_page_name(p_team uuid, p_number text, p_first text, p_last text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare tid uuid := team_bot_team(p_team); s team_wa_senders;
        f text := nullif(regexp_replace(btrim(coalesce(p_first, '')), '\s+', ' ', 'g'), '');
        l text := nullif(regexp_replace(btrim(coalesce(p_last, '')), '\s+', ' ', 'g'), '');
        nm text;
begin
  if tid is null then raise exception 'No team' using errcode = 'P0001'; end if;
  if coalesce(p_number, '') !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Add the WhatsApp number you post deals from' using errcode = '22023';
  end if;
  if f is null or l is null or length(f) > 30 or length(l) > 30
     or f !~ '[[:alpha:]]' or l !~ '[[:alpha:]]' or (f || l) ~ '[0-9@#$%&*_=+<>/\\|{}\[\]!?:;,"()~^`]' then
    raise exception 'Add your first and last name' using errcode = '22023';
  end if;
  nm := f || ' ' || l;

  if team_sender_agent(tid, p_number) is not null then
    return jsonb_build_object('state', 'taken');
  end if;
  insert into team_wa_senders (team_id, sender_key) values (tid, p_number) on conflict (team_id, sender_key) do nothing;
  select * into s from team_wa_senders where team_id = tid and sender_key = p_number for update;
  if nullif(btrim(s.real_name), '') is not null then
    return jsonb_build_object('state', 'taken');
  end if;
  update team_wa_senders set real_name = nm, named_by = null, named_at = now() where team_id = tid and sender_key = p_number;
  perform team_bot_name_note_add(jsonb_build_object('name', nm, 'ends', right(p_number, 4),
                                                    'us', p_number ~ '^\+1[0-9]{10}$', 'at', now()));
  return jsonb_build_object('state', 'saved', 'name', nm);
end; $$;

revoke all on function public.team_bot_name_note_add(jsonb) from public, anon, authenticated;
grant execute on function public.team_bot_name_note_add(jsonb) to service_role;
revoke all on function public.team_bot_name_notes_take() from public, anon, authenticated;
grant execute on function public.team_bot_name_notes_take() to service_role;
revoke all on function public.team_wa_page_name(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.team_wa_page_name(uuid, text, text, text) to service_role;

commit;
