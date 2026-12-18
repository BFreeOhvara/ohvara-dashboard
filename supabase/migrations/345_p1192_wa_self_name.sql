-- P1192 (Dec 17) — Deal bot: agents set their real name once by messaging the bot.
--   * team_wa_self_name(team, sender, wa_name, name): an agent sent the bot "My name is John Smith". The name is saved
--     against the SENDER's WhatsApp number (the bot passes the number WhatsApp gives it, so nobody can name someone
--     else), once: after that it's locked ('locked' + the name), and only a leader can change it. name null = just ask
--     ('named' / 'unnamed'), nothing changes. The same name again within 10 minutes is 'same' (a WhatsApp re-send: no
--     second reply). A number with no deals yet gets a row too, so its first deal already shows the name.
--   * team_wa_leader_name(team, sender, name, by): a Leader renames a number from Discord (/name). Empty = clear it,
--     so the agent can send their name again.
--   * team_wa_people(team): every number the bot knows, with name / agent / deals, for Discord /names and /name.
-- Service role only. Leaders on the Team page keep using team_wa_name (343). Old #wins posts re-word themselves through
-- team_bot_todo.rename (343), and the leaderboard / Team page work names out on every read. Re-runnable. No data change.

begin;

create or replace function public.team_wa_self_name(p_team uuid, p_sender text, p_wa_name text, p_name text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare tid uuid := team_bot_team(p_team); s team_wa_senders; ag uuid; agn text;
        nm text := nullif(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), '');
        wn text := left(nullif(btrim(p_wa_name), ''), 60);
begin
  if tid is null then raise exception 'No team' using errcode = 'P0001'; end if;
  if coalesce(btrim(p_sender), '') = '' or length(p_sender) < 2 or length(p_sender) > 80 then
    raise exception 'Sender required' using errcode = '22023';
  end if;
  if nm is not null and (length(nm) < 5 or length(nm) > 60 or nm ~ '[0-9@#$%&*_=+<>/\\|{}\[\]]' or nm !~ '^[^ ]*[[:alpha:]][^ ]* .*[[:alpha:]]') then
    raise exception 'Send a first and last name' using errcode = '22023';
  end if;
  ag := team_sender_agent(tid, p_sender);
  select full_name into agn from profiles where id = ag;

  if nm is null then                                      -- only asking
    select * into s from team_wa_senders where team_id = tid and sender_key = p_sender;
    return jsonb_build_object('state', case when nullif(btrim(s.real_name), '') is not null or ag is not null then 'named' else 'unnamed' end,
                              'name', coalesce(nullif(btrim(s.real_name), ''), agn), 'agent_name', agn);
  end if;

  insert into team_wa_senders (team_id, sender_key, wa_name) values (tid, p_sender, wn) on conflict (team_id, sender_key) do nothing;
  select * into s from team_wa_senders where team_id = tid and sender_key = p_sender for update;
  if nullif(btrim(s.real_name), '') is not null then
    return jsonb_build_object('state', case when lower(btrim(s.real_name)) = lower(nm) and s.named_by is null and s.named_at > now() - interval '10 minutes'
                                            then 'same' else 'locked' end,
                              'name', btrim(s.real_name), 'agent_name', agn);
  end if;
  update team_wa_senders set real_name = nm, named_by = null, named_at = now(), wa_name = coalesce(wn, wa_name)
   where team_id = tid and sender_key = p_sender;
  return jsonb_build_object('state', 'saved', 'name', nm, 'agent_name', agn);
end; $$;

create or replace function public.team_wa_leader_name(p_team uuid, p_sender text, p_name text, p_by text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare tid uuid := team_bot_team(p_team); old text;
        nm text := nullif(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), '');
begin
  if tid is null then raise exception 'No team' using errcode = 'P0001'; end if;
  if nm is not null and (length(nm) < 2 or length(nm) > 60 or nm !~ '[[:alpha:]]') then
    raise exception 'Type their name (2 to 60 letters)' using errcode = '22023';
  end if;
  select real_name into old from team_wa_senders where team_id = tid and sender_key = p_sender for update;
  if not found then raise exception 'That WhatsApp number isn''t on the team' using errcode = 'P0001'; end if;
  update team_wa_senders set real_name = nm, named_by = null, named_at = case when nm is null then null else now() end
   where team_id = tid and sender_key = p_sender;
  return jsonb_build_object('ok', true, 'name', nm, 'old', old, 'by', left(p_by, 80));
end; $$;

-- Every number the bot knows (newest first): real name, WhatsApp name, the agent it is (if any), last 4, live deals + AP.
create or replace function public.team_wa_people(p_team uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'last_at' desc), '[]'::jsonb) from (
    select jsonb_build_object(
             'sender_key', s.sender_key, 'wa_name', s.wa_name, 'real_name', nullif(btrim(s.real_name), ''),
             'named', nullif(btrim(s.real_name), '') is not null, 'agent', p.full_name,
             'ends', case when s.sender_key like '+%' then right(s.sender_key, 4) end,
             'deals', coalesce(w.n, 0), 'ap', coalesce(w.ap, 0), 'last_at', s.last_at) x
      from team_wa_senders s
      cross join lateral (select team_sender_agent(s.team_id, s.sender_key) a) ag
      left join profiles p on p.id = ag.a
      left join lateral (select count(*) n, sum(t.ap) ap from team_wins t
                          where t.team_id = s.team_id and t.sender_key = s.sender_key and t.deleted_at is null) w on true
     where s.team_id = team_bot_team(p_team)) z
$$;

revoke all on function public.team_wa_self_name(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.team_wa_self_name(uuid, text, text, text) to service_role;
revoke all on function public.team_wa_leader_name(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.team_wa_leader_name(uuid, text, text, text) to service_role;
revoke all on function public.team_wa_people(uuid) from public, anon, authenticated;
grant execute on function public.team_wa_people(uuid) to service_role;

commit;
