-- P1244 (2 of 2) — goes on with the new page. Everyone lands on the one Agents list by themselves, once; and nothing we send says
-- "the Tracker" anymore. Rights are unchanged (nobody runs team_people_sync directly).

create or replace function public.team_people_sync(p_team uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record; pid uuid; oth uuid; n int; tz text := 'America/Chicago';
begin
  perform pg_advisory_xact_lock(hashtext('team_people:' || p_team));
  -- a. applicants (not the closed ones)
  for r in select a.*, btrim(a.first_name || ' ' || a.last_name) nm, team_step_of(a.stage, a.path) st from team_applications a
            where a.team_id = p_team and a.stage <> 'not_fit' and not exists (select 1 from team_people p where p.application_id = a.id)
            order by a.created_at loop
    pid := null;
    -- applied again: the same record follows the newer application
    select p.id into pid from team_people p left join team_applications o on o.id = p.application_id
     where p.team_id = p_team and (o.id is null or o.stage = 'not_fit')
       and (lower(p.email) = lower(r.email) or sms_e164(p.phone) = sms_e164(r.phone)) order by p.created_at limit 1;
    if pid is null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.application_id is null and team_name_key(p.name) = team_name_key(r.nm);
      if n <> 1 then pid := null; end if;
    end if;
    if pid is not null then
      update team_people set application_id = r.id, phone = coalesce(phone, r.phone), email = coalesce(email, r.email), updated_at = now() where id = pid;
      select p.step into r.st from team_people p where p.id = pid and team_step_no(p.step) > team_step_no(r.st);
      if r.st is not null and r.st is distinct from team_step_of(r.stage, r.path) then perform team_people_app_stage(r.id, r.st, 'Same person, already further on'); end if;
    else
      insert into team_people (team_id, application_id, name, phone, email, step, step_at, step_dates, handler)
      values (p_team, r.id, r.nm, r.phone, r.email, r.st, coalesce(r.stage_at, r.created_at), jsonb_build_object(r.st, coalesce(r.stage_at, r.created_at)), r.assigned_to);
    end if;
  end loop;
  -- b. people on the team in Ohvara (members)
  for r in select m.agent_id, m.joined_at, m.role, p.full_name nm, p.phone, p.email, nullif(btrim(p.npn), '') npn from agent_team_members m join profiles p on p.id = m.agent_id
            where m.team_id = p_team and coalesce(btrim(p.full_name), '') <> ''
              and not exists (select 1 from team_people x where x.team_id = p_team and x.agent_id = m.agent_id) order by m.joined_at loop
    pid := null;
    select p.id into pid from team_people p where p.team_id = p_team and p.agent_id is null
       and (lower(p.email) = lower(r.email) or sms_e164(p.phone) = sms_e164(r.phone) or sms_e164(r.phone) = any(p.sender_keys))
       and not r.agent_id = any(p.not_same) order by p.created_at limit 1;
    if pid is null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.agent_id is null and team_name_key(p.name) = team_name_key(r.nm) and not r.agent_id = any(p.not_same);
      if n <> 1 then pid := null; end if;
    end if;
    if pid is not null then
      update team_people set agent_id = r.agent_id, phone = coalesce(phone, r.phone), email = coalesce(email, r.email), npn = coalesce(npn, r.npn), updated_at = now() where id = pid;
    elsif r.role <> 'leader' then
      -- P1244: licensed as far as we know = Contracting, else Studying. Either is a guess until a leader says so ("Check this").
      insert into team_people (team_id, agent_id, name, phone, email, npn, step, step_at, step_dates)
      select p_team, r.agent_id, btrim(r.nm), r.phone, r.email, r.npn, x.st, r.joined_at, jsonb_build_object(x.st, r.joined_at)
        from (select case when r.npn is not null then 'contracting' else 'studying' end st) x;
    end if;
  end loop;
  -- c. WhatsApp numbers with a name or a deal
  for r in select s.sender_key, s.first_at, nullif(btrim(s.real_name), '') real_name, coalesce(nullif(btrim(s.real_name), ''), nullif(btrim(s.wa_name), '')) nm,
                  team_sender_agent(p_team, s.sender_key) agent
             from team_wa_senders s where s.team_id = p_team
              and (nullif(btrim(s.real_name), '') is not null or exists (select 1 from team_wins w where w.team_id = p_team and w.sender_key = s.sender_key and w.deleted_at is null))
            order by s.first_at loop
    select p.id into pid from team_people p where p.team_id = p_team and r.sender_key = any(p.sender_keys) limit 1;
    if r.agent is not null then
      -- it's someone with an account: their sales already count under it
      if pid is not null and exists (select 1 from team_people x where x.team_id = p_team and x.agent_id = r.agent and x.id <> pid) then
        perform team_people_merge((select x.id from team_people x where x.team_id = p_team and x.agent_id = r.agent), pid);
      elsif pid is not null then update team_people set agent_id = r.agent where id = pid and agent_id is null and not r.agent = any(not_same);
      end if;
      continue;
    end if;
    if pid is null and r.sender_key like '+%' then
      select p.id into pid from team_people p where p.team_id = p_team and sms_e164(p.phone) = r.sender_key order by p.created_at limit 1;
    end if;
    if pid is null and r.real_name is not null then
      select count(*), min(p.id::text)::uuid into n, pid from team_people p where p.team_id = p_team and p.agent_id is null and team_name_key(p.name) = team_name_key(r.real_name);
      if n <> 1 then pid := null; end if;
      -- a leader's own second number isn't a new person
      if pid is null and exists (select 1 from profiles f where f.id in (select team_leaders(p_team)) and team_name_key(f.full_name) = team_name_key(r.real_name)) then continue; end if;
    end if;
    -- a WhatsApp-only record was given the exact name of someone already here (a second number): one person
    if pid is not null and r.real_name is not null and exists (select 1 from team_people p where p.id = pid and p.application_id is null and p.agent_id is null and team_name_key(p.name) <> team_name_key(r.real_name)) then
      select count(*), min(p.id::text)::uuid into n, oth from team_people p where p.team_id = p_team and p.id <> pid and team_name_key(p.name) = team_name_key(r.real_name) and not pid = any(p.not_same);
      if n = 1 then perform team_people_merge(oth, pid); continue; end if;
    end if;
    if pid is not null then
      update team_people set sender_keys = array_append(sender_keys, r.sender_key), updated_at = now() where id = pid and not r.sender_key = any(sender_keys);
      -- named since: only for someone we know from WhatsApp alone
      update team_people set name = r.real_name, updated_at = now() where id = pid and application_id is null and agent_id is null and npn is null
         and sender_keys = array[r.sender_key] and r.real_name is not null and confirmed_at is null and name <> r.real_name;
    else
      insert into team_people (team_id, sender_keys, name, phone, step, step_at, step_dates)
      values (p_team, array[r.sender_key], left(coalesce(r.nm, 'WhatsApp number'), 120), case when r.sender_key like '+%' then r.sender_key end,
              'studying', r.first_at, jsonb_build_object('studying', r.first_at));   -- a deal moves them to Selling just below
    end if;
  end loop;
  -- P1244: the same license number, email or phone on two records is one person when the first names
  -- agree too (Ben / Benny), unless a leader said it isn't. A couple can share a phone: other names are left for "Same person?",
  -- because joining can't be undone. The one with the
  -- account stays, then the one who applied, then the older one. Two accounts or two applications are left for a leader.
  for r in select k.id keep, d.id drop_ from team_people k join team_people d on d.team_id = k.team_id and d.id <> k.id
            where k.team_id = p_team and k.out is null and d.out is null
              and (k.npn = d.npn or lower(k.email) = lower(d.email) or sms_e164(k.phone) = sms_e164(d.phone))
              and least(length(split_part(team_name_key(k.name), ' ', 1)), length(split_part(team_name_key(d.name), ' ', 1))) >= 2
              and (starts_with(split_part(team_name_key(k.name), ' ', 1), split_part(team_name_key(d.name), ' ', 1))
                or starts_with(split_part(team_name_key(d.name), ' ', 1), split_part(team_name_key(k.name), ' ', 1)))
              and not d.id = any(k.not_same) and not k.id = any(d.not_same)
              and (k.agent_id is null or d.agent_id is null) and (k.application_id is null or d.application_id is null)
              and ((k.agent_id is not null)::int, (k.application_id is not null)::int, -extract(epoch from k.created_at), k.id::text)
                > ((d.agent_id is not null)::int, (d.application_id is not null)::int, -extract(epoch from d.created_at), d.id::text)
            order by k.created_at loop
    perform team_people_merge(r.keep, r.drop_);
  end loop;
  -- d. Recruiting is the truth for an applicant's step and who has them. "Joined" never moves anyone back.
  update team_people p set step = x.st, step_at = x.at, step_dates = p.step_dates || jsonb_build_object(x.st, x.at), updated_at = now()
    from (select a.id, team_step_of(a.stage, a.path) st, coalesce(a.stage_at, a.created_at) at, a.stage from team_applications a where a.team_id = p_team and a.stage <> 'not_fit') x
   where p.application_id = x.id and p.step <> x.st and not (x.stage = 'joined' and team_step_no(p.step) >= team_step_no('studying'));
  update team_people p set handler = a.assigned_to, updated_at = now() from team_applications a
   where a.id = p.application_id and a.stage <> 'not_fit' and p.team_id = p_team and p.handler is distinct from a.assigned_to;
  -- e. An approved deal since they reached this step (or on someone nobody has touched yet): they're selling.
  for r in select p.id, p.application_id, p.step, s.first_at, s.last_at from team_people p join team_people_sales(p_team) s on s.person = p.id
            where p.team_id = p_team and p.step <> 'selling' and (s.last_at > p.step_at or p.confirmed_at is null) loop
    update team_people set step = 'selling', step_at = case when application_id is null and confirmed_at is null then r.first_at else r.last_at end,
           step_dates = step_dates || jsonb_build_object('selling', r.first_at),
           dates = jsonb_build_object('live_at', (r.first_at at time zone tz)::date) || dates, updated_at = now() where id = r.id;
    if r.application_id is not null then perform team_people_app_stage(r.application_id, 'selling', 'Deal posted');
    else perform team_people_say(r.id, null, 'Deal posted', 'step', 'Moved to Selling'); end if;
  end loop;
end; $$;

-- ── the words and the links inside what the database sends ─────────────────────────────────────────────────────────────
do $do$
declare f record; d text; n text; w text[]; words text[] := array[
  ['?tab=tracker', '?tab=agents'],
  ['|| '' on the Tracker.'',', '|| ''.'','],
  ['is already on the Tracker', 'is already on the Agents list'],
  ['Already on the Tracker', 'Already on your team'],
  ['. On the Tracker at ', '. Now at '],
  ['The Tracker and the check-in buttons', 'The Agents list and the check-in buttons'],
  ['already off the Tracker', 'already off the Agents list'],
  ['Set it in the Tracker''''s settings', 'Set it in the status rules'],
  ['Fix it on the Tracker', 'Fix it on their page'],
  ['Tracker rules', 'Status rules'],
  ['Added to the Tracker', 'Added to the Agents list']];
begin
  for f in select p.oid, p.oid::regprocedure::text sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
            and p.prosrc ~ 'Tracker|tab=tracker' loop
    d := pg_get_functiondef(f.oid); n := d;
    foreach w slice 1 in array words loop n := replace(n, w[1], w[2]); end loop;
    if n is distinct from d then execute n; end if;
  end loop;
end $do$;
