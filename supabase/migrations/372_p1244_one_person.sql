-- P1244 (1 of 2) — one Agents page: what it needs to know about each person. Nothing a leader sees today changes with this
-- file: a column, three more facts in the list, "Same person?" and a merge that keeps everything.

-- who a leader said this is NOT (ids of people on the list, or of accounts), so it's never asked or joined again
alter table public.team_people add column if not exists not_same uuid[] not null default '{}';

-- ── the list says a little more ────────────────────────────────────────────────────────────────────────────────────────
-- guess: a starting step nobody confirmed and nothing backs (no application, no file, no sale, nothing ticked, no word from a
-- leader). leader: a Team Leader who sells is on the list but never judged or asked about.
do $do$
declare d text := pg_get_functiondef('public.team_people_json(uuid)'::regprocedure); was text := '''imported_at'', p.imported_at,';
begin
  if position('''guess''' in d) > 0 then return; end if;
  if position(was in d) = 0 then raise exception 'P1244: team_people_json changed since this was written'; end if;
  execute replace(d, was, was || '
    ''sender_keys'', to_jsonb(p.sender_keys), ''not_same'', to_jsonb(p.not_same),
    ''leader'', p.agent_id is not null and exists (select 1 from team_leaders(p_team) l where l = p.agent_id),
    ''guess'', p.confirmed_at is null and p.imported_at is null and p.application_id is null and p.step in (''studying'', ''contracting'') and p.done = ''{}''::jsonb
              and not exists (select 1 from team_people_log l where l.person_id = p.id and l.by_id is not null),');
end $do$;

-- ── two records of one person joined: their questions, news and Activity come along (before: deleted with the record) ───
do $do$
declare d text := pg_get_functiondef('public.team_people_merge(uuid, uuid)'::regprocedure); was text := '  delete from team_people where id = d.id;';
begin
  if position('activity_log' in d) > 0 then return; end if;
  if position(was in d) = 0 then raise exception 'P1244: team_people_merge changed since this was written'; end if;
  execute replace(d, was, '  update activity_log set person_id = k.id where person_id = d.id;
  update team_tracker_news set person_id = k.id where person_id = d.id;
  update team_ai_actions set person_id = k.id where person_id = d.id;
  update team_ai_todos set person_id = k.id where person_id = d.id;
' || was || '
  update team_people set not_same = (select coalesce(array_agg(distinct x), ''{}'') from unnest(k.not_same || d.not_same) x where x not in (k.id, d.id)) where id = k.id;');
end $do$;

-- ── "Same person?" ─────────────────────────────────────────────────────────────────────────────────────────────────────
-- p_id = the row asked about; p_other = the person (or the account) it looks like. Yes: one row, everything kept. No: never
-- asked again. Team Leaders of that team and admins only (team_tracker_scope).
create or replace function public.team_people_same(p_id uuid, p_other uuid, p_same boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); me uuid := auth.uid(); who text; a team_people; b team_people; acct uuid;
begin
  perform pg_advisory_xact_lock(hashtext('team_people:' || tid));
  select * into a from team_people where id = p_id and team_id = tid;
  if a.id is null then raise exception 'That person is already joined' using errcode = 'P0001'; end if;
  select * into b from team_people where team_id = tid and id <> a.id and (id = p_other or agent_id = p_other) order by (id = p_other) desc limit 1;
  if b.id is null then select m.agent_id into acct from agent_team_members m where m.team_id = tid and m.agent_id = p_other; end if;
  if b.id is null and acct is null then raise exception 'That person is gone' using errcode = 'P0001'; end if;
  if p_same is not true then
    update team_people set not_same = array_append(not_same, coalesce(b.id, acct)), updated_at = now() where id = a.id and not coalesce(b.id, acct) = any(not_same);
    update team_people set not_same = array_append(not_same, a.id), updated_at = now() where id = b.id and not a.id = any(not_same);
    return jsonb_build_object('ok', true, 'same', false);
  end if;
  select full_name into who from profiles where id = me;
  if a.agent_id is not null and coalesce(b.agent_id, acct) is not null then raise exception 'They each have their own account' using errcode = 'P0001'; end if;
  if b.id is null then
    update team_people set agent_id = acct, updated_at = now() where id = a.id;
    perform team_people_say(a.id, me, who, 'note', 'Same person as their Ohvara account');
  else
    if a.application_id is not null and b.application_id is not null then raise exception 'They both applied. Close one of them in Recruiting first' using errcode = 'P0001'; end if;
    perform team_people_merge(b.id, a.id);
    perform team_people_say(b.id, me, who, 'note', 'Same person as ' || a.name);
  end if;
  -- their WhatsApp deals count for the account from now on
  acct := coalesce(b.agent_id, acct, a.agent_id);
  if acct is not null then
    update team_wa_senders set agent_id = acct, linked_by = me, linked_at = now()
     where team_id = tid and sender_key = any(coalesce(a.sender_keys, '{}') || coalesce(b.sender_keys, '{}')) and agent_id is distinct from acct;
  end if;
  return jsonb_build_object('ok', true, 'same', true, 'id', coalesce(b.id, a.id));
end; $$;
revoke all on function public.team_people_same(uuid, uuid, boolean) from public, anon;
grant execute on function public.team_people_same(uuid, uuid, boolean) to authenticated;
