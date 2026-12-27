-- Undo for 404 (P1280). Whoever got Athena from a team loses her first, then the switch goes. What an admin turned on stays on.
begin;
update public.athena_people set is_on = false, updated_at = now() where team_id is not null and is_on;
drop trigger if exists athena_team_member on public.agent_team_members;
drop function if exists public.athena_team_member();
drop function if exists public.athena_team_set(uuid, boolean);
drop table if exists public.athena_teams;
alter table public.athena_people drop column if exists team_id;
commit;
