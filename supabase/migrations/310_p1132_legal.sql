-- P1132 — publish the approved legal wording (Brayden's "yes to all", Dec 7).
--  1. Import attestation now covers calls: "...have Kinward Protection call and text them for me..." Version p1132-v1.
--     reactivation_create stores the words and the version on each list (attest_text / attest_version), so the lists
--     accepted under p1100-draft keep their old words and version.
--  2. The agency owner's agreement: a required tick box in the Start a team drawer. agency_start refuses without it and
--     saves the acceptance (version, words, time) in agency_owner_agreements, one row per start.
--  3. agency_find also returns the owner's first name, for the agent's joining notice.
-- Functions are patched in place from their live definitions (exact text swaps, each checked to match once), so
-- nothing else in them changes.

-- ── 1. Attestation ────────────────────────────────────────────────────────────────────────────────────────────
do $$
declare d text; o text := 'I have the right to have Kinward Protection text them for me, and I’m responsible for this list.';
        n text := 'I have the right to have Kinward Protection call and text them for me, and I’m responsible for this list.';
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname = 'reactivation_create';
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception 'P1132: attestation text not found once in reactivation_create'; end if;
  if position('coalesce(p_attest_version, ''p1100-draft'')' in d) = 0 then raise exception 'P1132: version fallback not found'; end if;
  d := replace(d, o, n);
  d := replace(d, 'coalesce(p_attest_version, ''p1100-draft'')', 'coalesce(p_attest_version, ''p1132-v1'')');
  execute d;
end $$;

-- ── 2. Agency owner's agreement ───────────────────────────────────────────────────────────────────────────────
create table if not exists public.agency_owner_agreements (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.agent_teams(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  version text not null,
  agreement_text text not null,
  accepted_at timestamptz not null default now()
);
create index if not exists agency_owner_agreements_team on public.agency_owner_agreements (team_id, accepted_at desc);
alter table public.agency_owner_agreements enable row level security;
drop policy if exists agency_owner_agreements_read on public.agency_owner_agreements;
create policy agency_owner_agreements_read on public.agency_owner_agreements for select to authenticated
  using (owner_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.agency_owner_agreements from anon, authenticated;

do $$
declare d text;
        h_old text := 'public.agency_start(p_name text, p_npn text, p_size text)';
        h_new text := 'public.agency_start(p_name text, p_npn text, p_size text, p_agree boolean DEFAULT false, p_agree_version text DEFAULT NULL::text)';
        chk_at text := '  if agent_team_led_by(me) is not null then';
        chk text := '  if not coalesce(p_agree, false) or coalesce(p_agree_version, '''') <> ''p1132-v1'' then' || chr(10)
                 || '    raise exception ''Tick the agreement first'' using errcode = ''22023'', hint = ''agree'';' || chr(10)
                 || '  end if;' || chr(10);
        log_at text := '  insert into agent_team_log (team_id, agent_id, what, by_id, detail) values (t.id, me, ''agency_start'', me, jsonb_build_object(''size'', p_size));';
        save text := chr(10) || '  insert into agency_owner_agreements (team_id, owner_id, version, agreement_text) values (t.id, me, p_agree_version,'
                 || ' ''I’m starting an agency on Ohvara. I’ll be charged the Agency plan fee now and every month until I cancel. I’m responsible for every charge I choose to pay for my agents, including for every agent on my team for anything I pay for “for the whole team”, and I’ll remove agents who leave. I confirm the NPN I gave is mine and that my agents are licensed for the states they work in.'');';
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname = 'agency_start';
  if position(h_old in d) = 0 then raise exception 'P1132: agency_start header not found'; end if;
  if (length(d) - length(replace(d, chk_at, ''))) / length(chk_at) <> 1 then raise exception 'P1132: agency_start check anchor not found once'; end if;
  if (length(d) - length(replace(d, log_at, ''))) / length(log_at) <> 1 then raise exception 'P1132: agency_start log anchor not found once'; end if;
  d := replace(d, h_old, h_new);
  d := replace(d, chk_at, chk || chk_at);
  d := replace(d, log_at, log_at || save);
  drop function public.agency_start(text, text, text);
  execute d;
end $$;
revoke all on function public.agency_start(text, text, text, boolean, text) from public, anon;
grant execute on function public.agency_start(text, text, text, boolean, text) to authenticated;

-- ── 3. Owner's first name on agency_find ──────────────────────────────────────────────────────────────────────
do $$
declare d text; o text := 'return jsonb_build_object(''id'', t.id, ''name'', t.name);';
        n text := 'return jsonb_build_object(''id'', t.id, ''name'', t.name, ''owner'', (select split_part(coalesce(nullif(btrim(full_name), ''''), ''The owner''), '' '', 1) from profiles where id = t.leader_id));';
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname = 'public' and p.proname = 'agency_find';
  if (length(d) - length(replace(d, o, ''))) / length(o) <> 1 then raise exception 'P1132: agency_find return not found once'; end if;
  execute replace(d, o, n);
end $$;
