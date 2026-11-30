// kinward-lead — the logic, free of Supabase/Deno imports so it runs under node --test with fakes (index.ts wires the
// real database). P1104.
//
// kinwardprotection.com's quote form posts here with no login. Every gate lives in this file: field checks, a
// honeypot, a per-IP / per-phone rate limit, US phone validation. A good lead goes through the existing fresh-lead
// intake, public.ghl_intake_lead (253/281, the name is historical): it dedupes the phone over 30 days, routes by the
// agent code from the ad link (?a=DS-XXXX) and logs lead_intake, and the lead then follows the normal fresh-lead flow
// (AI caller etc.), which stays off behind its own switches. In the same transaction the consent proof is stored (287):
// the exact wording + version, the ticked box, the time, IP, user agent and page URL.
//
// The caller only ever gets { ok: true } or a field error. A bot, a repeat phone, a rate-limited caller and a real lead
// all look the same, and nothing about the agent comes back. Nothing here texts, emails or calls. Logs carry error
// text only, never the phone, name or IP.

import { E164_US, HONEYPOT, Limiter, US_STATES } from '../submit-mp-lead/core.ts'

export { Limiter }

// The consent wording the form shows. DRAFT until Brayden approves it (P1104); the site shows the same text
// (kinward-site/consent.js). The server stores ITS copy, not the client's; a form on any other version is turned away.
export const KW_CONSENT_VERSION = 'kw-v1'
export const KW_CONSENT_TEXT =
  'By checking this box, I agree that Kinward Protection (operated by Ohvara) and the licensed insurance agents it ' +
  'works with may contact me about life insurance at the phone number and email I entered, including by phone calls ' +
  'and text messages that may use automated technology, an artificial or AI voice, or prerecorded messages, even if ' +
  'my number is on a Do Not Call list. My consent is not a condition of buying anything. Message frequency varies. ' +
  'Msg & data rates may apply. Reply STOP to opt out or HELP for help.'

export const IP_LIMIT = 5      // submissions per IP per hour (in memory; the durable one is in index.ts)
export const PHONE_LIMIT = 2   // per phone per hour
const HOUR_MS = 3600e3

// The six coverage types (coverage_types keys, 281). The short codes are what ad links carry (?t=mp).
export const COVERAGE: Record<string, string> = {
  mp: 'mortgage_protection', fe: 'final_expense', iul: 'iul', tr: 'truckers', vet: 'veterans', term: 'term_life',
}
const COVERAGE_KEYS = new Set(Object.values(COVERAGE))
export const coverageKey = (v: unknown): string | null => {
  if (typeof v !== 'string') return null
  const s = v.trim().toLowerCase()
  return COVERAGE[s] ?? (COVERAGE_KEYS.has(s) ? s : null)
}

export const AGE_BANDS = ['18-29', '30-39', '40-49', '50-59', '60-69', '70-79', '80+']
export const MORTGAGE_BANDS = ['Under $100k', '$100k-$200k', '$200k-$300k', '$300k-$500k', 'Over $500k', 'Paid off']

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const AGENT_RE = /^[A-Za-z0-9-]{3,40}$/
const UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const

export const MSG = {
  coverage: 'Pick a coverage type',
  state: 'Pick your state',
  age: 'Pick your age range',
  mortgage: 'Pick your mortgage amount',
  name: 'Enter your first and last name',
  phone: 'Enter a valid US phone number',
  email: 'Enter a valid email',
  consent: 'Please check the box to agree to be contacted',
  stale: 'This page is out of date. Refresh and try again.',
}

// What goes to public.ghl_intake_lead(p jsonb).
export type IntakePayload = {
  intake_key: string
  lead_type: 'booked_appointment'
  coverage_type: string
  agent_id: string | null      // the agent code from the ad link; agent_by_ref() resolves it
  first_name: string
  last_name: string
  phone: string
  email: string
  state: string
  page_url: string | null
  consent_at: string
  consent_text_version: string
  answers: Record<string, string | null>
}

// Stored with the lead in the same transaction (web_intake_lead, 287).
export type ConsentRow = {
  version: string
  wording: string
  checked: true
  consented_at: string
  ip: string | null
  user_agent: string | null
  page_url: string | null
}

export interface Deps {
  // public.web_intake_lead(p, c): ghl_intake_lead(p) + the lead_consents row, one transaction.
  intake(p: IntakePayload, c: ConsentRow): Promise<void>
  limiter: Limiter
  now(): Date
  newKey(): string
  log(msg: string): void
}

