-- P1242 (Quincy's doc, Dec 23) — announcements and contests from a Team Leader, and the interview questions on a recruiting call.
--   * On per team (team_news_settings.is_on). Only the test team is on after this file. Nobody is alerted by this file.
--   * Only that team's active members can read any of it; only its Team Leaders can post, edit, end or delete.
--   * A contest reads the leaderboard's own sales (team_sales_of + team_sender_deals) and ends by its date. Teammates get the top 3
--     and themselves, nobody else's numbers. Prizes are the leader's words: nothing here promises or pays.
--   * Bell only, at most two alerts a Central day per team, one per announcement. An edit never alerts again.
--   * Discord only when the leader ticked it, only for a team whose channel is connected (discord_on), never the test team.
--   * Interview answers: Team Leaders of the team only, kept with the question's own words. Questions about age, health, family,
--     religion or immigration, and demands for set hours, are refused here too.
create table public.team_news_settings (
  team_id    uuid primary key references public.agent_teams(id) on delete cascade,
  is_on      boolean not null default false,
  discord_on boolean not null default false,
  questions  jsonb check (questions is null or (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) between 1 and 12)),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
create table public.team_news (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.agent_teams(id) on delete cascade,
  by_id      uuid references public.profiles(id) on delete set null,
  by_name    text not null,
  title      text not null check (char_length(title) between 3 and 80),
  body       text not null default '' check (char_length(body) <= 600),
  picture    text check (picture is null or char_length(picture) <= 120),
  goal       text check (goal in ('sales', 'ap')),
  prize      text not null default '' check (char_length(prize) <= 120),
  at         timestamptz not null default now(),
  count_from timestamptz not null,
  ends_at    timestamptz,
  ended_at   timestamptz,
  edited_at  timestamptz,
  deleted_at timestamptz,                 -- kept as an empty row so a deleted one still counts toward the day's two alerts
  alerted    boolean not null default false,
  discord    boolean not null default false,
  discord_at timestamptz,
  check (goal is null or ends_at is not null)
);
create index team_news_team on public.team_news (team_id, at desc);
create table public.team_news_reads (
  news_id    uuid not null references public.team_news(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  at         timestamptz not null default now(),
  primary key (news_id, profile_id)
);
create index team_news_reads_who on public.team_news_reads (profile_id);
create table public.recruit_answers (
  application_id uuid not null references public.team_applications(id) on delete cascade,
  question_id    text not null check (question_id ~ '^[a-z0-9]{1,24}$'),
  question       text not null check (char_length(question) <= 200),
  answer         text not null check (char_length(answer) <= 500),
  by_id          uuid references public.profiles(id) on delete set null,
  by_name        text,
  at             timestamptz not null default now(),
  primary key (application_id, question_id)
);
alter table public.team_news_settings enable row level security;
alter table public.team_news enable row level security;
alter table public.team_news_reads enable row level security;
alter table public.recruit_answers enable row level security;
revoke all on public.team_news_settings, public.team_news, public.team_news_reads, public.recruit_answers from public, anon, authenticated;

-- 1. Who -------------------------------------------------------------------------------------------------------------------------
-- The signed-in agent's team, when announcements are on for it and the team itself is on.
create function public.team_news_team() returns uuid
language sql stable security definer set search_path = public as $$
  select t.id from agent_teams t join team_news_settings s on s.team_id = t.id and s.is_on join profiles p on p.id = auth.uid()
   where t.id = coalesce(agent_team_of(auth.uid()), agent_team_led_by(auth.uid())) and t.active
     and p.role::text = 'agent' and coalesce(p.is_active, true) and (t.kind = 'house' or agency_is_on(t.status))
$$;
create function public.team_news_leads(p_team uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_team is not null and auth.uid() is not null and p_team = team_news_team() and auth.uid() in (select team_leaders(p_team))
$$;
create function public.team_news_day(p_at timestamptz default now()) returns timestamptz   -- the start of that Central day
language sql stable set search_path = public as $$ select date_trunc('day', p_at at time zone 'America/Chicago') at time zone 'America/Chicago' $$;
create function public.team_news_alerts_left(p_team uuid) returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, 2 - count(*)::int) from team_news where team_id = p_team and alerted and at >= team_news_day()
$$;

-- 2. A contest's standings: the top 3 places and the viewer -------------------------------------------------------------------------
create function public.team_news_board(p_news public.team_news, p_me uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  with s as (
    select x.agent::text id, x.ap from team_sales_of((p_news).team_id) x
     where x.at >= (p_news).count_from and x.at <= least(coalesce((p_news).ended_at, 'infinity'), coalesce((p_news).ends_at, 'infinity'))
    union all
    select 'wa:' || left(md5(d.sender_key), 12), d.ap from team_sender_deals((p_news).team_id) d
     where d.at >= (p_news).count_from and d.at <= least(coalesce((p_news).ended_at, 'infinity'), coalesce((p_news).ends_at, 'infinity'))),
  g as (select id, count(*)::int sales, coalesce(sum(ap), 0) ap from s group by id),
  r as (select g.*, rank() over (order by case when (p_news).goal = 'ap' then ap else sales end desc, case when (p_news).goal = 'ap' then sales else ap end desc) n from g)
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'sales', r.sales, 'ap', r.ap, 'you', r.id = p_me::text,
           'name', case when r.id = p_me::text then 'You' else coalesce(team_short_name(p.full_name), team_sender_label(w, true), 'Agent') end) order by r.n, r.id), '[]'::jsonb)
    from r left join profiles p on p.id::text = r.id
    left join lateral (select x.* from team_wa_senders x where x.team_id = (p_news).team_id and 'wa:' || left(md5(x.sender_key), 12) = r.id limit 1) w on true
   where r.n <= 3 or r.id = p_me::text
