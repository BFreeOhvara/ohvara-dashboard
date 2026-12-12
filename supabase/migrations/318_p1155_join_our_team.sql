-- P1155 (Brayden, Dec 11): "Join a team should always just be our team." An agent on no team can only ask to join our
-- own team (Saint Imperial, else our oldest house team). Agencies are joined only from the owner's invite, so no more
-- looking an agency up by its owner's email or phone. The Team Leader and every admin get a bell alert, and either can
-- approve or decline.

-- 1. Our main team: the house team named Saint Imperial, else the oldest active house team (adminshell/split1145.js).
create or replace function public.agent_team_ours() returns uuid
language sql stable security definer set search_path = public as $$
  select id from agent_teams where active and kind = 'house'
   order by (lower(btrim(name)) = 'saint imperial') desc, created_at
   limit 1
$$;
revoke all on function public.agent_team_ours() from public, anon, authenticated;

-- 2. The admin's bell alert for a join request.
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort)
select 'team_join_request_admin', array['admin'], 'An agent asked to join our team', false, null, true, true, false, true,
       coalesce((select max(sort) from public.notification_types), 0) + 1
 where not exists (select 1 from public.notification_types where type = 'team_join_request_admin');

-- 3. Ask to join: our team only. A team id that isn't our house team is refused (agencies: by invite only).
create or replace function public.team_request_join(p_team uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := agent_team_ours(); rid uuid; lead_id uuid; nm text; tname text;
begin
  if me is null or not exists (select 1 from profiles where id = me and role::text = 'agent' and coalesce(is_active, true) and not coalesce(is_demo, false)) then
    raise exception 'Agents only' using errcode = '42501';
  end if;
  if agent_team_of(me) is not null then raise exception 'You''re already on a team' using errcode = 'P0001', hint = 'on_team'; end if;
  if agent_team_led_by(me) is not null or exists (select 1 from agent_teams where leader_id = me and kind = 'agency' and status = 'pending') then
    raise exception 'You run your own team' using errcode = 'P0001', hint = 'leader';
  end if;
  if p_team is not null and p_team is distinct from tid then
    raise exception 'To join an agency, use the invite from its owner' using errcode = 'P0001', hint = 'invite_only';
  end if;
  select leader_id, name into lead_id, tname from agent_teams where id = tid and active;
  if lead_id is null then raise exception 'No team to join yet' using errcode = 'P0001', hint = 'no_team'; end if;
  if exists (select 1 from agent_team_requests where agent_id = me and status = 'pending') then
    raise exception 'Your request is already in' using errcode = 'P0001', hint = 'pending';
  end if;
  insert into agent_team_requests (agent_id, team_id) values (me, tid) returning id into rid;
  select coalesce(nullif(btrim(full_name), ''), 'An agent') into nm from profiles where id = me;
  perform notify(lead_id, 'team_join_request', 'Join request: ' || nm, nm || ' asked to join your team.', '/agent/team?tab=requests',
                 true, 'team_req:' || rid, jsonb_build_object('request_id', rid));
  perform route_notify_admins('team_join_request_admin', 'Join request: ' || nm, nm || ' asked to join ' || tname || '.',
                              '/admin/agents?tab=ours', 'team_req:' || rid);
  return jsonb_build_object('ok', true, 'request_id', rid);
end; $$;

-- 4. No agency lookup from the portal any more.
revoke all on function public.agency_find(text) from public, anon, authenticated;

-- 5. Admin: the open requests to our house teams, and approve or decline one.
create or replace function public.admin_team_requests() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'agent_id', r.agent_id,
           'name', coalesce(nullif(btrim(p.full_name), ''), 'Agent'), 'email', p.email, 'team', t.name, 'at', r.created_at)
           order by r.created_at)
    from agent_team_requests r join profiles p on p.id = r.agent_id join agent_teams t on t.id = r.team_id
   where r.status = 'pending' and t.kind = 'house'), '[]'::jsonb);
end; $$;

create or replace function public.admin_team_decide(p_request uuid, p_approve boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r agent_team_requests; t agent_teams;
begin
  if not is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into r from agent_team_requests where id = p_request for update;
  if r.id is null then raise exception 'Request not found' using errcode = 'P0002'; end if;
  select * into t from agent_teams where id = r.team_id;
  if t.kind is distinct from 'house' then raise exception 'Request not found' using errcode = 'P0002'; end if;
  if r.status <> 'pending' then raise exception 'Already decided' using errcode = 'P0001', hint = 'decided'; end if;
  update agent_team_requests set status = case when p_approve then 'approved' else 'declined' end, decided_at = now(), decided_by = me
   where id = r.id;
  if p_approve then
    perform agent_team_put(r.agent_id, r.team_id, 'request', me);
  else
    perform notify(r.agent_id, 'team_joined', 'Team request declined', 'Your request to join the team wasn''t approved this time.',
                   '/agent/billing', false, 'team_declined:' || r.id, '{}'::jsonb);
  end if;
  insert into agent_team_log (team_id, agent_id, what, by_id, detail)
  values (r.team_id, r.agent_id, case when p_approve then 'request_approved' else 'request_declined' end, me, jsonb_build_object('by', 'admin'));
  return jsonb_build_object('ok', true, 'agent_id', r.agent_id);
end; $$;

revoke all on function public.admin_team_requests() from public, anon;
grant execute on function public.admin_team_requests() to authenticated;
revoke all on function public.admin_team_decide(uuid, boolean) from public, anon;
grant execute on function public.admin_team_decide(uuid, boolean) to authenticated;
