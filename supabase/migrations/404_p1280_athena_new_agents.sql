-- 404_p1280_athena_new_agents.sql — P1280: Athena for everyone on a team, also whoever joins later.
--
--   * Until now she was turned on person by person (athena_set). athena_teams says "everyone on this team has her".
--   * Joining such a team turns her on: typing only, the usual $5 a month at most. Talking stays off.
--   * Leaving it turns her off again, only for people who got her from that team. An admin's own on or off is left alone.
--   * Joining or leaving a team never fails because of her.
--   * athena_team_set(team, on): on for everyone there now and later, or off again. Off for every team after this file.

create table if not exists public.athena_teams (
  team_id    uuid primary key references public.agent_teams(id) on delete cascade,
  is_on      boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.athena_teams enable row level security;
revoke all on public.athena_teams from public, anon, authenticated;
comment on table public.athena_teams is 'P1280: teams where every agent has Athena, new ones too. Changed only through athena_team_set.';
alter table public.athena_people add column if not exists team_id uuid references public.agent_teams(id) on delete set null;
comment on column public.athena_people.team_id is 'P1280: the team that gave them Athena. Empty = an admin turned her on or off for them.';

create or replace function public.athena_team_member() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if tg_op <> 'INSERT' and (tg_op = 'DELETE' or old.team_id is distinct from new.team_id) then
      update athena_people set is_on = false, updated_at = now() where agent_id = old.agent_id and team_id = old.team_id and is_on;
    end if;
    if tg_op <> 'DELETE' and (tg_op = 'INSERT' or old.team_id is distinct from new.team_id) and exists (select 1 from athena_teams where team_id = new.team_id and is_on) then
      insert into athena_people as a (agent_id, is_on, team_id) values (new.agent_id, true, new.team_id)
      on conflict (agent_id) do update set is_on = true, team_id = excluded.team_id, updated_at = now() where not a.is_on and a.team_id is not null;
    end if;
  exception when others then raise warning 'P1280 athena_team_member: %', sqlerrm;
  end;
  return null;
end; $$;
revoke all on function public.athena_team_member() from public, anon, authenticated;
drop trigger if exists athena_team_member on public.agent_team_members;
create trigger athena_team_member after insert or delete or update of team_id on public.agent_team_members for each row execute function public.athena_team_member();

create or replace function public.athena_team_set(p_team uuid, p_on boolean) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform raven_only();
  if not exists (select 1 from agent_teams where id = p_team and kind = 'house' and active) then raise exception 'Not a team that can have Athena' using errcode = 'P0001'; end if;
  insert into athena_teams (team_id, is_on, updated_by) values (p_team, p_on is true, auth.uid()) on conflict (team_id) do update set is_on = excluded.is_on, updated_at = now(), updated_by = excluded.updated_by;
  if p_on is true then
    insert into athena_people as a (agent_id, is_on, team_id)
      select m.agent_id, true, p_team from agent_team_members m join profiles p on p.id = m.agent_id and p.role::text = 'agent' and coalesce(p.is_active, true) where m.team_id = p_team
    on conflict (agent_id) do update set is_on = true, team_id = excluded.team_id, updated_at = now() where not a.is_on and a.team_id is not null;
  else
    update athena_people set is_on = false, updated_at = now() where team_id = p_team and is_on;
  end if;
  return jsonb_build_object('team', p_team, 'on', p_on is true, 'people', (select count(*) from agent_team_members m join athena_people a on a.agent_id = m.agent_id and a.is_on where m.team_id = p_team));
end; $$;
revoke all on function public.athena_team_set(uuid, boolean) from public, anon, authenticated;
grant execute on function public.athena_team_set(uuid, boolean) to authenticated, service_role;
