// number-bank, P1158 — Admin › Numbers: search, buy, retire and register the bank of local numbers the Dialer calls from.
//
//   { action: 'search', area_code? | state?, limit? }             numbers Twilio has, and the monthly cost of each
//   { action: 'buy', phones: [..] | (area_code | state, count), expect_cents, suggestion_id? }
//        Buys only when number_bank_settings.buy_live is on AND expect_cents (what the admin saw and confirmed) equals
//        the live monthly price x the count. Each number: voice → help-voice, texts → twilio-sms-webhook, then the
//        Trust Hub business profile + SHAKEN/STIR + Voice Integrity + CNAM (KINWARD PROTECT). At most 5 per request:
//        the starter set is bought one state at a time from the page, after one confirm.
//   { action: 'retire', number_id, confirm: true }                  releases the number at Twilio (bank numbers only)
//   { action: 'register', number_id }                               runs the Trust Hub registration again
//   { action: 'texting', apply? }                                   P1163: checks the "Ohvara Texts" Messaging Service
//        (TWILIO_MESSAGING_SERVICE_SID) and which of our numbers are in its sender pool (deedstone_numbers.sms_pool).
//        apply: true also turns on Area Code Geomatch + Sticky Sender (a backup: our lead_numbers record decides) and
//        adds any bank number that is missing. Admins, or pg_cron's x-ohvara-cron (CC runs it with Brayden's yes).
// P1163: every number bought joins the texting pool (so the A2P campaign covers it); retiring takes it out first.
//
// Every buy and retire is logged (number_bank_log). Admins only.
import { register, discoverTrust, type Hub, type Trust, type Twilio } from '../team-numbers/logic.ts'

export type Pricing = () => Promise<number | null>   // Twilio's US local monthly price, in cents
export interface Store {
  caller(jwt: string): Promise<{ id: string; role: string | null; active: boolean } | null>
  settings(): Promise<{ buy_live: boolean; monthly_cents: number }>
  trust(): Promise<Trust>
  saveTrust(t: Trust): Promise<void>
  priceSeen(cents: number): Promise<void>
  saved(phone: string, sid: string, state: string | null, cents: number, actor: string, suggestion: string | null): Promise<{ number_id: string }>
  number(id: string): Promise<{ id: string; phone: string; twilio_sid: string | null; pool: string; status: string } | null>
  retired(id: string, actor: string): Promise<void>
  registration(id: string, reg: Record<string, string>, actor: string): Promise<void>
  smsPool(id: string, on: boolean, error: string | null): Promise<void>
  textingNumbers(): Promise<{ id: string; phone: string; twilio_sid: string | null; pool: string; status: string; sms_pool: boolean }[]>
  textingSaved(info: Record<string, unknown>): Promise<void>
}
// messaging.twilio.com/v1 (the Messaging Service and its sender pool).
export type Api = (method: 'GET' | 'POST' | 'DELETE', path: string, params?: Record<string, string>) => Promise<{ status: number; data: any }>
export type Texting = { service: string | null; api: Api }
export type Env = { voiceUrl: string; smsUrl: string; configured: boolean; texting?: Texting }

export class Refused extends Error {
  status: number
  code: string
  extra: Record<string, unknown>
  constructor(m: string, status: number, code = 'refused', extra: Record<string, unknown> = {}) { super(m); this.status = status; this.code = code; this.extra = extra }
}
const refuse = (m: string, status: number, code?: string, extra?: Record<string, unknown>): never => { throw new Refused(m, status, code, extra) }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const AREA = /^[2-9][0-9]{2}$/
const STATE = /^[A-Z]{2}$/
const E164 = /^\+1[2-9][0-9]{9}$/
export const MAX_PER_REQUEST = 5

const msg = (r: { status: number; data: any }) => String(r.data?.message || `Twilio ${r.status}`).slice(0, 120)

// Put a number in the texting pool. 21710 = it is already in this service.
export async function joinTexting(t: Texting | undefined, phoneSid: string): Promise<{ ok: boolean; error: string | null }> {
  if (!t?.service) return { ok: false, error: 'Texting service not set' }
  const r = await t.api('POST', `/v1/Services/${t.service}/PhoneNumbers`, { PhoneNumberSid: phoneSid })
  if (r.status < 300 || r.data?.code === 21710) return { ok: true, error: null }
  return { ok: false, error: msg(r) }
}

export async function leaveTexting(t: Texting | undefined, phoneSid: string) {
  if (!t?.service) return
  const r = await t.api('DELETE', `/v1/Services/${t.service}/PhoneNumbers/${phoneSid}`)
  if (r.status >= 400 && r.status !== 404) refuse('Twilio didn\'t take it out of the texting pool. Try again.', 502)
}