$$;

-- 3. What Overview shows --------------------------------------------------------------------------------------------------------------
create function public.team_news_mine() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := team_news_team(); lead boolean; s team_news_settings; n_people int;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if tid is null then return jsonb_build_object('on', false); end if;
  lead := team_news_leads(tid);
  select * into s from team_news_settings where team_id = tid;
  select count(*)::int into n_people from agent_team_members m join profiles p on p.id = m.agent_id and coalesce(p.is_active, true)
   where m.team_id = tid and m.agent_id not in (select team_leaders(tid));
  return jsonb_build_object('on', true, 'leader', lead, 'now', now()) ||
    case when lead then jsonb_build_object('team', tid, 'alerts_left', team_news_alerts_left(tid),
      'discord', s.discord_on and exists (select 1 from agent_teams where id = tid and not is_test)) else '{}'::jsonb end ||
    jsonb_build_object('rows', coalesce((select jsonb_agg(x.j order by x.at desc) from (
      select n.at, jsonb_build_object('id', n.id, 'title', n.title, 'body', n.body, 'picture', n.picture, 'goal', n.goal, 'prize', n.prize, 'by', n.by_name,
               'at', n.at, 'count_from', n.count_from, 'ends_at', n.ends_at, 'ended_at', n.ended_at,
               'read', exists (select 1 from team_news_reads r where r.news_id = n.id and r.profile_id = me),
               'board', case when n.goal is not null then team_news_board(n, me) else '[]'::jsonb end)
             || case when lead then jsonb_build_object('people', n_people, 'discord', n.discord, 'reads', (
                  select count(*) from team_news_reads r join agent_team_members m on m.agent_id = r.profile_id and m.team_id = tid join profiles p on p.id = m.agent_id and coalesce(p.is_active, true)
                   where r.news_id = n.id and r.profile_id not in (select team_leaders(tid)))) else '{}'::jsonb end j
        from team_news n where n.team_id = tid and n.deleted_at is null and n.at > now() - interval '1 year'
       order by n.at desc limit 20) x), '[]'::jsonb));
end; $$;

