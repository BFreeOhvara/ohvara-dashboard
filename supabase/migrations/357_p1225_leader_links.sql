-- P1225 (Brayden, Dec 21) — each Team Leader's own sign-up link: saintimperialgroup.com/join/nate.
--   * For people a leader has already met: they fill in the short form and that's it. No recruitment call, no "pick your
--     call time" email. They land in Recruiting and on the Tracker under that leader, at Studying (not licensed yet) or
--     Contracting (licensed). Only that leader is told: no other leader, no admin, nothing in Discord.
--   * The public form (team_application_add) is untouched: booking a call stays required there.
--   * Same email or phone as someone already here = that person is updated, never a second record. An open form can't
--     overwrite what's already known: it only fills blanks, and only moves someone still at Applied / Call booked.
--   * They already had a call booked: the leader is asked whether to cancel it (recruit_calls.met_by).
--   * Off, reset, made up, or its owner no longer a leader = "not a link": the site shows the normal form.

-- 1. The links. One live link per leader; a reset keeps the old row, so an old address is never given to someone else.
create table if not exists public.leader_links (
  slug       text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 2 and 60),
  team_id    uuid not null references public.agent_teams(id) on delete cascade,
  leader_id  uuid not null references public.profiles(id) on delete cascade,
  is_on      boolean not null default true,
  uses       int not null default 0,
  created_at timestamptz not null default now(),
  retired_at timestamptz
);
create unique index if not exists leader_links_live on public.leader_links (team_id, leader_id) where retired_at is null;
alter table public.leader_links enable row level security;
revoke all on public.leader_links from public, anon, authenticated;

-- The leader met them in person while a call was still booked: who to ask, and what he said. Canceled = one email to them.
alter table public.recruit_calls
  add column if not exists met_by         uuid references public.profiles(id) on delete set null,
  add column if not exists met_answer     text check (met_answer in ('cancel', 'keep')),
  add column if not exists mail_cancel_at timestamptz;

-- 2. This leader's live link, made the first time it's needed: /join/nate, else /join/nate-hester, else /join/nate-4f2a9c.
create or replace function public.leader_link_ensure(p_team uuid, p_leader uuid, p_fresh boolean default false) returns public.leader_links
language plpgsql security definer set search_path = public as $$
declare l leader_links; nm text; first text; whole text; s text;
begin
  perform pg_advisory_xact_lock(hashtext('leader_links'));
  select * into l from leader_links where team_id = p_team and leader_id = p_leader and retired_at is null;
  if l.slug is not null and not p_fresh then return l; end if;
  select lower(btrim(coalesce(full_name, ''))) into nm from profiles where id = p_leader;
  whole := btrim(regexp_replace(regexp_replace(nm, '[''’.]', '', 'g'), '[^a-z0-9]+', '-', 'g'), '-');
  first := left(split_part(whole, '-', 1), 30);
  if char_length(first) < 2 then first := 'leader'; end if;
  whole := btrim(left(whole, 50), '-');
  s := case when not p_fresh then (select x from unnest(array[first, whole]) with ordinality u(x, n)
                                    where char_length(x) >= 2 and not exists (select 1 from leader_links k where k.slug = x) order by n limit 1) end;
  while s is null or exists (select 1 from leader_links k where k.slug = s) loop
    s := first || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
  end loop;
  update leader_links set retired_at = now(), is_on = false where team_id = p_team and leader_id = p_leader and retired_at is null;
  insert into leader_links (slug, team_id, leader_id) values (s, p_team, p_leader) returning * into l;
  return l;
end; $$;

-- A slug from the site → the live link, or nothing.
create or replace function public.leader_link_live(p_slug text) returns public.leader_links
language sql stable security definer set search_path = public as $$
  select l.* from leader_links l join agent_teams t on t.id = l.team_id
   where l.slug = lower(btrim(coalesce(p_slug, ''))) and l.is_on and l.retired_at is null and t.active and t.kind = 'house'
     and l.leader_id in (select team_leaders(l.team_id))
$$;

-- 3. The site (team-apply only): who invited them. Only the leader's name leaves.
create or replace function public.leader_link_view(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('ok', true, 'name', btrim(p.full_name), 'first', split_part(btrim(p.full_name), ' ', 1), 'team', t.name)
                     from leader_link_live(p_slug) l join profiles p on p.id = l.leader_id join agent_teams t on t.id = l.team_id),
                  jsonb_build_object('ok', false))
$$;