export async function texting(store: Store, env: Env, apply: boolean) {
  const t = env.texting
  if (!t?.service) refuse('TWILIO_MESSAGING_SERVICE_SID isn\'t set.', 503, 'no_service')
  const svc = await t!.api('GET', `/v1/Services/${t!.service}`)
  if (svc.status === 404) refuse('That Messaging Service isn\'t on this Twilio account.', 409, 'wrong_account')
  if (svc.status >= 400) refuse('Twilio didn\'t answer. Try again.', 502)
  let s = svc.data
  if (apply && !(s?.area_code_geomatch && s?.sticky_sender)) {
    const r = await t!.api('POST', `/v1/Services/${t!.service}`, { AreaCodeGeomatch: 'true', StickySender: 'true' })
    if (r.status >= 400) refuse('Twilio didn\'t save the texting settings. Try again.', 502)
    s = r.data
  }
  const list = await t!.api('GET', `/v1/Services/${t!.service}/PhoneNumbers?PageSize=1000`)
  if (list.status >= 400) refuse('Twilio didn\'t list the texting pool. Try again.', 502)
  const inPool = new Set<string>((list.data?.phone_numbers ?? []).map((p: any) => p?.phone_number).filter(Boolean))
  const numbers = []
  for (const n of await store.textingNumbers()) {
    let on = inPool.has(n.phone)
    let error: string | null = null
    if (!on && apply && n.pool === 'bank' && n.status !== 'retired' && n.twilio_sid) ({ ok: on, error } = await joinTexting(t, n.twilio_sid))
    if (on !== n.sms_pool || error) await store.smsPool(n.id, on, error)
    numbers.push({ id: n.id, phone: n.phone, pool: n.pool, sms_pool: on, error })
  }
  const info = {
    service: true, area_code_geomatch: !!s?.area_code_geomatch, sticky_sender: !!s?.sticky_sender,
    number_webhooks: !!s?.use_inbound_webhook_on_number, replies_to_us: (s?.inbound_request_url || '') === env.smsUrl,
    in_pool: numbers.filter(n => n.sms_pool).length,
  }
  await store.textingSaved(info)
  return { ok: true, ...info, numbers }
}

export async function livePrice(store: Store, pricing: Pricing) {
  const s = await store.settings()
  const p = await pricing().catch(() => null)
  if (p && p > 0 && p !== s.monthly_cents) await store.priceSeen(p)
  return p && p > 0 ? p : s.monthly_cents
}

export async function search(twilio: Twilio, q: { area_code?: string; state?: string }, limit: number) {
  const where: Record<string, string> = q.area_code ? { AreaCode: q.area_code } : { InRegion: q.state! }
  const p = new URLSearchParams({ VoiceEnabled: 'true', SmsEnabled: 'true', ExcludeAllAddressRequired: 'true', PageSize: String(limit), ...where })
  const r = await twilio('GET', `/AvailablePhoneNumbers/US/Local.json?${p}`)
  if (r.status >= 400) refuse('Twilio search failed. Try again.', 502, 'search_failed')
  return (r.data?.available_phone_numbers ?? [])
    .filter((n: any) => E164.test(n?.phone_number || ''))
    .map((n: any) => ({ phone: n.phone_number as string, locality: (n.locality || null) as string | null, region: (n.region || null) as string | null }))
}

async function trustFor(store: Store, hub: Hub) {
  const t = await store.trust()
  if (t?.profile && (t.shaken || t.voice_integrity || t.cnam)) return t
  const found = await discoverTrust(hub)
  await store.saveTrust(found)
  return found
}

function where(body: any) {
  const area_code = typeof body?.area_code === 'string' && AREA.test(body.area_code) ? body.area_code : undefined
  const state = typeof body?.state === 'string' && STATE.test(body.state.toUpperCase()) ? body.state.toUpperCase() : undefined
  return { area_code, state }
}