export type Result = { status: number; body: Record<string, unknown> }
const OK: Result = { status: 200, body: { ok: true } }
const bad = (error: string, field: string): Result => ({ status: 400, body: { error, field } })

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null
  const s = v.trim().replace(/\s+/g, ' ')
  return s && s.length <= max ? s : null
}

// "(512) 555-0123", "512.555.0123", "1 512 555 0123", "+15125550123" → "+15125550123"; null if not a valid US number.
export function usPhone(v: unknown): string | null {
  if (typeof v !== 'string') return null
  let d = v.replace(/\D/g, '')
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1)
  if (d.length !== 10) return null
  const e = `+1${d}`
  return E164_US.test(e) ? e : null
}

// Only a same-site absolute https URL is kept (it rides into lead_intake.page_url, 500 chars max).
export function pageUrl(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 500) return null
  try {
    const u = new URL(v)
    return u.protocol === 'https:' || u.hostname === 'localhost' ? u.toString().slice(0, 500) : null
  } catch { return null }
}

export function validate(body: Record<string, unknown>, now: Date, key: string): IntakePayload | Result {
  const coverage_type = coverageKey(body.coverage)
  if (!coverage_type) return bad(MSG.coverage, 'coverage')

  const state = typeof body.state === 'string' ? body.state.trim().toUpperCase() : ''
  if (!US_STATES.has(state)) return bad(MSG.state, 'state')

  const age = typeof body.age_band === 'string' ? body.age_band : ''
  if (!AGE_BANDS.includes(age)) return bad(MSG.age, 'age_band')

  let mortgage: string | null = null
  if (coverage_type === 'mortgage_protection') {
    mortgage = typeof body.mortgage_band === 'string' ? body.mortgage_band : ''
    if (!MORTGAGE_BANDS.includes(mortgage)) return bad(MSG.mortgage, 'mortgage_band')
  }

  const first_name = text(body.first_name, 80)
  const last_name = text(body.last_name, 80)
  if (!first_name || !last_name) return bad(MSG.name, 'name')

  const phone = usPhone(body.phone)
  if (!phone) return bad(MSG.phone, 'phone')

  const email = text(body.email, 200)?.toLowerCase() ?? null
  if (!email || !EMAIL_RE.test(email)) return bad(MSG.email, 'email')

  if (body.consent !== true) return bad(MSG.consent, 'consent')
  if (body.consent_version !== KW_CONSENT_VERSION) return bad(MSG.stale, 'consent')

  // The agent code is never echoed and never an error: a bad or missing one becomes the admin "unmatched" alert.
  const agent = typeof body.agent === 'string' && AGENT_RE.test(body.agent.trim()) ? body.agent.trim() : null
  const utm = Object.fromEntries(UTM.map(k => [k, text(body[k], 200)]))

  return {
    intake_key: key,
    lead_type: 'booked_appointment',
    coverage_type,
    agent_id: agent,
    first_name, last_name, phone, email, state,
    page_url: pageUrl(body.page_url),
    consent_at: now.toISOString(),
    consent_text_version: KW_CONSENT_VERSION,
    answers: { age_band: age, mortgage_balance_band: mortgage, source: 'kinward_web', ...utm },
  }
}

export async function handle(deps: Deps, body: Record<string, unknown>, ip: string | null, userAgent: string | null): Promise<Result> {
  // A filled honeypot is a bot: look like success, store nothing.
  const trap = body[HONEYPOT]
  if (trap !== undefined && trap !== null && trap !== '') return OK

  const now = deps.now()
  const t = now.getTime()
  if (ip && deps.limiter.over(`ip:${ip}`, IP_LIMIT, HOUR_MS, t)) return OK

  const p = validate(body, now, deps.newKey())
  if ('status' in p) return p

  if (deps.limiter.over(`phone:${p.phone}`, PHONE_LIMIT, HOUR_MS, t)) return OK

  // Dedupe (same phone in 30 days → the first lead, no second one; the new consent is still recorded against it) and
  // routing happen inside the intake.
  await deps.intake(p, {
    version: KW_CONSENT_VERSION, wording: KW_CONSENT_TEXT, checked: true, consented_at: p.consent_at,
    ip, user_agent: userAgent ? userAgent.slice(0, 500) : null, page_url: p.page_url,
  })
  return OK
}