-- 4. The leader's side ------------------------------------------------------------------------------------------------------------------
create function public.team_news_save(p_id uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); tid uuid := team_news_team(); n team_news; who text; m uuid; ping boolean := false; r record;
  v_title text := btrim(coalesce(p ->> 'title', '')); v_body text := btrim(coalesce(p ->> 'body', '')); v_goal text := nullif(p ->> 'goal', '');
  v_prize text := btrim(coalesce(p ->> 'prize', '')); v_pic text := nullif(p ->> 'picture', ''); v_end timestamptz;
begin
  if not team_news_leads(tid) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  if char_length(v_title) < 3 then raise exception 'Add a title.' using errcode = 'P0001'; end if;
  if char_length(v_title) > 80 or char_length(v_body) > 600 or char_length(v_prize) > 120 then raise exception 'That''s too long.' using errcode = 'P0001'; end if;
  if v_goal is not null and v_goal not in ('sales', 'ap') then raise exception 'Pick a goal from the list.' using errcode = 'P0001'; end if;
  if v_goal is null and v_body = '' then raise exception 'Write what you want to tell them.' using errcode = 'P0001'; end if;
  if v_goal is null then v_prize := ''; end if;
  if nullif(p ->> 'end', '') is not null then
    if p ->> 'end' !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Pick an end day.' using errcode = 'P0001'; end if;
    v_end := ((p ->> 'end')::date + 1)::timestamp at time zone 'America/Chicago' - interval '1 second';
    if v_end <= now() or v_end > now() + interval '1 year' then raise exception 'Pick an end day that hasn''t passed, within a year.' using errcode = 'P0001'; end if;
  end if;
  if v_goal is not null and v_end is null then raise exception 'Pick the day the contest ends.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('team_news:' || tid));   -- two leaders posting at once still make at most two alerts
  if v_pic is not null and not (v_pic like tid || '/%' and exists (select 1 from storage.objects o where o.bucket_id = 'team-news' and o.name = v_pic)) then
    raise exception 'That picture didn''t upload. Try again.' using errcode = 'P0001'; end if;

  if p_id is not null then
    select * into n from team_news where id = p_id and team_id = tid and deleted_at is null for update;
    if n.id is null then raise exception 'That announcement is gone.' using errcode = 'P0001'; end if;
    if n.ended_at is not null or n.ends_at <= now() then raise exception 'It already ended. Post a new one.' using errcode = 'P0001'; end if;
    update team_news set title = v_title, body = v_body, picture = v_pic, goal = v_goal, prize = v_prize, ends_at = v_end, edited_at = now(),
           count_from = case when goal is null and v_goal is not null then team_news_day() else count_from end where id = p_id;   -- one that becomes a contest counts from today
    return jsonb_build_object('id', p_id, 'alerted', false);
  end if;

  if (select count(*) from team_news where team_id = tid and at >= team_news_day()) >= 20 then raise exception 'That''s 20 today. Edit one that''s up, or post again tomorrow.' using errcode = 'P0001'; end if;
  select coalesce(nullif(btrim(full_name), ''), 'Your Team Leader') into who from profiles where id = me;
  ping := team_news_alerts_left(tid) > 0;
  insert into team_news (team_id, by_id, by_name, title, body, picture, goal, prize, count_from, ends_at, alerted, discord)
  values (tid, me, team_short_name(who), v_title, v_body, v_pic, v_goal, v_prize, team_news_day(), v_end, ping,
          coalesce((p ->> 'discord')::boolean, false) and exists (select 1 from team_news_settings s join agent_teams t on t.id = s.team_id where s.team_id = tid and s.discord_on and not t.is_test))
  returning * into n;
  if ping then
    for r in select x.agent_id from agent_team_members x where x.team_id = tid and x.agent_id <> me loop
      perform notify(r.agent_id, 'team_news', split_part(who, ' ', 1) || ' posted: ' || v_title, case when v_prize <> '' then 'Prize: ' || v_prize else left(v_body, 140) end,
                     '/agent?announcement=' || n.id, false, 'news:' || n.id, jsonb_build_object('news_id', n.id));
    end loop;
  end if;
  return jsonb_build_object('id', n.id, 'alerted', ping);