export async function handle(store: Store, twilio: Twilio, hub: Hub, pricing: Pricing, env: Env, jwt: string, body: any, opts: { cron?: boolean } = {}) {
  // pg_cron's secret may only run the texting check (CC runs it on live with Brayden's yes).
  if (opts.cron) {
    if (body?.action !== 'texting') refuse('Unknown action', 400)
    return texting(store, env, body.apply === true)
  }
  const me = await store.caller(jwt)
  if (!me || !me.active) refuse('Unauthorized', 401)
  if (me!.role !== 'admin') refuse('Admins only', 403)
  const action = body?.action
  if (!['search', 'buy', 'retire', 'register', 'texting'].includes(action)) refuse('Unknown action', 400)
  if (!env.configured) refuse('Twilio isn\'t set up yet.', 503, 'not_configured')
  if (action === 'texting') return texting(store, env, body.apply === true)

  if (action === 'search') {
    const q = where(body)
    if (!q.area_code && !q.state) refuse('Give an area code or a state.', 400)
    const limit = Math.min(20, Math.max(1, Number(body.limit) || 10))
    const [numbers, monthly_cents] = await Promise.all([search(twilio, q, limit), livePrice(store, pricing)])
    return { ok: true, numbers, monthly_cents }
  }

  if (action === 'buy') {
    const s = await store.settings()
    if (!s.buy_live) refuse('Buying is off. Turn it on in Number bank settings first.', 409, 'buy_off')
    const suggestion = typeof body.suggestion_id === 'string' && UUID.test(body.suggestion_id) ? body.suggestion_id : null
    let phones: string[] = []
    let region: Record<string, string | null> = {}
    if (Array.isArray(body.phones)) {
      phones = [...new Set(body.phones.filter((p: unknown) => typeof p === 'string' && E164.test(p as string)) as string[])]
      if (!phones.length || phones.length !== body.phones.length) refuse('Pick numbers from the search.', 400)
    } else {
      const q = where(body)
      const count = Math.floor(Number(body.count))
      if (!q.area_code && !q.state) refuse('Give an area code or a state.', 400)
      if (!(count >= 1)) refuse('How many?', 400)
      if (count > MAX_PER_REQUEST) refuse(`At most ${MAX_PER_REQUEST} at a time.`, 400)
      const found = await search(twilio, q, count)
      phones = found.map(n => n.phone)
      region = Object.fromEntries(found.map(n => [n.phone, n.region]))
      if (!phones.length) refuse('Twilio has no numbers there right now.', 404, 'none_available')
    }
    if (phones.length > MAX_PER_REQUEST) refuse(`At most ${MAX_PER_REQUEST} at a time.`, 400)
    // The confirm step: the admin saw a total, and it must still be the real total.
    const price = await livePrice(store, pricing)
    const total = price * phones.length
    if (!Number.isInteger(body.expect_cents) || body.expect_cents !== total) {
      refuse('The cost changed. Check it and confirm again.', 409, 'confirm_cost', { monthly_cents: price, total_cents: total, count: phones.length })
    }
    const trust = await trustFor(store, hub).catch(() => ({} as Trust))
    const bought: { phone: string; number_id: string; registration: Record<string, string>; texting: boolean }[] = []
    const failed: { phone: string; error: string }[] = []
    for (const phone of phones) {
      const r = await twilio('POST', '/IncomingPhoneNumbers.json', {
        PhoneNumber: phone, FriendlyName: `Kinward bank ${phone.slice(2, 5)}`,
        VoiceUrl: env.voiceUrl, VoiceMethod: 'POST', SmsUrl: env.smsUrl, SmsMethod: 'POST',
      })
      if (r.status >= 400 || !r.data?.sid) { failed.push({ phone, error: String(r.data?.message || r.status).slice(0, 120) }); continue }
      const got = (r.data.phone_number || phone) as string
      const st = (region[phone] ?? r.data?.region ?? (typeof body.state === 'string' ? body.state.toUpperCase() : null)) as string | null
      const { number_id } = await store.saved(got, r.data.sid, st && STATE.test(st) ? st : null, price, me!.id, suggestion)
      let reg: Record<string, string>
      try { reg = await register(hub, trust, r.data.sid) } catch (e) { reg = { error: (e as Error).message.slice(0, 120) } }
      await store.registration(number_id, reg, me!.id)
      // P1163: into the texting pool, so this number can text under our A2P campaign.
      const tx = await joinTexting(env.texting, r.data.sid).catch(e => ({ ok: false, error: String((e as Error).message).slice(0, 120) }))
      await store.smsPool(number_id, tx.ok, tx.error)
      bought.push({ phone: got, number_id, registration: reg, texting: tx.ok })
    }
    return { ok: bought.length > 0, bought, failed, monthly_cents: price }
  }

  if (!UUID.test(body.number_id ?? '')) refuse('number_id required', 400)
  const n = await store.number(body.number_id)
  if (!n) refuse('Number not found', 404)

  if (action === 'retire') {
    if (body.confirm !== true) refuse('Confirm first.', 409, 'confirm')
    if (n!.pool !== 'bank' || n!.status === 'retired') refuse('Only bank numbers that are still on can be retired.', 409)
    if (n!.twilio_sid) {
      await leaveTexting(env.texting, n!.twilio_sid!)
      const r = await twilio('DELETE', `/IncomingPhoneNumbers/${n!.twilio_sid}.json`)
      if (r.status >= 400 && r.status !== 404) refuse('Twilio didn\'t release it. Try again.', 502)
    }
    await store.retired(n!.id, me!.id)
    await store.smsPool(n!.id, false, null)
    return { ok: true }
  }

  // register
  if (!n!.twilio_sid) refuse('That number isn\'t on our Twilio account.', 409)
  const reg = await register(hub, await trustFor(store, hub), n!.twilio_sid!)
  await store.registration(n!.id, reg, me!.id)
  return { ok: true, registration: reg }
}
