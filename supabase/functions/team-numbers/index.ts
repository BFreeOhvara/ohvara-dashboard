// team-numbers — P1120. See logic.ts. Deployed WITH jwt verification (called from the signed-in portal):
//   supabase functions deploy team-numbers --project-ref jjextitmbptoaolacocs
// Twilio: CALLER_ID_TWILIO_ACCOUNT_SID / CALLER_ID_TWILIO_AUTH_TOKEN (the account with the Trust Hub registrations).
import { createClient } from 'npm:@supabase/supabase-js'
import { twilioClient } from '../_shared/twilio.ts'
import { handle, Refused, type Hub, type Store } from './logic.ts'
import { lookOnly } from '../_shared/ghost.ts'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const URL_ = Deno.env.get('SUPABASE_URL')!
const db = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const SID = Deno.env.get('CALLER_ID_TWILIO_ACCOUNT_SID')
const TOKEN = Deno.env.get('CALLER_ID_TWILIO_AUTH_TOKEN')

const hub: Hub = async (method, path, params) => {
  const res = await fetch(`https://trusthub.twilio.com${path}`, {
    method,
    headers: { Authorization: `Basic ${btoa(`${SID}:${TOKEN}`)}`, ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : null) },
    body: method === 'POST' ? new URLSearchParams(params ?? {}) : undefined,
  })
  return { status: res.status, data: await res.json().catch(() => ({})) }
}

const store: Store = {
  async caller(jwt) {
    const { data } = await db.auth.getUser(jwt)
    if (!data?.user) return null
    const { data: p } = await db.from('profiles').select('role, is_active, is_demo').eq('id', data.user.id).maybeSingle()
    return { id: data.user.id, role: p?.role ?? null, active: !!p?.is_active && !p?.is_demo }
  },
  async agent(id) {
    const { data: p } = await db.from('profiles').select('id, role').eq('id', id).maybeSingle()
    if (!p || p.role !== 'agent') return null
    const { data: m } = await db.from('agent_team_members').select('team_id, agent_teams(leader_id, active)').eq('agent_id', id).maybeSingle()
    const team = m as unknown as { agent_teams?: { leader_id: string; active: boolean } } | null
    const { data: l } = await db.from('deedstone_agent_lines').select('call_phone').eq('agent_id', id).maybeSingle()
    const { data: ls } = await db.from('agent_lead_settings').select('states').eq('agent_id', id).maybeSingle()
    const { data: n } = await db.from('deedstone_numbers').select('id').eq('pool', 'team').eq('agent_id', id).eq('active', true).maybeSingle()
    return {
      id, team: !!team?.agent_teams?.active, leader_id: team?.agent_teams?.leader_id ?? null,
      cell: l?.call_phone ?? null, state: (ls?.states as string[] | null)?.[0] ?? null, number_id: n?.id ?? null,
    }
  },
  async settings() {
    const { data } = await db.from('agent_team_settings').select('auto_numbers, trust').limit(1).maybeSingle()
    return { auto_numbers: data?.auto_numbers !== false, trust: data?.trust ?? {} }
  },
  async saveTrust(t) {
    const { error } = await db.from('agent_team_settings').update({ trust: t, updated_at: new Date().toISOString() }).eq('id', true)
    if (error) console.error('[team-numbers] trust', error.message)
  },
  async saveNumber(agentId, phone, sid) {
    const { data, error } = await db.rpc('team_number_saved', { p_agent: agentId, p_phone: phone, p_twilio_sid: sid })
    if (error) throw new Error(error.message)
    return data as string
  },
  async number(id) {
    const { data } = await db.from('deedstone_numbers').select('id, phone, twilio_sid, agent_id').eq('id', id).maybeSingle()
    return data
  },
  async saveRegistration(id, reg) {
    const { error } = await db.rpc('team_number_registration', { p_number: id, p_reg: reg })
    if (error) console.error('[team-numbers] registration', error.message)
  },
}

Deno.serve(lookOnly(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  let body: unknown
  try { body = await req.json() } catch { return json({ error: 'Invalid request body' }, 400) }
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  try {
    return json(await handle(store, SID && TOKEN ? twilioClient(SID, TOKEN) : (async () => ({ status: 503, data: {} })), hub, {
      voiceUrl: `${URL_}/functions/v1/help-voice`, smsUrl: `${URL_}/functions/v1/twilio-sms-webhook`, configured: !!(SID && TOKEN),
    }, jwt, body))
  } catch (e) {
    if (e instanceof Refused) return json({ error: e.message }, e.status)
    console.error('[team-numbers]', e instanceof Error ? e.message : String(e))
    return json({ error: 'Something went wrong. Try again.' }, 500)
  }
}, b => ['status'].includes(b?.action)))
