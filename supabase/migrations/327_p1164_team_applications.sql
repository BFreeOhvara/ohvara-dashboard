-- P1164 (Brayden, Dec 12): the Saint Imperial recruiting page (ohvara.com/saint-imperial). People who apply there have
-- no Ohvara account yet, so P1155's agent_team_requests (one row per existing agent) can't hold them. An application
-- is its own small row; the Team Leader and every admin get a bell alert and an email; approving one sends the normal
-- Ohvara invite onto our team (send-agent-invite action 'application'), with their name and phone filled in on /join.

-- 1. Applications. Only the team-apply function (service role) writes them; people read them through the functions
--    below (RLS on, no policies).
create table if not exists public.team_applications (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.agent_teams(id) on delete cascade,
  first_name  text not null check (char_length(btrim(first_name)) between 1 and 60),
  last_name   text not null check (char_length(btrim(last_name)) between 1 and 60),
  email       text not null check (char_length(email) between 3 and 254 and email like '%_@_%.__%'),
  phone       text not null check (phone ~ '^\+1[2-9][0-9]{9}$'),
  state       text not null check (state ~ '^[A-Z]{2}$'),
  licensed    boolean not null,
  years       text not null check (years in ('new', 'lt1', '1-2', '3-5', '6-10', '10+')),
  note        text check (note is null or char_length(note) <= 1000),
  source      text check (source is null or char_length(source) <= 300),
  status      text not null default 'pending' check (status in ('pending', 'invited', 'declined')),
  invite_id   uuid references public.rep_invites(id) on delete set null,
  decided_by  uuid references public.profiles(id) on delete set null,
  decided_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists team_applications_open on public.team_applications (team_id, created_at desc) where status = 'pending';
-- One open application per email (a second submit while one is open just says thanks again).
create unique index if not exists team_applications_one_open on public.team_applications (lower(email)) where status = 'pending';
alter table public.team_applications enable row level security;
revoke all on public.team_applications from anon, authenticated;

-- Names capitalized on every save (P1162 rule), email lowercased.
create or replace function public.team_applications_tidy() returns trigger
language plpgsql set search_path = public as $$
begin
  new.first_name := coalesce(nullif(public.name_case(btrim(new.first_name)), ''), btrim(new.first_name));
  new.last_name  := coalesce(nullif(public.name_case(btrim(new.last_name)), ''), btrim(new.last_name));
  new.email      := lower(btrim(new.email));
  return new;
end; $$;
revoke execute on function public.team_applications_tidy() from public, anon, authenticated;
drop trigger if exists team_applications_tidy on public.team_applications;
create trigger team_applications_tidy before insert or update of first_name, last_name, email on public.team_applications
  for each row execute function public.team_applications_tidy();

-- 2. The invite an approval sends carries the applicant's name and phone, so /join opens filled in.
alter table public.rep_invites add column if not exists prefill jsonb;

-- 3. Alerts: bell + email (on by default, can be muted in Settings like any other).
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
select v.type, v.roles, v.label, true, 'notify', true, true, false, true,
       coalesce((select max(sort) from public.notification_types), 0) + v.n, true
  from (values ('team_application', array['agent'], 'Someone applied to join your team', 1),
               ('team_application_admin', array['admin'], 'Someone applied to join our team', 2)) v(type, roles, label, n)
 where not exists (select 1 from public.notification_types t where t.type = v.type);

-- 4. Save one (team-apply only). Always our house team (agent_team_ours(): Saint Imperial first).
create or replace function public.team_application_add(p_first text, p_last text, p_email text, p_phone text, p_state text,
  p_licensed boolean, p_years text, p_note text default null, p_source text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := agent_team_ours(); t agent_teams; aid uuid; nm text; lic text;
begin
  select * into t from agent_teams where id = tid and active;
  if t.id is null or t.leader_id is null then raise exception 'No team to join yet' using errcode = 'P0001', hint = 'no_team'; end if;
  if exists (select 1 from team_applications where lower(email) = lower(btrim(p_email)) and status = 'pending') then
    return jsonb_build_object('ok', true, 'again', true);
  end if;
  insert into team_applications (team_id, first_name, last_name, email, phone, state, licensed, years, note, source)
  values (t.id, p_first, p_last, p_email, p_phone, upper(btrim(p_state)), p_licensed, p_years, nullif(btrim(coalesce(p_note, '')), ''), p_source)
  returning id, first_name || ' ' || last_name into aid, nm;
  lic := case when p_licensed then 'licensed' else 'not licensed yet' end;
  perform notify(t.leader_id, 'team_application', 'New applicant: ' || nm,
                 nm || ' (' || upper(p_state) || ', ' || lic || ') applied to join ' || t.name || '.',
                 '/agent/team#tm-requests', true, 'team_app:' || aid, jsonb_build_object('application_id', aid));
  perform route_notify_admins('team_application_admin', 'New applicant: ' || nm,
                              nm || ' (' || upper(p_state) || ', ' || lic || ') applied to join ' || t.name || '.',
                              '/admin/agents?tab=ours', 'team_app:' || aid);
  return jsonb_build_object('ok', true);
end; $$;
revoke all on function public.team_application_add(text, text, text, text, text, boolean, text, text, text) from public, anon, authenticated;
grant execute on function public.team_application_add(text, text, text, text, text, boolean, text, text, text) to service_role;

-- 5. Open applications: an admin sees every house team's; a Team Leader sees his own team's.
create or replace function public.team_applications_open() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); adm boolean := is_admin(); led uuid := agent_team_led_by(auth.uid());
begin
  if me is null or (not adm and led is null) then raise exception 'Not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.first_name || ' ' || a.last_name,
           'email', a.email, 'phone', a.phone, 'state', a.state, 'licensed', a.licensed, 'years', a.years, 'note', a.note,
           'team', t.name, 'at', a.created_at) order by a.created_at)
    from team_applications a join agent_teams t on t.id = a.team_id
   where a.status = 'pending' and t.kind = 'house' and (adm or a.team_id = led)), '[]'::jsonb);
end; $$;
revoke all on function public.team_applications_open() from public, anon;
grant execute on function public.team_applications_open() to authenticated;