end; $$;

create function public.team_news_end(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not team_news_leads(team_news_team()) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  update team_news set ended_at = now() where id = p_id and team_id = team_news_team() and deleted_at is null and ended_at is null and (ends_at is null or ends_at > now());
  if not found then raise exception 'It already ended.' using errcode = 'P0001'; end if;
end; $$;

-- Gone for everyone, the bell rows too. Returns the picture's path so the app can remove the file.
create function public.team_news_delete(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare pic text;
begin
  if not team_news_leads(team_news_team()) then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  select picture into pic from team_news where id = p_id and team_id = team_news_team() and deleted_at is null for update;
  if not found then raise exception 'That announcement is gone.' using errcode = 'P0001'; end if;
  update team_news set deleted_at = now(), title = 'Deleted', body = '', prize = '', picture = null, discord = false where id = p_id;
  delete from team_news_reads where news_id = p_id;
  delete from notifications where type = 'team_news' and dedupe_key = 'news:' || p_id;
  return pic;
end; $$;

create function public.team_news_read(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into team_news_reads (news_id, profile_id) select n.id, auth.uid() from team_news n where n.id = p_id and n.team_id = team_news_team() and n.deleted_at is null on conflict do nothing;
  update notifications set read = true where profile_id = auth.uid() and type = 'team_news' and dedupe_key = 'news:' || p_id and not read;
end; $$;

-- 5. Discord: the bot takes ticked ones once, and gives back what didn't post --------------------------------------------------------------
create function public.team_bot_news_take(p_team uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  with x as (
    update team_news a set discord_at = now()
     where a.id in (select n.id from team_news n join team_news_settings s on s.team_id = n.team_id and s.is_on and s.discord_on join agent_teams t on t.id = n.team_id and not t.is_test
                     where n.team_id = p_team and n.discord and n.discord_at is null and n.deleted_at is null and n.ended_at is null and (n.ends_at is null or n.ends_at > now()) and n.at > now() - interval '1 day'
                     order by n.at limit 5 for update of n skip locked)
    returning a.*)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'by', by_name, 'title', title, 'body', body, 'goal', goal, 'prize', prize,
           'ends', case when ends_at is not null then to_char(ends_at at time zone 'America/Chicago', 'FMDay, FMMonth FMDD') end) order by at), '[]'::jsonb) into v from x;
  return v;
end; $$;
create function public.team_bot_news_back(p_ids uuid[]) returns void
language sql security definer set search_path = public as $$ update team_news set discord_at = null where id = any(p_ids) $$;

-- 6. The interview questions ------------------------------------------------------------------------------------------------------------
create function public.interview_start() returns jsonb language sql immutable set search_path = public as $$
  select '[{"id":"own","q":"Have you worked for yourself or been paid on a 1099 before? What did that mean to you?"},
    {"id":"why","q":"Why life insurance, and why sales? What do you know about it so far?"},
    {"id":"year","q":"Where do you want to be a year from now, and what do you expect from this?"},
    {"id":"hours","q":"What hours could you give this each week?"},
    {"id":"work","q":"Do you have another job or other work commitments right now?"},
    {"id":"lead","q":"Tell me about a time you led people or got through something hard at work. What makes you a good fit?"}]'::jsonb
