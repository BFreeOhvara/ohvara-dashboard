-- 287 — P1104 (Nov 29): Kinward Protection web-form leads (kinwardprotection.com).
--
-- The lead-facing brand is now Kinward Protection. Its own site's quote form posts to the kinward-lead edge function,
-- which calls web_intake_lead(p, c) below:
--   1. lead_consents: the proof of consent for every web-form submission — the exact wording and its version, the
--      ticked box, the time, IP, user agent and page URL. Admins read it; only the service role writes it.
--   2. ai_consent_versions gets 'kw-v1' with the wording. covers_ai stays FALSE: the AI caller won't call these leads
--      until Brayden (with the lawyer) marks the approved wording as covering AI calls.
--   3. web_intake_lead(p, c): the existing fresh-lead intake, ghl_intake_lead(p) (253/281: 30-day phone dedupe, routing
--      by the agent code from the ad link, lead_intake log, the admin "unmatched" push, coverage type), plus the
--      lead_consents row, in one transaction. A repeat phone still records its new consent against the first lead.
-- Nothing here turns a switch on.

begin;

do $$
begin
  if to_regprocedure('public.ghl_intake_lead(jsonb)') is null then raise exception '287 needs 253/281 applied first'; end if;
  if to_regclass('public.ai_consent_versions') is null then raise exception '287 needs 244 applied first'; end if;
end $$;

-- ── 1. Proof of consent ─────────────────────────────────────────────────────
create table if not exists public.lead_consents (
  id            bigint generated always as identity primary key,
  lead_id       uuid references public.leads(id) on delete set null,
  intake_key    text check (char_length(intake_key) <= 120),
  source        text not null check (source in ('kinward_web')),
  version       text not null references public.ai_consent_versions(version),
  wording       text not null check (char_length(wording) between 20 and 2000),
  checked       boolean not null check (checked),
  consented_at  timestamptz not null,
  ip            text check (char_length(ip) <= 64),
  user_agent    text check (char_length(user_agent) <= 500),
  page_url      text check (char_length(page_url) <= 500),
  created_at    timestamptz not null default now()
);
create index if not exists lead_consents_lead_idx on public.lead_consents (lead_id);
alter table public.lead_consents enable row level security;
revoke all on public.lead_consents from public, anon, authenticated;
grant select on public.lead_consents to authenticated;
drop policy if exists lead_consents_admin_read on public.lead_consents;
create policy lead_consents_admin_read on public.lead_consents for select to authenticated using (public.is_admin());
comment on table public.lead_consents is
  'P1104: proof of consent per web-form submission (kinwardprotection.com): exact wording + version, box ticked, time, IP, user agent, page URL. Admins only; written by web_intake_lead.';

-- ── 2. The wording version ──────────────────────────────────────────────────
-- DRAFT until Brayden approves (P1104). Same text as kinward-lead/core.ts KW_CONSENT_TEXT and kinward-site.
insert into public.ai_consent_versions (version, covers_ai, wording) values ('kw-v1', false,
  'By checking this box, I agree that Kinward Protection (operated by Ohvara) and the licensed insurance agents it '
  || 'works with may contact me about life insurance at the phone number and email I entered, including by phone calls '
  || 'and text messages that may use automated technology, an artificial or AI voice, or prerecorded messages, even if '
  || 'my number is on a Do Not Call list. My consent is not a condition of buying anything. Message frequency varies. '
  || 'Msg & data rates may apply. Reply STOP to opt out or HELP for help.')
on conflict (version) do nothing;

-- ── 3. Intake + consent, one transaction ────────────────────────────────────
-- p: the ghl_intake_lead payload. c: { version, wording, checked, consented_at, ip, user_agent, page_url }.
create or replace function public.web_intake_lead(p jsonb, c jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_ver text := nullif(btrim(c->>'version'), '');
  r     jsonb;
begin
  if coalesce((c->>'checked')::boolean, false) is not true then raise exception 'consent not given' using errcode = '22023'; end if;
  if v_ver is null or v_ver is distinct from p->>'consent_text_version'
     or not exists (select 1 from ai_consent_versions where version = v_ver) then
    raise exception 'unknown consent version' using errcode = '22023';
  end if;
  r := public.ghl_intake_lead(p);
  insert into lead_consents (lead_id, intake_key, source, version, wording, checked, consented_at, ip, user_agent, page_url)
  values ((r->>'lead_id')::uuid, left(p->>'intake_key', 120), 'kinward_web', v_ver, c->>'wording', true,
          coalesce((c->>'consented_at')::timestamptz, now()), left(c->>'ip', 64), left(c->>'user_agent', 500),
          left(c->>'page_url', 500));
  return r;
end; $$;
revoke execute on function public.web_intake_lead(jsonb, jsonb) from public, anon, authenticated;
grant  execute on function public.web_intake_lead(jsonb, jsonb) to service_role;

commit;
