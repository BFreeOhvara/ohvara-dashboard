-- 349_p1209_name_page_retry (P1209, Dec 18) — the /name page on flaky phones.
--   * team_wa_page_name: the SAME name sent again for the same number within an hour of saving it (a double tap, or a
--     retry after the first answer got lost on the way back) now answers 'saved' (with a fresh edit code) instead of
--     "already set up". No leaders note for the repeat. Any other name on a named number is still 'taken'.
--   * name_page_errors: what went wrong on the page (step, error text, browser), so we can see who's stuck. No name, no
--     number, no IP. Written by team-name only (service role); kept 30 days.
-- Service role only. Re-runnable. No data change.

begin;

create table if not exists public.name_page_errors (
  id bigserial primary key,
  at timestamptz not null default now(),
  step text not null check (length(step) <= 40),
  error text check (length(error) <= 300),
  ua text check (length(ua) <= 300),
  net text check (length(net) <= 80)    -- the network's owner as Cloudflare names it (e.g. a VPN), never the IP
);
alter table public.name_page_errors enable row level security;
revoke all on public.name_page_errors from public, anon, authenticated;
grant select, insert, delete on public.name_page_errors to service_role;
grant usage on sequence public.name_page_errors_id_seq to service_role;

create or replace function public.name_page_error_add(p_step text, p_error text, p_ua text, p_net text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  delete from name_page_errors where at < now() - interval '30 days';
  insert into name_page_errors (step, error, ua, net)
  values (left(coalesce(nullif(btrim(p_step), ''), 'unknown'), 40), left(p_error, 300), left(p_ua, 300), left(p_net, 80));
end; $$;
revoke all on function public.name_page_error_add(text, text, text, text) from public, anon, authenticated;
grant execute on function public.name_page_error_add(text, text, text, text) to service_role;

CREATE OR REPLACE FUNCTION public.team_wa_page_name(p_team uuid, p_number text, p_first text, p_last text, p_edit text DEFAULT NULL::text, p_edit_number text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tid uuid := team_bot_team(p_team); s team_wa_senders; old team_wa_senders; st jsonb; n int; tgt text;
        f text := nullif(regexp_replace(btrim(coalesce(p_first, '')), '\s+', ' ', 'g'), '');
        l text := nullif(regexp_replace(btrim(coalesce(p_last, '')), '\s+', ' ', 'g'), '');
        nm text;
begin
  if tid is null then raise exception 'No team' using errcode = 'P0001'; end if;
  if coalesce(p_number, '') !~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$' then
    raise exception 'Add your 10-digit WhatsApp number' using errcode = '22023';
  end if;
  if f is null or l is null or length(f) > 30 or length(l) > 30
     or f !~ '[[:alpha:]]' or l !~ '[[:alpha:]]' or (f || l) ~ '[0-9@#$%&*_=+<>/\\|{}\[\]!?:;,"()~^`]' then
    raise exception 'Add your first and last name' using errcode = '22023';
  end if;
  nm := f || ' ' || l;

  if p_edit is not null then
    select value into st from team_bot_state where key = 'name_edit:' || coalesce(p_edit_number, '');
    if st is null or (st->>'until')::timestamptz < now() or st->>'h' <> encode(sha256(convert_to(p_edit, 'UTF8')), 'hex') then
      raise exception 'That edit timed out. Fill the form in again' using errcode = '22023';
    end if;
    select * into old from team_wa_senders where team_id = tid and sender_key = p_edit_number for update;
    if not found or nullif(btrim(old.real_name), '') is null then
      raise exception 'That edit timed out. Fill the form in again' using errcode = '22023';
    end if;
    if p_number <> p_edit_number then
      if team_sender_agent(tid, p_number) is not null then return jsonb_build_object('state', 'taken'); end if;
      select * into s from team_wa_senders where team_id = tid and sender_key = p_number;
      if found and nullif(btrim(s.real_name), '') is not null then return jsonb_build_object('state', 'taken'); end if;
      perform team_wa_move_sender(tid, p_edit_number, p_number);
      update team_wa_senders set real_name = nm, named_by = null, named_at = now() where team_id = tid and sender_key = p_number;
      perform team_bot_name_note_add(jsonb_build_object('kind', 'moved', 'name', nm, 'ends', right(p_number, 4),
                                     'from_ends', right(p_edit_number, 4), 'old_name', btrim(old.real_name), 'at', now()));
    elsif btrim(old.real_name) is distinct from nm then
      update team_wa_senders set real_name = nm, named_by = null, named_at = now() where team_id = tid and sender_key = p_number;
      perform team_bot_name_note_add(jsonb_build_object('kind', 'renamed', 'name', nm, 'old_name', btrim(old.real_name),
                                     'ends', right(p_number, 4), 'at', now()));
    end if;
    delete from team_bot_state where key = 'name_edit:' || p_edit_number;
    return jsonb_build_object('state', 'saved', 'name', nm, 'edit', team_wa_edit_code(p_number));
  end if;

  if team_sender_agent(tid, p_number) is not null then return jsonb_build_object('state', 'taken'); end if;
  insert into team_wa_senders (team_id, sender_key) values (tid, p_number) on conflict (team_id, sender_key) do nothing;
  select * into s from team_wa_senders where team_id = tid and sender_key = p_number for update;
  if nullif(btrim(s.real_name), '') is not null then
    -- P1209: the same person sending the same name again right after saving (double tap / lost answer) → saved.
    if lower(btrim(s.real_name)) = lower(nm) and coalesce(s.named_via, 'self') = 'self' and s.named_at > now() - interval '1 hour' then
      return jsonb_build_object('state', 'saved', 'name', btrim(s.real_name), 'edit', team_wa_edit_code(p_number));
    end if;
    return jsonb_build_object('state', 'taken');
  end if;

  select count(*), min(sender_key) into n, tgt from team_wa_senders
   where team_id = tid and sender_key <> p_number and lower(btrim(real_name)) = lower(nm);
  if n = 1 then
    select btrim(real_name) into nm from team_wa_senders where team_id = tid and sender_key = tgt;
    perform team_wa_move_sender(tid, tgt, p_number);
    update team_wa_senders set real_name = nm, named_by = null, named_at = now() where team_id = tid and sender_key = p_number;
    perform team_bot_name_note_add(jsonb_build_object('kind', 'moved', 'name', nm, 'ends', right(p_number, 4),
                                   'from_ends', right(tgt, 4), 'at', now()));
    return jsonb_build_object('state', 'saved', 'moved', true, 'name', nm, 'edit', team_wa_edit_code(p_number));
  end if;

  update team_wa_senders set real_name = nm, named_by = null, named_at = now() where team_id = tid and sender_key = p_number;
  perform team_bot_name_note_add(jsonb_build_object('kind', 'saved', 'name', nm, 'ends', right(p_number, 4), 'us', true, 'at', now()));
  return jsonb_build_object('state', 'saved', 'name', nm, 'edit', team_wa_edit_code(p_number));
end; $function$;
revoke all on function public.team_wa_page_name(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.team_wa_page_name(uuid, text, text, text, text, text) to service_role;

commit;