-- 4. The sign-up (team-apply only). link: false = the link isn't live, use the normal form.
create or replace function public.leader_link_apply(p_slug text, p_first text, p_last text, p_email text, p_phone text, p_state text,
  p_licensed boolean, p_years text, p_note text default null, p_path text default null, p_course_start date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l leader_links; ld text; src text; p team_people; a team_applications; c recruit_calls; em text := lower(btrim(p_email)); ph text := p_phone;
        nm text; pth text; want text; st text; body text; n int; pid uuid; today date := (now() at time zone 'America/Chicago')::date; move boolean := true;
        crs date := case when not p_licensed then p_course_start end; known boolean := false; other text;
begin
  l := leader_link_live(p_slug);
  if l.slug is null then return jsonb_build_object('ok', false, 'link', false); end if;
  if crs is not null and crs not between today - 180 and today + 180 then crs := null; end if;
  select split_part(btrim(full_name), ' ', 1) into ld from profiles where id = l.leader_id;
  src := ld || '''s link';
  pth := case when p_path in ('licensed', 'getting_licensed', 'team') then p_path when p_licensed then 'licensed' else 'getting_licensed' end;
  want := case when p_licensed then 'contracting' else 'studying' end;
  nm := btrim(coalesce(nullif(name_case(btrim(p_first)), ''), p_first)) || ' ' || btrim(coalesce(nullif(name_case(btrim(p_last)), ''), p_last));

  -- Everyone already here (applicants, members, WhatsApp numbers) is in team_people after this; it also takes the lock.
  perform team_people_sync(l.team_id);
  select x.* into p from team_people x left join profiles f on f.id = x.agent_id
   where x.team_id = l.team_id and (lower(x.email) = em or lower(f.email) = em or sms_e164(x.phone) = ph or sms_e164(f.phone) = ph or ph = any(x.sender_keys))
   order by (lower(x.email) = em or lower(f.email) = em) desc nulls last, (x.out is null) desc, x.created_at limit 1;
  if p.id is null then
    -- the Tracker's own rule: the exact full name joins, when only one person has it and we have no number for them
    select count(*), min(x.id::text)::uuid into n, pid from team_people x
     where x.team_id = l.team_id and x.application_id is null and x.agent_id is null and x.phone is null and team_name_key(x.name) = team_name_key(nm);
    if n = 1 then select * into p from team_people where id = pid; end if;
  end if;
  known := p.id is not null;
  if p.application_id is not null then select * into a from team_applications where id = p.application_id and stage <> 'not_fit' for update; end if;

  if known then
    move := p.out is not null or team_step_no(p.step) < team_step_no('studying');
    st := case when move then want else p.step end;
    if p.handler is not null and p.handler <> l.leader_id then select split_part(btrim(full_name), ' ', 1) into other from profiles where id = p.handler; end if;
  else st := want; end if;

  if a.id is null and p.agent_id is null then
    -- No open application: this one is it. Discord is marked done, so the bot never posts it to the other leaders.
    -- A leftover open row with this email that no record points at (two people merged) is reused, not doubled.
    select * into a from team_applications where team_id = l.team_id and lower(email) = em and status = 'pending' for update;
    if a.id is null then
      insert into team_applications (team_id, first_name, last_name, email, phone, state, licensed, years, note, source, path, utm, stage, stage_at, assigned_to, discord_at)
      values (l.team_id, p_first, p_last, em, ph, upper(btrim(p_state)), p_licensed, p_years, nullif(btrim(coalesce(p_note, '')), ''), '/join/' || l.slug, pth,
              jsonb_build_object('source', src, 'medium', 'leader_link', 'landing', '/join/' || l.slug), st, now(), coalesce(p.handler, l.leader_id), now())
      returning * into a;
    end if;
    if known then update team_people set application_id = a.id where id = p.id and application_id is distinct from a.id;
    else
      insert into team_people (team_id, application_id, name, phone, email, step, step_at, step_dates, handler)
      values (l.team_id, a.id, a.first_name || ' ' || a.last_name, ph, em, st, now(), jsonb_build_object(st, now()), l.leader_id) returning * into p;
    end if;
  elsif a.id is not null then
    if move and a.stage <> st then
      insert into team_application_log (application_id, by_name, kind, from_stage, to_stage) values (a.id, src, 'stage', a.stage, st);
    end if;
    update team_applications set stage = case when move then st else stage end, stage_at = case when move and stage <> st then now() else stage_at end,
           licensed = case when move then p_licensed else licensed end, path = case when move then pth else path end,
           assigned_to = coalesce(assigned_to, l.leader_id), discord_at = coalesce(discord_at, now()) where id = a.id;
  end if;

  update team_people x set
    phone = coalesce(x.phone, ph), email = coalesce(x.email, em), handler = coalesce(x.handler, l.leader_id),
    step = case when move then st else x.step end, step_at = case when move and x.step <> st then now() else x.step_at end,
    step_dates = case when move and x.step <> st then x.step_dates || jsonb_build_object(st, now()) else x.step_dates end,
    dates = case when crs is not null and not x.dates ? 'course_start' then x.dates || jsonb_build_object('course_start', crs) else x.dates end,
    out = null, out_at = null, updated_at = now()
   where x.id = p.id;

  -- What the history says. Anything they typed that differs from what we have is written down, not saved over it.
  body := 'Signed up with ' || src
          || case when known and team_name_key(p.name) <> team_name_key(nm) then '. Typed the name ' || nm else '' end
          || case when known and p.email is not null and lower(p.email) <> em then '. Typed the email ' || em else '' end
          || case when known and sms_e164(p.phone) is not null and sms_e164(p.phone) <> ph then '. Typed the phone ' || ph else '' end;
  if a.id is not null then insert into team_application_log (application_id, by_name, kind, note) values (a.id, nm, 'note', left(body, 1000));
  else perform team_people_say(p.id, null, nm, 'note', body); end if;
  update leader_links set uses = uses + 1 where slug = l.slug;

  -- A call they booked before meeting him: ask him, don't touch it.
  if a.id is not null then
    update recruit_calls set met_by = l.leader_id where application_id = a.id and status = 'booked' and starts_at > now() and met_answer is null returning * into c;
  end if;

  -- One ping, to this leader only (once a day per person, however often they press the button).
  perform notify(l.leader_id, 'team_application', nm || ' signed up with your link',
    case when known then 'Already on the Tracker' || case when team_name_key(p.name) <> team_name_key(nm) then ' as ' || p.name else '' end
                         || ', ' || team_step_word(st) || coalesce(', and ' || other || ' is handling them', '') || '.'
         else upper(btrim(p_state)) || ', ' || team_recruit_path_word(pth) || '. On the Tracker at ' || team_step_word(st) || '.' end
    || case when crs > today then ' Course starts ' || to_char(crs, 'Dy, Mon FMDD') || '.' when crs is not null then ' Course started ' || to_char(crs, 'Mon FMDD') || '.' else '' end
    || case when c.id is not null then ' They still have a call booked ' || recruit_when(c.starts_at) || '. Cancel it?' else '' end,
    '/agent/team?tab=tracker', true, 'leader_link:' || p.id || ':' || today, jsonb_build_object('person_id', p.id));
  return jsonb_build_object('ok', true, 'link', true, 'first', ld);
end; $$;

-- 5. The portal. The leader's own link, the calls he's asked about, and who came from a leader's link (person → "Nate's link").
create or replace function public.leader_link() returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); me uuid := auth.uid(); l leader_links; lead boolean := me in (select team_leaders(tid));
begin
  if lead then l := leader_link_ensure(tid, me); end if;
  return jsonb_build_object('leader', lead, 'slug', l.slug, 'on', l.is_on, 'uses', l.uses,
    'asks', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', a.first_name || ' ' || a.last_name, 'at', c.starts_at) order by c.starts_at)
                        from recruit_calls c join team_applications a on a.id = c.application_id
                       where c.team_id = tid and c.met_by = me and c.met_answer is null and c.status = 'booked' and c.starts_at > now()), '[]'::jsonb),
    'sources', coalesce((select jsonb_object_agg(p.id, a.utm ->> 'source') from team_people p join team_applications a on a.id = p.application_id
                          where p.team_id = tid and a.utm ->> 'medium' = 'leader_link'), '{}'::jsonb));
end; $$;

-- On / off, or a new address (the old one stops working at once). Leaders only, their own only.
create or replace function public.leader_link_set(p_on boolean default null, p_reset boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); me uuid := auth.uid(); l leader_links;
begin
  if me not in (select team_leaders(tid)) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  l := leader_link_ensure(tid, me, coalesce(p_reset, false));
  if p_on is not null then update leader_links set is_on = p_on where slug = l.slug; end if;
  return leader_link();
end; $$;

-- "They still have a call booked. Cancel it?" Only the leader who was asked answers.
create or replace function public.leader_link_call(p_call uuid, p_cancel boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := team_tracker_scope(); me uuid := auth.uid(); c recruit_calls; who text; nm text;
begin
  select * into c from recruit_calls where id = p_call and team_id = tid for update;
  if c.id is null or c.met_by is distinct from me then raise exception 'That call isn''t yours to answer' using errcode = '42501'; end if;
  if c.status <> 'booked' or c.starts_at <= now() then raise exception 'That call is already over or canceled' using errcode = 'P0001'; end if;
  if p_cancel is null then raise exception 'Cancel it or keep it' using errcode = 'P0001'; end if;
  if not p_cancel then update recruit_calls set met_answer = 'keep' where id = c.id; return leader_link(); end if;
  select full_name into who from profiles where id = me;
  select first_name || ' ' || last_name into nm from team_applications where id = c.application_id;
  update recruit_calls set status = 'canceled', canceled_at = now(), canceled_by = 'leader', met_answer = 'cancel' where id = c.id;
  update recruit_call_requests set status = 'void', decided_at = now() where call_id = c.id and status = 'pending';
  insert into team_application_log (application_id, by_id, by_name, kind, note)
  values (c.application_id, me, who, 'call', 'Canceled the call for ' || recruit_when(c.starts_at) || ': already met');
  if c.owner_id is not null and c.owner_id <> me then
    perform notify(c.owner_id, 'recruit_call', 'Your call with ' || nm || ' is canceled', who || ' already met them. ' || recruit_when(c.starts_at) || ' is free again.',
                   '/agent/calendar', false, 'rcall_met:' || c.id, jsonb_build_object('application_id', c.application_id));
  end if;
  perform recruit_call_kick();   -- recruit-call emails them that it's off
  return leader_link();
end; $$;

-- 6. recruit-call's sweep: the "your call is canceled" emails due (given back if sending fails).
create or replace function public.recruit_call_mail_cancels() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  with due as (select id from recruit_calls where status = 'canceled' and canceled_by = 'leader' and mail_cancel_at is null
                  and starts_at > now() order by canceled_at limit 20 for update skip locked),
  m as (update recruit_calls rc set mail_cancel_at = now() from due where rc.id = due.id returning rc.*)
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'kind', 'met', 'at', m.starts_at, 'minutes', m.minutes, 'tz', m.tz, 'first', a.first_name,
           'email', a.email, 'token', a.book_token, 'team', t.name, 'leader', split_part(btrim(p.full_name), ' ', 1))), '[]'::jsonb) into v
    from m join team_applications a on a.id = m.application_id join agent_teams t on t.id = a.team_id left join profiles p on p.id = m.met_by;
  return v;
end; $$;
create or replace function public.recruit_call_mail_mark(p_id uuid, p_kind text, p_sent boolean) returns void
language sql security definer set search_path = public as $$
  update recruit_calls set mail_confirm_at = case when p_kind = 'confirm' then (case when p_sent then now() end) else mail_confirm_at end,
                           mail_remind_at = case when p_kind = 'remind' then (case when p_sent then now() end) else mail_remind_at end,
                           mail_cancel_at = case when p_kind = 'met' then (case when p_sent then now() end) else mail_cancel_at end
   where id = p_id
$$;

-- 7. Rights: the site's two calls for the service role, the portal's three for signed-in users (each checks who).
do $$
declare f text;
begin
  foreach f in array array['leader_link_ensure(uuid, uuid, boolean)', 'leader_link_live(text)', 'leader_link_view(text)',
      'leader_link_apply(text, text, text, text, text, text, boolean, text, text, text, date)', 'leader_link()', 'leader_link_set(boolean, boolean)',
      'leader_link_call(uuid, boolean)', 'recruit_call_mail_cancels()', 'recruit_call_mail_mark(uuid, text, boolean)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['leader_link()', 'leader_link_set(boolean, boolean)', 'leader_link_call(uuid, boolean)'] loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['leader_link_view(text)', 'leader_link_apply(text, text, text, text, text, text, boolean, text, text, text, date)',
      'recruit_call_mail_cancels()', 'recruit_call_mail_mark(uuid, text, boolean)'] loop
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- 8. Today's leaders get theirs now (so the links can be posted before anyone opens the page).
do $$
declare r record;
begin
  for r in select t.id tid, x.id lid from agent_teams t cross join lateral (select team_leaders(t.id) id) x where t.id = agent_team_ours() loop
    perform leader_link_ensure(r.tid, r.lid);
  end loop;
end $$;