$$;
-- null = fine to ask (src/lib/interview1242.js has the same rules).
create function public.interview_problem(p_q text) returns text language sql immutable set search_path = public as $$
  select case
    when char_length(btrim(coalesce(p_q, ''))) < 5 then 'Write the question.'
    when char_length(p_q) > 200 then 'That question is too long.'
    when p_q ~* '\m(how old|your age|their age|age|birth ?day|date of birth|born|pregnan\w*|kids?|child(ren)?|married|marital|spouse|husband|wife|boyfriend|girlfriend|family|families|parents?|religio\w*|church|pray\w*|faith|citizen\w*|immigra\w*|green card|visa status|nationality|health|healthy|medical|medication|disab\w*|illness\w*|sick)\M'
      then 'Leave out age, health, family, religion and immigration.'
    when p_q ~* '\m\d+\s*(\+|plus|or more)?\s*(hours|hrs)\M' or p_q ~* '\m\d{1,2}(:\d{2})?\s*(am|pm)\M' then 'Ask what hours they could give, not for set hours.' end
$$;
-- The team a signed-in Team Leader interviews for, when it's on.
create function public.interview_team() returns uuid
language sql stable security definer set search_path = public as $$ select team_recruit_team() where team_news_leads(team_recruit_team()) $$;

create function public.interview_sheet(p_app uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare tid uuid := interview_team();
begin
  if tid is null then return jsonb_build_object('on', false); end if;
  if not exists (select 1 from team_applications a where a.id = p_app and a.team_id = tid) then raise exception 'That applicant is gone.' using errcode = 'P0001'; end if;
  return jsonb_build_object('on', true, 'list', coalesce((select questions from team_news_settings where team_id = tid), interview_start()),
    'answers', coalesce((select jsonb_object_agg(question_id, jsonb_build_object('q', question, 'a', answer, 'by', by_name)) from recruit_answers where application_id = p_app), '{}'::jsonb));
end; $$;

create function public.interview_answer(p_app uuid, p_question text, p_answer text) returns void
language plpgsql security definer set search_path = public as $$
declare tid uuid := interview_team(); words text; ans text := btrim(coalesce(p_answer, ''));
begin
  if tid is null then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  if not exists (select 1 from team_applications a where a.id = p_app and a.team_id = tid) then raise exception 'That applicant is gone.' using errcode = 'P0001'; end if;
  if exists (select 1 from recruit_calls c where c.application_id = p_app and c.status = 'booked' and c.owner_id <> auth.uid()) then
    raise exception 'Another leader has this call.' using errcode = '42501'; end if;
  if char_length(ans) > 500 then raise exception 'Keep it under 500 characters.' using errcode = 'P0001'; end if;
  if ans = '' then delete from recruit_answers where application_id = p_app and question_id = p_question; return; end if;
  select x ->> 'q' into words from jsonb_array_elements(coalesce((select questions from team_news_settings where team_id = tid), interview_start())) x where x ->> 'id' = p_question;
  if words is null then raise exception 'That question was removed from the list.' using errcode = 'P0001'; end if;
  insert into recruit_answers (application_id, question_id, question, answer, by_id, by_name)
  values (p_app, p_question, words, ans, auth.uid(), (select team_short_name(full_name) from profiles where id = auth.uid()))
  on conflict (application_id, question_id) do update set question = excluded.question, answer = excluded.answer, by_id = excluded.by_id, by_name = excluded.by_name, at = now();
end; $$;

create function public.interview_questions_save(p_list jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare tid uuid := interview_team(); x jsonb; bad text; clean jsonb := '[]'::jsonb;
begin
  if tid is null then raise exception 'Team Leaders only' using errcode = '42501'; end if;
  if jsonb_typeof(p_list) is distinct from 'array' or jsonb_array_length(p_list) not between 1 and 12 then raise exception 'Keep 1 to 12 questions.' using errcode = 'P0001'; end if;
  for x in select * from jsonb_array_elements(p_list) loop
    bad := interview_problem(x ->> 'q');
    if bad is not null then raise exception '%', bad using errcode = 'P0001'; end if;
    if coalesce(x ->> 'id', '') !~ '^[a-z0-9]{1,24}$' or clean @> jsonb_build_array(jsonb_build_object('id', x ->> 'id')) then raise exception 'That didn''t save. Try again.' using errcode = 'P0001'; end if;
    clean := clean || jsonb_build_array(jsonb_build_object('id', x ->> 'id', 'q', btrim(x ->> 'q')));
  end loop;
  update team_news_settings set questions = clean, updated_at = now(), updated_by = auth.uid() where team_id = tid;
end; $$;

-- 7. Pictures: a private bucket. <team>/<file>: that team reads, its leaders add and remove -------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('team-news', 'team-news', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']) on conflict (id) do nothing;
create policy team_news_pic_read on storage.objects for select to authenticated
  using (bucket_id = 'team-news' and split_part(name, '/', 1) = public.team_news_team()::text);
create policy team_news_pic_add on storage.objects for insert to authenticated
  with check (bucket_id = 'team-news' and split_part(name, '/', 1) = public.team_news_team()::text and public.team_news_leads(public.team_news_team()));
create policy team_news_pic_remove on storage.objects for delete to authenticated
  using (bucket_id = 'team-news' and split_part(name, '/', 1) = public.team_news_team()::text and public.team_news_leads(public.team_news_team()));

-- 8. The bell type, and its settings row only for people whose team has announcements ---------------------------------------------------------
insert into public.notification_types (type, roles, label, email_default, email_via, in_bell, push, money, fires, sort, can_mute)
values ('team_news', array['agent'], 'Team announcements', false, null, true, false, false, true, 168, true) on conflict (type) do nothing;
create or replace function public.my_notification_list()
returns jsonb language sql stable security definer set search_path = public as $$
  with lead as (select t.id, coalesce((select is_on from team_ai a where a.team_id = t.id), false) ai, tracker_notes_on(t.id) notes
                  from (select team_recruit_team() id) t where t.id is not null and exists (select 1 from team_leaders(t.id) l where l = auth.uid()))
  select coalesce(jsonb_agg(jsonb_build_object(
           'type', t.type, 'label', case when t.type = 'team_ai' and exists (select 1 from lead where notes) then team_ai_name((select id from lead)) || '’s Sunday wrap-up' else t.label end,
           'push', t.push, 'bell', t.in_bell,
           'email', t.email_via is not null, 'email_on', coalesce(public.notify_email_on(p.id, t.type), false),
           'can_mute', t.can_mute, 'muted', public.notify_muted(p.id, t.type)) order by t.sort), '[]'::jsonb)
    from notification_types t join profiles p on p.id = auth.uid()
   where p.role::text = any (t.roles) and t.fires
     and (t.type not like 'tracker\_%' or exists (select 1 from lead where notes))
     and (t.type not like 'team\_ai%' or exists (select 1 from lead where ai))
     and (t.type <> 'team_news' or team_news_team() is not null)
$$;

-- 9. Who may call what ------------------------------------------------------------------------------------------------------------------
revoke all on function public.team_news_team(), public.team_news_leads(uuid), public.team_news_day(timestamptz), public.team_news_alerts_left(uuid), public.team_news_board(public.team_news, uuid),
  public.team_news_mine(), public.team_news_save(uuid, jsonb), public.team_news_end(uuid), public.team_news_delete(uuid), public.team_news_read(uuid), public.team_bot_news_take(uuid), public.team_bot_news_back(uuid[]),
  public.interview_start(), public.interview_problem(text), public.interview_team(), public.interview_sheet(uuid), public.interview_answer(uuid, text, text), public.interview_questions_save(jsonb)
  from public, anon, authenticated;
grant execute on function public.team_news_team(), public.team_news_leads(uuid), public.team_news_mine(), public.team_news_save(uuid, jsonb), public.team_news_end(uuid), public.team_news_delete(uuid),
  public.team_news_read(uuid), public.interview_sheet(uuid), public.interview_answer(uuid, text, text), public.interview_questions_save(jsonb) to authenticated;   -- the first two are read by the picture rules above
grant execute on function public.team_bot_news_take(uuid), public.team_bot_news_back(uuid[]) to service_role;

insert into public.team_news_settings (team_id, is_on) select id, true from public.agent_teams where is_test on conflict (team_id) do nothing;
