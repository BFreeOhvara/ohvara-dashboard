// number-bank — P1158. See logic.ts. Deploy WITH jwt verification (the signed-in admin portal), only on Brayden's yes:
//   npx.cmd supabase functions deploy number-bank --project-ref jjextitmbptoaolacocs
// Twilio: CALLER_ID_TWILIO_ACCOUNT_SID / CALLER_ID_TWILIO_AUTH_TOKEN (the account with the Trust Hub registrations).
// P1163: TWILIO_MESSAGING_SERVICE_SID ("Ohvara Texts", same account): bought numbers join its sender pool. pg_cron's
// x-ohvara-cron may call { action: 'texting' } and, P1168, { action: 'list_buy' } (fulfillment_cron_post('number-bank', ...)).
import { createClient } from 'npm:@supabase/supabase-js'
import { isCron } from '../_shared/cronAuth.ts'
import { twilioClient } from '../_shared/twilio.ts'
import type { Hub } from '../team-numbers/logic.ts'
import { handle, Refused, type Api, type Pricing, type Store } from './logic.ts'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const URL_ = Deno.env.get('SUPABASE_URL')!
const db = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const SID = Deno.env.get('CALLER_ID_TWILIO_ACCOUNT_SID')
const TOKEN = Deno.env.get('CALLER_ID_TWILIO_AUTH_TOKEN')
const SERVICE = Deno.env.get('TWILIO_MESSAGING_SERVICE_SID') ?? null
const auth = () => `Basic ${btoa(`${SID}:${TOKEN}`)}`

const messaging: Api = async (method, path, params) => {
  const res = await fetch(`https://messaging.twilio.com${path}`, {
    method,
    headers: { Authorization: auth(), ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : null) },
    body: method === 'POST' ? new URLSearchParams(params ?? {}) : undefined,
  })
  return { status: res.status, data: res.status === 204 ? {} : await res.json().catch(() => ({})) }
}

const hub: Hub = async (method, path, params) => {
  const res = await fetch(`https://trusthub.twilio.com${path}`, {
    method,
    headers: { Authorization: auth(), ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : null) },
    body: method === 'POST' ? new URLSearchParams(params ?? {}) : undefined,
  })
  return { status: res.status, data: await res.json().catch(() => ({})) }
}

const pricing: Pricing = async () => {
  const res = await fetch('https://pricing.twilio.com/v1/PhoneNumbers/Countries/US', { headers: { Authorization: auth() } })
  if (!res.ok) return null
  const d = await res.json().catch(() => ({}))
  const local = (d?.phone_number_prices ?? []).find((p: any) => p?.number_type === 'local')
  const usd = Number(local?.current_price ?? local?.base_price)
  return usd > 0 ? Math.round(usd * 100) : null
}

const rpc = async (fn: string, args: Record<string, unknown>) => {
  const { data, error } = await db.rpc(fn, args)
  if (error) throw new Error(`${fn}: ${error.message}`)
  return data
}

const store: Store = {
  async caller(jwt) {
    const { data } = await db.auth.getUser(jwt)
    if (!data?.user) return null
    const { data: p } = await db.from('profiles').select('role, is_active, is_demo').eq('id', data.user.id).maybeSingle()
    return { id: data.user.id, role: p?.role ?? null, active: !!p?.is_active && !p?.is_demo }
  },
  async settings() {
    const { data } = await db.from('number_bank_settings').select('buy_live, monthly_cents').eq('id', true).maybeSingle()
    return { buy_live: !!data?.buy_live, monthly_cents: data?.monthly_cents ?? 115 }
  },
  async trust() {
    const { data } = await db.from('agent_team_settings').select('trust').limit(1).maybeSingle()
    return data?.trust ?? {}
  },
  async saveTrust(t) {
    const { error } = await db.from('agent_team_settings').update({ trust: t, updated_at: new Date().toISOString() }).eq('id', true)
    if (error) console.error('[number-bank] trust', error.message)
  },
  async priceSeen(cents) { await rpc('bank_price_seen', { p_cents: cents }) },
  async saved(phone, sid, state, cents, actor, suggestion) {
    const r = await rpc('bank_number_saved', { p_phone: phone, p_twilio_sid: sid, p_state: state, p_cents: cents, p_actor: actor, p_suggestion: suggestion })
    return { number_id: r.number_id }
  },
  async number(id) {
    const { data } = await db.from('deedstone_numbers').select('id, phone, twilio_sid, pool, status').eq('id', id).maybeSingle()
    return data
  },
  async retired(id, actor) { await rpc('bank_number_retired', { p_id: id, p_actor: actor }) },
  async registration(id, reg, actor) {
    try { await rpc('bank_registration_saved', { p_id: id, p_reg: reg, p_actor: actor }) } catch (e) { console.error('[number-bank]', (e as Error).message) }
  },
  async smsPool(id, on, error) {
    try { await rpc('bank_sms_pool_set', { p_id: id, p_on: on, p_error: error }) } catch (e) { console.error('[number-bank]', (e as Error).message) }
  },
  async textingNumbers() {
    const { data, error } = await db.from('deedstone_numbers').select('id, phone, twilio_sid, pool, status, sms_pool').neq('status', 'retired')
    if (error) throw new Error(`texting numbers: ${error.message}`)
    return data ?? []
  },
  async textingSaved(info) { await rpc('bank_texting_saved', { p_info: info }) },
  // P1168
  async listsDue() {
    const data = await rpc('bank_lists_due', {})
    return (data ?? []).map((r: any) => (typeof r === 'string' ? r : r?.bank_lists_due)).filter(Boolean)
  },
  async listClaim(planId, force) { return (await rpc('bank_list_claim', { p_plan: planId, p_force: force })) ?? null },
  async listItem(planId, key, status, numberId = null, phone = null, error = null, cents = null) {
    await rpc('bank_list_item', { p_plan: planId, p_key: key, p_status: status, p_number: numberId, p_phone: phone, p_error: error, p_cents: cents })
  },
  async listFinish(planId, note, balanceCents) { return await rpc('bank_list_finish', { p_plan: planId, p_note: note, p_balance_cents: balanceCents }) },
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  let body: unknown
  try { body = await req.json() } catch { return json({ error: 'Invalid request body' }, 400) }
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  const cron = await isCron(req, db)
  try {
    return json(await handle(store, SID && TOKEN ? twilioClient(SID, TOKEN) : (async () => ({ status: 503, data: {} })), hub, pricing, {
      voiceUrl: `${URL_}/functions/v1/help-voice`, smsUrl: `${URL_}/functions/v1/twilio-sms-webhook`, configured: !!(SID && TOKEN),
      texting: SID && TOKEN ? { service: SERVICE, api: messaging } : undefined,
    }, jwt, body, { cron }))
  } catch (e) {
    if (e instanceof Refused) return json({ error: e.message, code: e.code, ...e.extra }, e.status)
    console.error('[number-bank]', e instanceof Error ? e.message : String(e))
    return json({ error: 'Something went wrong. Try again.' }, 500)
  }
})
