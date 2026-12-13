-- 323_p1162_create_account — P1162 (Brayden, Dec 12): a smoother Create account, invited or not.
--
--   1. Names are capitalized when saved, whatever saves them (website, phone apps, invite, Google/Apple, Settings):
--      spaces trimmed and collapsed; a word typed all lowercase or ALL CAPS gets a capital at the start and after a
--      hyphen or apostrophe ("mary-jane o'brien" → "Mary-Jane O'Brien", "JOHN" → "John"); a word typed in mixed
--      case is kept exactly ("McDonald", "DeShawn"). Roman-numeral suffixes after the first word stay as typed
--      ("III"). Left alone: a name with an @ (P1024 handles those), the 'New user' / 'Deleted user' stand-ins, and
--      initials in capitals (1-2 letters: "AJ", "TJ"), and words that aren't only letters, hyphens, apostrophes, periods. At 323 no existing profile changes (checked on
--      live, Dec 12): the trigger only runs when a name is saved.
--   2. Google / Apple from an invite while public sign-up is closed: /join asks claim-invite for a short hold (15
--      minutes, by token) before leaving for Google/Apple. handle_new_user lets one brand-new Google/Apple account
--      through per hold, as a plain agent with source 'invite' (never a higher role: the hold can't know who comes
--      back). The page then claims the invite by token as that signed-in person (claim-invite claim_oauth), which
--      puts them on the team. Only agent invites offer Google/Apple.

-- ── 1. Name capitals ──────────────────────────────────────────────────────────────────────────────────────────────
-- One word: lowercase, then a capital at the start and after a hyphen or apostrophe.
create or replace function public.name_case_word(w text) returns text
language plpgsql immutable set search_path = public as $$
declare lw text := lower(w); o text := ''; i int;
begin
  for i in 1 .. length(lw) loop
    o := o || case when i = 1 or substr(lw, i - 1, 1) in ('-', '''', '’') then upper(substr(lw, i, 1)) else substr(lw, i, 1) end;
  end loop;
  return o;
end;
$$;
revoke execute on function public.name_case_word(text) from public, anon;
grant execute on function public.name_case_word(text) to authenticated, service_role;

-- A whole name. Left alone: an email, the 'New user' / 'Deleted user' stand-ins, initials in capitals ("AJ"), and any
-- word that isn't only letters, hyphens, apostrophes and periods ("agent_a", "3rd").
create or replace function public.name_case(p text) returns text
language sql immutable set search_path = public as $$
  select case
    when p is null then null
    when p like '%@%' or btrim(p) in ('New user', 'Deleted user') then p
    else (
      select string_agg(
        case
          when o > 1 and w ~ '^(II|III|IV|V|VI|VII|VIII|IX|X)$' then w
          when length(w) <= 2 and w = upper(w) and w <> lower(w) then w  -- initials: AJ, TJ
          when w !~ '^[[:alpha:]''’.-]+$' then w
          when w = lower(w) or w = upper(w) then public.name_case_word(w)
          else w
        end, ' ' order by o)
      from regexp_split_to_table(btrim(p), '\s+') with ordinality t(w, o)
      where w <> ''
    )
  end
$$;
revoke execute on function public.name_case(text) from public, anon;
grant execute on function public.name_case(text) to authenticated, service_role;

create or replace function public.profiles_name_case() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.full_name is not null then
    new.full_name := coalesce(nullif(public.name_case(new.full_name), ''), new.full_name);
  end if;
  return new;
end;
$$;
revoke execute on function public.profiles_name_case() from public, anon, authenticated;

drop trigger if exists profiles_name_case on public.profiles;
create trigger profiles_name_case before insert or update of full_name on public.profiles
  for each row execute function public.profiles_name_case();

-- ── 2. Google / Apple from an invite ──────────────────────────────────────────────────────────────────────────────
create table if not exists public.invite_oauth_holds (
  id uuid primary key default gen_random_uuid(),
  invite_id uuid not null references public.rep_invites(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes',
  used_by uuid,
  used_at timestamptz
);
create index if not exists invite_oauth_holds_open_idx on public.invite_oauth_holds (created_at) where used_by is null;
create index if not exists invite_oauth_holds_invite_idx on public.invite_oauth_holds (invite_id);
alter table public.invite_oauth_holds enable row level security;
revoke all on public.invite_oauth_holds from public, anon, authenticated;
grant all on public.invite_oauth_holds to service_role;
comment on table public.invite_oauth_holds is
  'P1162: one brand-new Google/Apple account per row may be made while public sign-up is closed (handle_new_user). Written by claim-invite oauth_start; 15 minutes; service role only.';

create or replace function public.handle_new_user()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  colors text[] := array['red', 'blue', 'green', 'yellow'];
  v_role text := new.raw_app_meta_data->>'role';
  v_provider text := new.raw_app_meta_data->>'provider';
  v_pending_role text;
  v_source text;
  v_terms_version text;
  v_terms_accepted_at timestamptz;
  v_hold uuid;
begin
  delete from pending_signups where created_at < now() - interval '1 hour';

  delete from pending_signups where email = lower(new.email)
    returning role, source, terms_version, terms_accepted_at
    into v_pending_role, v_source, v_terms_version, v_terms_accepted_at;
  v_role := coalesce(v_role, v_pending_role);

  -- P1162: Google / Apple from an invite (/join held a spot first). Always a plain agent; the invite's team comes
  -- after, when the page claims it by token as this person (claim-invite claim_oauth).
  if v_role is null and v_provider in ('google', 'apple') then
    update invite_oauth_holds set used_by = new.id, used_at = now()
     where id = (select id from invite_oauth_holds where used_by is null and expires_at > now()
                  order by created_at limit 1 for update skip locked)
    returning id into v_hold;
    if v_hold is not null then
      v_role := 'agent';
      v_source := 'invite';
    end if;
  end if;

  -- P999: Google / Apple, while sign-up is open. Same rules as a sign-up-page account.
  if v_role is null and v_provider in ('google', 'apple')
     and coalesce((select self_signup_open from app_settings where id = 1), false) then
    v_role := 'agent';
    v_source := 'self';
  end if;

  -- P1004: 'admin' only from an owner's admin invite (claim-invite, service role).
  if v_role is null or v_role not in ('agent', 'fulfillment', 'admin') then
    raise exception 'Accounts are made from an invite only' using errcode = '42501';
  end if;
  insert into profiles (id, email, full_name, role, username, avatar_color,
                        signup_source, terms_version, terms_accepted_at)
  values (
    new.id,
    new.email,
    -- P1024: never the email. No name given = 'New user' until the person types theirs.
    coalesce(
      nullif(case when new.raw_user_meta_data->>'full_name' like '%@%' then '' else btrim(new.raw_user_meta_data->>'full_name') end, ''),
      nullif(case when new.raw_user_meta_data->>'name' like '%@%' then '' else btrim(new.raw_user_meta_data->>'name') end, ''),
      'New user'),
    v_role::user_role,
    new.raw_user_meta_data->>'username',
    colors[floor(random() * array_length(colors, 1) + 1)::int],
    coalesce(v_source, 'invite'),
    v_terms_version,
    v_terms_accepted_at
  );
  return new;
end;
$function$;
